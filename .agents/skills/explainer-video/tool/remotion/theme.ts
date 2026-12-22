// テーマが持つもの。色と書体に加え、図の部品やスライドの組み方までテーマごとに決める。
// エージェントは中身 (video.yaml と一枚絵の TSX) だけを書き、見た目はここで固定する。
import type React from "react";
import type { ThemeName, Video } from "../src/schema";

export const nodeKinds = ["box", "actor", "db", "queue", "cloud", "doc"] as const;
export type NodeKind = (typeof nodeKinds)[number];
export type LineKind = "sync" | "async" | "logical"; // 実線・破線・点線

export type FontModule = {
  loadFont: (style?: any, options?: any) => { fontFamily: string; waitUntilDone: () => Promise<unknown> };
  getInfo: () => { fontFamily: string; unicodeRanges: Record<string, string> };
};
export type FontSpec = { mod: FontModule; weights: string[] };

export type NodeProps = {
  node: { kind: NodeKind; label: string; sub?: string; id: string };
  color: string; // 役割の色
  x: number; // 中心
  y: number;
  w: number;
  h: number;
  appear: number; // 0..1
  highlight: number; // 0..1
  pulse: number; // パケットが届いた瞬間の 0..1..0
  seed: number;
};
export type EdgeProps = {
  d: string;
  points: [number, number][];
  mid: [number, number];
  label?: string;
  line: LineKind;
  appear: number;
  highlight: number;
  seed: number;
};
export type GroupProps = { x: number; y: number; w: number; h: number; label: string; appear: number; highlight: number; seed: number };
export type TokenProps = { x: number; y: number; label?: string; opacity: number; color: string; scale: number };
export type NoteProps = { x: number; y: number; anchorX: number; anchorY: number; text: string; appear: number };
export type ChromeProps = { video: Video; sceneIndex: number; sceneCount: number; sceneId: string };
export type ImageFrameProps = {
  caption?: string;
  active?: boolean;
  width: number;
  height: number;
  maxWidth: number;
  children: React.ReactNode;
};

export type Theme = {
  name: ThemeName;
  label: string;
  description: string;
  colors: {
    bg: string;
    ink: string;
    muted: string;
    accent: string;
    accent2: string;
    highlight: string;
    panel: string;
  };
  // 一枚絵の役割 (持ち主) の色。強調色 (colors.highlight) とは別の色にする
  palette: string[];
  fonts: FontSpec[];
  family: { heading: string; body: string; mono: string };
  Background: React.FC;
  Chrome: React.FC<ChromeProps>;
  enter: (p: number) => React.CSSProperties;
  Title: React.FC<{ title: string; subtitle?: string; video: Video }>;
  Section: React.FC<{ title: string; kicker?: string; number: number }>;
  Statement: React.FC<{ text: string; note?: string; compact?: boolean; children?: React.ReactNode }>;
  Heading: React.FC<{ text: string; appear: number; number: number }>;
  BulletMark: React.FC<{ index: number; active: boolean; appear: number }>;
  ImageFrame: React.FC<ImageFrameProps>;
  Caption: React.FC<{ text: string; opacity: number }>;
  Node: React.FC<NodeProps>;
  Edge: React.FC<EdgeProps>;
  Group: React.FC<GroupProps>;
  Token: React.FC<TokenProps>;
  Note: React.FC<NoteProps>;
  code: { bg: string; ink: string; dim: string; lineBg: string; gutter: string; radius: number; border: string };
  compare: { panelBg: string; border: string; titleColor: string; radius: number };
};
