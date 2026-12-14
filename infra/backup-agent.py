#!/usr/bin/env python3
"""Minimal local backup agent listening exclusively on a Unix domain socket."""

import datetime
import hashlib
import hmac
import http.server
import os
import signal
import socketserver
import subprocess
import sys
import tempfile
import threading

BACKUP_PATH = "/_gaia/backup"
EXCLUDED_OBJECTS = "gaia_journal,public.session"
COMPOSE_BASE = [
    "docker",
    "compose",
    "--project-name",
    "gaia",
    "--project-directory",
    "/opt/gaia",
    "--env-file",
    "/opt/gaia/.env",
    "-f",
    "/opt/gaia/compose.yaml",
    "-f",
    "/opt/gaia/public.yaml",
]
EXPORT_SCRIPT_PATH = "/opt/gaia/export-tenant-backup.sh"
SCHEMA_QUERY = (
    "SELECT CASE WHEN EXISTS (SELECT 1 FROM information_schema.schemata "
    "WHERE schema_name = 'gaia_chat') THEN 'public,gaia_chat' ELSE 'public' END"
)


def sha256_file(path: str) -> tuple[str, int]:
    digest = hashlib.sha256()
    total = 0
    with open(path, "rb") as handle:
        while True:
            chunk = handle.read(65536)
            if not chunk:
                break
            digest.update(chunk)
            total += len(chunk)
    return digest.hexdigest(), total


def sha256_bytes(value: str) -> bytes:
    return hashlib.sha256(value.encode("utf-8")).digest()


def run_dump(dump_path: str, dump_override: str | None) -> None:
    with open(dump_path, "wb") as out_file:
        if dump_override:
            proc = subprocess.run(
                dump_override,
                shell=True,
                stdout=out_file,
                stderr=subprocess.PIPE,
                check=False,
            )
        else:
            with open(EXPORT_SCRIPT_PATH, "rb") as script_file:
                proc = subprocess.run(
                    [
                        *COMPOSE_BASE,
                        "exec",
                        "-T",
                        "-e",
                        "PGDATABASE=gaia",
                        "-e",
                        "PGUSER=gaia",
                        "postgres",
                        "bash",
                        "-s",
                    ],
                    stdin=script_file,
                    stdout=out_file,
                    stderr=subprocess.PIPE,
                    check=False,
                )
    if proc.returncode != 0:
        raise RuntimeError(f"Backup dump failed with exit code {proc.returncode}")


def detect_schemas(dump_override: str | None, schema_override: str | None) -> str:
    if schema_override:
        proc = subprocess.run(
            schema_override,
            shell=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"Schema query failed with exit code {proc.returncode}")
        schemas = proc.stdout.strip()
        return schemas or "public"
    if dump_override:
        return "public,gaia_chat"
    proc = subprocess.run(
        [
            *COMPOSE_BASE,
            "exec",
            "-T",
            "-e",
            "PGDATABASE=gaia",
            "-e",
            "PGUSER=gaia",
            "postgres",
            "psql",
            "-XAtq",
            "-c",
            SCHEMA_QUERY,
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Schema query failed with exit code {proc.returncode}")
    schemas = proc.stdout.strip()
    return schemas or "public"


class ThreadingUnixStreamServer(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


def make_handler(config: dict):
    secret_digest = sha256_bytes(config["secret"])
    recipient = config["recipient"]
    tmpdir = config["tmpdir"]
    dump_override = config["dump_override"]
    schema_override = config["schema_override"]
    lock = threading.Lock()

    class BackupHandler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def address_string(self) -> str:
            return "unix"

        def log_message(self, format: str, *args) -> None:
            # Never log request headers or tokens.
            sys.stderr.write(f"[gaia-backup-agent] {format % args}\n")

        def send_text(self, status: int, body: str, extra_headers: dict[str, str] | None = None) -> None:
            encoded = body.encode("utf-8")
            try:
                self.send_response(status)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(encoded)))
                self.send_header("Connection", "close")
                if extra_headers:
                    for key, value in extra_headers.items():
                        self.send_header(key, value)
                self.end_headers()
                self.wfile.write(encoded)
            except (BrokenPipeError, ConnectionResetError):
                pass
            self.close_connection = True

        def handle_request(self) -> None:
            route = self.path.split("?", 1)[0]
            if route != BACKUP_PATH:
                self.send_text(404, "Not Found\n")
                return
            if self.command != "POST":
                self.send_text(405, "Method Not Allowed\n", {"Allow": "POST"})
                return

            auth_header = self.headers.get("Authorization", "")
            if not auth_header.startswith("Bearer "):
                self.send_text(401, "Unauthorized\n")
                return
            token = auth_header[len("Bearer ") :]
            if not hmac.compare_digest(sha256_bytes(token), secret_digest):
                self.send_text(401, "Unauthorized\n")
                return

            if not lock.acquire(blocking=False):
                self.send_text(409, "Backup already in progress\n")
                return

            headers_sent = False
            try:
                os.makedirs(tmpdir, mode=0o700, exist_ok=True)
                with tempfile.TemporaryDirectory(prefix="gaia-backup-", dir=tmpdir) as work:
                    os.chmod(work, 0o700)
                    dump_path = os.path.join(work, "dump.pgdump")
                    age_path = os.path.join(work, "dump.pgdump.age")

                    run_dump(dump_path, dump_override)
                    os.chmod(dump_path, 0o600)
                    schemas = detect_schemas(dump_override, schema_override)
                    plain_sha256, plain_bytes = sha256_file(dump_path)

                    age_proc = subprocess.run(
                        ["age", "-r", recipient, "-o", age_path, dump_path],
                        stdout=subprocess.PIPE,
                        stderr=subprocess.PIPE,
                        check=False,
                    )
                    if age_proc.returncode != 0:
                        raise RuntimeError(f"age encryption failed with exit code {age_proc.returncode}")
                    os.chmod(age_path, 0o600)

                    cipher_sha256, cipher_bytes = sha256_file(age_path)
                    timestamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

                    self.send_response(200)
                    self.send_header("Content-Type", "application/octet-stream")
                    self.send_header("Content-Length", str(cipher_bytes))
                    self.send_header("Connection", "close")
                    self.send_header("X-Gaia-Backup-Timestamp", timestamp)
                    self.send_header("X-Gaia-Backup-Plain-Sha256", plain_sha256)
                    self.send_header("X-Gaia-Backup-Cipher-Sha256", cipher_sha256)
                    self.send_header("X-Gaia-Backup-Plain-Bytes", str(plain_bytes))
                    self.send_header("X-Gaia-Backup-Schemas", schemas)
                    self.send_header("X-Gaia-Backup-Excluded", EXCLUDED_OBJECTS)
                    headers_sent = True
                    self.end_headers()

                    with open(age_path, "rb") as cipher_file:
                        while True:
                            chunk = cipher_file.read(65536)
                            if not chunk:
                                break
                            self.wfile.write(chunk)
                    self.close_connection = True
            except (BrokenPipeError, ConnectionResetError):
                self.close_connection = True
            except Exception as exc:
                self.log_message("backup error: %s", exc)
                if not headers_sent:
                    self.send_text(500, "Backup failed\n")
                else:
                    self.close_connection = True
            finally:
                lock.release()

        def do_POST(self) -> None:
            self.handle_request()

        def do_GET(self) -> None:
            self.handle_request()

        def do_PUT(self) -> None:
            self.handle_request()

        def do_DELETE(self) -> None:
            self.handle_request()

        def do_HEAD(self) -> None:
            self.handle_request()

    return BackupHandler


def main() -> int:
    secret = os.environ.get("GAIA_BACKUP_SECRET", "").strip()
    recipient = os.environ.get("GAIA_BACKUP_AGE_RECIPIENT", "").strip()
    if not secret:
        sys.stderr.write("GAIA_BACKUP_SECRET is required.\n")
        return 1
    if not recipient:
        sys.stderr.write("GAIA_BACKUP_AGE_RECIPIENT is required.\n")
        return 1

    socket_path = os.environ.get("GAIA_BACKUP_SOCKET", "/run/gaia-backup/agent.sock")
    sock_dir = os.path.dirname(socket_path) or "/run/gaia-backup"
    tmpdir = os.environ.get("GAIA_BACKUP_TMPDIR") or sock_dir
    os.makedirs(sock_dir, mode=0o700, exist_ok=True)
    os.chmod(sock_dir, 0o700)
    os.makedirs(tmpdir, mode=0o700, exist_ok=True)

    try:
        os.unlink(socket_path)
    except FileNotFoundError:
        pass

    os.umask(0o077)
    handler = make_handler(
        {
            "secret": secret,
            "recipient": recipient,
            "tmpdir": tmpdir,
            "dump_override": os.environ.get("GAIA_BACKUP_DUMP_COMMAND"),
            "schema_override": os.environ.get("GAIA_BACKUP_SCHEMA_COMMAND"),
        }
    )
    server = ThreadingUnixStreamServer(socket_path, handler)
    os.chmod(socket_path, 0o600)

    def shutdown_handler(_signum, _frame):
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, shutdown_handler)
    signal.signal(signal.SIGINT, shutdown_handler)

    try:
        server.serve_forever()
    finally:
        server.server_close()
        try:
            os.unlink(socket_path)
        except FileNotFoundError:
            pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
