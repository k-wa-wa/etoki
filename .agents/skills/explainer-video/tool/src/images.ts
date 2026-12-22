// 画像ファイル (PNG・JPEG・WebP) の形式と画素数を読み取り、crop の範囲を確かめる。
import fs from "node:fs";
import path from "node:path";
import type { Video } from "./schema";
import type { Finding, LineLocator } from "./lint";

export type ImageMeta = { w: number; h: number; format: "png" | "jpeg" | "webp" };

const EXT_FORMAT: Record<string, ImageMeta["format"]> = {
  ".png": "png",
  ".jpg": "jpeg",
  ".jpeg": "jpeg",
  ".webp": "webp",
};

function parsePng(buf: Buffer): { w: number; h: number } | undefined {
  if (buf.length < 24) return undefined;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(sig)) return undefined;
  if (buf.toString("ascii", 12, 16) !== "IHDR") return undefined;
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  return w > 0 && h > 0 ? { w, h } : undefined;
}

function parseWebp(buf: Buffer): { w: number; h: number } | undefined {
  if (buf.length < 30) return undefined;
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WEBP") return undefined;
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8 ") {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return undefined;
    const w = buf.readUInt16LE(26) & 0x3fff;
    const h = buf.readUInt16LE(28) & 0x3fff;
    return w > 0 && h > 0 ? { w, h } : undefined;
  }
  if (chunk === "VP8L") {
    if (buf[20] !== 0x2f) return undefined;
    const b = buf.readUInt32LE(21);
    const w = (b & 0x3fff) + 1;
    const h = ((b >> 14) & 0x3fff) + 1;
    return { w, h };
  }
  if (chunk === "VP8X") {
    const w = buf.readUIntLE(24, 3) + 1;
    const h = buf.readUIntLE(27, 3) + 1;
    return { w, h };
  }
  return undefined;
}

function parseJpeg(buf: Buffer): { w: number; h: number } | undefined {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return undefined;
  let off = 2;
  while (off < buf.length) {
    if (buf[off] !== 0xff) {
      off++;
      continue;
    }
    while (off < buf.length && buf[off] === 0xff) off++;
    if (off >= buf.length) break;
    const marker = buf[off++];
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) continue;
    if (off + 2 > buf.length) break;
    const len = buf.readUInt16BE(off);
    if (len < 2 || off + len > buf.length) break;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (off + 7 <= buf.length) {
        const h = buf.readUInt16BE(off + 3);
        const w = buf.readUInt16BE(off + 5);
        if (w > 0 && h > 0) return { w, h };
      }
      break;
    }
    off += len;
  }
  return undefined;
}

export function readImageMeta(filePath: string): { ok: true; meta: ImageMeta } | { ok: false; message: string; hint: string } {
  const ext = path.extname(filePath).toLowerCase();
  const expected = EXT_FORMAT[ext];
  if (!expected) {
    return {
      ok: false,
      message: `対応していない画像拡張子 '${ext || "(なし)"}' (${path.basename(filePath)})`,
      hint: "PNG (.png)・JPEG (.jpg / .jpeg)・WebP (.webp) に変換して使う",
    };
  }
  const buf = fs.readFileSync(filePath);
  const png = parsePng(buf);
  if (png) {
    if (expected !== "png") {
      return { ok: false, message: `中身は PNG だが拡張子が ${ext} になっている`, hint: "拡張子を .png に合わせる" };
    }
    return { ok: true, meta: { ...png, format: "png" } };
  }
  const jpeg = parseJpeg(buf);
  if (jpeg) {
    if (expected !== "jpeg") {
      return { ok: false, message: `中身は JPEG だが拡張子が ${ext} になっている`, hint: "拡張子を .jpg に合わせる" };
    }
    return { ok: true, meta: { ...jpeg, format: "jpeg" } };
  }
  const webp = parseWebp(buf);
  if (webp) {
    if (expected !== "webp") {
      return { ok: false, message: `中身は WebP だが拡張子が ${ext} になっている`, hint: "拡張子を .webp に合わせる" };
    }
    return { ok: true, meta: { ...webp, format: "webp" } };
  }
  return {
    ok: false,
    message: `画像を読み取れない (${path.basename(filePath)})`,
    hint: "壊れていない PNG・JPEG・WebP ファイルを置く",
  };
}

export function isValidImageSrc(src: string): boolean {
  if (!src.startsWith("images/") || src.includes("\\") || src.includes("\0")) return false;
  const parts = src.split("/");
  return parts.length >= 2 && parts.every((p) => p.length > 0 && p !== "." && p !== "..");
}

export function collectImageInfo(
  dir: string,
  video: Video,
  lineAt?: LineLocator,
): { info: Record<string, ImageMeta>; findings: Finding[] } {
  const absDir = path.resolve(dir);
  const imagesRoot = path.join(absDir, "images");
  const info: Record<string, ImageMeta> = {};
  const findings: Finding[] = [];

  video.scenes.forEach((s, si) => {
    if (s.type !== "bullets" && s.type !== "statement") return;
    if (!s.images) return;
    s.images.forEach((img, ii) => {
      const srcLine = lineAt?.(["scenes", si, "images", ii, "src"]);
      if (!isValidImageSrc(img.src)) {
        findings.push({
          level: "error",
          line: srcLine,
          scene: s.id,
          message: `画像のパスが不正: ${img.src}`,
          hint: `images/${path.basename(img.src)} のように素材ディレクトリの images/ の下を指定する`,
        });
        return;
      }
      const absFile = path.resolve(absDir, img.src);
      if (!absFile.startsWith(imagesRoot + path.sep) || !fs.existsSync(absFile) || !fs.statSync(absFile).isFile()) {
        findings.push({
          level: "error",
          line: srcLine,
          scene: s.id,
          message: `画像ファイルが見つからない: ${img.src}`,
          hint: `${path.join(dir, img.src)} に画像を置くか、src のパスを直す`,
        });
        return;
      }
      const res = readImageMeta(absFile);
      if (!res.ok) {
        findings.push({
          level: "error",
          line: srcLine,
          scene: s.id,
          message: res.message,
          hint: res.hint,
        });
        return;
      }
      info[img.src] = res.meta;
      if (img.crop) {
        const { x, y, w, h } = img.crop;
        if (x + w > res.meta.w || y + h > res.meta.h) {
          const cropLine = lineAt?.(["scenes", si, "images", ii, "crop"]);
          findings.push({
            level: "error",
            line: cropLine ?? srcLine,
            scene: s.id,
            message: `crop (${x}, ${y}, ${w}x${h}) が画像 (${res.meta.w}x${res.meta.h}) からはみ出している`,
            hint: `x + w <= ${res.meta.w}、y + h <= ${res.meta.h} の範囲に収める`,
          });
        }
      }
    });
  });

  return { info, findings };
}
