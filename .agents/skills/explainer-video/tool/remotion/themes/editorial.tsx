// B. 雑誌の紙面風。明朝の大きな見出し、強いグリッド、差し色は朱の 1 色だけ。
import React from "react";
import * as ShipporiMinchoB1 from "@remotion/google-fonts/ShipporiMinchoB1";
import * as ZenKakuGothicNew from "@remotion/google-fonts/ZenKakuGothicNew";
import * as IBMPlexMono from "@remotion/google-fonts/IBMPlexMono";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { Theme, NodeProps, EdgeProps } from "../theme";
import { Rich, ramp, pad2, textWidth } from "../lib";

const C = {
  bg: "#eee8db",
  ink: "#1b1a17",
  muted: "#7a7368",
  accent: "#c7432b", // 朱
  accent2: "#1b1a17",
  highlight: "#c7432b",
  panel: "#f7f3ea",
};
const SERIF = "Shippori Mincho BOne";
const SANS = "Zen Kaku Gothic New";
const MONO = '"IBM Plex Mono", "Zen Kaku Gothic New"'; // 日本語は Zen Kaku で出す

const LEFT = 140; // 本文の左端 (グリッドの基準)

const strong: React.CSSProperties = { color: C.accent };
const code: React.CSSProperties = { fontFamily: MONO, fontSize: "0.8em", background: "#1b1a170d", padding: "0 8px" };

function outline(kind: NodeProps["node"]["kind"], x: number, y: number, w: number, h: number) {
  const l = x - w / 2;
  const t = y - h / 2;
  switch (kind) {
    case "db": {
      const ry = h * 0.13;
      return `M ${l} ${t + ry} A ${w / 2} ${ry} 0 0 1 ${l + w} ${t + ry} L ${l + w} ${t + h - ry} A ${w / 2} ${ry} 0 0 1 ${l} ${t + h - ry} Z M ${l} ${t + ry} A ${w / 2} ${ry} 0 0 0 ${l + w} ${t + ry}`;
    }
    case "cloud":
      return `M ${l + h / 2} ${t} H ${l + w - h / 2} A ${h / 2} ${h / 2} 0 0 1 ${l + w - h / 2} ${t + h} H ${l + h / 2} A ${h / 2} ${h / 2} 0 0 1 ${l + h / 2} ${t} Z`;
    case "doc": {
      const f = Math.min(w, h) * 0.2;
      return `M ${l} ${t} H ${l + w - f} L ${l + w} ${t + f} V ${t + h} H ${l} Z`;
    }
    default:
      return `M ${l} ${t} H ${l + w} V ${t + h} H ${l} Z`;
  }
}

const DASH: Record<EdgeProps["line"], string | undefined> = { sync: undefined, async: "10 8", logical: "2 8" };

const Node: React.FC<NodeProps> = ({ node, color, x, y, w, h, appear, highlight, pulse }) => {
  const inverted = highlight > 0.5;
  const fg = inverted ? C.bg : C.ink;
  const labelY = node.kind === "actor" ? y + h / 2 + 34 : y + (node.sub ? -2 : 11);
  return (
    <g opacity={appear} transform={`translate(0 ${(1 - appear) * 12})`}>
      {node.kind === "actor" ? (
        <g>
          <circle cx={x} cy={y - h * 0.2} r={h * 0.2} fill={inverted ? color : C.panel} stroke={color} strokeWidth={2.5} />
          <path d={`M ${x - w * 0.36} ${y + h / 2} A ${w * 0.36} ${h * 0.42} 0 0 1 ${x + w * 0.36} ${y + h / 2} Z`} fill={inverted ? color : C.panel} stroke={color} strokeWidth={2.5} />
        </g>
      ) : (
        <>
          {/* ずらした影の版 */}
          <path d={outline(node.kind, x + 8, y + 8, w, h)} fill={highlight > 0 ? C.accent : "none"} opacity={highlight} />
          <path d={outline(node.kind, x, y, w, h)} fill={inverted ? color : C.panel} stroke={color} strokeWidth={2.5} />
          {node.kind === "queue" &&
            [1, 2, 3].map((i) => (
              <line key={i} x1={x - w / 2 + (w * i) / 4} y1={y - h / 2} x2={x - w / 2 + (w * i) / 4} y2={y + h / 2} stroke={fg} strokeWidth={1} opacity={0.5} />
            ))}
        </>
      )}
      {pulse > 0 && <path d={outline(node.kind === "actor" ? "box" : node.kind, x, y, w + 24 * pulse, h + 24 * pulse)} fill="none" stroke={C.accent} strokeWidth={2} opacity={pulse} />}
      <text x={x} y={labelY} textAnchor="middle" fontFamily={SANS} fontWeight={700} fontSize={36} fill={node.kind === "actor" ? C.ink : fg}>
        {node.label}
      </text>
      {node.sub && (
        <text x={x} y={labelY + 34} textAnchor="middle" fontFamily={MONO} fontSize={22} letterSpacing={1} fill={node.kind === "actor" ? C.muted : inverted ? "#eee8dbaa" : C.muted}>
          {node.sub}
        </text>
      )}
    </g>
  );
};

function head(points: [number, number][]) {
  const [x2, y2] = points[points.length - 1];
  const [x1, y1] = points[points.length - 2];
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = (s: number, r: number) => `${x2 - r * Math.cos(a + s)} ${y2 - r * Math.sin(a + s)}`;
  return `M ${x2} ${y2} L ${p(0.38, 18)} L ${p(-0.38, 18)} Z`;
}

const Edge: React.FC<EdgeProps> = ({ d, points, mid, label, line, appear, highlight }) => {
  const color = highlight > 0.5 ? C.accent : C.ink;
  return (
    <g opacity={appear}>
      <path d={d} fill="none" stroke={color} strokeWidth={highlight > 0.5 ? 3.5 : 2} strokeDasharray={DASH[line]} strokeLinecap="round" />
      <path d={head(points)} fill={color} />
      {label && (
        <g>
          <rect x={mid[0] - textWidth(label, 23) / 2 - 10} y={mid[1] - 18} width={textWidth(label, 23) + 20} height={34} fill={C.bg} />
          <text x={mid[0]} y={mid[1] + 7} textAnchor="middle" fontFamily={MONO} fontSize={23} fill={color} letterSpacing={0.5}>
            {label}
          </text>
        </g>
      )}
    </g>
  );
};

const Group: Theme["Group"] = ({ x, y, w, h, label, appear, highlight }) => (
  <g opacity={appear}>
    <rect x={x} y={y} width={w} height={h} fill="#1b1a1708" stroke={highlight > 0.5 ? C.accent : C.ink} strokeWidth={1} />
    <rect x={x} y={y - 34} width={label.length * 13 + 36} height={34} fill={C.ink} />
    <text x={x + 18} y={y - 11} fontFamily={MONO} fontSize={18} fill={C.bg} letterSpacing={2}>
      {label.toUpperCase()}
    </text>
  </g>
);

const Token: Theme["Token"] = ({ x, y, label, opacity, color, scale }) => (
  <g opacity={opacity} transform={`translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})`}>
    <rect x={x - 13} y={y - 13} width={26} height={26} fill={color} />
    {label && (
      <text x={x} y={y - 26} textAnchor="middle" fontFamily={MONO} fontWeight={500} fontSize={21} fill={color}>
        {label}
      </text>
    )}
  </g>
);

const Note: Theme["Note"] = ({ x, y, anchorX, anchorY, text, appear }) => (
  <g opacity={appear}>
    <line x1={anchorX} y1={anchorY} x2={x} y2={y} stroke={C.accent} strokeWidth={1.5} />
    <circle cx={anchorX} cy={anchorY} r={5} fill={C.accent} />
    <text x={x} y={y - 12} textAnchor="middle" fontFamily={MONO} fontSize={16} fill={C.accent} letterSpacing={3}>
      NOTE
    </text>
    <text x={x} y={y + 24} textAnchor="middle" fontFamily={SERIF} fontWeight={700} fontSize={30} fill={C.ink}>
      {text}
    </text>
  </g>
);

const Kicker: React.FC<{ children: React.ReactNode; color?: string }> = ({ children, color = C.muted }) => (
  <div style={{ fontFamily: MONO, fontSize: 22, letterSpacing: 5, color, textTransform: "uppercase" }}>{children}</div>
);

export const editorial: Theme = {
  name: "editorial",
  label: "B. 雑誌の紙面",
  description: "明朝の大きな見出しと強いグリッド。差し色は朱の 1 色。表紙は縦組み",
  colors: C,
  palette: ["#1b1a17", "#2f5d8a", "#4d7a4a", "#8a5a2b", "#6a4c8c"],
  fonts: [
    { mod: ShipporiMinchoB1, weights: ["700", "800"] },
    { mod: ZenKakuGothicNew, weights: ["500", "700"] },
    { mod: IBMPlexMono, weights: ["400", "500"] },
  ],
  family: { heading: SERIF, body: SANS, mono: MONO },
  Background: () => (
    <AbsoluteFill style={{ background: C.bg }}>
      <svg width="100%" height="100%" style={{ position: "absolute" }}>
        <filter id="grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.07 0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#grain)" />
        <line x1={LEFT - 40} y1={0} x2={LEFT - 40} y2={1080} stroke={C.ink} strokeWidth={1} opacity={0.18} />
      </svg>
    </AbsoluteFill>
  ),
  Chrome: ({ video, sceneIndex, sceneCount }) => (
    <div style={{ position: "absolute", left: LEFT, right: 90, top: 40, display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: `1px solid ${C.ink}33`, paddingBottom: 14 }}>
      <Kicker>{video.title}</Kicker>
      <div style={{ fontFamily: MONO, fontSize: 22, color: C.ink, letterSpacing: 3 }}>
        <span style={{ color: C.accent }}>{pad2(sceneIndex + 1)}</span> — {pad2(sceneCount)}
      </div>
    </div>
  ),
  enter: (p) => ({ opacity: p, transform: `translateX(${(1 - p) * 40}px)` }),
  Title: ({ title, subtitle }) => {
    const f = useCurrentFrame();
    const p = ramp(f, 4, 22);
    return (
      <AbsoluteFill style={{ color: C.ink }}>
        <div style={{ position: "absolute", left: LEFT, top: 230, width: 1180 }}>
          <Kicker color={C.accent}>IT, explained</Kicker>
          <div style={{ fontFamily: SERIF, fontWeight: 800, fontSize: 124, lineHeight: 1.15, marginTop: 30 }}>
            <Rich text={title} strong={strong} code={code} />
          </div>
          {subtitle && <div style={{ fontFamily: SANS, fontWeight: 500, fontSize: 40, marginTop: 40, color: C.muted, maxWidth: 1000 }}>{subtitle}</div>}
        </div>
        <div style={{ position: "absolute", right: 120, top: 0, width: 230, height: 1080 * p, background: C.accent }} />
        <div style={{ position: "absolute", right: 168, top: 120, writingMode: "vertical-rl", fontFamily: SERIF, fontWeight: 800, fontSize: 62, color: C.bg, opacity: ramp(f, 16, 14), letterSpacing: 10 }}>
          {title.replace(/\*\*|`/g, "").slice(0, 12)}
        </div>
      </AbsoluteFill>
    );
  },
  Section: ({ title, kicker, number }) => {
    const p = ramp(useCurrentFrame(), 2, 20);
    return (
      <AbsoluteFill style={{ color: C.ink }}>
        <div style={{ position: "absolute", left: LEFT - 20, top: 110, fontFamily: SERIF, fontWeight: 800, fontSize: 460, lineHeight: 1, color: "transparent", WebkitTextStroke: `3px ${C.accent}`, opacity: p }}>
          {pad2(number)}
        </div>
        <div style={{ position: "absolute", left: LEFT, top: 640, width: 1500 }}>
          <div style={{ width: 120 * p, height: 6, background: C.accent, marginBottom: 32 }} />
          {kicker && <Kicker>{kicker}</Kicker>}
          <div style={{ fontFamily: SERIF, fontWeight: 800, fontSize: 96, marginTop: 14 }}>{title}</div>
        </div>
      </AbsoluteFill>
    );
  },
  Statement: ({ text, note, compact, children }) =>
    compact ? (
      <AbsoluteFill style={{ justifyContent: "center", padding: `120px 150px 190px ${LEFT}px`, gap: 24, color: C.ink }}>
        <div>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
            <div style={{ fontFamily: SERIF, fontSize: 80, lineHeight: 0.85, color: C.accent }}>“</div>
            <div style={{ fontFamily: SERIF, fontWeight: 800, fontSize: 54, lineHeight: 1.32 }}>
              <Rich text={text} strong={strong} code={code} />
            </div>
          </div>
          {note && <div style={{ fontFamily: SANS, fontSize: 28, color: C.muted, marginTop: 10, borderLeft: `4px solid ${C.accent}`, paddingLeft: 18 }}>{note}</div>}
        </div>
        {children}
      </AbsoluteFill>
    ) : (
      <AbsoluteFill style={{ justifyContent: "center", padding: `0 260px 0 ${LEFT}px`, color: C.ink }}>
        <div style={{ fontFamily: SERIF, fontSize: 140, lineHeight: 0.6, color: C.accent }}>“</div>
        <div style={{ fontFamily: SERIF, fontWeight: 800, fontSize: 86, lineHeight: 1.4 }}>
          <Rich text={text} strong={strong} code={code} />
        </div>
        {note && <div style={{ fontFamily: SANS, fontSize: 36, color: C.muted, marginTop: 44, borderLeft: `4px solid ${C.accent}`, paddingLeft: 24 }}>{note}</div>}
      </AbsoluteFill>
    ),
  Heading: ({ text, appear, number }) => (
    <div style={{ color: C.ink, opacity: appear }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <div style={{ width: 48, height: 4, background: C.accent }} />
        <Kicker color={C.accent}>§ {pad2(number)}</Kicker>
      </div>
      <div style={{ fontFamily: SERIF, fontWeight: 800, fontSize: 70, marginTop: 14 }}>{text}</div>
    </div>
  ),
  BulletMark: ({ index, active }) => (
    <div style={{ fontFamily: MONO, fontSize: 28, fontWeight: 500, color: active ? C.accent : C.muted, width: 70, flexShrink: 0, paddingTop: 12, letterSpacing: 2 }}>
      {pad2(index + 1)}
    </div>
  ),
  ImageFrame: ({ caption, active, width, height, maxWidth, children }) => (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "fit-content",
        maxWidth,
        background: C.panel,
        border: `2px solid ${active ? C.accent : C.ink}`,
        padding: 10,
        boxShadow: active ? `6px 6px 0 ${C.accent}` : "6px 6px 0 #1b1a171c",
      }}
    >
      <div style={{ position: "relative", width, height, overflow: "hidden", background: "#e6dfd0" }}>{children}</div>
      {caption && (
        <div
          style={{
            marginTop: 10,
            paddingTop: 8,
            borderTop: `1px solid ${C.ink}22`,
            maxWidth: maxWidth - 26,
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontFamily: SANS,
            fontWeight: 500,
            fontSize: 22,
            lineHeight: 1.3,
            color: active ? C.accent : C.ink,
          }}
        >
          <span style={{ width: 5, height: 18, background: C.accent, flexShrink: 0 }} />
          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{caption}</span>
        </div>
      )}
    </div>
  ),
  Caption: ({ text, opacity }) => (
    <div style={{ opacity, fontFamily: SANS, fontWeight: 700, fontSize: 40, color: C.bg, background: C.ink, padding: "12px 30px" }}>{text}</div>
  ),
  Node,
  Edge,
  Group,
  Token,
  Note,
  code: { bg: C.ink, ink: "#eee8db", dim: "#eee8db55", lineBg: "#c7432b55", gutter: "#eee8db66", radius: 0, border: "none" },
  compare: { panelBg: "transparent", border: `2px solid ${C.ink}`, titleColor: C.accent, radius: 0 },
};
