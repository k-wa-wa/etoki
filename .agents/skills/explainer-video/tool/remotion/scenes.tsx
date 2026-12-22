// シーンの種類ごとの組み方。見た目の部品はテーマから取る。
import React from "react";
import { AbsoluteFill, Img } from "remotion";
// 素材の scenes/*.tsx の一覧。書き出しとレビュー画面が、素材ごとに作って差し込む
import customScenes from "explainer-scenes";
import type { BulletsScene, CodeScene, CompareScene, CustomScene, ImageItem, Scene, StatementScene, Video } from "../src/schema";
import type { ImageMeta } from "../src/images";
import { HEIGHT, WIDTH } from "../src/timeline";
import type { Theme } from "./theme";
import { KitEnvContext, SceneError, SceneErrorBoundary } from "./kit";
import { PAD_X, Rich, TOP, assetSrc, bottomFor, displayText, ramp, revealAt, useBeat, type Assets } from "./lib";

const BODY_TOP = TOP + 160; // 見出しの下

type Ctx = {
  theme: Theme;
  number: number;
  subtitles: boolean;
  video: Video;
  assets: Assets;
  imageInfo?: Record<string, Pick<ImageMeta, "w" | "h">>;
};

export const SceneBody: React.FC<{ scene: Scene; ctx: Ctx; headBeat: boolean }> = ({ scene, ctx, headBeat }) => {
  const { theme } = ctx;
  switch (scene.type) {
    case "title":
      return <theme.Title title={scene.title} subtitle={scene.subtitle} video={ctx.video} />;
    case "section":
      return <theme.Section title={scene.title} kicker={scene.kicker} number={ctx.number} />;
    case "statement":
      return <Statement scene={scene} ctx={ctx} />;
    case "bullets":
      return <Bullets scene={scene} ctx={ctx} headBeat={headBeat} />;
    case "code":
      return <Code scene={scene} ctx={ctx} headBeat={headBeat} />;
    case "compare":
      return <Compare scene={scene} ctx={ctx} headBeat={headBeat} />;
    case "custom":
      return <Custom scene={scene} ctx={ctx} />;
  }
};

const Frame: React.FC<{ ctx: Ctx; heading?: string; children: React.ReactNode }> = ({ ctx, heading, children }) => {
  const beat = useBeat();
  const appear = ramp(beat.sceneFrame, 2, 16);
  return (
    <AbsoluteFill>
      {heading && (
        <div style={{ position: "absolute", left: PAD_X, right: PAD_X, top: TOP }}>
          <ctx.theme.Heading text={heading} appear={appear} number={ctx.number} />
        </div>
      )}
      {children}
    </AbsoluteFill>
  );
};

// 見出しの下から字幕の上までの領域に、中身を縦の中央で置く
const Body: React.FC<{ ctx: Ctx; style?: React.CSSProperties; children: React.ReactNode }> = ({ ctx, style, children }) => (
  <div
    style={{
      position: "absolute",
      left: PAD_X,
      right: PAD_X,
      top: BODY_TOP,
      bottom: bottomFor(ctx.subtitles),
      display: "flex",
      flexDirection: "column",
      justifyContent: "center",
      ...style,
    }}
  >
    {children}
  </div>
);

const ImageCard: React.FC<{
  img: ImageItem;
  slotW: number;
  slotH: number;
  active?: boolean;
  opacity?: number;
  translateY?: number;
  ctx: Ctx;
}> = ({ img, slotW, slotH, active = false, opacity = 1, translateY = 0, ctx }) => {
  const PAD_W = 28;
  const PAD_H = 28 + (img.caption ? 54 : 0);
  const availW = Math.max(80, slotW - PAD_W);
  const availH = Math.max(80, slotH - PAD_H);
  const meta = ctx.imageInfo?.[img.src];
  const natW = meta?.w ?? 1600;
  const natH = meta?.h ?? 900;
  const cx = img.crop ? img.crop.x : 0;
  const cy = img.crop ? img.crop.y : 0;
  const cw = img.crop ? img.crop.w : natW;
  const ch = img.crop ? img.crop.h : natH;
  const scale = Math.min(availW / cw, availH / ch);
  const fitW = Math.max(1, Math.round(cw * scale));
  const fitH = Math.max(1, Math.round(ch * scale));
  const src = assetSrc(ctx.assets, img.src);

  return (
    <div style={{ opacity, transform: `translateY(${translateY}px)`, flexShrink: 0 }}>
      <ctx.theme.ImageFrame
        caption={img.caption ? displayText(img.caption) : undefined}
        active={active}
        width={fitW}
        height={fitH}
        maxWidth={slotW}
      >
        {meta ? (
          <Img
            src={src}
            style={{
              position: "absolute",
              left: `${(-cx / cw) * 100}%`,
              top: `${(-cy / ch) * 100}%`,
              width: `${(natW / cw) * 100}%`,
              height: `${(natH / ch) * 100}%`,
              maxWidth: "none",
              maxHeight: "none",
            }}
          />
        ) : (
          <div
            style={{
              width: "100%",
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 24,
              textAlign: "center",
              fontFamily: ctx.theme.family.mono,
              fontSize: 22,
              color: ctx.theme.colors.muted,
              wordBreak: "break-all",
            }}
          >
            画像が無い: {img.src}
          </div>
        )}
      </ctx.theme.ImageFrame>
    </div>
  );
};

const ImageRow: React.FC<{ images: ImageItem[]; slotH: number; totalW: number; ctx: Ctx }> = ({ images, slotH, totalW, ctx }) => {
  const gap = 36;
  const slotW = Math.floor((totalW - gap * (images.length - 1)) / images.length);
  return (
    <div style={{ display: "flex", flexDirection: "row", gap, justifyContent: "center", alignItems: "center", width: "100%" }}>
      {images.map((img, i) => (
        <ImageCard key={i} img={img} slotW={slotW} slotH={slotH} ctx={ctx} />
      ))}
    </div>
  );
};

const Statement: React.FC<{ scene: StatementScene; ctx: Ctx }> = ({ scene, ctx }) => {
  const { theme } = ctx;
  if (!scene.images || scene.images.length === 0) {
    return <theme.Statement text={scene.text} note={scene.note} />;
  }
  const totalW = WIDTH - PAD_X * 2;
  const slotH = ctx.subtitles ? 430 : 510;
  return (
    <theme.Statement text={scene.text} note={scene.note} compact>
      <ImageRow images={scene.images} slotH={slotH} totalW={totalW} ctx={ctx} />
    </theme.Statement>
  );
};

const Bullets: React.FC<{ scene: BulletsScene; ctx: Ctx; headBeat: boolean }> = ({ scene, ctx, headBeat }) => {
  const state = useBeat();
  const { theme } = ctx;
  const items = scene.items ?? [];
  const images = scene.images ?? [];
  const bodyW = WIDTH - PAD_X * 2;
  const bodyH = HEIGHT - BODY_TOP - bottomFor(ctx.subtitles);
  const offset = headBeat ? 1 : 0;

  // 画像だけの bullets: 横に並べて、画像に say があれば 1 枚ずつ出す
  if (items.length === 0 && images.length > 0) {
    const gap = 36;
    const slotW = Math.floor((bodyW - gap * (images.length - 1)) / images.length);
    const narrated = images.some((img) => Boolean(img.say));
    return (
      <Frame ctx={ctx} heading={scene.heading}>
        <Body ctx={ctx} style={{ flexDirection: "row", gap, justifyContent: "center", alignItems: "center" }}>
          {images.map((img, i) => {
            const a = narrated ? revealAt(state, i + offset) : 1;
            const active = narrated && state.beat === i + offset;
            const past = narrated && state.beat > i + offset;
            return (
              <ImageCard
                key={i}
                img={img}
                slotW={slotW}
                slotH={bodyH}
                active={active}
                opacity={a * (past ? 0.5 : 1)}
                translateY={narrated ? (1 - a) * 18 : 0}
                ctx={ctx}
              />
            );
          })}
        </Body>
      </Frame>
    );
  }

  // 文字と画像の両方がある bullets: 左に箇条書き、右に画像を縦に並べる
  if (images.length > 0) {
    const narrated = items.some((it) => typeof it !== "string" && it.say);
    const colGap = 48;
    const leftW = 760;
    const rightW = bodyW - leftW - colGap;
    const imgGap = 24;
    const slotH = Math.floor((bodyH - imgGap * (images.length - 1)) / images.length);
    return (
      <Frame ctx={ctx} heading={scene.heading}>
        <Body ctx={ctx} style={{ flexDirection: "row", gap: colGap, alignItems: "center" }}>
          <div style={{ width: leftW, display: "flex", flexDirection: "column", justifyContent: "center", gap: 32 }}>
            {items.map((it, i) => {
              const item = typeof it === "string" ? { text: it, sub: undefined } : it;
              const a = revealAt(state, i + offset);
              const active = narrated && state.beat === i + offset;
              const past = narrated && state.beat > i + offset;
              return (
                <div key={i} style={{ display: "flex", gap: 22, opacity: a * (past ? 0.5 : 1), transform: `translateY(${(1 - a) * 18}px)` }}>
                  <theme.BulletMark index={i} active={active} appear={a} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontFamily: theme.family.body, fontWeight: 600, fontSize: 44, lineHeight: 1.35, color: theme.colors.ink }}>
                      <Rich text={item.text} strong={{ color: theme.colors.accent }} code={{ fontFamily: theme.family.mono, color: theme.colors.accent2 }} />
                    </div>
                    {item.sub && <div style={{ fontFamily: theme.family.body, fontSize: 28, color: theme.colors.muted, marginTop: 6 }}>{item.sub}</div>}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ width: rightW, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", gap: imgGap }}>
            {images.map((img, i) => (
              <ImageCard key={i} img={img} slotW={rightW} slotH={slotH} ctx={ctx} />
            ))}
          </div>
        </Body>
      </Frame>
    );
  }

  // 文字だけの bullets
  const narrated = items.some((it) => typeof it !== "string" && it.say);
  return (
    <Frame ctx={ctx} heading={scene.heading}>
      <Body ctx={ctx} style={{ gap: 44, right: PAD_X + 80 }}>
        {items.map((it, i) => {
          const item = typeof it === "string" ? { text: it, sub: undefined } : it;
          const a = revealAt(state, i + offset);
          const active = narrated && state.beat === i + offset;
          const past = narrated && state.beat > i + offset;
          return (
            <div key={i} style={{ display: "flex", gap: 26, opacity: a * (past ? 0.5 : 1), transform: `translateY(${(1 - a) * 18}px)` }}>
              <theme.BulletMark index={i} active={active} appear={a} />
              <div>
                <div style={{ fontFamily: theme.family.body, fontWeight: 600, fontSize: 60, lineHeight: 1.35, color: theme.colors.ink }}>
                  <Rich text={item.text} strong={{ color: theme.colors.accent }} code={{ fontFamily: theme.family.mono, color: theme.colors.accent2 }} />
                </div>
                {item.sub && <div style={{ fontFamily: theme.family.body, fontSize: 36, color: theme.colors.muted, marginTop: 8 }}>{item.sub}</div>}
              </div>
            </div>
          );
        })}
      </Body>
    </Frame>
  );
};

function parseLines(spec?: string): Set<number> {
  const out = new Set<number>();
  if (!spec) return out;
  for (const part of spec.split(",")) {
    const [a, b] = part.split("-").map((x) => parseInt(x.trim(), 10));
    for (let i = a; i <= (b || a); i++) out.add(i);
  }
  return out;
}

const Code: React.FC<{ scene: CodeScene; ctx: Ctx; headBeat: boolean }> = ({ scene, ctx, headBeat }) => {
  const state = useBeat();
  const { theme } = ctx;
  const lines = scene.code.replace(/\n$/, "").split("\n");
  const stepIdx = state.beat - (headBeat ? 1 : 0);
  const step = scene.steps?.[stepIdx];
  const hl = parseLines(step?.lines);
  const prevHl = parseLines(scene.steps?.[stepIdx - 1]?.lines);
  const t = ramp(state.beatFrame, 0, 10);
  const fontSize = lines.length > 12 ? 32 : 38;
  return (
    <Frame ctx={ctx} heading={scene.heading}>
      <Body ctx={ctx}>
      <div
        style={{
          position: "relative",
          background: theme.code.bg,
          border: theme.code.border,
          borderRadius: theme.code.radius,
          padding: "28px 0",
          fontFamily: theme.family.mono,
          fontSize,
          lineHeight: 1.55,
          color: theme.code.ink,
        }}
      >
        {scene.lang && (
          <div style={{ position: "absolute", right: 24, top: 14, fontSize: 18, letterSpacing: 2, color: theme.code.gutter }}>{scene.lang.toUpperCase()}</div>
        )}
        {lines.map((line, i) => {
          const n = i + 1;
          const on = hl.has(n);
          const was = prevHl.has(n);
          const level = on && was ? 1 : on ? t : was ? 1 - t : 0;
          const dimNow = hl.size > 0 && !on ? 1 : 0;
          const dimPrev = prevHl.size > 0 && !was ? 1 : 0;
          const dim = dimPrev + (dimNow - dimPrev) * t;
          return (
            <div key={i} style={{ display: "flex", background: level > 0 ? theme.code.lineBg : "transparent", opacity: 1 - 0.55 * dim }}>
              <span style={{ width: 80, textAlign: "right", paddingRight: 26, color: theme.code.gutter, flexShrink: 0 }}>{n}</span>
              <span style={{ whiteSpace: "pre" }}>{line || " "}</span>
            </div>
          );
        })}
      </div>
      </Body>
    </Frame>
  );
};

const Compare: React.FC<{ scene: CompareScene; ctx: Ctx; headBeat: boolean }> = ({ scene, ctx, headBeat }) => {
  const state = useBeat();
  const { theme } = ctx;
  const stepIdx = state.beat - (headBeat ? 1 : 0);
  // 左右それぞれ、最初に見せるビート
  const firstBeat = (side: "left" | "right") => {
    if (!scene.steps || scene.steps.length === 0) return 0;
    const i = scene.steps.findIndex((s) => (s.show ?? "both") === side || (s.show ?? "both") === "both");
    return i < 0 ? 0 : i + (headBeat ? 1 : 0);
  };
  const panel = (side: "left" | "right") => {
    const data = scene[side];
    const a = revealAt(state, firstBeat(side));
    const focus = scene.steps?.[stepIdx]?.show;
    const dim = focus && focus !== "both" && focus !== side ? 0.4 : 1;
    return (
      <div style={{ flex: 1, background: theme.compare.panelBg, border: theme.compare.border, borderRadius: theme.compare.radius, padding: "44px 52px", opacity: a * dim, transform: `translateY(${(1 - a) * 20}px)` }}>
        <div style={{ fontFamily: theme.family.heading, fontWeight: 700, fontSize: 54, color: theme.compare.titleColor, marginBottom: 32 }}>{data.title}</div>
        {data.items.map((it, i) => (
          <div key={i} style={{ fontFamily: theme.family.body, fontSize: 44, lineHeight: 1.45, color: theme.colors.ink, marginBottom: 18 }}>
            <Rich text={it} strong={{ color: theme.colors.accent }} code={{ fontFamily: theme.family.mono }} />
          </div>
        ))}
      </div>
    );
  };
  return (
    <Frame ctx={ctx} heading={scene.heading}>
      <Body ctx={ctx} style={{ flexDirection: "row", gap: 60, alignItems: "stretch" }}>
        {panel("left")}
        {panel("right")}
      </Body>
    </Frame>
  );
};

// ---- 一枚絵 ----

const Custom: React.FC<{ scene: CustomScene; ctx: Ctx }> = ({ scene, ctx }) => {
  const Comp = customScenes[scene.file];
  return (
    <Frame ctx={ctx} heading={scene.heading}>
      {Comp ? (
        <KitEnvContext.Provider value={{ theme: ctx.theme, video: ctx.video, sceneId: scene.id, heading: Boolean(scene.heading), subtitles: ctx.subtitles }}>
          <SceneErrorBoundary file={scene.file}>
            <Comp />
          </SceneErrorBoundary>
        </KitEnvContext.Provider>
      ) : (
        <SceneError file={scene.file} message="ファイルが無い。素材ディレクトリに置く" />
      )}
    </Frame>
  );
};
