// A. 手描きのホワイトボード風。線は rough.js で少し揺らし、マーカーの色で強調する。
import React, { useMemo } from "react";
import rough from "roughjs";
import { evolvePath } from "@remotion/paths";
import * as KleeOne from "@remotion/google-fonts/KleeOne";
import * as IBMPlexMono from "@remotion/google-fonts/IBMPlexMono";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { Theme, NodeProps, EdgeProps } from "../theme";
import { Rich, ramp, hashString, textWidth } from "../lib";

const C = {
  bg: "#fbfaf6",
  ink: "#24231f",
  muted: "#8c877b",
  accent: "#2258a8", // 青マーカー
  accent2: "#cf4430", // 赤マーカー
  highlight: "#ffd84a", // 黄色の蛍光ペン
  panel: "#ffffff",
};
const HAND = "Klee One";
const MONO = '"IBM Plex Mono", "Klee One"'; // 日本語は Klee One で出す

const gen = rough.generator();

type P = { d: string; stroke: string; strokeWidth: number; fill?: string };
function toPaths(drawable: ReturnType<typeof gen.rectangle>): P[] {
  return gen.toPaths(drawable).map((p) => ({ d: p.d, stroke: p.stroke, strokeWidth: p.strokeWidth, fill: p.fill }));
}

// 手描きの線を、描いていくように出す
const Drawn: React.FC<{ paths: P[]; progress: number; stroke?: string; width?: number; opacity?: number }> = ({
  paths,
  progress,
  stroke,
  width,
  opacity = 1,
}) => (
  <g opacity={opacity}>
    {paths.map((p, i) => {
      if (progress <= 0) return null;
      const ev = progress >= 1 ? null : evolvePath(progress, p.d);
      return (
        <path
          key={i}
          d={p.d}
          fill="none"
          stroke={stroke ?? (p.stroke === "none" ? C.ink : p.stroke)}
          strokeWidth={width ?? p.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={ev?.strokeDasharray}
          strokeDashoffset={ev?.strokeDashoffset}
        />
      );
    })}
  </g>
);

const roughOpts = (seed: number, extra: object = {}) => ({ seed, roughness: 1.3, bowing: 1.2, stroke: C.ink, strokeWidth: 3, ...extra });

function shapePaths(kind: NodeProps["node"]["kind"], x: number, y: number, w: number, h: number, seed: number): P[] {
  const l = x - w / 2;
  const t = y - h / 2;
  const o = roughOpts(seed);
  switch (kind) {
    case "actor": {
      const r = Math.min(w, h) * 0.17;
      return [
        ...toPaths(gen.circle(x, t + r + 4, r * 2, o)),
        ...toPaths(gen.linearPath([[x, t + r * 2 + 4], [x, t + h * 0.68]], o)),
        ...toPaths(gen.linearPath([[x - w * 0.28, t + h * 0.45], [x, t + h * 0.38], [x + w * 0.28, t + h * 0.45]], o)),
        ...toPaths(gen.linearPath([[x - w * 0.22, t + h], [x, t + h * 0.68], [x + w * 0.22, t + h]], o)),
      ];
    }
    case "db": {
      const ry = h * 0.14;
      return [
        ...toPaths(gen.ellipse(x, t + ry, w, ry * 2, o)),
        ...toPaths(gen.linearPath([[l, t + ry], [l, t + h - ry]], o)),
        ...toPaths(gen.linearPath([[l + w, t + ry], [l + w, t + h - ry]], o)),
        ...toPaths(gen.arc(x, t + h - ry, w, ry * 2, 0, Math.PI, false, o)),
      ];
    }
    case "queue": {
      const cells = 4;
      const out = toPaths(gen.rectangle(l, t, w, h, o));
      for (let i = 1; i < cells; i++) {
        const cx = l + (w * i) / cells;
        out.push(...toPaths(gen.line(cx, t + 6, cx, t + h - 6, roughOpts(seed + i, { strokeWidth: 2 }))));
      }
      return out;
    }
    case "cloud": {
      const pts: [number, number][] = [];
      const bumps = 9;
      for (let i = 0; i <= bumps; i++) {
        const a = (i / bumps) * Math.PI * 2;
        const r = 1 + 0.12 * Math.sin(i * 2.3);
        pts.push([x + (Math.cos(a) * w * r) / 2, y + (Math.sin(a) * h * r) / 2]);
      }
      return toPaths(gen.curve(pts, o));
    }
    case "doc": {
      const f = Math.min(w, h) * 0.22;
      return toPaths(gen.polygon([[l, t], [l + w - f, t], [l + w, t + f], [l + w, t + h], [l, t + h]], o)).concat(
        toPaths(gen.linearPath([[l + w - f, t], [l + w - f, t + f], [l + w, t + f]], o)),
      );
    }
    default:
      return toPaths(gen.rectangle(l, t, w, h, o));
  }
}

// 強調は黄色の蛍光ペンだけで表す (役割の色とは混ぜない)
const PULSE = "#e0a800";
const DASH: Record<EdgeProps["line"], string | undefined> = { sync: undefined, async: "12 12", logical: "2 10" };

const Node: React.FC<NodeProps> = ({ node, color, x, y, w, h, appear, highlight, pulse, seed }) => {
  const paths = useMemo(() => shapePaths(node.kind, x, y, w, h, seed), [node.kind, x, y, w, h, seed]);
  const fill = useMemo(
    () =>
      toPaths(
        gen.rectangle(x - w / 2 + 8, y - h / 2 + 8, w - 16, h - 16, {
          seed: seed + 7,
          roughness: 2.2,
          fill: C.highlight,
          fillStyle: "zigzag",
          hachureGap: 9,
          fillWeight: 7,
          stroke: "none",
        }),
      ).filter((p) => p.stroke !== "none" || p.fill),
    [x, y, w, h, seed],
  );
  const labelY = node.kind === "actor" ? y + h / 2 + 40 : y + (node.sub ? -6 : 10);
  return (
    <g>
      {highlight > 0 && (
        <g opacity={0.75}>
          <Drawn paths={fill} progress={highlight} stroke={C.highlight} width={9} />
        </g>
      )}
      <Drawn paths={paths} progress={appear} stroke={color} />
      {pulse > 0 && (
        <ellipse cx={x} cy={y} rx={(w / 2) * (1 + pulse * 0.25)} ry={(h / 2) * (1 + pulse * 0.25)} fill="none" stroke={PULSE} strokeWidth={4} opacity={pulse} />
      )}
      <g opacity={ramp(appear, 0.5, 0.5)}>
        <text x={x} y={labelY} textAnchor="middle" fontFamily={HAND} fontWeight={600} fontSize={40} fill={C.ink}>
          {node.label}
        </text>
        {node.sub && (
          <text x={x} y={labelY + 36} textAnchor="middle" fontFamily={HAND} fontSize={26} fill={C.muted}>
            {node.sub}
          </text>
        )}
      </g>
    </g>
  );
};

function arrowHead(points: [number, number][], size = 20): [number, number][][] {
  const [x2, y2] = points[points.length - 1];
  const [x1, y1] = points[points.length - 2];
  const a = Math.atan2(y2 - y1, x2 - x1);
  const wing = (s: number) => [x2 - size * Math.cos(a + s), y2 - size * Math.sin(a + s)] as [number, number];
  return [[wing(0.45), [x2, y2]], [wing(-0.45), [x2, y2]]];
}

const Edge: React.FC<EdgeProps> = ({ points, mid, label, line, appear, highlight, seed }) => {
  const color = "#57534a";
  const dash = DASH[line];
  const body = useMemo(
    () => toPaths(points.length > 2 ? gen.curve(points, roughOpts(seed, { roughness: 0.9, strokeWidth: 3 })) : gen.linearPath(points, roughOpts(seed, { roughness: 0.9 }))),
    [points, seed],
  );
  const head = useMemo(() => arrowHead(points).flatMap((seg, i) => toPaths(gen.linearPath(seg, roughOpts(seed + i + 3, { roughness: 0.6 })))), [points, seed]);
  return (
    <g>
      {highlight > 0 && (
        <g opacity={0.7 * highlight}>
          {body.map((p, i) => (
            <path key={i} d={p.d} fill="none" stroke={C.highlight} strokeWidth={16} strokeLinecap="round" />
          ))}
        </g>
      )}
      {dash ? (
        <g opacity={appear} strokeDasharray={dash}>
          {body.map((p, i) => (
            <path key={i} d={p.d} fill="none" stroke={color} strokeWidth={3.5} strokeLinecap="round" />
          ))}
        </g>
      ) : (
        <Drawn paths={body} progress={appear} stroke={color} />
      )}
      <Drawn paths={head} progress={ramp(appear, 0.85, 0.15)} stroke={color} />
      {label && (
        <text x={mid[0]} y={mid[1] - 16} textAnchor="middle" fontFamily={HAND} fontSize={28} fill={color} opacity={ramp(appear, 0.6, 0.4)}>
          {label}
        </text>
      )}
    </g>
  );
};

const Group: Theme["Group"] = ({ x, y, w, h, label, appear, highlight, seed }) => {
  const paths = useMemo(() => toPaths(gen.rectangle(x, y, w, h, roughOpts(seed, { roughness: 1.6, strokeWidth: 2, strokeLineDash: [14, 12] }))), [x, y, w, h, seed]);
  return (
    <g opacity={appear}>
      <g strokeDasharray="14 12">
        {paths.map((p, i) => (
          <path key={i} d={p.d} fill="none" stroke={C.muted} strokeWidth={highlight > 0.5 ? 4 : 2.5} />
        ))}
      </g>
      <text x={x + 18} y={y + 36} fontFamily={HAND} fontSize={26} fill={C.muted}>
        {label}
      </text>
    </g>
  );
};

const Token: Theme["Token"] = ({ x, y, label, opacity, color, scale }) => (
  <g opacity={opacity} transform={`translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})`}>
    <circle cx={x} cy={y} r={15} fill={color} />
    <circle cx={x + 1.5} cy={y - 1} r={17} fill="none" stroke={color} strokeWidth={2} />
    {label && (
      <g>
        <rect x={x - textWidth(label, 30) / 2 - 18} y={y - 74} width={textWidth(label, 30) + 36} height={48} rx={24} fill={C.panel} stroke={color} strokeWidth={2.5} />
        <text x={x} y={y - 40} textAnchor="middle" fontFamily={HAND} fontWeight={600} fontSize={30} fill={color}>
          {label}
        </text>
      </g>
    )}
  </g>
);

const Note: Theme["Note"] = ({ x, y, anchorX, anchorY, text, appear }) => {
  const w = Math.min(420, Math.max(220, [...text].length * 26 + 40));
  return (
    <g opacity={appear} transform={`rotate(-2 ${x} ${y})`}>
      <line x1={anchorX} y1={anchorY} x2={x} y2={y} stroke={C.muted} strokeWidth={2} strokeDasharray="4 8" strokeLinecap="round" />
      <rect x={x - w / 2} y={y - 40} width={w} height={80} fill="#fff3b0" />
      <rect x={x - w / 2} y={y - 40} width={w} height={10} fill="#00000010" />
      <text x={x} y={y + 12} textAnchor="middle" fontFamily={HAND} fontWeight={600} fontSize={28} fill={C.ink}>
        {text}
      </text>
    </g>
  );
};

// 赤ペンで引く下線
const Underline: React.FC<{ width: number; progress: number; seed: number; color?: string }> = ({ width, progress, seed, color = C.accent2 }) => {
  const paths = useMemo(() => toPaths(gen.curve([[0, 8], [width * 0.4, 2], [width, 10]], roughOpts(seed, { roughness: 1.6, strokeWidth: 5 }))), [width, seed]);
  return (
    <svg width={width + 20} height={24} style={{ overflow: "visible", display: "block" }}>
      <Drawn paths={paths} progress={progress} stroke={color} width={5} />
    </svg>
  );
};

const strong: React.CSSProperties = {
  background: `linear-gradient(transparent 58%, ${C.highlight}cc 58%)`,
  padding: "0 4px",
};
const code: React.CSSProperties = { fontFamily: MONO, fontSize: "0.85em", color: C.accent };

export const whiteboard: Theme = {
  name: "whiteboard",
  label: "A. 手描きホワイトボード",
  description: "手描きの揺れた線とマーカーの色。口頭で図を描きながら説明する雰囲気",
  colors: C,
  palette: ["#2258a8", "#2f7d4f", "#8a4fb0", "#b8632a", "#5f6b7a"],
  fonts: [
    { mod: KleeOne, weights: ["400", "600"] },
    { mod: IBMPlexMono, weights: ["500"] },
  ],
  family: { heading: HAND, body: HAND, mono: MONO },
  Background: () => (
    <AbsoluteFill
      style={{
        background: `radial-gradient(ellipse at 30% 20%, #ffffff 0%, ${C.bg} 60%, #f2f0ea 100%)`,
      }}
    >
    </AbsoluteFill>
  ),
  Chrome: ({ sceneIndex, sceneCount }) => (
    <div style={{ position: "absolute", top: 44, right: 64, fontFamily: HAND, fontSize: 28, color: C.muted }}>
      {sceneIndex + 1} / {sceneCount}
    </div>
  ),
  enter: (p) => ({ opacity: p, transform: `translateY(${(1 - p) * 14}px)` }),
  Title: ({ title, subtitle }) => {
    const p = ramp(useCurrentFrame(), 12, 26);
    return (
      <AbsoluteFill style={{ justifyContent: "center", padding: "0 200px", fontFamily: HAND, color: C.ink }}>
        <div style={{ fontSize: 34, color: C.accent, marginBottom: 24, fontWeight: 600 }}>きょうのはなし</div>
        <div style={{ fontSize: 112, fontWeight: 600, lineHeight: 1.2 }}>
          <Rich text={title} strong={strong} code={code} />
        </div>
        <div style={{ marginTop: 18 }}>
          <Underline width={720} progress={p} seed={hashString(title)} />
        </div>
        {subtitle && <div style={{ fontSize: 44, marginTop: 36, color: C.muted }}>{subtitle}</div>}
      </AbsoluteFill>
    );
  },
  Section: ({ title, kicker, number }) => {
    const p = ramp(useCurrentFrame(), 4, 22);
    return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "flex-start", padding: "0 220px", fontFamily: HAND, color: C.ink }}>
      <div style={{ display: "flex", alignItems: "center", gap: 48 }}>
        <svg width={190} height={190} style={{ overflow: "visible" }}>
          <Drawn paths={toPaths(gen.circle(95, 95, 170, roughOpts(number * 13, { stroke: C.accent2, strokeWidth: 5 })))} progress={p} stroke={C.accent2} width={5} />
          <text x={95} y={128} textAnchor="middle" fontFamily={HAND} fontWeight={600} fontSize={100} fill={C.accent2}>
            {number}
          </text>
        </svg>
        <div>
          {kicker && <div style={{ fontSize: 34, color: C.muted, marginBottom: 12 }}>{kicker}</div>}
          <div style={{ fontSize: 92, fontWeight: 600 }}>{title}</div>
        </div>
      </div>
    </AbsoluteFill>
    );
  },
  Statement: ({ text, note, compact, children }) =>
    compact ? (
      <AbsoluteFill style={{ justifyContent: "center", padding: "120px 150px 190px", gap: 26, fontFamily: HAND, color: C.ink }}>
        <div>
          <div style={{ fontSize: 54, fontWeight: 600, lineHeight: 1.35 }}>
            <Rich text={text} strong={strong} code={code} />
          </div>
          {note && <div style={{ fontSize: 30, color: C.muted, marginTop: 10 }}>{note}</div>}
        </div>
        {children}
      </AbsoluteFill>
    ) : (
      <AbsoluteFill style={{ justifyContent: "center", padding: "0 220px", fontFamily: HAND, color: C.ink }}>
        <div style={{ fontSize: 84, fontWeight: 600, lineHeight: 1.45 }}>
          <Rich text={text} strong={strong} code={code} />
        </div>
        {note && <div style={{ fontSize: 38, color: C.muted, marginTop: 40 }}>{note}</div>}
      </AbsoluteFill>
    ),
  Heading: ({ text, appear }) => (
    <div style={{ fontFamily: HAND, color: C.ink }}>
      <div style={{ fontSize: 64, fontWeight: 600, opacity: ramp(appear, 0, 0.6) }}>{text}</div>
      <div style={{ marginTop: 6 }}>
        <Underline width={Math.min(900, [...text].length * 64)} progress={appear} seed={hashString(text)} />
      </div>
    </div>
  ),
  BulletMark: ({ index, active }) => (
    <svg width={44} height={44} style={{ overflow: "visible", flexShrink: 0, marginTop: 10 }}>
      <Drawn
        paths={toPaths(gen.circle(22, 22, 30, roughOpts(index * 31 + 5, { strokeWidth: 3 })))}
        progress={1}
        stroke={active ? C.accent2 : C.accent}
        width={3}
      />
    </svg>
  ),
  ImageFrame: ({ caption, active, width, height, maxWidth, children }) => (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "fit-content",
        maxWidth,
        background: C.panel,
        border: `3px solid ${active ? C.accent : C.ink}`,
        borderRadius: 10,
        padding: 10,
        boxShadow: active ? `0 0 0 5px ${C.highlight}99` : "5px 5px 0 #24231f1a",
      }}
    >
      <div style={{ position: "relative", width, height, overflow: "hidden", borderRadius: 6, background: "#f2f0ea" }}>
        {children}
      </div>
      {caption && (
        <div
          style={{
            marginTop: 10,
            maxWidth: maxWidth - 26,
            fontFamily: HAND,
            fontWeight: 600,
            fontSize: 24,
            lineHeight: 1.3,
            color: active ? C.accent : C.ink,
            textAlign: "center",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {caption}
        </div>
      )}
    </div>
  ),
  Caption: ({ text, opacity }) => (
    <div
      style={{
        opacity,
        fontFamily: HAND,
        fontWeight: 600,
        fontSize: 42,
        color: C.ink,
        background: "#ffffffe6",
        padding: "14px 34px",
        borderRadius: 10,
        border: `2px solid ${C.ink}22`,
      }}
    >
      {text}
    </div>
  ),
  Node,
  Edge,
  Group,
  Token,
  Note,
  code: { bg: "#ffffff", ink: C.ink, dim: "#b9b4a8", lineBg: `${C.highlight}88`, gutter: C.muted, radius: 10, border: `3px solid ${C.ink}` },
  compare: { panelBg: "#ffffffcc", border: `3px dashed ${C.ink}55`, titleColor: C.accent, radius: 12 },
};

