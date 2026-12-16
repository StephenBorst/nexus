// Same as serve.mjs but HTTP/2 over TLS (self-signed), like Cloudflare Pages: no 6-connection limit per host.
import http2 from "http2"; import fs from "fs"; import path from "path"; import zlib from "zlib";
const [root, port, dir] = [path.resolve(process.argv[2]), +process.argv[3], process.env.CERT_DIR || process.cwd()];
const types = { ".js":"text/javascript", ".css":"text/css", ".html":"text/html", ".json":"application/json", ".png":"image/png", ".svg":"image/svg+xml", ".woff2":"font/woff2", ".woff":"font/woff", ".ico":"image/x-icon", ".webp":"image/webp", ".wasm":"application/wasm" };
const cache = new Map();
http2.createSecureServer({ key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")), allowHTTP1: true }, (req, res) => {
  let f = path.join(root, decodeURIComponent(req.url.split("?")[0]));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root, "index.html");
  const t = types[path.extname(f)] || "application/octet-stream";
  let body = fs.readFileSync(f); const h = { "content-type": t, "cache-control": "no-store" };
  if (/text|javascript|json|svg|wasm/.test(t) && /gzip/.test(req.headers["accept-encoding"] || "")) {
    if (!cache.has(f)) cache.set(f, zlib.gzipSync(body, { level: 6 }));
    body = cache.get(f); h["content-encoding"] = "gzip";
  }
  h["content-length"] = body.length; res.writeHead(200, h); res.end(body);
}).listen(port, () => console.log("h2 serving", root, port));
