import { appendFileSync, closeSync, fstatSync, openSync, readFileSync, readSync, renameSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';

const limit = 1024 * 1024;
const controlStrings = [0x90, 0x98, 0x9d, 0x9e, 0x9f];

export function sessionLog(file) {
  let bytes = 0;
  return (chunk) => {
    for (let offset = 0; offset < chunk.length;) {
      if (bytes === limit) {
        renameSync(file, `${file}.1`);
        bytes = 0;
      }
      const end = Math.min(offset + limit - bytes, chunk.length);
      appendFileSync(file, chunk.subarray(offset, end), { mode: 0o600 });
      bytes += end - offset;
      offset = end;
    }
  };
}

// Consume terminal commands, including control strings split across writes. Log text never controls the PTY.
export function logText() {
  const decoder = new StringDecoder();
  let mode = 'text';
  return (chunk) => {
    let result = '';
    for (const char of decoder.write(chunk)) {
      const code = char.codePointAt(0);
      if (mode === 'string' || mode === 'stringEscape') {
        if (code === 7 || code === 0x9c || (mode === 'stringEscape' && char === '\\')) mode = 'text';
        else mode = code === 27 ? 'stringEscape' : 'string';
      } else if (mode === 'csi') {
        if (code >= 0x40 && code <= 0x7e) mode = 'text';
        else if (code === 27) mode = 'escape';
      } else if (mode === 'escape') {
        if (char === '[') mode = 'csi';
        else if (']PX^_'.includes(char)) mode = 'string';
        else if (code < 0x20 || code >= 0x30) mode = 'text';
      } else if (code === 27) mode = 'escape';
      else if (code === 0x9b) mode = 'csi';
      else if (controlStrings.includes(code)) mode = 'string';
      else if (char === '\n' || char === '\t' || (code >= 0x20 && (code < 0x7f || code > 0x9f))) result += char;
    }
    return result;
  };
}

export function lastLogLine(file, accept = Boolean) {
  for (const path of [file, `${file}.1`]) {
    try {
      const lines = logText()(readFileSync(path)).split('\n');
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim();
        if (accept(line)) return line.slice(0, 300);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return '';
}

export function followSessionLog(file, receive) {
  let fd;
  let inode;
  let offset = 0;
  const buffer = Buffer.allocUnsafe(16 * 1024);
  const text = logText();
  function drain() {
    if (fd === undefined) return;
    for (let size; (size = readSync(fd, buffer, 0, buffer.length, offset)); offset += size) {
      const clean = text(buffer.subarray(0, size));
      if (clean) receive(clean);
    }
  }
  function poll() {
    let current;
    try { current = openSync(file, 'r'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (current !== undefined) {
      const next = fstatSync(current);
      const key = `${next.dev}:${next.ino}`;
      if (key === inode) closeSync(current);
      else {
        drain();
        if (fd !== undefined) closeSync(fd);
        fd = current;
        inode = key;
        offset = 0;
      }
    }
    drain();
  }
  poll();
  const timer = setInterval(poll, 250);
  return () => {
    clearInterval(timer);
    if (fd !== undefined) closeSync(fd);
  };
}
