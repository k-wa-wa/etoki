// 一枚絵の部品集。素材の scenes/*.tsx は `import { ... } from "explainer"` でこれを読む。
// 色・書体・線の描き方はテーマが決める。TSX の側は配置 (layout) と、いつ何が動くかだけを書く。
import React, { createContext, useContext, useMemo } from "react";
import { Easing, getRemotionEnvironment } from "remotion";
import { getLength, getPointAtLength } from "@remotion/paths";
import type { Theme, LineKind } from "./theme";
import type { Video } from "../src/schema";
import {
  CANVAS_H,
  CANVAS_W,
  cameraFor,
  cameraTransform,
  edgeGeom,
  homeCamera,
  lerpCamera,
  nodeRect,
  type Camera,
  type Layout,
} from "./geometry";
import { TOP, bottomFor, clamp01, hashString, ramp, textWidth, useBeat } from "./lib";

export type { Layout, BoxSpec, ArrowSpec, GroupSpec } from "./geometry";
export { ramp };

// ---- シーンから渡される前提 ----

export type KitEnv = { theme: Theme; video: Video; sceneId: string; heading: boolean; subtitles: boolean };
export const KitEnvContext = createContext<KitEnv | null>(null);
const useEnv = () => {
  const env = useContext(KitEnvContext);
  if (!env) throw new Error("explainer の部品は一枚絵のシーン (type: custom) の中でだけ使える");
  return env;
};

// 役割の色。video.yaml の roles に書いた順に、テーマのパレットから 1 色ずつ割り当てる
export function roleColor(env: KitEnv, role: string): string {
  const keys = Object.keys(env.video.roles);
  const i = keys.indexOf(role);
  if (i < 0) throw new Error(`role "${role}" が video.yaml の roles に無い (${keys.join(", ") || "roles が空"})`);
  const palette = env.theme.palette;
  if (i >= palette.length) throw new Error(`roles は ${palette.length} 個まで (テーマの色の数)`);
  return palette[i];
}

// 部品で表せない絵を自分で描くときの色。テーマの色だけを使う
export function useColors() {
  const env = useEnv();
  const c = env.theme.colors;
  return {
    ink: c.ink, // 文字・線
    muted: c.muted, // 補助
    background: c.bg,
    panel: c.panel,
    highlight: c.highlight, // 強調 (今の話題だけに使う)
    role: (id: string) => roleColor(env, id), // 役割の色
  };
}

// ---- 配置 ----

// 配置を宣言する。配置は最後まで動かさない (要素は show で出し入れする)
export function layout<L extends Layout>(l: L): L {
  return l;
}

// ---- 時間 ----

const easeInOut = Easing.inOut(Easing.cubic);

// 前のステップの値から今のステップの値へ移るもの (カメラ・注目)
export type Tracked<T> = { prev: T; cur: T; t: number };

export type Step = {
  step: number; // 今のステップ (0 から)
  frame: number; // 今のステップに入ってからのコマ
  frames: number; // 今のステップの長さ (コマ)
  // ステップ n で現れる: n より前は 0、n の頭で 0→1、後は 1
  at: (n: number, dur?: number) => number;
  // ステップ n で消える: n より前は 1、n の頭で 1→0、後は 0
  until: (n: number, dur?: number) => number;
  // 指定したステップの間だけ 1 (切り替わりは滑らか)
  on: (steps: number | number[]) => number;
  // ステップ n の頭で 0→1→0 と一瞬光る (状態が変わった合図)
  flash: (n: number) => number;
  // ステップごとの値。書いた中で、今のステップ以下で一番近いものを返す
  pick: <T>(map: Record<number, T>) => T | undefined;
  // pick と同じだが、前のステップの値から滑らかに移る (Canvas の camera・focus に渡す)
  track: <T>(map: Record<number, T>) => Tracked<T | undefined>;
};

export function useStep(): Step {
  const b = useBeat();
  return useMemo(() => {
    const pickAt = <T,>(map: Record<number, T>, step: number): T | undefined => {
      let best: number | undefined;
      for (const k of Object.keys(map).map(Number)) if (k <= step && (best === undefined || k > best)) best = k;
      return best === undefined ? undefined : map[best];
    };
    const flag = (set: Set<number>, step: number) => set.has(step);
    return {
      step: b.beat,
      frame: b.beatFrame,
      frames: b.beatFrames,
      at: (n, dur = 14) => (b.beat > n ? 1 : b.beat < n ? 0 : ramp(b.beatFrame, 2, dur)),
      until: (n, dur = 10) => (b.beat < n ? 1 : b.beat > n ? 0 : 1 - ramp(b.beatFrame, 0, dur)),
      on: (steps) => {
        const set = new Set(Array.isArray(steps) ? steps : [steps]);
        const now = flag(set, b.beat);
        const prev = b.beat > 0 && flag(set, b.beat - 1);
        const r = ramp(b.beatFrame, 0, 8);
        return now && prev ? 1 : now ? r : prev ? 1 - r : 0;
      },
      flash: (n) => (b.beat !== n ? 0 : Math.sin(Math.PI * clamp01(b.beatFrame / 16))),
      pick: (map) => pickAt(map, b.beat),
      track: (map) => ({
        prev: b.beat > 0 ? pickAt(map, b.beat - 1) : pickAt(map, b.beat),
        cur: pickAt(map, b.beat),
        t: ramp(b.beatFrame, 0, 22, easeInOut),
      }),
    };
  }, [b.beat, b.beatFrame, b.beatFrames]);
}

// ---- 絵 ----

type CanvasCtx = { env: KitEnv; layout: Layout; dim: (id: string) => number };
const CanvasContext = createContext<CanvasCtx | null>(null);
const useCanvas = () => {
  const c = useContext(CanvasContext);
  if (!c) throw new Error("Box・Arrow・Token などは <Canvas> の中に置く");
  return c;
};

export type CameraTarget = "all" | { on: string[]; zoom?: number };

// 一枚絵の土台。座標は 1600 x 760。凡例は自動で出る
export const Canvas: React.FC<{
  layout: Layout;
  camera?: Tracked<CameraTarget | undefined>;
  focus?: Tracked<string[] | null | undefined>; // ここに挙げたもの以外を薄くする
  legend?: boolean;
  children?: React.ReactNode;
}> = ({ layout: l, camera, focus, legend = true, children }) => {
  const env = useEnv();
  validate(env, l);
  const home = useMemo(() => homeCamera(l), [l]);
  const toCam = (c: CameraTarget | undefined): Camera => (!c || c === "all" ? home : cameraFor(l, c.on, c.zoom));
  const cam = camera ? lerpCamera(toCam(camera.prev), toCam(camera.cur), camera.t) : home;
  const dim = (id: string) => {
    if (!focus) return 1;
    const level = (f: string[] | null | undefined) => (!f || f.includes(id) ? 1 : 0.28);
    return level(focus.prev) + (level(focus.cur) - level(focus.prev)) * focus.t;
  };

  const top = env.heading ? TOP + 130 : TOP;
  const availH = 1080 - top - bottomFor(env.subtitles) + 40;
  const scale = Math.min((1920 - 2 * 120) / CANVAS_W, availH / CANVAS_H);
  const left = (1920 - CANVAS_W * scale) / 2;

  return (
    <CanvasContext.Provider value={{ env, layout: l, dim }}>
      <svg
        width={CANVAS_W * scale}
        height={CANVAS_H * scale}
        viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
        style={{ position: "absolute", left, top, overflow: "hidden" }}
      >
        <g transform={cameraTransform(cam)}>{children}</g>
        {legend && <Legend />}
      </svg>
    </CanvasContext.Provider>
  );
};

function validate(env: KitEnv, l: Layout) {
  for (const [id, b] of Object.entries(l.boxes)) {
    roleColor(env, b.role); // 無ければ投げる
    if (b.x < 0 || b.x > CANVAS_W || b.y < 0 || b.y > CANVAS_H) throw new Error(`box ${id} が 1600x760 の外にある`);
  }
  for (const [id, a] of Object.entries(l.arrows ?? {})) {
    for (const end of [a.from, a.to]) if (!l.boxes[end]) throw new Error(`arrow ${id} の端 ${end} が boxes に無い`);
  }
}

// 箱。layout の boxes の id で指す。label・sub・role を変えると、その場で見た目が切り替わる
export const Box: React.FC<{
  id: string;
  show?: number;
  highlight?: number;
  flash?: number; // 状態が変わった合図 (useStep().flash(n))
  label?: string;
  sub?: string;
  role?: string;
}> = ({ id, show, highlight = 0, flash = 0, label, sub, role }) => {
  const { env, layout: l, dim } = useCanvas();
  const s = useStep();
  const spec = l.boxes[id];
  if (!spec) throw new Error(`Box ${id} が layout の boxes に無い`);
  const r = nodeRect(spec);
  const { theme } = env;
  return (
    <g opacity={dim(id)}>
      <theme.Node
        node={{ id, kind: spec.kind ?? "box", label: label ?? spec.label, sub: sub ?? spec.sub }}
        color={roleColor(env, role ?? spec.role)}
        {...r}
        appear={show ?? s.at(0)}
        highlight={highlight}
        pulse={flash}
        seed={hashString(env.sceneId + id)}
      />
    </g>
  );
};

// 矢印。layout の arrows の id で指す
export const Arrow: React.FC<{ id: string; show?: number; highlight?: number; label?: string }> = ({ id, show, highlight = 0, label }) => {
  const { env, layout: l, dim } = useCanvas();
  const s = useStep();
  const spec = l.arrows?.[id];
  if (!spec) throw new Error(`Arrow ${id} が layout の arrows に無い`);
  const g = useMemo(() => edgeGeom(spec, l.boxes), [spec, l.boxes]);
  return (
    <g opacity={dim(id)}>
      <env.theme.Edge
        d={g.d}
        points={g.points}
        mid={g.mid}
        label={label ?? spec.label}
        line={spec.kind ?? "sync"}
        appear={show ?? s.at(0)}
        highlight={highlight}
        seed={hashString(id)}
      />
    </g>
  );
};

// 囲み。layout の groups の id で指す
export const Group: React.FC<{ id: string; show?: number; highlight?: number }> = ({ id, show, highlight = 0 }) => {
  const { env, layout: l, dim } = useCanvas();
  const s = useStep();
  const spec = l.groups?.[id];
  if (!spec) throw new Error(`Group ${id} が layout の groups に無い`);
  return (
    <g opacity={dim(id)}>
      <env.theme.Group {...spec} appear={show ?? s.at(0)} highlight={highlight} seed={hashString(id)} />
    </g>
  );
};

// 動く物 (リクエスト・データ・トークンなど)。1 つのステップで 1 本の矢印に沿って動く
export const Token: React.FC<{
  step: number; // 動くステップ
  along?: string; // 沿って動く矢印の id
  at?: string; // 動かずに箱に置かれている物 (保存されたデータなど) は箱の id
  reverse?: boolean; // 矢印を逆向きにたどる
  label?: string; // 何が動いているか (例: "GET /users")
  was?: string; // 前の状態のラベル。ステップの頭で、その場で label に切り替わる
  role?: string; // 色。省略すると出発点の箱の役割
  start?: "spawn" | "continue"; // spawn: 出発点で生まれる / continue: 前のステップで留まっていた物が動き出す
  end?: "consume" | "keep" | "pass"; // consume: 届いた先で消える / keep: 届いた先に留まる / pass: 届いて薄れる
  until?: number; // keep・at のとき、このステップの頭で消える (省略: keep は次のステップの頭まで、at は最後まで。keep で最後まで残すなら Infinity)
  seq?: [number, number]; // 同じステップで複数動かすときの [何番目, 全部で何個]。並行の見せ場だけに使う
}> = ({ step, along, at, reverse, label, was, role, start = "spawn", end = "consume", until, seq = [0, 1] }) => {
  const { env, layout: l } = useCanvas();
  const b = useBeat();
  const { theme } = env;
  // 箱に置かれている物
  if (at) {
    const box = l.boxes[at];
    if (!box) throw new Error(`Token の at ${at} が boxes に無い`);
    const r = nodeRect(box);
    const appear = b.beat > step ? 1 : b.beat < step ? 0 : ramp(b.beatFrame, 4, 12);
    const gone = until !== undefined && b.beat >= until ? (b.beat > until ? 1 : ramp(b.beatFrame, 0, 10)) : 0;
    const visible = appear * (1 - gone);
    if (visible <= 0) return null;
    return (
      <theme.Token
        x={r.x + r.w / 2 - 10}
        y={r.y - r.h / 2 + 10}
        label={label}
        opacity={visible}
        scale={0.6 + 0.4 * appear}
        color={roleColor(env, role ?? box.role)}
      />
    );
  }
  if (!along) throw new Error("Token には along か at を書く");
  const spec = l.arrows?.[along];
  if (!spec) throw new Error(`Token の along ${along} が arrows に無い`);
  const g = edgeGeom(spec, l.boxes);
  const len = getLength(g.d);
  const origin = reverse ? spec.to : spec.from;
  const dest = reverse ? spec.from : spec.to;
  const color = roleColor(env, role ?? l.boxes[origin].role);
  const pointAt = (t: number) => getPointAtLength(g.d, len * (reverse ? 1 - t : t)) ?? { x: 0, y: 0 };

  // 留まっている間 (keep の後)。keepUntil のステップの頭で消え、continue の Token に引き継ぐ
  const keepUntil = until ?? step + 1;
  if (b.beat > step) {
    if (end !== "keep" || b.beat >= keepUntil) return null;
    const p = pointAt(1);
    return <theme.Token x={p.x} y={p.y} label={label} opacity={1} scale={1} color={color} />;
  }
  if (b.beat < step) return null;

  // このステップで動く
  // 動きはセリフの間に収める。状態が変わるときは、先にその場で切り替わってから動き出す
  const [i, n] = seq;
  const lead = was !== undefined ? 28 : 8;
  const usable = Math.max(24, b.beatFrames - lead - 20);
  const slot = usable / n;
  const t0 = lead + i * slot;
  const dur = Math.min(150, Math.max(20, slot * 0.8));
  const t = ramp(b.beatFrame, t0, dur, easeInOut);
  const p = pointAt(t);
  const born = start === "spawn" ? ramp(b.beatFrame, t0 - 8, 8) : 1;
  const after = b.beatFrame - (t0 + dur);
  let opacity = start === "spawn" ? born : 1;
  let scale = start === "spawn" ? 0.3 + 0.7 * born : 1;
  if (after > 0 && end === "consume") {
    const k = ramp(after, 0, 10);
    opacity *= 1 - k;
    scale *= 1 - 0.8 * k;
  }
  if (after > 0 && end === "pass") opacity *= 1 - ramp(after, 6, 10);
  // 状態の切り替え: ステップの頭で was から label へ
  const switching = was !== undefined && b.beatFrame < t0;
  const shown = switching ? (b.beatFrame < t0 / 2 ? was : label) : label;
  // 届いた先が一瞬光る
  const arrive = after >= 0 && after < 14 ? 1 - after / 14 : 0;
  const destRect = nodeRect(l.boxes[dest]);
  return (
    <g>
      {arrive > 0 && (
        <rect
          x={destRect.x - destRect.w / 2 - 12 * arrive}
          y={destRect.y - destRect.h / 2 - 12 * arrive}
          width={destRect.w + 24 * arrive}
          height={destRect.h + 24 * arrive}
          rx={12}
          fill="none"
          stroke={color}
          strokeWidth={3}
          opacity={arrive * 0.8}
        />
      )}
      {opacity > 0 && <theme.Token x={p.x} y={p.y} label={shown} opacity={opacity} scale={scale} color={color} />}
    </g>
  );
};

// 注記。箱のそばの空いている側に出る
export const Note: React.FC<{ on: string; text: string; show?: number }> = ({ on, text, show = 1 }) => {
  const { env, layout: l } = useCanvas();
  const box = l.boxes[on];
  if (!box) throw new Error(`Note の on ${on} が boxes に無い`);
  if (show <= 0) return null;
  const p = placeNote(l, on, text);
  return <env.theme.Note x={p.x} y={p.y} anchorX={p.ax} anchorY={p.ay} text={text} appear={show} />;
};

function placeNote(l: Layout, id: string, text: string) {
  const r = nodeRect(l.boxes[id]);
  const w = Math.min(460, [...text].length * 30 + 60);
  const h = 90;
  const gap = 40;
  const others = Object.entries(l.boxes)
    .filter(([k]) => k !== id)
    .map(([, b]) => nodeRect(b));
  const candidates = [
    { x: r.x + r.w / 2 + gap + w / 2, y: r.y, ax: r.x + r.w / 2, ay: r.y },
    { x: r.x - r.w / 2 - gap - w / 2, y: r.y, ax: r.x - r.w / 2, ay: r.y },
    { x: r.x, y: r.y - r.h / 2 - gap - h / 2, ax: r.x, ay: r.y - r.h / 2 },
    { x: r.x, y: r.y + r.h / 2 + gap + h / 2, ax: r.x, ay: r.y + r.h / 2 },
  ];
  const overlap = (c: { x: number; y: number }) =>
    others.reduce((n, o) => {
      const dx = Math.max(0, Math.min(c.x + w / 2, o.x + o.w / 2) - Math.max(c.x - w / 2, o.x - o.w / 2));
      const dy = Math.max(0, Math.min(c.y + h / 2, o.y + o.h / 2) - Math.max(c.y - h / 2, o.y - o.h / 2));
      return n + dx * dy;
    }, 0);
  return candidates.reduce((best, c) => (overlap(c) < overlap(best) ? c : best));
}

// 凡例。layout で使っている役割と線の種類を、図の左下に出す
const LINE_LABEL: Record<LineKind, string> = { sync: "呼び出し", async: "非同期・通知", logical: "つながり" };
const LINE_DASH: Record<LineKind, string | undefined> = { sync: undefined, async: "10 8", logical: "2 7" };

const Legend: React.FC = () => {
  const { env, layout: l } = useCanvas();
  const roles = [...new Set(Object.values(l.boxes).map((b) => b.role))];
  const lines = [...new Set(Object.values(l.arrows ?? {}).map((a) => a.kind ?? "sync"))];
  const { theme } = env;
  const fs = 26;
  const rowH = 38;
  const items: { key: string; draw: (x: number, y: number) => React.ReactNode; text: string }[] = [
    ...roles.map((r) => ({
      key: `r-${r}`,
      text: env.video.roles[r]?.label ?? r,
      draw: (x: number, y: number) => <rect x={x} y={y - 11} width={22} height={22} rx={4} fill="none" stroke={roleColor(env, r)} strokeWidth={3.5} />,
    })),
    // 呼び出しだけなら線の凡例は出さない
    ...(lines.length > 1 || lines[0] !== "sync"
      ? lines.map((k) => ({
          key: `l-${k}`,
          text: LINE_LABEL[k],
          draw: (x: number, y: number) => <line x1={x - 4} y1={y} x2={x + 22} y2={y} stroke={theme.colors.muted} strokeWidth={3} strokeDasharray={LINE_DASH[k]} />,
        }))
      : []),
  ];
  if (items.length === 0) return null;
  const width = Math.max(...items.map((it) => textWidth(it.text, fs))) + 62;
  const height = items.length * rowH + 16;
  const x0 = 12;
  const y0 = CANVAS_H - height - 8;
  return (
    <g opacity={ramp(useBeat().sceneFrame, 6, 14)}>
      <rect x={x0} y={y0} width={width} height={height} rx={8} fill={theme.colors.panel} opacity={0.85} stroke={theme.colors.muted} strokeOpacity={0.35} />
      {items.map((it, i) => {
        const y = y0 + 8 + rowH * i + rowH / 2;
        return (
          <g key={it.key}>
            {it.draw(x0 + 16, y)}
            <text x={x0 + 54} y={y + 9} fontFamily={theme.family.body} fontSize={fs} fill={theme.colors.ink}>
              {it.text}
            </text>
          </g>
        );
      })}
    </g>
  );
};

// 一枚絵の TSX が壊れていても、レビュー画面ではその場に誤りを出す (書き出しでは止める)
export class SceneErrorBoundary extends React.Component<{ file: string; children: React.ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      if (getRemotionEnvironment().isRendering) throw this.state.error;
      return <SceneError file={this.props.file} message={this.state.error.message} />;
    }
    return this.props.children;
  }
}

export const SceneError: React.FC<{ file: string; message: string }> = ({ file, message }) => (
  <div
    style={{
      position: "absolute",
      left: 150,
      right: 150,
      top: 360,
      padding: 32,
      border: "4px solid #c0392b",
      background: "#fff5f3",
      color: "#7a1f15",
      fontFamily: "monospace",
      fontSize: 30,
      whiteSpace: "pre-wrap",
    }}
  >
    {file}
    {"\n"}
    {message}
  </div>
);
