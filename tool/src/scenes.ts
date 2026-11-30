// 素材の一枚絵 (scenes/*.tsx) を道具に組み込む: 一覧の生成・検査・型検査
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Video } from "./schema";
import type { Finding } from "./lint";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const KIT = path.join(ROOT, "remotion", "kit.tsx");
const GENERATED = path.join(ROOT, "node_modules", ".explainer");

function workDir(dir: string) {
  const d = path.join(GENERATED, crypto.createHash("sha1").update(path.resolve(dir)).digest("hex").slice(0, 12));
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function customFiles(video: Video | undefined): string[] {
  return (video?.scenes ?? []).flatMap((s) => (s.type === "custom" ? [s.file] : []));
}

// "explainer-scenes" の中身を作る。無いファイルは一覧に入れない (画面にその旨が出る)
export function writeRegistry(dir: string, video: Video | undefined): string {
  const abs = path.resolve(dir);
  const files = customFiles(video).filter((f) => fs.existsSync(path.join(abs, f)));
  const lines = files.map((f, i) => `import s${i} from ${JSON.stringify(path.join(abs, f))};`);
  lines.push(`export default { ${files.map((f, i) => `${JSON.stringify(f)}: s${i}`).join(", ")} };`);
  const out = path.join(workDir(dir), "scenes.ts");
  const content = lines.join("\n") + "\n";
  if (!fs.existsSync(out) || fs.readFileSync(out, "utf8") !== content) fs.writeFileSync(out, content);
  return out;
}

// 一枚絵の TSX の約束。見た目はテーマに任せるので、色と書体を直書きしない
export function lintSceneSources(dir: string, video: Video | undefined): Finding[] {
  const out: Finding[] = [];
  for (const s of video?.scenes ?? []) {
    if (s.type !== "custom") continue;
    const file = path.join(dir, s.file);
    if (!fs.existsSync(file)) {
      out.push({ level: "error", scene: s.id, message: `${s.file} が無い` });
      continue;
    }
    const src = fs.readFileSync(file, "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const err = (m: string) => out.push({ level: "error", scene: s.id, message: `${s.file}: ${m}` });
    for (const m of code.matchAll(/from\s+["']([^"']+)["']/g)) {
      if (m[1] !== "explainer" && m[1] !== "react") err(`import できるのは "explainer" と "react" だけ ("${m[1]}")`);
    }
    if (/(?<![&\w])#[0-9a-fA-F]{3,8}\b/.test(code)) err("色コードを直書きしている。色は role か useColors() から取る");
    if (/\b(rgba?|hsla?)\s*\(/.test(code)) err("rgb()・hsl() で色を直書きしている。色は role か useColors() から取る");
    if (/\b(?:fill|stroke|color)\s*[=:]\s*["'](?!none["'])[a-z]+["']/.test(code)) err("色名を直書きしている。色は role か useColors() から取る");
    if (/font-?family/i.test(code)) err("書体を直書きしている。書体はテーマに任せる");
    if (!/export\s+default/.test(code)) err("export default で部品を書き出す");
  }
  return out;
}

// 一枚絵の TSX を型検査する (check と render で使う)
export function typecheckScenes(dir: string, video: Video | undefined): Finding[] {
  const abs = path.resolve(dir);
  const files = customFiles(video)
    .map((f) => path.join(abs, f))
    .filter((f) => fs.existsSync(f));
  if (files.length === 0) return [];
  const nm = path.join(ROOT, "node_modules");
  const tsconfig = {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      jsx: "react-jsx",
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      lib: ["ES2023", "DOM", "DOM.Iterable"],
      types: [],
      typeRoots: [path.join(nm, "@types")],
      baseUrl: ROOT,
      paths: {
        explainer: [KIT],
        "explainer-scenes": [path.join(ROOT, "remotion", "explainer-scenes.d.ts")],
        react: [path.join(nm, "@types", "react")],
        "react/jsx-runtime": [path.join(nm, "@types", "react", "jsx-runtime.d.ts")],
        "*": [path.join(nm, "*"), path.join(nm, "@types", "*")],
      },
    },
    files: [...files, path.join(ROOT, "remotion", "explainer-scenes.d.ts")],
  };
  const cfg = path.join(workDir(dir), "tsconfig.json");
  fs.writeFileSync(cfg, JSON.stringify(tsconfig, null, 2));
  const r = spawnSync(path.join(nm, ".bin", "tsc"), ["-p", cfg, "--pretty", "false"], { encoding: "utf8" });
  if (r.status === 0) return [];
  const findings: Finding[] = [];
  for (const line of (r.stdout + r.stderr).split("\n")) {
    const m = line.match(/^(.*?)\((\d+),(\d+)\): error (TS\d+: .*)$/);
    if (!m) continue;
    const file = path.resolve(m[1]);
    // 道具の側の誤りは素材の誤りとしては出さない (道具を直す)
    if (!file.startsWith(abs + path.sep)) {
      findings.push({ level: "error", message: `道具の型の誤り: ${path.relative(ROOT, file)}:${m[2]} ${m[4]}` });
      continue;
    }
    const rel = path.relative(abs, file);
    const scene = video?.scenes.find((s) => s.type === "custom" && s.file === rel)?.id;
    findings.push({ level: "error", scene, message: `${rel}:${m[2]}:${m[3]} ${m[4]}` });
  }
  if (findings.length === 0) findings.push({ level: "error", message: `型検査が失敗した:\n${r.stdout}${r.stderr}` });
  return findings;
}
