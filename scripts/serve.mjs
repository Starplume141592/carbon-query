import http from "http";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import os from "os";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const HOST = process.env.HOST || "127.0.0.1";
const BASE_PORT = Number(process.env.PORT || 5173);
const MAX_PORT_TRIES = 10;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

const COMPRESSIBLE = new Set([".html", ".json", ".js", ".mjs", ".css", ".svg", ".txt"]);

/* 对外只暴露站点本身：入口页 + assets/ + data/，其余目录（脚本、文档、原始 Excel、.git）一律 403 */
const PUBLIC_FILES = new Set(["/index.html"]);
const PUBLIC_PREFIXES = ["/assets/", "/data/"];
const PUBLIC_EXT = new Set([".html", ".js", ".mjs", ".css", ".json", ".png", ".jpg", ".jpeg", ".svg", ".webp", ".woff2", ".txt"]);
const COMPRESS_MIN_BYTES = 1024; // 小文件压缩不划算

/* 压缩结果按 mtime+size 缓存：20MB 的能源 JSON 只在文件变化后重压一次 */
const compressCache = new Map(); // key -> { etag, gzip, brotli }

function statSafe(filePath) {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
}

function compressBuffer(buf, ext, stat) {
  const key = `${ext}:${stat.mtimeMs}:${stat.size}`;
  const cached = compressCache.get(key);
  if (cached) return cached;
  const gzip = zlib.gzipSync(buf, { level: 6 });
  const brotli = zlib.brotliCompressSync(buf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
  });
  const entry = { gzip, brotli };
  compressCache.set(key, entry);
  return entry;
}

function resolveRequestPath(rawUrl) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(rawUrl, "http://localhost").pathname);
  } catch {
    return { error: 400 }; // 非法百分号转义，绝不能抛到事件循环里让进程退出
  }
  if (pathname === "/") pathname = "/index.html";
  const filePath = path.resolve(ROOT, "." + pathname);
  const rel = path.relative(ROOT, filePath);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return { error: 403 };

  const posix = "/" + rel.split(path.sep).join("/");
  const allowed = PUBLIC_FILES.has(posix) || PUBLIC_PREFIXES.some((p) => posix.startsWith(p));
  if (!allowed) return { error: 403 };
  if (!PUBLIC_EXT.has(path.extname(posix).toLowerCase())) return { error: 403 };
  return { filePath };
}

function send(req, res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", ...headers });
  res.end(body);
}

const server = http.createServer((req, res) => {
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      send(req, res, 405, "Method Not Allowed", { Allow: "GET, HEAD" });
      return;
    }
    const resolved = resolveRequestPath(req.url || "/");
    if (resolved.error === 400) return send(req, res, 400, "Bad Request");
    if (resolved.error === 403) return send(req, res, 403, "Forbidden");

    const { filePath } = resolved;
    const stat = statSafe(filePath);
    if (!stat || !stat.isFile()) return send(req, res, 404, "Not Found");

    const ext = path.extname(filePath).toLowerCase();
    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    const baseHeaders = {
      "Content-Type": MIME[ext] || "application/octet-stream",
      ETag: etag,
      /* HTML 每次校验；数据文件允许缓存但必须回源校验，避免 Excel 更新后看到旧数据 */
      "Cache-Control": ext === ".html" ? "no-cache" : "no-cache, must-revalidate",
      Vary: "Accept-Encoding",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer-when-downgrade",
    };

    if (req.headers["if-none-match"] === etag) {
      res.writeHead(304, baseHeaders);
      res.end();
      return;
    }

    const buf = fs.readFileSync(filePath);
    const accepts = String(req.headers["accept-encoding"] || "");
    const canCompress = COMPRESSIBLE.has(ext) && buf.length >= COMPRESS_MIN_BYTES;
    let payload = buf;
    if (canCompress) {
      const packed = compressBuffer(buf, ext, stat);
      if (/\bbr\b/.test(accepts)) {
        payload = packed.brotli;
        baseHeaders["Content-Encoding"] = "br";
      } else if (/\bgzip\b/.test(accepts)) {
        payload = packed.gzip;
        baseHeaders["Content-Encoding"] = "gzip";
      }
    }
    baseHeaders["Content-Length"] = String(payload.length);
    res.writeHead(200, baseHeaders);
    if (req.method === "HEAD") res.end();
    else res.end(payload);
  } catch (err) {
    console.error("request failed:", (req && req.url) || "", err);
    try {
      send(req, res, 500, "Internal Server Error");
    } catch {
      /* 响应已发送，忽略 */
    }
  }
});

server.on("clientError", (err, socket) => {
  if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
});

function listen(port, tries = 0) {
  server.once("error", (err) => {
    if (err.code === "EADDRINUSE" && tries < MAX_PORT_TRIES) {
      console.warn(`端口 ${port} 已被占用，尝试 ${port + 1}`);
      listen(port + 1, tries + 1);
      return;
    }
    console.error(err);
    process.exit(1);
  });
  server.listen(port, HOST, () => {
    const localHost = HOST === "0.0.0.0" || HOST === "::" ? "127.0.0.1" : HOST;
    console.log(`Carbon query: http://${localHost}:${port}/`);
    if (HOST === "0.0.0.0" || HOST === "::") {
      const lan = Object.values(os.networkInterfaces())
        .flat()
        .filter((n) => n && n.family === "IPv4" && !n.internal)
        .map((n) => n.address);
      if (lan.length) {
        console.log("局域网访问（同一 Wi-Fi 下的设备）：");
        lan.forEach((ip) => console.log(`  http://${ip}:${port}/`));
        console.log("如果其它设备打不开，检查 Windows 防火墙是否放行 node.exe 或本端口。");
      } else {
        console.log("没有检测到局域网 IPv4 地址，检查网络连接。");
      }
    }
    console.log("按 Ctrl+C 停止。修改 index.html 后刷新页面即可。");
  });
}

listen(BASE_PORT);
