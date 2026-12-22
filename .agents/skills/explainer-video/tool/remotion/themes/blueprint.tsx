// C. 設計図風。紺の方眼に細い線、等幅の書体、寸法線と注記の飾り。
import React from "react";
import * as MPLUS1Code from "@remotion/google-fonts/MPLUS1Code";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { Theme, NodeProps, EdgeProps } from "../theme";
import { Rich, ramp, pad2, textWidth } from "../lib";

const C = {
  bg: "#0f2b4a",
  ink: "#e9f2ff",
  muted: "#8eb0d8",
  accent: "#ffb84d", // 琥珀
  accent2: "#7fd6ff",
  highlight: "#ffb84d",
  panel: "#12355b",
};
const MONO = "M PLUS One Code";

const strong: React.CSSProperties = { color: C.accent };
const code: React.CSSProperties = { color: C.accent2 };

// 四隅のトンボ
const Corners: React.FC<{ l: number; t: number; w: number; h: number; s?: number; color: string; width?: number }> = ({ l, t, w, h, s = 16, color, width = 2 }) => (
  <path
    d={`M ${l - 8} ${t + s} V ${t - 8} H ${l + s} M ${l + w - s} ${t - 8} H ${l + w + 8} V ${t + s} M ${l + w + 8} ${t + h - s} V ${t + h + 8} H ${l + w - s} M ${l + s} ${t + h + 8} H ${l - 8} V ${t + h - s}`}
    fill="none"
    stroke={color}
    strokeWidth={width}
  />
);

function shape(kind: NodeProps["node"]["kind"], x: number, y: number, w: number, h: number) {
  const l = x - w / 2;
  const t = y - h / 2;
  switch (kind) {
    case "db": {
      const ry = h * 0.13;
      return `M ${l} ${t + ry} A ${w / 2} ${ry} 0 0 1 ${l + w} ${t + ry} L ${l + w} ${t + h - ry} A ${w / 2} ${ry} 0 0 1 ${l} ${t + h - ry} Z M ${l} ${t + ry} A ${w / 2} ${ry} 0 0 0 ${l + w} ${t + ry}`;
    }
    case "cloud": {
      const r = h / 2;
      return `M ${l + r} ${t} H ${l + w - r} A ${r} ${r} 0 0 1 ${l + w - r} ${t + h} H ${l + r} A ${r} ${r} 0 0 1 ${l + r} ${t} Z`;
    }
    case "doc": {
      const f = Math.min(w, h) * 0.2;
      return `M ${l} ${t} H ${l + w - f} L ${l + w} ${t + f} V ${t + h} H ${l} Z M ${l + w - f} ${t} V ${t + f} H ${l + w}`;
    }
    case "actor": {
      const r = h * 0.18;
      return `M ${x + r} ${t + r} A ${r} ${r} 0 1 1 ${x - r} ${t + r} A ${r} ${r} 0 1 1 ${x + r} ${t + r} M ${x - w * 0.34} ${t + h} V ${t + h * 0.72} A ${w * 0.34} ${h * 0.3} 0 0 1 ${x + w * 0.34} ${t + h * 0.72} V ${t + h}`;
    }
    default:
      return `M ${l} ${t} H ${l + w} V ${t + h} H ${l} Z`;
  }
}

const DASH: Record<EdgeProps["line"], string | undefined> = { sync: undefined, async: "8 8", logical: "2 6" };

const Node: React.FC<NodeProps> = ({ node, color: roleColor, x, y, w, h, appear, highlight, pulse }) => {
  const hot = highlight > 0.5;
  const color = hot ? C.accent : roleColor;
  const l = x - w / 2;
  const t = y - h / 2;
  const labelY = node.kind === "actor" ? y + h / 2 + 36 : y + (node.sub ? -2 : 10);
  // 線を描いていく (dash を縮める)
  const len = 2 * (w + h) + 200;
  return (
    <g>
      {highlight > 0 && <path d={shape(node.kind, x, y, w, h)} fill={C.accent} opacity={0.14 * highlight} />}
      <path d={shape(node.kind, x, y, w, h)} fill="none" stroke={color} strokeWidth={2} strokeDasharray={`${len}`} strokeDashoffset={len * (1 - appear)} />
      {node.kind === "box" && <rect x={l + 8} y={t + 8} width={w - 16} height={h - 16} fill="none" stroke={color} strokeWidth={1} strokeDasharray="2 6" opacity={0.5 * appear} />}
      {node.kind === "queue" &&
        [1, 2, 3].map((i) => <line key={i} x1={l + (w * i) / 4} y1={t} x2={l + (w * i) / 4} y2={t + h} stroke={color} strokeWidth={1} opacity={0.6 * appear} />)}
      {hot && <Corners l={l} t={t} w={w} h={h} color={C.accent} />}
      {highlight > 0 && (
        // 寸法線
        <g opacity={highlight}>
          <line x1={l} y1={t - 26} x2={l + w} y2={t - 26} stroke={C.accent} strokeWidth={1} />
          <line x1={l} y1={t - 34} x2={l} y2={t - 18} stroke={C.accent} strokeWidth={1} />
          <line x1={l + w} y1={t - 34} x2={l + w} y2={t - 18} stroke={C.accent} strokeWidth={1} />
          <text x={x} y={t - 34} textAnchor="middle" fontFamily={MONO} fontSize={16} fill={C.accent}>
            {node.id.toUpperCase()}
          </text>
        </g>
      )}
      {pulse > 0 && <circle cx={x} cy={y} r={Math.max(w, h) * (0.5 + pulse * 0.2)} fill="none" stroke={C.accent2} strokeWidth={1.5} opacity={pulse} />}
      <g opacity={ramp(appear, 0.4, 0.6)}>
        <text x={x} y={labelY} textAnchor="middle" fontFamily={MONO} fontWeight={700} fontSize={34} fill={color}>
          {node.label}
        </text>
        {node.sub && (
          <text x={x} y={labelY + 34} textAnchor="middle" fontFamily={MONO} fontSize={22} fill={C.muted}>
            {node.sub}
          </text>
        )}
      </g>
    </g>
  );
};

function chevron(points: [number, number][]) {
  const [x2, y2] = points[points.length - 1];
  const [x1, y1] = points[points.length - 2];
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = (s: number) => `${x2 - 16 * Math.cos(a + s)} ${y2 - 16 * Math.sin(a + s)}`;
  return `M ${p(0.5)} L ${x2} ${y2} L ${p(-0.5)}`;
}

const Edge: React.FC<EdgeProps> = ({ d, points, mid, label, line, appear, highlight }) => {
  const color = highlight > 0.5 ? C.accent : C.muted;
  const dashed = DASH[line];
  return (
    <g>
      {dashed ? (
        <path d={d} fill="none" stroke={color} strokeWidth={2} strokeDasharray={dashed} opacity={appear} />
      ) : (
        <path d={d} fill="none" stroke={color} strokeWidth={2} pathLength={1} strokeDasharray="1" strokeDashoffset={1 - appear} />
      )}
      <path d={chevron(points)} fill="none" stroke={color} strokeWidth={2} opacity={ramp(appear, 0.85, 0.15)} />
      {label && (
        <g opacity={ramp(appear, 0.6, 0.4)}>
          <rect x={mid[0] - textWidth(label, 22) / 2 - 10} y={mid[1] - 20} width={textWidth(label, 22) + 20} height={36} fill={C.bg} stroke={color} strokeWidth={1} />
          <text x={mid[0]} y={mid[1] + 7} textAnchor="middle" fontFamily={MONO} fontSize={22} fill={color}>
            {label}
          </text>
        </g>
      )}
    </g>
  );
};

const Group: Theme["Group"] = ({ x, y, w, h, label, appear, highlight }) => (
  <g opacity={appear}>
    <rect x={x} y={y} width={w} height={h} fill="#ffffff05" stroke={highlight > 0.5 ? C.accent : C.muted} strokeWidth={1.5} strokeDasharray="12 6 2 6" />
    <text x={x + 14} y={y - 12} fontFamily={MONO} fontSize={18} fill={C.muted}>
      ┌ {label}
    </text>
  </g>
);

const Token: Theme["Token"] = ({ x, y, label, opacity, color, scale }) => (
  <g opacity={opacity} transform={`translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})`}>
    <path d={`M ${x} ${y - 15} L ${x + 15} ${y} L ${x} ${y + 15} L ${x - 15} ${y} Z`} fill={color} />
    <circle cx={x} cy={y} r={26} fill="none" stroke={color} strokeWidth={1} strokeDasharray="3 5" />
    {label && (
      <text x={x + 30} y={y - 22} fontFamily={MONO} fontWeight={700} fontSize={20} fill={color}>
        {label}
      </text>
    )}
  </g>
);

const Note: Theme["Note"] = ({ x, y, anchorX, anchorY, text, appear }) => {
  const w = [...text].length * 26 + 44;
  return (
    <g opacity={appear}>
      <path d={`M ${anchorX} ${anchorY} L ${x} ${y}`} stroke={C.accent} strokeWidth={1.5} />
      <circle cx={anchorX} cy={anchorY} r={4} fill={C.accent} />
      <rect x={x - w / 2} y={y - 28} width={w} height={56} fill={C.bg} stroke={C.accent} strokeWidth={1.5} />
      <text x={x} y={y + 9} textAnchor="middle" fontFamily={MONO} fontSize={24} fill={C.accent}>
        {text}
      </text>
    </g>
  );
};

const Label: React.FC<{ children: React.ReactNode; color?: string; size?: number }> = ({ children, color = C.muted, size = 22 }) => (
  <div style={{ fontFamily: MONO, fontSize: size, color, letterSpacing: 2 }}>{children}</div>
);

export const blueprint: Theme = {
  name: "blueprint",
  label: "C. 設計図",
  description: "紺の方眼に細い線。等幅の書体、寸法線とトンボ、図面の表題欄",
  colors: C,
  palette: ["#e9f2ff", "#7fd6ff", "#9be59b", "#d7a6ff", "#ff9e9e"],
  fonts: [{ mod: MPLUS1Code, weights: ["400", "700"] }],
  family: { heading: MONO, body: MONO, mono: MONO },
  Background: () => (
    <AbsoluteFill style={{ background: C.bg }}>
      <svg width="100%" height="100%" style={{ position: "absolute" }}>
        <defs>
          <pattern id="minor" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 H 0 V 40" fill="none" stroke="#ffffff" strokeOpacity={0.05} strokeWidth={1} />
          </pattern>
          <pattern id="major" width="200" height="200" patternUnits="userSpaceOnUse">
            <rect width="200" height="200" fill="url(#minor)" />
            <path d="M 200 0 H 0 V 200" fill="none" stroke="#ffffff" strokeOpacity={0.11} strokeWidth={1} />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#major)" />
        <rect x={28} y={28} width={1864} height={1024} fill="none" stroke={C.muted} strokeOpacity={0.6} strokeWidth={2} />
        {Array.from({ length: 9 }, (_, i) => (
          <text key={i} x={28 + 104 + i * 207} y={22} fontFamily={MONO} fontSize={14} fill={C.muted} textAnchor="middle">
            {String.fromCharCode(65 + i)}
          </text>
        ))}
        {Array.from({ length: 5 }, (_, i) => (
          <text key={i} x={14} y={28 + 102 + i * 205} fontFamily={MONO} fontSize={14} fill={C.muted} textAnchor="middle">
            {i + 1}
          </text>
        ))}
      </svg>
    </AbsoluteFill>
  ),
  Chrome: ({ video, sceneIndex, sceneCount, sceneId }) => (
    <div style={{ position: "absolute", right: 28, top: 28, border: `2px solid ${C.muted}99`, borderTop: "none", borderRight: "none", fontFamily: MONO, fontSize: 16, color: C.muted, display: "grid", gridTemplateColumns: "auto auto", background: C.bg }}>
      <div style={{ padding: "8px 16px", borderRight: `1px solid ${C.muted}66`, borderBottom: `1px solid ${C.muted}66`, maxWidth: 420, overflow: "hidden", whiteSpace: "nowrap" }}>TITLE  {video.title}</div>
      <div style={{ padding: "8px 16px", borderBottom: `1px solid ${C.muted}66` }}>
        SHEET <span style={{ color: C.accent }}>{pad2(sceneIndex + 1)}</span>/{pad2(sceneCount)}
      </div>
      <div style={{ padding: "8px 16px", borderRight: `1px solid ${C.muted}66` }}>REF  {sceneId.toUpperCase()}</div>
      <div style={{ padding: "8px 16px" }}>SCALE 1:1</div>
    </div>
  ),
  enter: (p) => ({ opacity: p, clipPath: `inset(0 ${(1 - p) * 100}% 0 0)` }),
  Title: ({ title, subtitle }) => {
    const p = ramp(useCurrentFrame(), 4, 26);
    return (
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", color: C.ink }}>
        <svg width={1920} height={1080} style={{ position: "absolute" }}>
          <line x1={0} y1={540} x2={1920 * p} y2={540} stroke={C.accent2} strokeOpacity={0.25} />
          <line x1={960} y1={0} x2={960} y2={1080 * p} stroke={C.accent2} strokeOpacity={0.25} />
          <circle cx={960} cy={540} r={330 * p} fill="none" stroke={C.accent2} strokeOpacity={0.3} strokeDasharray="4 10" />
        </svg>
        <div style={{ background: C.bg, padding: "40px 70px", border: `2px solid ${C.ink}`, position: "relative", maxWidth: 1400 }}>
          <Label color={C.accent}>DRAWING / IT EXPLAINED</Label>
          <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 96, lineHeight: 1.2, marginTop: 16 }}>
            <Rich text={title} strong={strong} code={code} />
          </div>
          {subtitle && <div style={{ fontFamily: MONO, fontSize: 36, marginTop: 24, color: C.muted }}>{subtitle}</div>}
        </div>
      </AbsoluteFill>
    );
  },
  Section: ({ title, kicker, number }) => {
    const p = ramp(useCurrentFrame(), 2, 20);
    return (
      <AbsoluteFill style={{ justifyContent: "center", padding: "0 200px", color: C.ink }}>
        <Label color={C.accent} size={30}>
          SECTION {pad2(number)}
          {kicker ? ` — ${kicker}` : ""}
        </Label>
        <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 104, marginTop: 20 }}>{title}</div>
        {/* 縮尺バー */}
        <div style={{ display: "flex", marginTop: 50, width: 600 * p, overflow: "hidden" }}>
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} style={{ width: 60, height: 12, background: i % 2 ? "transparent" : C.ink, border: `1px solid ${C.ink}`, flexShrink: 0 }} />
          ))}
        </div>
      </AbsoluteFill>
    );
  },
  Statement: ({ text, note, compact, children }) =>
    compact ? (
      <AbsoluteFill style={{ justifyContent: "center", padding: "120px 150px 190px", gap: 24, color: C.ink }}>
        <div>
          <div style={{ borderLeft: `2px solid ${C.accent}`, borderRight: `2px solid ${C.accent}`, padding: "14px 40px" }}>
            <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 50, lineHeight: 1.35 }}>
              <Rich text={text} strong={strong} code={code} />
            </div>
          </div>
          {note && <div style={{ fontFamily: MONO, fontSize: 26, color: C.muted, marginTop: 12, paddingLeft: 42 }}>※ {note}</div>}
        </div>
        {children}
      </AbsoluteFill>
    ) : (
      <AbsoluteFill style={{ justifyContent: "center", padding: "0 240px", color: C.ink }}>
        <div style={{ borderLeft: `2px solid ${C.accent}`, borderRight: `2px solid ${C.accent}`, padding: "30px 60px", position: "relative" }}>
          <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 78, lineHeight: 1.45 }}>
            <Rich text={text} strong={strong} code={code} />
          </div>
        </div>
        {note && <div style={{ fontFamily: MONO, fontSize: 32, color: C.muted, marginTop: 36, paddingLeft: 62 }}>※ {note}</div>}
      </AbsoluteFill>
    ),
  Heading: ({ text, appear, number }) => (
    <div style={{ color: C.ink }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 22, opacity: appear }}>
        <span style={{ fontFamily: MONO, fontSize: 30, color: C.accent }}>[{pad2(number)}]</span>
        <span style={{ fontFamily: MONO, fontWeight: 700, fontSize: 60 }}>{text}</span>
      </div>
      <svg width={1500} height={20} style={{ display: "block", marginTop: 10 }}>
        <line x1={0} y1={10} x2={1500 * appear} y2={10} stroke={C.muted} strokeWidth={1} />
        <line x1={0} y1={2} x2={0} y2={18} stroke={C.muted} />
        <line x1={1500 * appear} y1={2} x2={1500 * appear} y2={18} stroke={C.muted} />
      </svg>
    </div>
  ),
  BulletMark: ({ index, active }) => (
    <div style={{ fontFamily: MONO, fontSize: 28, color: active ? C.accent : C.accent2, width: 80, flexShrink: 0, paddingTop: 10 }}>{pad2(index + 1)}.</div>
  ),
  ImageFrame: ({ caption, active, width, height, maxWidth, children }) => (
    <div
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        width: "fit-content",
        maxWidth,
        background: "#0b2340",
        border: `1.5px solid ${active ? C.accent : C.muted}`,
        padding: 10,
      }}
    >
      <div style={{ position: "relative", width, height, overflow: "hidden", background: "#07182c" }}>{children}</div>
      {caption && (
        <div
          style={{
            marginTop: 10,
            maxWidth: maxWidth - 26,
            fontFamily: MONO,
            fontSize: 21,
            lineHeight: 1.3,
            color: active ? C.accent : C.ink,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          <span style={{ color: C.accent, marginRight: 8 }}>&gt;</span>
          {caption}
        </div>
      )}
    </div>
  ),
  Caption: ({ text, opacity }) => (
    <div style={{ opacity, fontFamily: MONO, fontSize: 38, color: C.ink, background: `${C.bg}f2`, border: `1.5px solid ${C.muted}`, padding: "12px 30px" }}>
      <span style={{ color: C.accent, marginRight: 16 }}>&gt;</span>
      {text}
    </div>
  ),
  Node,
  Edge,
  Group,
  Token,
  Note,
  code: { bg: "#0b2340", ink: C.ink, dim: "#e9f2ff55", lineBg: "#ffb84d2e", gutter: C.muted, radius: 0, border: `1.5px solid ${C.muted}` },
  compare: { panelBg: "#ffffff06", border: `1.5px solid ${C.muted}`, titleColor: C.accent, radius: 0 },
};
