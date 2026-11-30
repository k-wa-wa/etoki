// レビュー画面のサーバー。素材ディレクトリを見張り、変わったら画面に知らせる。
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import * as esbuild from "esbuild";
import { loadState, loadVideo, paths } from "./project";
import { KIT, ROOT, writeRegistry } from "./scenes";
import { addComment, addReply, readComments, setStatus, submitDrafts } from "./comments";

const REVIEW = path.join(ROOT, "review");

// 画面のコードを組む。素材の一枚絵 (scenes/*.tsx) を "explainer-scenes" として差し込む
async function buildApp(dir: string) {
  const registry = writeRegistry(dir, loadVideo(dir).video);
  const alias: esbuild.Plugin = {
    name: "explainer-alias",
    setup(b) {
      b.onResolve({ filter: /^explainer$/ }, () => ({ path: KIT }));
      b.onResolve({ filter: /^explainer-scenes$/ }, () => ({ path: registry }));
    },
  };
  try {
    const r = await esbuild.build({
      entryPoints: [path.join(REVIEW, "app.tsx")],
      bundle: true,
      write: false,
      format: "esm",
      jsx: "automatic",
      minify: false,
      sourcemap: "inline",
      define: { "process.env.NODE_ENV": '"development"' },
      logLevel: "silent",
      plugins: [alias],
      nodePaths: [path.join(ROOT, "node_modules")],
    });
    return r.outputFiles[0].text;
  } catch (e: any) {
    // 一枚絵の TSX が壊れていても画面は開き、誤りを出す
    const msg = (e.errors ?? []).map((x: esbuild.Message) => `${x.location?.file ?? ""}:${x.location?.line ?? ""} ${x.text}`).join("\n") || String(e.message ?? e);
    console.error(`画面のビルドに失敗した:\n${msg}`);
    return `document.getElementById("root").innerHTML = '<pre style="color:#e0a08a;padding:24px;white-space:pre-wrap">' + ${JSON.stringify("ビルドに失敗した (直すと自動で読み込み直す)\n\n" + msg)}.replace(/</g, "&lt;") + "</pre>";`;
  }
}

const MIME: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".srt": "text/plain; charset=utf-8",
  ".json": "application/json",
};

function sendFile(req: http.IncomingMessage, res: http.ServerResponse, file: string) {
  const stat = fs.statSync(file);
  const type = MIME[path.extname(file)] ?? "application/octet-stream";
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Number(range[2]) : stat.size - 1;
    res.writeHead(206, {
      "content-type": type,
      "content-range": `bytes ${start}-${end}/${stat.size}`,
      "accept-ranges": "bytes",
      "content-length": end - start + 1,
      "cache-control": "no-cache",
    });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { "content-type": type, "content-length": stat.size, "accept-ranges": "bytes", "cache-control": "no-cache" });
  fs.createReadStream(file).pipe(res);
}

function json(res: http.ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

export async function serve(dir: string, opts: { port: number; host: string; open: boolean }) {
  const p = paths(dir);
  let app = await buildApp(dir);
  let registry = fs.readFileSync(writeRegistry(dir, loadVideo(dir).video), "utf8");
  const rebuild = async () => {
    app = await buildApp(dir);
    registry = fs.readFileSync(writeRegistry(dir, loadVideo(dir).video), "utf8");
    notify("app");
  };
  const html = fs.readFileSync(path.join(REVIEW, "index.html"), "utf8");
  const css = () => fs.readFileSync(path.join(REVIEW, "style.css"), "utf8");
  const clients = new Set<http.ServerResponse>();

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://x");
      const route = `${req.method} ${url.pathname}`;
      if (route === "GET /") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        return res.end(html);
      }
      if (route === "GET /app.js") {
        res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
        return res.end(app);
      }
      if (route === "GET /style.css") {
        res.writeHead(200, { "content-type": "text/css; charset=utf-8", "cache-control": "no-store" });
        return res.end(css());
      }
      if (route === "GET /favicon.ico") {
        res.writeHead(204);
        return res.end();
      }
      if (route === "GET /api/state") return json(res, 200, loadState(dir));
      if (route === "GET /api/comments") return json(res, 200, readComments(dir));
      if (route === "POST /api/comments") {
        const b = await readBody(req);
        return json(res, 200, addComment(dir, b.target ?? { kind: "general" }, String(b.text ?? ""), b.author ?? "human"));
      }
      if (route === "POST /api/submit") return json(res, 200, submitDrafts(dir));
      const m = url.pathname.match(/^\/api\/comments\/([a-z0-9]+)\/(replies|status)$/);
      if (req.method === "POST" && m) {
        const b = await readBody(req);
        if (m[2] === "replies") return json(res, 200, addReply(dir, m[1], String(b.text ?? ""), b.author ?? "human", Boolean(b.resolve)));
        return json(res, 200, setStatus(dir, m[1], b.status === "resolved" ? "resolved" : "open"));
      }
      if (route === "GET /events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write("retry: 2000\n\n");
        clients.add(res);
        req.on("close", () => clients.delete(res));
        return;
      }
      if (req.method === "GET" && url.pathname.startsWith("/files/")) {
        const rel = decodeURIComponent(url.pathname.slice("/files/".length));
        const file = path.resolve(p.dir, rel);
        if (!file.startsWith(p.dir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return json(res, 404, { error: "not found" });
        return sendFile(req, res, file);
      }
      json(res, 404, { error: "not found" });
    } catch (e: any) {
      json(res, 400, { error: e.message ?? String(e) });
    }
  });

  // 素材が変わったら画面に知らせる
  let timer: NodeJS.Timeout | undefined;
  let rebuildTimer: NodeJS.Timeout | undefined;
  const notify = (what: string) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      for (const c of clients) c.write(`event: change\ndata: ${JSON.stringify({ what })}\n\n`);
    }, 150);
  };
  fs.mkdirSync(p.dir, { recursive: true });
  fs.watch(p.dir, { recursive: true }, (_ev, name) => {
    if (!name || name.endsWith(".lock") || name.endsWith(".tmp") || name.startsWith("out") || name.startsWith("stills")) return;
    const n = name.toString();
    // 一枚絵の TSX が変わった・一枚絵の一覧が変わったら、画面を組み直して読み込み直させる
    const listChanged = n === "video.yaml" && fs.readFileSync(writeRegistry(dir, loadVideo(dir).video), "utf8") !== registry;
    if (n.endsWith(".tsx") || listChanged) {
      clearTimeout(rebuildTimer);
      rebuildTimer = setTimeout(() => void rebuild(), 200);
      return;
    }
    notify(n);
  });
  // 画面のコードが変わったら作り直す (道具を直しながら使うとき用)
  fs.watch(REVIEW, () => void rebuild());
  setInterval(() => {
    for (const c of clients) c.write(": ping\n\n");
  }, 20000).unref();

  const port = await listen(server, opts.host, opts.port);
  const url = `http://${opts.host === "0.0.0.0" ? "localhost" : opts.host}:${port}/`;
  console.log(`レビュー画面: ${url}`);
  console.log(`素材: ${p.dir}`);
  if (opts.open) openInOrca(url);
  return url;
}

function listen(server: http.Server, host: string, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const tryPort = (n: number, left: number) => {
      server.once("error", (e: any) => {
        if (e.code === "EADDRINUSE" && left > 0) tryPort(n + 1, left - 1);
        else reject(e);
      });
      server.listen(n, host, () => resolve(n));
    };
    tryPort(port, 20);
  });
}

// Orca の中で動いていれば、Orca のブラウザにタブを開く
function openInOrca(url: string) {
  if (!process.env.ORCA_CLI_COMMAND && !process.env.ORCA_ENVIRONMENT) return;
  const child = spawn("orca", ["tab", "create", "--url", url], { stdio: "ignore" });
  child.on("error", () => console.error("orca コマンドが見つからない。URL を手で開く"));
  child.on("exit", (code) => {
    if (code !== 0) console.error(`orca tab create が失敗した (exit ${code})。URL を手で開く`);
  });
}
