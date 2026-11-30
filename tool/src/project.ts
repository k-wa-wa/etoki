// 1 本の動画の素材ディレクトリ (<slug>/) を読む
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { semanticErrors, videoSchema, type Video } from "./schema";
import { buildTimeline, voiceOf, type AudioManifest, type Timeline } from "./timeline";
import { lint, type Finding } from "./lint";
import { lintSceneSources } from "./scenes";

export type Paths = {
  dir: string;
  video: string;
  outline: string;
  comments: string;
  audio: string;
  manifest: string;
  out: string;
  stills: string;
};

export function paths(dir: string): Paths {
  const d = path.resolve(dir);
  return {
    dir: d,
    video: path.join(d, "video.yaml"),
    outline: path.join(d, "outline.md"),
    comments: path.join(d, "comments.json"),
    audio: path.join(d, "audio"),
    manifest: path.join(d, "audio", "manifest.json"),
    out: path.join(d, "out"),
    stills: path.join(d, "stills"),
  };
}

export function isProject(dir: string) {
  const p = paths(dir);
  return fs.existsSync(p.video) || fs.existsSync(p.outline);
}

export type LoadedVideo = { video?: Video; errors: string[] };

export function loadVideo(dir: string): LoadedVideo {
  const p = paths(dir);
  if (!fs.existsSync(p.video)) return { errors: [] };
  const raw = fs.readFileSync(p.video, "utf8");
  const doc = YAML.parseDocument(raw, { prettyErrors: true });
  if (doc.errors.length > 0) return { errors: doc.errors.map((e) => `video.yaml: ${e.message}`) };
  const parsed = videoSchema.safeParse(doc.toJS());
  if (!parsed.success) {
    return {
      errors: parsed.error.issues.map((i) => `video.yaml ${describePath(doc.toJS(), i.path)}: ${i.message}`),
    };
  }
  const sem = semanticErrors(parsed.data);
  if (sem.length > 0) return { video: parsed.data, errors: sem };
  return { video: parsed.data, errors: [] };
}

// zod の path を、scene の id を含む読みやすい場所にする
function describePath(data: any, p: PropertyKey[]): string {
  const parts: string[] = [];
  let cur = data;
  for (const key of p) {
    cur = cur?.[key as any];
    if (typeof key === "number" && cur && typeof cur === "object" && "id" in cur) parts.push(`[${key}:${cur.id}]`);
    else parts.push(typeof key === "number" ? `[${key}]` : `.${String(key)}`);
  }
  return parts.join("").replace(/^\./, "") || "(全体)";
}

export function loadManifest(dir: string): AudioManifest {
  const p = paths(dir);
  try {
    return JSON.parse(fs.readFileSync(p.manifest, "utf8"));
  } catch {
    return {};
  }
}

export type State = {
  dir: string;
  name: string;
  video?: Video;
  timeline?: Timeline;
  errors: string[];
  findings: Finding[];
  outline?: string;
};

export function loadState(dir: string): State {
  const p = paths(dir);
  const { video, errors } = loadVideo(dir);
  const outline = fs.existsSync(p.outline) ? fs.readFileSync(p.outline, "utf8") : undefined;
  let timeline: Timeline | undefined;
  let findings: Finding[] = [];
  if (video && errors.length === 0) {
    timeline = buildTimeline(video, loadManifest(dir), voiceOf(video));
    findings = [...lint(video), ...lintSceneSources(dir, video)];
  }
  return { dir: p.dir, name: path.basename(p.dir), video, timeline, errors, findings, outline };
}

export function writeAtomic(file: string, content: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}
