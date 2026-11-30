// 日本語の書体は文字の範囲ごとに分かれて配られている。動画で使う文字を含む分だけ読み込む。
import type { FontSpec } from "./theme";

function parseRanges(spec: string): [number, number][] {
  return spec.split(",").map((part) => {
    const p = part.trim().replace(/^U\+/i, "");
    if (p.includes("-")) {
      const [a, b] = p.split("-");
      return [parseInt(a, 16), parseInt(b, 16)];
    }
    if (p.includes("?")) {
      return [parseInt(p.replace(/\?/g, "0"), 16), parseInt(p.replace(/\?/g, "f"), 16)];
    }
    const v = parseInt(p, 16);
    return [v, v];
  });
}

const loaded = new Set<string>();

export function loadFonts(fonts: FontSpec[], text: string) {
  const codes = new Set<number>();
  for (const ch of text) codes.add(ch.codePointAt(0)!);
  // 字幕・見出しで使う記号と英数字は常に入れる
  for (let c = 0x20; c < 0x7f; c++) codes.add(c);
  for (const f of fonts) {
    const info = f.mod.getInfo();
    const subsets = Object.entries(info.unicodeRanges)
      .filter(([, spec]) => {
        const ranges = parseRanges(spec);
        for (const c of codes) if (ranges.some(([a, b]) => c >= a && c <= b)) return true;
        return false;
      })
      .map(([name]) => name);
    const key = `${info.fontFamily}:${f.weights.join(",")}:${subsets.join(",")}`;
    if (loaded.has(key)) continue;
    loaded.add(key);
    f.mod.loadFont("normal", { weights: f.weights, subsets, ignoreTooManyRequestsWarning: true });
  }
}
