// AivisSpeech Engine の用意・起動と、ナレーションの音声合成
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { loadVideo, loadManifest, paths, writeAtomic } from "./project";
import { audioMatches, sceneBeats, voiceOf, type AudioManifest } from "./timeline";

export const ENGINE_VERSION = process.env.EXPLAINER_ENGINE_VERSION ?? "1.3.0";
export const ENGINE_URL = process.env.EXPLAINER_ENGINE_URL ?? "http://127.0.0.1:10101";
const CACHE = path.join(process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), ".cache"), "explainer-video");
const ENGINE_DIR = path.join(CACHE, "engine", ENGINE_VERSION, "Linux-x64");
const LOG = path.join(CACHE, "engine.log");
const PID = path.join(CACHE, "engine.pid");

async function get(p: string, timeoutMs = 2000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(ENGINE_URL + p, { signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

export async function engineVersion(): Promise<string | undefined> {
  try {
    const r = await get("/version");
    return r.ok ? ((await r.json()) as string) : undefined;
  } catch {
    return undefined;
  }
}

function sh(cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} が失敗した (status ${r.status})`);
}

async function install() {
  if (fs.existsSync(path.join(ENGINE_DIR, "run"))) return;
  if (process.platform !== "linux" || process.arch !== "x64") {
    throw new Error(`自動の用意は Linux x64 だけ。AivisSpeech Engine を自分で起動し EXPLAINER_ENGINE_URL を指す (今は ${process.platform}/${process.arch})`);
  }
  const name = `AivisSpeech-Engine-Linux-x64-${ENGINE_VERSION}.7z.001`;
  const dl = path.join(CACHE, "dl", name);
  if (!fs.existsSync(dl)) {
    const url = `https://github.com/aivis-project/AivisSpeech-Engine/releases/download/${ENGINE_VERSION}/${name}`;
    console.error(`AivisSpeech Engine ${ENGINE_VERSION} を取得する (約 350MB): ${url}`);
    fs.mkdirSync(path.dirname(dl), { recursive: true });
    sh("curl", ["-fL", "--retry", "3", "-o", dl + ".part", url]);
    fs.renameSync(dl + ".part", dl);
  }
  const out = path.join(CACHE, "engine", ENGINE_VERSION);
  fs.mkdirSync(out, { recursive: true });
  const has7z = spawnSync("sh", ["-c", "command -v 7z"]).status === 0;
  if (has7z) sh("7z", ["x", "-y", `-o${out}`, dl]);
  else sh("nix", ["shell", "nixpkgs#p7zip", "-c", "7z", "x", "-y", `-o${out}`, dl]);
  if (!fs.existsSync(path.join(ENGINE_DIR, "run"))) throw new Error(`展開したが run が無い: ${ENGINE_DIR}`);
}

// エンジンが応答するまで待つ。無ければ用意して起動する
export async function ensureEngine(): Promise<string> {
  const v = await engineVersion();
  if (v) return v;
  if (process.env.EXPLAINER_ENGINE_URL) throw new Error(`EXPLAINER_ENGINE_URL (${ENGINE_URL}) のエンジンが応答しない`);
  await install();
  const url = new URL(ENGINE_URL);
  console.error(`AivisSpeech Engine を起動する (ログ: ${LOG})`);
  const log = fs.openSync(LOG, "a");
  const child = spawn(path.join(ENGINE_DIR, "run"), ["--host", url.hostname, "--port", url.port || "10101"], {
    cwd: ENGINE_DIR,
    detached: true,
    stdio: ["ignore", log, log],
  });
  child.unref();
  fs.writeFileSync(PID, String(child.pid));
  const deadline = Date.now() + 300_000; // 初回はモデルの取得に時間がかかる
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    const ver = await engineVersion();
    if (ver) return ver;
    if (child.exitCode !== null) break;
  }
  throw new Error(`AivisSpeech Engine が起動しない。ログを見る: ${LOG}`);
}

export function stopEngine(): boolean {
  try {
    const pid = Number(fs.readFileSync(PID, "utf8"));
    process.kill(pid);
    fs.rmSync(PID, { force: true });
    return true;
  } catch {
    return false;
  }
}

export type Speaker = { name: string; styles: { name: string; id: number }[] };

export async function speakers(): Promise<Speaker[]> {
  await ensureEngine();
  const r = await get("/speakers", 10000);
  if (!r.ok) throw new Error(`/speakers が失敗した: ${r.status}`);
  return (await r.json()) as Speaker[];
}

async function defaultSpeaker(): Promise<number> {
  const list = await speakers();
  const first = list[0]?.styles[0];
  if (!first) throw new Error("AivisSpeech Engine に話者 (音声モデル) が無い");
  return first.id;
}

// {表記|よみ} をよみにし、強調の記号を外す
export function speechText(text: string) {
  return text
    .replace(/\{[^|{}]+\|([^{}]+)\}/g, "$1")
    .replace(/\*\*|`/g, "");
}

function wavDuration(buf: Buffer): number {
  if (buf.toString("ascii", 0, 4) !== "RIFF") throw new Error("WAV ではない応答が返った");
  let off = 12;
  let byteRate = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") byteRate = buf.readUInt32LE(off + 16);
    if (id === "data") {
      if (!byteRate) throw new Error("WAV の fmt が data より後にある");
      return Math.min(size, buf.length - off - 8) / byteRate;
    }
    off += 8 + size + (size % 2);
  }
  throw new Error("WAV に data が無い");
}

async function synth(text: string, speaker: number, speed: number): Promise<Buffer> {
  const q = await fetch(`${ENGINE_URL}/audio_query?speaker=${speaker}&text=${encodeURIComponent(text)}`, { method: "POST" });
  if (!q.ok) throw new Error(`audio_query が失敗した (${q.status}): ${await q.text()}`);
  const query = (await q.json()) as Record<string, unknown>;
  query.speedScale = speed;
  const s = await fetch(`${ENGINE_URL}/synthesis?speaker=${speaker}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(query),
  });
  if (!s.ok) throw new Error(`synthesis が失敗した (${s.status}): ${await s.text()}`);
  return Buffer.from(await s.arrayBuffer());
}

// 原稿が変わったビートだけ作り直す。使わなくなった音声は消す
export async function synthesizeProject(dir: string, opts: { force?: boolean } = {}) {
  const { video, errors } = loadVideo(dir);
  if (!video || errors.length) throw new Error(`video.yaml に誤りがある:\n${errors.join("\n")}`);
  await ensureEngine();
  const p = paths(dir);
  const manifest: AudioManifest = loadManifest(dir);
  const voice = voiceOf(video);
  const speaker = voice.speaker >= 0 ? voice.speaker : await defaultSpeaker();
  const keep = new Set<string>();
  let made = 0;
  for (const scene of video.scenes) {
    const beats = sceneBeats(scene);
    for (let i = 0; i < beats.length; i++) {
      const say = beats[i].say;
      if (!say) continue;
      const key = `${scene.id}.${i}`;
      keep.add(key);
      if (!opts.force && audioMatches(manifest[key], say, voice) && fs.existsSync(path.join(p.dir, manifest[key].file))) continue;
      const wav = await synth(speechText(say), speaker, voice.speed);
      const file = `audio/${key}.wav`;
      fs.mkdirSync(p.audio, { recursive: true });
      fs.writeFileSync(path.join(p.dir, file), wav);
      manifest[key] = { file, duration: wavDuration(wav), text: say, speaker, speed: voice.speed };
      made++;
      console.error(`  ${key} ${manifest[key].duration.toFixed(1)}秒`);
      writeAtomic(p.manifest, JSON.stringify(manifest, null, 2) + "\n");
    }
  }
  let removed = 0;
  for (const key of Object.keys(manifest)) {
    if (keep.has(key)) continue;
    fs.rmSync(path.join(p.dir, manifest[key].file), { force: true });
    delete manifest[key];
    removed++;
  }
  writeAtomic(p.manifest, JSON.stringify(manifest, null, 2) + "\n");
  return { made, removed, total: keep.size, speaker };
}
