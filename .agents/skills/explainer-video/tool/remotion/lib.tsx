// シーン部品が共通で使う小さな道具
import React, { createContext, useContext } from "react";
import { Easing, interpolate, staticFile } from "remotion";

export type Assets = { mode: "static" } | { mode: "url"; base: string; versions?: Record<string, number> };

export const assetSrc = (assets: Assets, file: string) =>
  assets.mode === "static"
    ? staticFile(file)
    : `${assets.base}${file}${assets.versions?.[file] ? `?v=${assets.versions[file]}` : ""}`;

// 画面の組み (1920x1080)
export const PAD_X = 150;
export const TOP = 140;
export const bottomFor = (subtitles: boolean) => (subtitles ? 200 : 110);

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// f コマ目から dur コマかけて 0→1 にする
export function ramp(frame: number, start = 0, dur = 12, easing = Easing.out(Easing.cubic)) {
  return interpolate(frame, [start, start + dur], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing,
  });
}

// シーン内での位置。どのビートの何コマ目か
export type BeatState = {
  sceneFrame: number;
  beat: number; // 今のビートの番号
  beatFrame: number; // 今のビートに入ってからのコマ
  beatFrames: number; // 今のビートの長さ
  beatStarts: number[]; // 各ビートの開始 (シーン内のコマ)
};

export const BeatContext = createContext<BeatState>({
  sceneFrame: 0,
  beat: 0,
  beatFrame: 0,
  beatFrames: 1,
  beatStarts: [0],
});
export const useBeat = () => useContext(BeatContext);

// ビート b で出たものの出現度 (0..1)。b より前のビートなら 1
export function revealAt(state: BeatState, b: number, dur = 14, delay = 4) {
  if (state.beat > b) return 1;
  if (state.beat < b) return 0;
  return ramp(state.beatFrame, delay, dur);
}

// ビートごとに真偽が決まる状態 (強調など) を、切り替わりで滑らかにする
export function flagAt(state: BeatState, on: (beat: number) => boolean, dur = 8) {
  const now = on(state.beat);
  const prev = state.beat > 0 ? on(state.beat - 1) : false;
  const r = ramp(state.beatFrame, 0, dur);
  if (now && prev) return 1;
  if (now) return r;
  if (prev) return 1 - r;
  return 0;
}

// テキスト中の {表記|よみ} を表記にする (よみは音声合成にだけ使う)
export function displayText(text: string) {
  return text.replace(/\{([^|{}]+)\|[^{}]+\}/g, "$1");
}

// **強調** と `コード` を描き分ける
export const Rich: React.FC<{
  text: string;
  strong?: React.CSSProperties;
  code?: React.CSSProperties;
}> = ({ text, strong, code }) => {
  const parts = displayText(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith("**")) return <span key={i} style={strong}>{p.slice(2, -2)}</span>;
        if (p.startsWith("`")) return <span key={i} style={code}>{p.slice(1, -1)}</span>;
        return <React.Fragment key={i}>{p}</React.Fragment>;
      })}
    </>
  );
};

export const plain = (text: string) => displayText(text).replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");

// 決まった値から擬似乱数を作る (コマごとに同じ見た目にするため)
export function seeded(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function hashString(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) || 1;
}

// 文字列のおおよその幅 (全角は 1em、半角は 0.55em)
export function textWidth(text: string, fontSize: number) {
  let w = 0;
  for (const ch of text) w += ch.charCodeAt(0) < 0x2e80 ? 0.55 : 1;
  return w * fontSize;
}

export const pad2 = (n: number) => String(n).padStart(2, "0");
