// 素材の一枚絵 (scenes/*.tsx) を道具に組み込む: 一覧の生成・検査・型検査
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Video } from "./schema";
import type { Finding, LineLocator } from "./lint";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const KIT = path.join(ROOT, "remotion", "kit.tsx");
const GENERATED = path.join(ROOT, "node_modules", ".explainer");

export function workDir(dir: string) {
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

function lineNumberAt(src: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < src.length; i++) if (src[i] === "\n") line++;
  return line;
}

// 一枚絵の TSX の約束。見た目はテーマに任せるので、色と書体を直書きしない
export function lintSceneSources(dir: string, video: Video | undefined, lineAt?: LineLocator): Finding[] {
  const out: Finding[] = [];
  (video?.scenes ?? []).forEach((s, si) => {
    if (s.type !== "custom") return;
    const file = path.join(dir, s.file);
    if (!fs.existsSync(file)) {
      out.push({
        level: "error",
        line: lineAt?.(["scenes", si, "file"]),
        scene: s.id,
        message: `${s.file} が無い`,
        hint: `${file} を作るか、file のパスを直す`,
      });
      return;
    }
    const src = fs.readFileSync(file, "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/\/\/.*$/gm, "");
    const err = (index: number | undefined, m: string, hint: string) =>
      out.push({
        level: "error",
        line: index !== undefined ? lineNumberAt(src, index) : 1,
        scene: s.id,
        message: `${s.file}: ${m}`,
        hint,
      });
    for (const m of code.matchAll(/from\s+["']([^"']+)["']/g)) {
      if (m[1] !== "explainer" && m[1] !== "react") {
        err(m.index, `import できるのは "explainer" と "react" だけ ("${m[1]}")`, '"explainer" と "react" 以外の import を外す');
      }
    }
    const hex = code.match(/(?<![&\w])#[0-9a-fA-F]{3,8}\b/);
    if (hex) err(hex.index, "色コードを直書きしている", "色は role か useColors() から取る");
    const fn = code.match(/\b(rgba?|hsla?)\s*\(/);
    if (fn) err(fn.index, "rgb()・hsl() で色を直書きしている", "色は role か useColors() から取る");
    const named = code.match(/\b(?:fill|stroke|color)\s*[=:]\s*["'](?!none["'])[a-z]+["']/);
    if (named) err(named.index, "色名を直書きしている", "色は role か useColors() から取る");
    const ff = code.match(/font-?family/i);
    if (ff) err(ff.index, "書体を直書きしている", "font-family の指定を消してテーマに任せる");
    if (!/export\s+default/.test(code)) err(0, "export default で部品を書き出す", "コンポーネントを export default で公開する");
  });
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
    const lineNo = Number(m[2]);
    // 道具の側の誤りは素材の誤りとしては出さない (道具を直す)
    if (!file.startsWith(abs + path.sep)) {
      findings.push({
        level: "error",
        line: lineNo,
        message: `道具の型の誤り: ${path.relative(ROOT, file)}:${m[2]} ${m[4]}`,
        hint: "道具側の TypeScript 型定義を修正する",
      });
      continue;
    }
    const rel = path.relative(abs, file);
    const scene = video?.scenes.find((s) => s.type === "custom" && s.file === rel)?.id;
    findings.push({
      level: "error",
      line: lineNo,
      scene,
      message: `${rel}:${m[2]}:${m[3]} ${m[4]}`,
      hint: `${rel} の ${m[2]} 行目の型エラーを直す`,
    });
  }
  if (findings.length === 0) {
    findings.push({
      level: "error",
      message: `型検査が失敗した:\n${r.stdout}${r.stderr}`,
      hint: "scenes/*.tsx の構文・型を確かめる",
    });
  }
  return findings;
}
