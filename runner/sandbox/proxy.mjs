// Egress proxy for the J-09 install sandbox. The sandbox sits on an internal
// Docker network with no route out; this proxy is its only way to the
// internet. It forwards HTTP and HTTPS (CONNECT) to public addresses on ports
// 80 and 443 only, and refuses anything that resolves to a loopback, private
// or link-local address, so an agent can't reach this machine's services
// (the dev server, the local database) or a cloud metadata endpoint. It
// connects to the address it checked, so DNS can't be swapped in between.
import http from "node:http";
import net from "node:net";
import dns from "node:dns/promises";

const PORT = Number(process.env.PROXY_PORT ?? 3128);
const ALLOWED_PORTS = new Set([80, 443]);

function isPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivate(v.slice(7));
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("ff");
}

async function resolvePublic(host) {
  const name = host.replace(/^\[|\]$/g, "");
  const addrs = net.isIP(name) ? [{ address: name }] : await dns.lookup(name, { all: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivate(a.address))) throw new Error(`refused: ${host} is not a public address`);
  return addrs[0].address;
}

const log = (...a) => console.log(new Date().toISOString(), ...a);

const server = http.createServer(async (req, res) => {
  // Plain HTTP: the request line carries the absolute URL.
  let url;
  try {
    url = new URL(req.url);
  } catch {
    res.writeHead(400).end("absolute URL required");
    return;
  }
  const port = Number(url.port || 80);
  try {
    if (url.protocol !== "http:" || !ALLOWED_PORTS.has(port)) throw new Error(`refused: port ${port}`);
    const ip = await resolvePublic(url.hostname);
    const upstream = http.request({ host: ip, port, method: req.method, path: url.pathname + url.search, headers: { ...req.headers, host: url.host } }, (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    });
    upstream.on("error", (e) => res.writeHead(502).end(String(e.message)));
    req.pipe(upstream);
    log("HTTP", req.method, url.host);
  } catch (e) {
    log("DENY", url.host, e.message);
    res.writeHead(403).end(e.message);
  }
});

server.on("connect", async (req, client, head) => {
  const [host, portText] = req.url.split(/:(?=\d+$)/);
  const port = Number(portText);
  try {
    if (!ALLOWED_PORTS.has(port)) throw new Error(`refused: port ${port}`);
    const ip = await resolvePublic(host);
    const upstream = net.connect(port, ip, () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on("error", () => client.destroy());
    client.on("error", () => upstream.destroy());
    log("CONNECT", host, port);
  } catch (e) {
    log("DENY", req.url, e.message);
    client.end(`HTTP/1.1 403 Forbidden\r\n\r\n${e.message}`);
  }
});

server.listen(PORT, () => log(`egress proxy on ${PORT}`));
