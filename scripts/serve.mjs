import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
const root = resolve("out");
const types = { ".html":"text/html; charset=utf-8", ".js":"text/javascript", ".css":"text/css", ".json":"application/json", ".txt":"text/plain", ".woff2":"font/woff2", ".webp":"image/webp", ".svg":"image/svg+xml", ".png":"image/png", ".jpg":"image/jpeg", ".ico":"image/x-icon" };
const prefix = process.env.NEXT_PUBLIC_BASE_PATH || "";
createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (prefix && (path === "/" || path === prefix)) {
      res.writeHead(302, { Location: prefix + "/" }).end();
      return;
    }
    if (!path.startsWith(prefix + "/") || path.includes("\\") || path.includes(":")) throw Error();
    const file = resolve(root, "." + path.slice(prefix.length) + (path.endsWith("/") ? "index.html" : ""));
    if (!file.startsWith(root + sep)) throw Error();
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "X-Content-Type-Options": "nosniff" });
    res.end(body);
  } catch {
    res.writeHead(404).end("File not found");
  }
}).listen(Number(process.env.PORT || 4402), "127.0.0.1", () => {
  console.log("Last Frame is available at http://localhost:" + (process.env.PORT || 4402) + prefix + "/");
});
