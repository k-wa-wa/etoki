// Remotion で静止画と mp4 を書き出す
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { loadManifest, loadVideo, paths } from "./project";
import { buildTimeline, captionCues, voiceOf, FPS, type Timeline } from "./timeline";
import { lint } from "./lint";
import { KIT, lintSceneSources, typecheckScenes, workDir, writeRegistry } from "./scenes";
import { collectImageInfo } from "./images";
import type { ThemeName, Video } from "./schema";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENTRY = path.join(ROOT, "remotion", "index.ts");

function browserExecutable() {
  return process.env.EXPLAINER_CHROME || null;
}

// 書き出し用の公開ディレクトリを作り、audio/ と images/ だけを写す (out/ や stills/ は含めない)
function preparePublicDir(dir: string): string {
  const pub = path.join(workDir(dir), "public");
  fs.rmSync(pub, { recursive: true, force: true });
  fs.mkdirSync(pub, { recursive: true });
  for (const sub of ["audio", "images"]) {
    const src = path.join(dir, sub);
    if (fs.existsSync(src)) {
      fs.cpSync(src, path.join(pub, sub), { recursive: true });
    }
  }
  return pub;
}

async function prepare(dir: string) {
  // Remotion は Chrome を「今いる場所に近い node_modules/.remotion」に落とす。素材の場所を汚さないよう、道具の場所に移る
  dir = path.resolve(dir);
  process.chdir(ROOT);
  const { video, errors, lineAt } = loadVideo(dir);
  if (!video) throw new Error(errors.length ? errors.join("\n") : `video.yaml が無い: ${dir}`);
  if (errors.length) throw new Error(`video.yaml に誤りがある:\n${errors.join("\n")}`);
  const timeline = buildTimeline(video, loadManifest(dir), voiceOf(video));
  const imgs = collectImageInfo(dir, video, lineAt);
  const p = paths(dir);
  fs.mkdirSync(p.audio, { recursive: true });
  const publicDir = preparePublicDir(dir);
  // 素材の一枚絵 (scenes/*.tsx) を "explainer-scenes" として差し込み、"explainer" を部品集に向ける
  const registry = writeRegistry(dir, video);
  const serveUrl = await bundle({
    entryPoint: ENTRY,
    publicDir,
    onProgress: () => {},
    webpackOverride: (config) => ({
      ...config,
      resolve: {
        ...config.resolve,
        alias: { ...(config.resolve?.alias as Record<string, string>), "explainer-scenes": registry, explainer: KIT },
        modules: [...(config.resolve?.modules ?? ["node_modules"]), path.join(ROOT, "node_modules")],
      },
    }),
  });
  return { video, timeline, imageInfo: imgs.info, imageFindings: imgs.findings, lineAt, serveUrl, p };
}

async function composition(serveUrl: string, inputProps: Record<string, unknown>) {
  return selectComposition({ serveUrl, id: "explainer", inputProps, browserExecutable: browserExecutable() });
}

// 各ビートの終わり近くの絵を PNG にする。エージェントが自分で見直すのに使う
export async function stills(dir: string, opts: { themes?: ThemeName[]; scene?: string; scale?: number; at?: "end" | "mid" }) {
  dir = path.resolve(dir); // prepare が作業場所を移すので、先に絶対パスにする
  const { video, timeline, imageInfo, imageFindings, serveUrl, p } = await prepare(dir);
  const imgErrors = imageFindings.filter((f) => f.level === "error");
  if (imgErrors.length) throw new Error(`画像に誤りがある:\n${imgErrors.map((f) => `  [${f.scene ?? "-"}] ${f.message}`).join("\n")}`);
  const themes = opts.themes ?? [video.theme];
  const files: string[] = [];
  for (const theme of themes) {
    const inputProps = { video, timeline, imageInfo, assets: { mode: "static" }, theme };
    const comp = await composition(serveUrl, inputProps);
    for (const b of timeline.beats) {
      if (opts.scene && b.scene !== opts.scene) continue;
      // end: ビートの終わり (動きが落ち着いた絵)。mid: 途中 (動きと字幕を見る)
      const frame = opts.at === "mid" ? b.from + Math.floor(b.frames / 2) : b.from + Math.max(0, b.frames - 8);
      const out = path.join(p.stills, themes.length > 1 ? theme : "", `${b.key}${opts.at === "mid" ? ".mid" : ""}.png`);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      await renderStill({ composition: comp, serveUrl, frame, output: out, inputProps, scale: opts.scale ?? 0.5, browserExecutable: browserExecutable() });
      files.push(out);
    }
  }
  return files;
}

export function srt(timeline: Timeline): string {
  const ts = (f: number) => {
    const ms = Math.round((f / FPS) * 1000);
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const r = ms % 1000;
    const p = (n: number, w = 2) => String(n).padStart(w, "0");
    return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
  };
  return captionCues(timeline)
    .map((c, i) => `${i + 1}\n${ts(c.from)} --> ${ts(c.to)}\n${c.text.replace(/\{([^|{}]+)\|[^{}]+\}/g, "$1").replace(/\*\*|`/g, "")}\n`)
    .join("\n");
}

export async function render(dir: string, opts: { allowMissingAudio?: boolean; theme?: ThemeName } = {}) {
  dir = path.resolve(dir); // prepare が作業場所を移すので、先に絶対パスにする
  const { video, timeline, imageInfo, imageFindings, lineAt, serveUrl, p } = await prepare(dir);
  const blocking = [
    ...imageFindings,
    ...lint(video, lineAt),
    ...lintSceneSources(dir, video, lineAt),
    ...typecheckScenes(dir, video),
  ].filter((f) => f.level === "error");
  if (blocking.length) throw new Error(`check の error を直してから書き出す:\n${blocking.map((f) => `  [${f.scene ?? "-"}] ${f.message}`).join("\n")}`);
  if (timeline.missingAudio.length && !opts.allowMissingAudio) {
    throw new Error(`音声が無い・古いビートがある (${timeline.missingAudio.join(", ")})。先に tts を実行する`);
  }
  const inputProps = { video, timeline, imageInfo, assets: { mode: "static" }, theme: opts.theme };
  const comp = await composition(serveUrl, inputProps);
  fs.mkdirSync(p.out, { recursive: true });
  const name = path.basename(p.dir);
  const output = path.join(p.out, `${name}.mp4`);
  let last = -1;
  await renderMedia({
    composition: comp,
    serveUrl,
    codec: "h264",
    outputLocation: output,
    inputProps,
    browserExecutable: browserExecutable(),
    onProgress: ({ progress }) => {
      const pct = Math.floor(progress * 100);
      if (pct >= last + 10) {
        last = pct;
        console.error(`  書き出し ${pct}%`);
      }
    },
  });
  const srtPath = path.join(p.out, `${name}.srt`);
  fs.writeFileSync(srtPath, srt(timeline));
  return { output, srt: srtPath, seconds: timeline.frames / FPS };
}

export type { Video };
