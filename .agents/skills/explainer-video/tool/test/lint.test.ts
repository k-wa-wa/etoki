import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadState } from "../src/project";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makePng(w: number, h: number): Buffer {
  // 最小構成の有効な PNG ヘッダ (IHDR)
  const buf = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(w, 16);
  buf.writeUInt32BE(h, 20);
  return buf;
}

function makeWebpLossless(w: number, h: number): Buffer {
  const buf = Buffer.alloc(30);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(22, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8L", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  buf[20] = 0x2f;
  const packed = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14);
  buf.writeUInt32LE(packed >>> 0, 21);
  return buf;
}

function makeJpeg(w: number, h: number): Buffer {
  // SOI + SOF0
  return Buffer.from([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x0b, 0x08,
    (h >> 8) & 0xff, h & 0xff,
    (w >> 8) & 0xff, w & 0xff,
    0x03, 0x01, 0x11, 0x00,
    0xff, 0xd9,
  ]);
}

function makeJpegWithOrientation(w: number, h: number, orientation: number): Buffer {
  // SOI + APP1 (Exif II, Orientation tag 0x0112) + SOF0
  const exifPayload = Buffer.from([
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // "Exif\0\0"
    0x49, 0x49, 0x2a, 0x00, // II + 42
    0x08, 0x00, 0x00, 0x00, // IFD0 offset = 8
    0x01, 0x00, // 1 entry
    0x12, 0x01, // tag 0x0112 (Orientation)
    0x03, 0x00, // type SHORT
    0x01, 0x00, 0x00, 0x00, // count 1
    orientation & 0xff, 0x00, 0x00, 0x00, // value
    0x00, 0x00, 0x00, 0x00, // next IFD
  ]);
  const app1Len = exifPayload.length + 2;
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe1, (app1Len >> 8) & 0xff, app1Len & 0xff]),
    exifPayload,
    Buffer.from([
      0xff, 0xc0, 0x00, 0x0b, 0x08,
      (h >> 8) & 0xff, h & 0xff,
      (w >> 8) & 0xff, w & 0xff,
      0x03, 0x01, 0x11, 0x00,
      0xff, 0xd9,
    ]),
  ]);
}

function withTempProject(yaml: string, files: Record<string, Buffer> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explainer-test-"));
  fs.writeFileSync(path.join(dir, "video.yaml"), yaml);
  for (const [rel, data] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, data);
  }
  return dir;
}

test("知らないキー・スペルミス・単数 image を検出し、行番号と候補を出す", () => {
  const dir = withTempProject(`
title: テスト
subtitel: 誤記
scenes:
  - id: intro
    type: title
    title: はじめに
    heding: 誤記
  - id: b
    type: bullets
    heading: 一覧
    image:
      - src: images/a.png
    items:
      - text: 項目
        suv: 補足誤記
  - id: c
    type: code
    heading: コード
    code: "echo ok"
    images:
      - src: images/a.png
`);
  try {
    const s = loadState(dir);
    assert.ok(s.findings.length >= 4);
    for (const f of s.findings) {
      assert.equal(f.level, "error");
      assert.ok(typeof f.line === "number" && f.line > 0, `line が付いている: ${JSON.stringify(f)}`);
      assert.ok(f.hint.length > 0);
    }
    const fSub = s.findings.find((f) => f.message.includes("subtitel"));
    assert.equal(fSub?.line, 3);
    assert.match(fSub!.hint, /subtitle/);

    const fImg = s.findings.find((f) => f.message.includes("'image'"));
    assert.equal(fImg?.line, 12);
    assert.match(fImg!.hint, /images/);

    const fSuv = s.findings.find((f) => f.message.includes("suv"));
    assert.equal(fSuv?.line, 16);
    assert.match(fSuv!.hint, /sub/);

    const fCodeImg = s.findings.find((f) => f.scene === "c" && f.message.includes("images"));
    assert.ok(fCodeImg);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("code の lines 書式違反・範囲外、閉じていない ruby、未使用 readings を検出する", () => {
  const dir = withTempProject(`
title: テスト
readings:
  DNS: ディーエヌエス
  DNSSEC: ディーエヌエスセック
  UNUSED: みしよう
scenes:
  - id: title
    type: title
    title: 題
    say: DNSSEC と {未閉鎖|みへいさ の説明です。
  - id: c
    type: code
    heading: コマンド
    code: |
      line1
      line2
      line3
    steps:
      - { say: 範囲外, lines: "2-5" }
      - { say: 逆順, lines: "3-1" }
      - { say: 書式誤り, lines: "abc" }
`);
  try {
    const s = loadState(dir);
    const errors = s.findings.filter((f) => f.level === "error");
    const warns = s.findings.filter((f) => f.level === "warn");

    assert.ok(errors.some((f) => f.line === 11 && f.message.includes("閉じられていない")));
    assert.ok(errors.some((f) => f.line === 20 && f.message.includes("範囲外")));
    assert.ok(errors.some((f) => f.line === 21 && f.message.includes("より大きい")));
    assert.ok(errors.some((f) => f.line === 22 && f.message.includes("書式")));

    // DNS は DNSSEC の一部なので未使用として検出される
    assert.ok(warns.some((f) => f.line === 4 && f.message.includes("DNS")));
    assert.ok(warns.some((f) => f.line === 6 && f.message.includes("UNUSED")));
    assert.ok(!warns.some((f) => f.message.includes("'DNSSEC'")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("画像の形式・存在・crop 範囲・bullets/statement 制約を検査する", () => {
  const dir = withTempProject(
    `
title: 画像テスト
scenes:
  - id: title
    type: title
    title: 題
    say: 開始。
  - id: ok-images
    type: bullets
    heading: 3形式OK
    images:
      - src: images/a.png
        crop: { x: 10, y: 10, w: 100, h: 80 }
        say: PNG
      - src: images/b.jpg
        say: JPEG
      - src: images/c.webp
        say: WebP
  - id: bad-crop
    type: statement
    text: 切り抜き超過
    images:
      - src: images/a.png
        crop: { x: 150, y: 10, w: 100, h: 50 }
      - src: images/missing.png
      - src: images/broken.png
    say: 説明。
  - id: narrow-bullets
    type: bullets
    heading: 幅が狭い
    images:
      - src: images/a.png
    items:
      - text: 十六文字以上あると警告が出る文字列です
        say: 長い項目です。
`,
    {
      "images/a.png": makePng(200, 150),
      "images/b.jpg": makeJpeg(320, 240),
      "images/c.webp": makeWebpLossless(400, 300),
      "images/broken.png": Buffer.from("not an image"),
    },
  );
  try {
    const s = loadState(dir);
    assert.deepEqual(s.imageInfo?.["images/a.png"], { w: 200, h: 150, format: "png" });
    assert.deepEqual(s.imageInfo?.["images/b.jpg"], { w: 320, h: 240, format: "jpeg" });
    assert.deepEqual(s.imageInfo?.["images/c.webp"], { w: 400, h: 300, format: "webp" });

    assert.ok(s.findings.some((f) => f.level === "error" && f.scene === "bad-crop" && f.message.includes("はみ出している")));
    assert.ok(s.findings.some((f) => f.level === "error" && f.scene === "bad-crop" && f.message.includes("見つからない")));
    assert.ok(s.findings.some((f) => f.level === "error" && f.scene === "bad-crop" && f.message.includes("読み取れない")));
    assert.ok(s.findings.some((f) => f.level === "warn" && f.scene === "narrow-bullets" && f.message.includes("1 行が長い")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bullets (items+images) と statement の禁止事項 (件数超過・画像 say) を拒否する", () => {
  const dir = withTempProject(`
title: 制約テスト
scenes:
  - id: s1
    type: bullets
    heading: 空
  - id: s2
    type: bullets
    heading: 多すぎ
    images:
      - { src: images/a.png, say: だめ }
      - { src: images/a.png }
      - { src: images/a.png }
    items: [一, 二, 三, 四]
  - id: s3
    type: statement
    text: 発言
    images:
      - { src: images/a.png, say: だめ }
`);
  try {
    const s = loadState(dir);
    assert.ok(s.findings.some((f) => f.scene === "s1" && f.message.includes("items も images も無い")));
    assert.ok(s.findings.some((f) => f.scene === "s2" && f.message.includes("3 枚") || f.message.includes("2 枚")));
    assert.ok(s.findings.some((f) => f.scene === "s2" && f.message.includes("3 個")));
    assert.ok(s.findings.some((f) => f.scene === "s2" && f.message.includes("画像に say")));
    assert.ok(s.findings.some((f) => f.scene === "s3" && f.message.includes("画像に say")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI check --json が line / message / hint を返し error 時は終了コード 1 になる", () => {
  const dir = withTempProject(`
title: CLI テスト
subtitel: 誤記
scenes:
  - id: t
    type: title
    title: 題
`);
  try {
    const r = spawnSync(path.join(ROOT, "bin", "explainer"), ["check", dir, "--json"], { encoding: "utf8" });
    assert.equal(r.status, 1);
    const j = JSON.parse(r.stdout);
    assert.ok(Array.isArray(j.findings) && j.findings.length > 0);
    assert.equal(j.findings[0].line, 3);
    assert.ok(typeof j.findings[0].message === "string" && j.findings[0].message.length > 0);
    assert.ok(typeof j.findings[0].hint === "string" && j.findings[0].hint.length > 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("表示用テキストの単独 '{' は許し、'|' を含む未閉鎖ルビだけを検出する", () => {
  const dir = withTempProject(`
title: "関数 f(x) {"
scenes:
  - id: title
    type: title
    title: "if (x) { {DNS|ディーエヌエス} {"
    say: 開始します。
  - id: bad
    type: statement
    text: "表示 {DNS|ディーエヌエス"
    say: 終わりです。
`);
  try {
    const s = loadState(dir);
    assert.equal(s.findings.filter((f) => f.scene === "title" && f.level === "error").length, 0);
    assert.ok(s.findings.some((f) => f.scene === "bad" && f.level === "error" && f.message.includes("閉じられていない")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("JPEG の EXIF Orientation (5〜8) で縦横を入れ替え、assetVersions をファイル単位で持つ", () => {
  const dir = withTempProject(
    `
title: EXIF テスト
scenes:
  - id: title
    type: title
    title: 題
    say: 開始。
  - id: s1
    type: bullets
    heading: 写真
    images:
      - src: images/portrait.jpg
        crop: { x: 0, y: 0, w: 300, h: 400 }
      - src: images/other.png
    items: [確認]
`,
    {
      "images/portrait.jpg": makeJpegWithOrientation(400, 300, 6),
      "images/other.png": makePng(200, 100),
    },
  );
  try {
    const s1 = loadState(dir);
    // Orientation 6 により 400x300 -> 300x400 になり、crop 300x400 も収まる
    assert.deepEqual(s1.imageInfo?.["images/portrait.jpg"], { w: 300, h: 400, format: "jpeg" });
    assert.equal(s1.findings.filter((f) => f.level === "error").length, 0);

    const vPngBefore = s1.assetVersions?.["images/other.png"];
    const vJpgBefore = s1.assetVersions?.["images/portrait.jpg"];
    assert.ok(vPngBefore && vJpgBefore);

    // comments.json を書いても画像の version は変わらない
    fs.writeFileSync(path.join(dir, "comments.json"), "{}");
    const s2 = loadState(dir);
    assert.equal(s2.assetVersions?.["images/other.png"], vPngBefore);
    assert.equal(s2.assetVersions?.["images/portrait.jpg"], vJpgBefore);

    // portrait.jpg だけ mtime を変えると portrait.jpg の version だけ変わる
    const nextTime = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(dir, "images/portrait.jpg"), nextTime, nextTime);
    const s3 = loadState(dir);
    assert.notEqual(s3.assetVersions?.["images/portrait.jpg"], vJpgBefore);
    assert.equal(s3.assetVersions?.["images/other.png"], vPngBefore);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("images 非対応シーンの単数 image は bullets/statement のみと案内し、images への書き換えを勧めない", () => {
  const dir = withTempProject(`
title: 非対応シーンテスト
roles:
  app: { label: アプリ }
scenes:
  - id: sc-title
    type: title
    title: 題
    image:
      - src: images/a.png
  - id: sc-section
    type: section
    title: 章
    image:
      - src: images/a.png
  - id: sc-code
    type: code
    heading: コード
    code: "echo 1"
    image:
      - src: images/a.png
  - id: sc-compare
    type: compare
    heading: 比較
    left: { title: A, items: [x] }
    right: { title: B, items: [y] }
    image:
      - src: images/a.png
  - id: sc-custom
    type: custom
    file: scenes/flow.tsx
    steps:
      - { say: 動きます }
    image:
      - src: images/a.png
  - id: sc-stmt
    type: statement
    text: 発言
    image:
      - src: images/a.png
`);
  try {
    const s = loadState(dir);
    for (const id of ["sc-title", "sc-section", "sc-code", "sc-compare", "sc-custom"]) {
      const f = s.findings.find((x) => x.scene === id && x.message.includes("'image'"));
      assert.ok(f, `${id} で image の指摘が出る`);
      assert.equal(f.level, "error");
      assert.ok(typeof f.line === "number" && f.line > 0);
      assert.match(f.hint, /bullets と statement/);
      assert.doesNotMatch(f.hint, /'images' の間違い/);
    }
    const fStmt = s.findings.find((x) => x.scene === "sc-stmt" && x.message.includes("'image'"));
    assert.ok(fStmt);
    assert.match(fStmt.hint, /'images' の間違い/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
