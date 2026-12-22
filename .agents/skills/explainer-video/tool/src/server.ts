// レビュー画面のサーバー。素材・review・remotion・src を見張り、変わったら画面に知らせる。
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import * as esbuild from "esbuild";
import { loadState, loadVideo, paths } from "./project";
import { KIT, ROOT, writeRegistry } from "./scenes";
import { addComment, addReply, readComments, setStatus, submitDrafts } from "./comments";

const REVIEW = path.join(ROOT, "review");
const REMOTION = path.join(ROOT, "remotion");
const SRC = path.join(ROOT, "src");

// 素材監視から除外する判定: 一時/ロックファイルと生成物ディレクトリ (out/・stills/) のみ外す
export function shouldIgnoreWatchPath(name: string): boolean {
  const normalized = name.replace(/\\/g, "/").replace(/^\.\//, "");
  if (normalized.endsWith(".lock") || normalized.endsWith(".tmp")) return true;
  const top = normalized.split("/")[0];
  return top === "out" || top === "stills";
}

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
    // 画面・Remotion・一枚絵の TSX が壊れていても画面は開き、直ったら自動で復帰する
    const msg = (e.errors ?? []).map((x: esbuild.Message) => `${x.location?.file ?? ""}:${x.location?.line ?? ""} ${x.text}`).join("\n") || String(e.message ?? e);
    console.error(`画面のビルドに失敗した:\n${msg}`);
    return buildErrorScript("ビルドに失敗した (直すと自動で読み込み直す)\n\n" + msg);
  }
}

function buildErrorScript(message: string): string {
  return `
document.getElementById("root").innerHTML = '<pre style="color:#e0a08a;padding:24px;white-space:pre-wrap;font-family:monospace">' + ${JSON.stringify(message)}.replace(/</g, "&lt;") + "</pre>";
if (!window.__explainerWatch) {
  window.__explainerWatch = true;
  const es = new EventSource("/events");
  let ver;
  es.addEventListener("hello", (ev) => {
    const v = JSON.parse(ev.data).version;
    if (ver && ver !== v) location.reload();
    ver = v;
  });
  es.addEventListener("change", (ev) => {
    if (JSON.parse(ev.data).what === "app") location.reload();
  });
}
`;
}

const MIME: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".srt": "text/plain; charset=utf-8",
  ".json": "application/json",
};

function sendFile(req: http.IncomingMessage, res: http.ServerResponse, file: string) {
  const stat = fs.statSync(file);
  const type = MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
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

// HTTP サーバー本体 (子プロセス側、または直接起動)
async function serveWorker(dir: string, opts: { port: number; host: string }) {
  const p = paths(dir);
  const serverVersion = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let app = await buildApp(dir);
  let registry = fs.readFileSync(writeRegistry(dir, loadVideo(dir).video), "utf8");
  const html = fs.readFileSync(path.join(REVIEW, "index.html"), "utf8");
  const css = () => fs.readFileSync(path.join(REVIEW, "style.css"), "utf8");
  const clients = new Set<http.ServerResponse>();

  let timer: NodeJS.Timeout | undefined;
  let pendingWhat: string | undefined;
  const notify = (what: string) => {
    // app (画面全体の再読み込み) が積まれていれば、後続の素材変更通知で消さない
    if (pendingWhat !== "app") pendingWhat = what;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const send = pendingWhat ?? what;
      pendingWhat = undefined;
      for (const c of clients) c.write(`event: change\ndata: ${JSON.stringify({ what: send })}\n\n`);
    }, 150);
  };

  let rebuildRunning = false;
  let rebuildQueued = false;
  const rebuild = async () => {
    if (rebuildRunning) {
      rebuildQueued = true;
      return;
    }
    rebuildRunning = true;
    try {
      app = await buildApp(dir);
      registry = fs.readFileSync(writeRegistry(dir, loadVideo(dir).video), "utf8");
      notify("app");
    } finally {
      rebuildRunning = false;
      if (rebuildQueued) {
        rebuildQueued = false;
        void rebuild();
      }
    }
  };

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
        res.write("retry: 500\n");
        res.write(`event: hello\ndata: ${JSON.stringify({ version: serverVersion })}\n\n`);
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

  let rebuildTimer: NodeJS.Timeout | undefined;
  const scheduleRebuild = () => {
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(() => void rebuild(), 150);
  };

  fs.mkdirSync(p.dir, { recursive: true });
  const watchers: fs.FSWatcher[] = [];
  watchers.push(
    fs.watch(p.dir, { recursive: true }, (_ev, name) => {
      if (!name) return;
      const n = name.toString();
      if (shouldIgnoreWatchPath(n)) return;
      // 一枚絵の TSX が変わった・一枚絵の一覧が変わったら、画面を組み直して読み込み直させる
      const listChanged = n === "video.yaml" && fs.readFileSync(writeRegistry(dir, loadVideo(dir).video), "utf8") !== registry;
      if (n.endsWith(".tsx") || listChanged) {
        scheduleRebuild();
        return;
      }
      notify(n);
    }),
  );
  // 画面と Remotion のコードが変わったら組み直して再読み込みする
  watchers.push(fs.watch(REVIEW, { recursive: true }, scheduleRebuild));
  watchers.push(fs.watch(REMOTION, { recursive: true }, scheduleRebuild));

  const ping = setInterval(() => {
    for (const c of clients) c.write(": ping\n\n");
  }, 20000).unref();

  const exactPort = process.env.EXPLAINER_SERVE_EXACT_PORT === "1";
  const port = await listen(server, opts.host, opts.port, exactPort ? 0 : 20);
  const url = `http://${opts.host === "0.0.0.0" ? "localhost" : opts.host}:${port}/`;

  const shutdown = () => {
    clearInterval(ping);
    clearTimeout(timer);
    clearTimeout(rebuildTimer);
    for (const w of watchers) w.close();
    for (const c of clients) c.end();
    clients.clear();
    server.closeAllConnections?.();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  process.on("disconnect", shutdown);

  if (process.send) {
    process.send({ type: "listening", port });
  }
  return url;
}

// 親プロセス: tool/src/ を見張り、変わったら同じポートで子サーバーを再起動する。
// tool/src/ が壊れている間は、誤りを出す仮サーバーを立てて直ったら自動で復帰する。
export async function serve(dir: string, opts: { port: number; host: string; open: boolean }) {
  if (process.env.EXPLAINER_SERVE_WORKER === "1") {
    return serveWorker(dir, opts);
  }

  const p = paths(dir);
  const tsxBin = path.join(ROOT, "node_modules", ".bin", "tsx");
  const cliPath = path.join(ROOT, "src", "cli.ts");
  let activePort = opts.port;
  let opened = false;
  let shuttingDown = false;
  let child: ChildProcess | undefined;
  const stopping = new WeakSet<ChildProcess>();
  let fallbackServer: http.Server | undefined;
  const fallbackClients = new Set<http.ServerResponse>();

  const closeFallback = () =>
    new Promise<void>((resolve) => {
      if (!fallbackServer) return resolve();
      const s = fallbackServer;
      fallbackServer = undefined;
      for (const c of fallbackClients) c.end();
      fallbackClients.clear();
      s.closeAllConnections?.();
      s.close(() => resolve());
    });

  const startFallback = async (errText: string): Promise<boolean> => {
    await closeFallback();
    if (shuttingDown) return false;
    const version = `err-${Date.now()}`;
    const page = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>エラー — 解説動画レビュー</title></head><body style="margin:0;background:#191816;color:#e0a08a;font-family:monospace;padding:24px"><pre id="err" style="white-space:pre-wrap;margin:0"></pre><script>document.getElementById("err").textContent = ${JSON.stringify("サーバーの起動に失敗した (ソースを直すと自動で復帰する)\n\n" + errText)};const es = new EventSource("/events");let ver;es.addEventListener("hello", (ev) => { const v = JSON.parse(ev.data).version; if (ver && ver !== v) location.reload(); ver = v; });</script></body></html>`;
    const srv = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write("retry: 500\n");
        res.write(`event: hello\ndata: ${JSON.stringify({ version })}\n\n`);
        fallbackClients.add(res);
        req.on("close", () => fallbackClients.delete(res));
        return;
      }
      res.writeHead(500, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(page);
    });
    fallbackServer = srv;
    try {
      await listen(srv, opts.host, activePort, 0);
      return true;
    } catch (e: any) {
      fallbackServer = undefined;
      console.error(`仮サーバーも起動できない: ${e.message ?? e}`);
      return false;
    }
  };

  const stopChild = () =>
    new Promise<void>((resolve) => {
      const c = child;
      if (!c || c.exitCode !== null) {
        child = undefined;
        return resolve();
      }
      stopping.add(c);
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        if (child === c) child = undefined;
        resolve();
      };
      c.once("exit", done);
      c.kill("SIGTERM");
      setTimeout(() => {
        if (!settled && c.exitCode === null) c.kill("SIGKILL");
      }, 2000).unref();
    });

  let restartOp: Promise<void> = Promise.resolve();
  let restartQueued = false;
  let resolveFirst: ((url: string) => void) | undefined;
  let rejectFirst: ((err: Error) => void) | undefined;

  const announceReady = (port: number) => {
    activePort = port;
    const url = `http://${opts.host === "0.0.0.0" ? "localhost" : opts.host}:${activePort}/`;
    if (!opened) {
      opened = true;
      console.log(`レビュー画面: ${url}`);
      console.log(`素材: ${p.dir}`);
      if (opts.open) openInOrca(url);
    }
    resolveFirst?.(url);
    resolveFirst = undefined;
    rejectFirst = undefined;
  };

  const spawnChild = async (exactPort: boolean) => {
    await closeFallback();
    if (shuttingDown) return;
    const args = [cliPath, "serve", path.resolve(dir), "--port", String(activePort), "--host", opts.host, "--no-open"];
    const c = spawn(tsxBin, args, {
      stdio: ["ignore", "inherit", "pipe", "ipc"],
      env: {
        ...process.env,
        EXPLAINER_SERVE_WORKER: "1",
        ...(exactPort ? { EXPLAINER_SERVE_EXACT_PORT: "1" } : {}),
      },
    });
    child = c;
    let stderrBuf = "";
    c.stderr?.on("data", (chunk: Buffer) => {
      process.stderr.write(chunk);
      stderrBuf = (stderrBuf + chunk.toString("utf8")).slice(-16000);
    });
    let listening = false;
    c.on("message", (msg: any) => {
      if (msg?.type === "listening" && typeof msg.port === "number") {
        listening = true;
        announceReady(msg.port);
      }
    });
    c.on("exit", async (code, signal) => {
      if (child === c) child = undefined;
      if (shuttingDown || stopping.has(c)) return;
      const reason = stderrBuf || `exit code ${code ?? signal}`;
      if (listening) console.error(`子サーバーが異常終了した (${code ?? signal})`);
      const ok = await startFallback(reason);
      if (ok) {
        if (!opened) announceReady(activePort);
        return;
      }
      if (rejectFirst) {
        const rej = rejectFirst;
        resolveFirst = undefined;
        rejectFirst = undefined;
        shuttingDown = true;
        clearTimeout(srcTimer);
        srcWatcher.close();
        rej(new Error(reason));
        return;
      }
      shuttingDown = true;
      clearTimeout(srcTimer);
      srcWatcher.close();
      process.exit(1);
    });
  };

  const triggerRestart = () => {
    if (shuttingDown) return;
    if (restartQueued) return;
    restartQueued = true;
    restartOp = restartOp.then(async () => {
      restartQueued = false;
      if (shuttingDown) return;
      await stopChild();
      await spawnChild(true);
    });
  };

  let srcTimer: NodeJS.Timeout | undefined;
  const srcWatcher = fs.watch(SRC, { recursive: true }, (_ev, name) => {
    if (!name) return;
    const n = name.toString();
    if (n.endsWith(".tmp") || n.endsWith(".lock")) return;
    clearTimeout(srcTimer);
    srcTimer = setTimeout(triggerRestart, 150);
  });

  const cleanup = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearTimeout(srcTimer);
    srcWatcher.close();
    await closeFallback();
    await stopChild();
    process.exit(0);
  };
  process.on("SIGINT", () => void cleanup());
  process.on("SIGTERM", () => void cleanup());
  process.on("exit", () => {
    if (child && child.exitCode === null) child.kill("SIGKILL");
  });

  return new Promise<string>((resolve, reject) => {
    resolveFirst = resolve;
    rejectFirst = reject;
    void spawnChild(false);
  });
}

function listen(server: http.Server, host: string, port: number, maxTries = 20): Promise<number> {
  return new Promise((resolve, reject) => {
    const tryPort = (n: number, left: number) => {
      server.once("error", (e: any) => {
        if (e.code === "EADDRINUSE" && left > 0) tryPort(n + 1, left - 1);
        else reject(e);
      });
      server.listen(n, host, () => resolve(n));
    };
    tryPort(port, maxTries);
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
