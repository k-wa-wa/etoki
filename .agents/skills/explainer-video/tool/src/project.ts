// 1 本の動画の素材ディレクトリ (<slug>/) を読む
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import {
  BULLET_ITEM_KEYS,
  CODE_STEP_KEYS,
  COMPARE_SIDE_KEYS,
  COMPARE_STEP_KEYS,
  CROP_KEYS,
  CUSTOM_STEP_KEYS,
  IMAGE_ITEM_KEYS,
  ROLE_KEYS,
  SCENE_KEYS,
  VIDEO_KEYS,
  VOICE_KEYS,
  semanticErrors,
  videoSchema,
  type Scene,
  type Video,
} from "./schema";
import { buildTimeline, voiceOf, type AudioManifest, type Timeline } from "./timeline";
import { formatFindings, lint, type Finding, type LineLocator } from "./lint";
import { lintSceneSources } from "./scenes";
import { collectImageInfo, type ImageMeta } from "./images";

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

export type LoadedVideo = {
  video?: Video;
  errors: string[];
  findings: Finding[];
  lineAt?: LineLocator;
};

function makeLineLocator(doc: YAML.Document, lc: YAML.LineCounter): LineLocator {
  return (p: PropertyKey[], preferKey = false): number | undefined => {
    if (preferKey && p.length > 0) {
      const parent = doc.getIn(p.slice(0, -1), true);
      const targetKey = String(p[p.length - 1]);
      if (YAML.isMap(parent)) {
        for (const pair of parent.items) {
          const k = YAML.isScalar(pair.key) ? String(pair.key.value) : String(pair.key);
          if (k === targetKey && YAML.isNode(pair.key) && Array.isArray(pair.key.range)) {
            return lc.linePos(pair.key.range[0]).line;
          }
        }
      }
    }
    for (let len = p.length; len >= 0; len--) {
      const node = doc.getIn(p.slice(0, len), true) as { range?: [number, number, number] } | null | undefined;
      if (node && Array.isArray(node.range)) {
        return lc.linePos(node.range[0]).line;
      }
    }
    return 1;
  };
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function closestKey(unknownKey: string, candidates: readonly string[]): string | undefined {
  const target = unknownKey.toLowerCase();
  let best: string | undefined;
  let bestDist = Infinity;
  for (const c of candidates) {
    const d = levenshtein(target, c.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  const maxDist = Math.max(2, Math.floor(Math.max(unknownKey.length, best?.length ?? 0) * 0.4));
  return best && bestDist <= maxDist ? best : undefined;
}

function valueAt(data: any, p: PropertyKey[]): any {
  let cur = data;
  for (const k of p) cur = cur?.[k as any];
  return cur;
}

function sceneIdAt(data: any, p: PropertyKey[]): string | undefined {
  if (p[0] === "scenes" && typeof p[1] === "number") {
    const s = data?.scenes?.[p[1]];
    if (s && typeof s.id === "string") return s.id;
  }
  return undefined;
}

function allowedKeysFor(p: PropertyKey[], data: any): readonly string[] {
  if (p.length === 0) return VIDEO_KEYS;
  if (p.length === 1 && p[0] === "voice") return VOICE_KEYS;
  if (p.length === 2 && p[0] === "roles") return ROLE_KEYS;
  if (p[0] === "scenes" && typeof p[1] === "number") {
    const scene = data?.scenes?.[p[1]];
    const type = scene?.type as Scene["type"] | undefined;
    if (p.length === 2) return type && type in SCENE_KEYS ? SCENE_KEYS[type] : [];
    if (p.length === 4 && p[2] === "items") return BULLET_ITEM_KEYS;
    if (p.length === 4 && p[2] === "images") return IMAGE_ITEM_KEYS;
    if (p.length === 5 && p[2] === "images" && p[4] === "crop") return CROP_KEYS;
    if (p.length === 3 && (p[2] === "left" || p[2] === "right")) return COMPARE_SIDE_KEYS;
    if (p.length === 4 && p[2] === "steps") {
      if (type === "code") return CODE_STEP_KEYS;
      if (type === "compare") return COMPARE_STEP_KEYS;
      if (type === "custom") return CUSTOM_STEP_KEYS;
    }
  }
  return [];
}

function flattenIssues(issues: any[], data: any): any[] {
  const out: any[] = [];
  for (const issue of issues) {
    if (issue.code === "invalid_union" && Array.isArray(issue.errors) && issue.errors.length > 0) {
      const val = valueAt(data, issue.path ?? []);
      const branches: any[][] = issue.errors;
      const isObj = typeof val === "object" && val !== null && !Array.isArray(val);
      // 対象がオブジェクトなら、文字列分岐の型不一致ではなくオブジェクト分岐の具体的な誤りを拾う
      const chosen = isObj
        ? branches.find((b) => !b.some((sub) => sub.code === "invalid_type" && (sub.path?.length ?? 0) === 0)) ?? branches[branches.length - 1]
        : branches[0];
      if (chosen && chosen.length > 0) {
        out.push(...flattenIssues(chosen.map((sub) => ({ ...sub, path: [...(issue.path ?? []), ...(sub.path ?? [])] })), data));
        continue;
      }
    }
    out.push(issue);
  }
  return out;
}

function issueToFindings(issue: any, data: any, lineAt: LineLocator): Finding[] {
  const p: PropertyKey[] = issue.path ?? [];
  const scene = sceneIdAt(data, p);
  const where = describePath(data, p);

  if (issue.code === "unrecognized_keys" && Array.isArray(issue.keys)) {
    const allowed = allowedKeysFor(p, data);
    const sceneType = p.length === 2 && p[0] === "scenes" ? data?.scenes?.[p[1] as number]?.type : undefined;
    return issue.keys.map((k: string) => {
      const keyPath = [...p, k];
      const line = lineAt(keyPath, true);
      if (k === "image" && p.length === 2 && p[0] === "scenes" && sceneType) {
        if (sceneType !== "bullets" && sceneType !== "statement") {
          return {
            level: "error",
            line,
            scene,
            message: `${sceneType} シーンに 'image' は書けない`,
            hint: "'images' を付けられるのは bullets と statement シーンだけ。このシーンから消すか、bullets / statement シーンに分ける",
          };
        }
        return {
          level: "error",
          line,
          scene,
          message: "知らないキー 'image' がある",
          hint: "'images' の間違いではないか (1 枚でも配列で images: に書く)",
        };
      }
      if (k === "images" && sceneType && sceneType !== "bullets" && sceneType !== "statement") {
        return {
          level: "error",
          line,
          scene,
          message: `${sceneType} シーンに 'images' は書けない`,
          hint: "'images' を付けられるのは bullets と statement シーンだけ",
        };
      }
      const guess = closestKey(k, allowed);
      return {
        level: "error",
        line,
        scene,
        message: `知らないキー '${k}' がある`,
        hint: guess
          ? `'${guess}' の間違いではないか。キー名を直す`
          : allowed.length > 0
            ? `使えるキー: ${allowed.join(", ")}。不要なら消す`
            : "不要なキーを消す",
      };
    });
  }

  const line = lineAt(p, false);
  if (issue.code === "custom") {
    return [
      {
        level: "error",
        line,
        scene,
        message: issue.message,
        hint: typeof issue.params?.hint === "string" ? issue.params.hint : `${where} の値を見直す`,
      },
    ];
  }

  if (issue.code === "invalid_union" && p[0] === "scenes" && typeof p[1] === "number") {
    const s = data?.scenes?.[p[1]];
    const t = s?.type;
    const valid = Object.keys(SCENE_KEYS);
    const guess = typeof t === "string" ? closestKey(t, valid) : undefined;
    return [
      {
        level: "error",
        line: lineAt([...p, "type"], false),
        scene,
        message: t === undefined ? "シーンに type が無い" : `知らないシーン種別 '${String(t)}' がある`,
        hint: guess
          ? `'${guess}' の間違いではないか (使える種別: ${valid.join(", ")})`
          : `type は ${valid.join(" / ")} のいずれかにする`,
      },
    ];
  }

  let hint = `${where} の形・型を見直す`;
  if (issue.code === "invalid_type") {
    const val = valueAt(data, p);
    if (val === undefined) hint = `${where} が抜けている。必要な項目を書き足す`;
    else hint = `${where} に正しい型の値を指定する (${issue.message})`;
  } else if (issue.code === "invalid_value" && Array.isArray(issue.values)) {
    hint = `次のいずれかを指定する: ${issue.values.join(" / ")}`;
  } else if (issue.code === "too_small") {
    hint = `${where} を空にせず、必要な数・長さにする`;
  } else if (issue.code === "too_big") {
    hint = `${where} の値を上限以内に収める`;
  }

  return [
    {
      level: "error",
      line,
      scene,
      message: `${where}: ${issue.message}`,
      hint,
    },
  ];
}

function formatFindingAsError(f: Finding): string {
  const loc = [f.line ? `${f.line}行目` : undefined, f.scene ? `[${f.scene}]` : undefined].filter(Boolean).join(" ");
  return `video.yaml${loc ? ` ${loc}` : ""}: ${f.message} (直し方: ${f.hint})`;
}

export function loadVideo(dir: string): LoadedVideo {
  const p = paths(dir);
  if (!fs.existsSync(p.video)) return { errors: [], findings: [] };
  const raw = fs.readFileSync(p.video, "utf8");
  const lc = new YAML.LineCounter();
  const doc = YAML.parseDocument(raw, { lineCounter: lc, prettyErrors: true });
  const lineAt = makeLineLocator(doc, lc);
  if (doc.errors.length > 0) {
    const findings: Finding[] = doc.errors.map((e) => ({
      level: "error",
      line: e.linePos?.[0]?.line ?? 1,
      message: e.message.split("\n")[0],
      hint: "YAML のインデント・コロン・クォートの書き方を確かめる",
    }));
    return { errors: findings.map(formatFindingAsError), findings, lineAt };
  }
  const data = doc.toJS();
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    const findings: Finding[] = [
      {
        level: "error",
        line: 1,
        message: "video.yaml の先頭が key: value の形になっていない",
        hint: "title: と scenes: を含む YAML オブジェクトを書く",
      },
    ];
    return { errors: findings.map(formatFindingAsError), findings, lineAt };
  }
  const parsed = videoSchema.safeParse(data);
  if (!parsed.success) {
    const flat = flattenIssues(parsed.error.issues, data);
    const findings = flat.flatMap((issue) => issueToFindings(issue, data, lineAt));
    return { errors: findings.map(formatFindingAsError), findings, lineAt };
  }
  const sem = semanticErrors(parsed.data);
  if (sem.length > 0) {
    const findings: Finding[] = sem.map((s) => ({
      level: "error",
      line: lineAt(s.path),
      scene: s.scene,
      message: s.message,
      hint: s.hint,
    }));
    return { video: parsed.data, errors: findings.map(formatFindingAsError), findings, lineAt };
  }
  return { video: parsed.data, errors: [], findings: [], lineAt };
}

export function requireValidVideo(dir: string): { video: Video; lineAt?: LineLocator } {
  const { video, errors, findings, lineAt } = loadVideo(dir);
  if (findings.length > 0) {
    throw new Error(`video.yaml に誤りがある:\n${formatFindings(findings)}`);
  }
  if (!video) {
    throw new Error(errors.length ? errors.join("\n") : `video.yaml が無い: ${dir}`);
  }
  return { video, lineAt };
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
  imageInfo?: Record<string, ImageMeta>;
  assetVersions?: Record<string, number>;
  errors: string[];
  findings: Finding[];
  outline?: string;
};

function fileMtime(filePath: string): number | undefined {
  try {
    return Math.trunc(fs.statSync(filePath).mtimeMs);
  } catch {
    return undefined;
  }
}

export function loadState(dir: string): State {
  const p = paths(dir);
  const { video, errors, findings: loadFindings, lineAt } = loadVideo(dir);
  const outline = fs.existsSync(p.outline) ? fs.readFileSync(p.outline, "utf8") : undefined;
  let timeline: Timeline | undefined;
  let imageInfo: Record<string, ImageMeta> | undefined;
  let assetVersions: Record<string, number> | undefined;
  let findings: Finding[] = [...loadFindings];
  if (video && errors.length === 0) {
    timeline = buildTimeline(video, loadManifest(dir), voiceOf(video));
    const imgs = collectImageInfo(dir, video, lineAt);
    imageInfo = imgs.info;
    assetVersions = {};
    for (const src of Object.keys(imageInfo)) {
      const m = fileMtime(path.join(p.dir, src));
      if (m !== undefined) assetVersions[src] = m;
    }
    for (const b of timeline.beats) {
      if (!b.audio) continue;
      const m = fileMtime(path.join(p.dir, b.audio.file));
      if (m !== undefined) assetVersions[b.audio.file] = m;
    }
    findings = [...findings, ...imgs.findings, ...lint(video, lineAt), ...lintSceneSources(dir, video, lineAt)];
  }
  return {
    dir: p.dir,
    name: path.basename(p.dir),
    video,
    timeline,
    imageInfo,
    assetVersions,
    errors,
    findings,
    outline,
  };
}

export function writeAtomic(file: string, content: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}
