import { backendUrl } from "../../../lib/backend";

const hopByHop = [
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "te", "trailer", "transfer-encoding", "upgrade",
];

function endToEndHeaders(source: Headers) {
  const headers = new Headers(source);
  for (const name of headers.get("connection")?.split(",") ?? []) headers.delete(name.trim());
  for (const name of hopByHop) headers.delete(name);
  return headers;
}

async function proxy(request: Request) {
  const { pathname, search } = new URL(request.url);
  const headers = endToEndHeaders(request.headers);
  headers.delete("host");
  headers.delete("content-length");
  headers.set("accept-encoding", "identity");

  const options: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers,
    redirect: "manual",
    cache: "no-store",
    signal: request.signal,
  };
  if (request.body) {
    options.body = request.body;
    options.duplex = "half";
  }

  let upstream: Response;
  try {
    upstream = await fetch(backendUrl(pathname, search), options);
  } catch {
    return Response.json({ error: "backend_unavailable" }, { status: 502 });
  }

  const responseHeaders = endToEndHeaders(upstream.headers);
  // Fetch decodes the upstream body; those headers would describe the encoded bytes.
  if (responseHeaders.has("content-encoding")) {
    responseHeaders.delete("content-encoding");
    responseHeaders.delete("content-length");
  }
  responseHeaders.delete("set-cookie");
  for (const cookie of upstream.headers.getSetCookie()) responseHeaders.append("set-cookie", cookie);
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export { proxy as GET, proxy as HEAD, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE, proxy as OPTIONS };
