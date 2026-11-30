// comments.json: 人間がレビュー画面で付け、エージェントが CLI で読み・返信・解決する
import fs from "node:fs";
import crypto from "node:crypto";
import { paths, writeAtomic } from "./project";

export type Target =
  | { kind: "general" }
  | { kind: "outline"; block: number; excerpt: string }
  | {
      kind: "video";
      scene: string;
      beat: number;
      frame: number;
      x?: number; // 1920x1080 の座標。w・h があれば範囲の左上、無ければその点
      y?: number;
      w?: number;
      h?: number;
      say?: string; // そのときのナレーション
    };

export type Reply = { author: string; text: string; at: string };
export type Comment = {
  id: string;
  target: Target;
  author: string;
  text: string;
  at: string;
  status: "open" | "resolved";
  replies: Reply[];
  // 人間が書いて、まだ「対応を依頼」していない (コメント本体か、人間の返信)
  draft?: boolean;
  requestedAt?: string; // 最後に依頼した時刻
  answeredAt?: string; // エージェントが最後に返信した時刻
};
// 「対応を依頼」1 回ぶん。エージェントの explainer wait が受け付ける
export type Request = { id: string; at: string; comments: string[]; status: "pending" | "accepted"; acceptedAt?: string };
export type Store = { comments: Comment[]; requests: Request[] };

// エージェントが対応すべきコメント: 依頼された後、まだエージェントが返信していない
export function needsAgent(c: Comment) {
  return c.status === "open" && Boolean(c.requestedAt) && (!c.answeredAt || c.answeredAt < c.requestedAt!);
}

export function readComments(dir: string): Store {
  try {
    const s = JSON.parse(fs.readFileSync(paths(dir).comments, "utf8"));
    return { comments: s.comments ?? [], requests: s.requests ?? [] };
  } catch (e: any) {
    if (e.code === "ENOENT") return { comments: [], requests: [] };
    throw new Error(`comments.json が読めない: ${e.message}`);
  }
}

// 画面と CLI が同時に書いても壊れないよう、ロックを取ってから読み書きする
function withLock<T>(dir: string, fn: () => T): T {
  const lock = paths(dir).comments + ".lock";
  const deadline = Date.now() + 5000;
  for (;;) {
    try {
      fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
      break;
    } catch (e: any) {
      if (e.code !== "EEXIST") throw e;
      // 古いロックは消す
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 10000) fs.rmSync(lock, { force: true });
      } catch {}
      if (Date.now() > deadline) throw new Error(`comments.json のロックが取れない: ${lock}`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

function update<T>(dir: string, fn: (s: Store) => T): T {
  return withLock(dir, () => {
    const s = readComments(dir);
    const r = fn(s);
    writeAtomic(paths(dir).comments, JSON.stringify(s, null, 2) + "\n");
    return r;
  });
}

export function addComment(dir: string, target: Target, text: string, author = "human"): Comment {
  if (!text.trim()) throw new Error("コメントが空である");
  return update(dir, (s) => {
    const c: Comment = {
      id: "c" + crypto.randomBytes(3).toString("hex"),
      target,
      author,
      text: text.trim(),
      at: new Date().toISOString(),
      status: "open",
      replies: [],
      ...(author === "human" ? { draft: true } : {}),
    };
    s.comments.push(c);
    return c;
  });
}

function find(s: Store, id: string) {
  const c = s.comments.find((x) => x.id === id);
  if (!c) throw new Error(`コメント ${id} が無い`);
  return c;
}

export function addReply(dir: string, id: string, text: string, author: string, resolve = false): Comment {
  return update(dir, (s) => {
    const c = find(s, id);
    if (!text.trim()) throw new Error("返信が空である");
    const at = new Date().toISOString();
    c.replies.push({ author, text: text.trim(), at });
    if (author === "human") {
      // 人間の返信は、次の依頼でエージェントに渡す
      c.draft = true;
      c.status = "open";
    } else c.answeredAt = at;
    if (resolve) c.status = "resolved";
    return c;
  });
}

// 下書きをまとめて依頼する
export function submitDrafts(dir: string): Request {
  return update(dir, (s) => {
    const drafts = s.comments.filter((c) => c.draft && c.status === "open");
    if (drafts.length === 0) throw new Error("依頼する下書きが無い");
    const at = new Date().toISOString();
    for (const c of drafts) {
      c.draft = false;
      c.requestedAt = at;
    }
    const r: Request = { id: "r" + crypto.randomBytes(3).toString("hex"), at, comments: drafts.map((c) => c.id), status: "pending" };
    s.requests.push(r);
    return r;
  });
}

// 受け付けていない依頼を受け付ける (explainer wait が使う)
export function acceptRequests(dir: string): Request[] {
  if (!readComments(dir).requests.some((r) => r.status === "pending")) return [];
  return update(dir, (s) => {
    const pending = s.requests.filter((r) => r.status === "pending");
    const at = new Date().toISOString();
    for (const r of pending) {
      r.status = "accepted";
      r.acceptedAt = at;
    }
    return pending;
  });
}

export function setStatus(dir: string, id: string, status: Comment["status"]): Comment {
  return update(dir, (s) => {
    const c = find(s, id);
    c.status = status;
    return c;
  });
}

export function describeTarget(t: Target): string {
  switch (t.kind) {
    case "general":
      return "全体";
    case "outline":
      return `構成案 ブロック${t.block + 1}「${t.excerpt.slice(0, 40)}」`;
    case "video": {
      const s = Math.floor(t.frame / 30);
      const at = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")} フレーム${t.frame}`;
      const r = (v: number) => Math.round(v);
      const pos =
        t.x === undefined ? "" : t.w ? ` 範囲(x=${r(t.x)}, y=${r(t.y!)}, w=${r(t.w)}, h=${r(t.h!)})` : ` 位置(${r(t.x)}, ${r(t.y!)})`;
      const say = t.say ? ` ナレーション「${t.say.slice(0, 40)}」` : "";
      return `シーン ${t.scene} ビート${t.beat + 1} (${at})${pos}${say}`;
    }
  }
}
