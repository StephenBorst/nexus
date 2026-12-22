// Static server for build/client: gzip like a CDN, SPA fallback to index.html.
import http from "http"; import fs from "fs"; import path from "path"; import zlib from "zlib";
const root = path.resolve(process.argv[2]), port = +process.argv[3];
const types = { ".js":"text/javascript", ".css":"text/css", ".html":"text/html", ".json":"application/json", ".png":"image/png", ".svg":"image/svg+xml", ".woff2":"font/woff2", ".woff":"font/woff", ".ico":"image/x-icon", ".webp":"image/webp", ".wasm":"application/wasm" };
const cache = new Map();
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  let f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root, "index.html");
  const ext = path.extname(f); const t = types[ext] || "application/octet-stream";
  let body = fs.readFileSync(f); const h = { "content-type": t, "cache-control": "no-store" };
  if (/text|javascript|json|svg|wasm/.test(t) && /gzip/.test(req.headers["accept-encoding"] || "")) {
    const at = fs.statSync(f).mtimeMs; // a rebuild in place must not keep serving the old index.html
    if (cache.get(f)?.at !== at) cache.set(f, { at, gz: zlib.gzipSync(body, { level: 6 }) });
    body = cache.get(f).gz; h["content-encoding"] = "gzip";
  }
  h["content-length"] = body.length; res.writeHead(200, h); res.end(body);
}).listen(port, () => console.log("serving", root, port));
