import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { shouldIgnoreWatchPath } from "../src/server";
import { formatFindings } from "../src/lint";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BIN = path.join(ROOT, "bin", "explainer");

function withTempProject(yaml: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explainer-cli-test-"));
  fs.writeFileSync(path.join(dir, "video.yaml"), yaml);
  return dir;
}

test("shouldIgnoreWatchPath: outline.md 等は監視し、out/ と stills/ ディレクトリのみ除外する", () => {
  assert.equal(shouldIgnoreWatchPath("outline.md"), false);
  assert.equal(shouldIgnoreWatchPath("video.yaml"), false);
  assert.equal(shouldIgnoreWatchPath("comments.json"), false);
  assert.equal(shouldIgnoreWatchPath("output.png"), false);
  assert.equal(shouldIgnoreWatchPath("stills-memo.md"), false);
  assert.equal(shouldIgnoreWatchPath("images/out.png"), false);
  assert.equal(shouldIgnoreWatchPath("scenes/outline.tsx"), false);

  assert.equal(shouldIgnoreWatchPath("out"), true);
  assert.equal(shouldIgnoreWatchPath("out/"), true);
  assert.equal(shouldIgnoreWatchPath("out/demo.mp4"), true);
  assert.equal(shouldIgnoreWatchPath("out\\demo.mp4"), true);
  assert.equal(shouldIgnoreWatchPath("stills"), true);
  assert.equal(shouldIgnoreWatchPath("stills/"), true);
  assert.equal(shouldIgnoreWatchPath("stills/whiteboard/title.0.png"), true);
  assert.equal(shouldIgnoreWatchPath("comments.json.tmp"), true);
  assert.equal(shouldIgnoreWatchPath("comments.json.lock"), true);
});

test("video.yaml の誤りで check・still・render・tts・script が共通の行番号・原因・直し方を出す", () => {
  const dir = withTempProject(`
title: テスト
scenes:
  - id: intro
    type: title
    title: 題
    subtitel: 誤記
`);
  try {
    const check = spawnSync(BIN, ["check", dir], { encoding: "utf8" });
    assert.equal(check.status, 1);
    const expectedLine = "error [intro] 7行目: 知らないキー 'subtitel' がある";
    const expectedHint = "直し方: 'subtitle' の間違いではないか。キー名を直す";
    assert.ok(check.stdout.includes(expectedLine), check.stdout);
    assert.ok(check.stdout.includes(expectedHint), check.stdout);

    for (const cmd of ["still", "render", "tts", "script"]) {
      const r = spawnSync(BIN, [cmd, dir], { encoding: "utf8" });
      assert.equal(r.status, 1, `${cmd} は終了コード 1 で止まる`);
      assert.ok(r.stderr.includes(expectedLine), `${cmd} stderr:\n${r.stderr}`);
      assert.ok(r.stderr.includes(expectedHint), `${cmd} stderr:\n${r.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("check の error (画像欠損・lint error) で still と render が行番号・原因・直し方を出す", () => {
  const dirImg = withTempProject(`
title: 画像欠損テスト
scenes:
  - id: s1
    type: statement
    text: 確認
    images:
      - src: images/missing.png
    say: 開始します。
`);
  const dirLint = withTempProject(`
title: lintエラーテスト
scenes:
  - id: s1
    type: title
    title: 題
    say: 開始します。
  - id: c1
    type: code
    heading: コード
    code: "echo ok"
    steps:
      - { say: 範囲外, lines: "2-3" }
`);
  try {
    const expectedImg = formatFindings([
      {
        level: "error",
        line: 8,
        scene: "s1",
        message: "画像ファイルが見つからない: images/missing.png",
        hint: `${path.join(dirImg, "images/missing.png")} に画像を置くか、src のパスを直す`,
      },
    ]);
    for (const cmd of ["still", "render"]) {
      const r = spawnSync(BIN, [cmd, dirImg], { encoding: "utf8" });
      assert.equal(r.status, 1);
      assert.ok(r.stderr.includes(expectedImg), `${cmd} stderr:\n${r.stderr}`);
    }

    const rRenderLint = spawnSync(BIN, ["render", dirLint], { encoding: "utf8" });
    assert.equal(rRenderLint.status, 1);
    assert.ok(rRenderLint.stderr.includes("error [c1] 13行目: "), rRenderLint.stderr);
    assert.ok(rRenderLint.stderr.includes("範囲外"), rRenderLint.stderr);
    assert.ok(rRenderLint.stderr.includes("直し方: "), rRenderLint.stderr);
  } finally {
    fs.rmSync(dirImg, { recursive: true, force: true });
    fs.rmSync(dirLint, { recursive: true, force: true });
  }
});
