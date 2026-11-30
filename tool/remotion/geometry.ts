// 図の座標計算。図は 1600 x 760 の座標系で書く。
import type { LineKind, NodeKind } from "./theme";

// 一枚絵の配置。TSX の layout() に書く
export type BoxSpec = { label: string; sub?: string; kind?: NodeKind; role: string; x: number; y: number; w?: number; h?: number };
export type ArrowSpec = { from: string; to: string; kind?: LineKind; label?: string; route?: "straight" | "elbow"; bend?: number };
export type GroupSpec = { label: string; x: number; y: number; w: number; h: number }; // x, y は左上
export type Layout = {
  boxes: Record<string, BoxSpec>;
  arrows?: Record<string, ArrowSpec>;
  groups?: Record<string, GroupSpec>;
};

export const CANVAS_W = 1600;
export const CANVAS_H = 760;

export type Rect = { x: number; y: number; w: number; h: number }; // x, y は中心

const DEFAULT_SIZE: Record<NodeKind, [number, number]> = {
  box: [260, 116],
  actor: [150, 160],
  db: [210, 150],
  queue: [270, 100],
  cloud: [290, 160],
  doc: [190, 220],
};

export function nodeRect(n: BoxSpec): Rect {
  const [w, h] = DEFAULT_SIZE[n.kind ?? "box"];
  return { x: n.x, y: n.y, w: n.w ?? w, h: n.h ?? h };
}

// 中心から (tx, ty) へ向かう線が矩形の縁と交わる点
function borderPoint(r: Rect, tx: number, ty: number, gap = 10): [number, number] {
  const dx = tx - r.x;
  const dy = ty - r.y;
  if (dx === 0 && dy === 0) return [r.x, r.y];
  const hw = r.w / 2 + gap;
  const hh = r.h / 2 + gap;
  const s = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
  return [r.x + dx * s, r.y + dy * s];
}

export type EdgeGeom = {
  d: string;
  points: [number, number][]; // 折れ線の頂点 (手描き風の線に使う)
  mid: [number, number]; // ラベルの位置
};

export function edgeGeom(e: ArrowSpec, boxes: Record<string, BoxSpec>): EdgeGeom {
  const a = nodeRect(boxes[e.from]);
  const b = nodeRect(boxes[e.to]);
  if (e.route === "elbow") {
    const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    let pts: [number, number][];
    if (horizontal) {
      const mx = (a.x + b.x) / 2;
      const s = borderPoint(a, mx, a.y);
      const t = borderPoint(b, mx, b.y);
      pts = [s, [mx, s[1]], [mx, t[1]], t];
    } else {
      const my = (a.y + b.y) / 2;
      const s = borderPoint(a, a.x, my);
      const t = borderPoint(b, b.x, my);
      pts = [s, [s[0], my], [t[0], my], t];
    }
    const d = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
    const mid: [number, number] = [(pts[1][0] + pts[2][0]) / 2, (pts[1][1] + pts[2][1]) / 2];
    return { d, points: pts, mid };
  }
  const s = borderPoint(a, b.x, b.y);
  const t = borderPoint(b, a.x, a.y);
  const bend = e.bend ?? 0;
  if (bend !== 0) {
    const mx = (s[0] + t[0]) / 2;
    const my = (s[1] + t[1]) / 2;
    const len = Math.hypot(t[0] - s[0], t[1] - s[1]) || 1;
    const nx = -(t[1] - s[1]) / len;
    const ny = (t[0] - s[0]) / len;
    const c: [number, number] = [mx + nx * bend * 2, my + ny * bend * 2];
    const d = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} Q ${c[0].toFixed(1)} ${c[1].toFixed(1)} ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
    const mid: [number, number] = [mx + nx * bend, my + ny * bend];
    // 手描き用の折れ線は二次ベジェを分割して作る
    const points: [number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      points.push([
        (1 - u) * (1 - u) * s[0] + 2 * (1 - u) * u * c[0] + u * u * t[0],
        (1 - u) * (1 - u) * s[1] + 2 * (1 - u) * u * c[1] + u * u * t[1],
      ]);
    }
    return { d, points, mid };
  }
  return {
    d: `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} L ${t[0].toFixed(1)} ${t[1].toFixed(1)}`,
    points: [s, t],
    mid: [(s[0] + t[0]) / 2, (s[1] + t[1]) / 2],
  };
}

export type Camera = { cx: number; cy: number; scale: number };

type Box = { l: number; t: number; r: number; b: number };

function boxesOf(layout: Layout, ids?: string[]): Box[] {
  const out: Box[] = [];
  for (const [id, n] of Object.entries(layout.boxes)) {
    if (ids && !ids.includes(id)) continue;
    const r = nodeRect(n);
    // actor はラベルが下に出る
    out.push({ l: r.x - r.w / 2, t: r.y - r.h / 2, r: r.x + r.w / 2, b: r.y + r.h / 2 + (n.kind === "actor" ? 50 : 0) });
  }
  for (const [gid, g] of Object.entries(layout.groups ?? {})) {
    if (ids && !ids.includes(gid)) continue;
    out.push({ l: g.x, t: g.y - 40, r: g.x + g.w, b: g.y + g.h });
  }
  return out;
}

function fit(boxes: Box[], pad: number): Camera & { fit: number } {
  const l = Math.min(...boxes.map((r) => r.l)) - pad;
  const t = Math.min(...boxes.map((r) => r.t)) - pad;
  const r = Math.max(...boxes.map((x) => x.r)) + pad;
  const b = Math.max(...boxes.map((x) => x.b)) + pad;
  const f = Math.min(CANVAS_W / (r - l), CANVAS_H / (b - t));
  return { cx: (l + r) / 2, cy: (t + b) / 2, scale: f, fit: f };
}

// 図の全体が収まるカメラ。座標をどこに書いても画面いっぱいに見せる
export function homeCamera(layout: Layout): Camera {
  const boxes = boxesOf(layout);
  if (boxes.length === 0) return { cx: CANVAS_W / 2, cy: CANVAS_H / 2, scale: 1 };
  const c = fit(boxes, 70);
  return { cx: c.cx, cy: c.cy, scale: Math.min(1.6, Math.max(0.6, c.fit)) };
}

// focus の対象が収まるようにカメラを決める。zoom は全体表示からの倍率
export function cameraFor(layout: Layout, on: string[], zoom?: number): Camera {
  const home = homeCamera(layout);
  const boxes = boxesOf(layout, on);
  if (boxes.length === 0) return home;
  const c = fit(boxes, 90);
  const scale = Math.max(home.scale, Math.min(home.scale * (zoom ?? 1.6), c.fit));
  return { cx: c.cx, cy: c.cy, scale };
}

export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
  return { cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t, scale: a.scale + (b.scale - a.scale) * t };
}

// カメラを SVG の transform にする (図の座標系の中で)
export function cameraTransform(c: Camera) {
  return `translate(${CANVAS_W / 2} ${CANVAS_H / 2}) scale(${c.scale}) translate(${-c.cx} ${-c.cy})`;
}
