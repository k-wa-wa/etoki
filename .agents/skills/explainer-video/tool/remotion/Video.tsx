// 動画全体。シーンを並べ、音声と字幕を重ねる。レビュー画面のプレビューと書き出しで同じものを使う。
import React, { useMemo } from "react";
import { AbsoluteFill, Html5Audio, Sequence, useCurrentFrame } from "remotion";
import type { ThemeName, Video } from "../src/schema";
import type { ImageMeta } from "../src/images";
import { captionCues, hasHeadBeat, type Timeline } from "../src/timeline";
import { themes } from "./themes";
import { loadFonts } from "./fonts";
import { BeatContext, assetSrc, bottomFor, displayText, ramp, type Assets, type BeatState } from "./lib";
import { SceneBody } from "./scenes";

export type { Assets };

export type ExplainerProps = {
  video: Video;
  timeline: Timeline;
  imageInfo?: Record<string, Pick<ImageMeta, "w" | "h">>;
  assets: Assets;
  theme?: ThemeName; // video.theme を上書きする (テーマの見比べ用)
  [key: string]: unknown;
};

export const ExplainerVideo: React.FC<ExplainerProps> = ({ video, timeline, imageInfo, assets, theme: override }) => {
  const theme = themes[override ?? video.theme];
  useMemo(() => loadFonts(theme.fonts, JSON.stringify(video)), [theme, video]);
  const sectionNumbers = useMemo(() => {
    let n = 0;
    return video.scenes.map((s) => (s.type === "section" ? ++n : n));
  }, [video]);

  return (
    <AbsoluteFill style={{ background: theme.colors.bg }}>
      <theme.Background />
      {timeline.scenes.map((span, i) => {
        const scene = video.scenes[i];
        if (!scene) return null;
        return (
          <Sequence key={span.id} from={span.from} durationInFrames={span.frames} name={span.id}>
            <SceneFrame span={span} enter={theme.enter}>
              <SceneBody
                scene={scene}
                headBeat={hasHeadBeat(scene)}
                ctx={{
                  theme,
                  number: scene.type === "section" ? sectionNumbers[i] : i + 1,
                  subtitles: video.subtitles,
                  video,
                  assets,
                  imageInfo,
                }}
              />
            </SceneFrame>
            {scene.type !== "title" && <theme.Chrome video={video} sceneIndex={i} sceneCount={video.scenes.length} sceneId={scene.id} />}
          </Sequence>
        );
      })}
      {timeline.beats
        .filter((b) => b.audio)
        .map((b) => (
          <Sequence key={b.key} from={b.audioFrom} durationInFrames={Math.ceil(b.audio!.duration * timeline.fps) + 2} name={`voice ${b.key}`}>
            <Html5Audio src={assetSrc(assets, b.audio!.file)} />
          </Sequence>
        ))}
      {video.subtitles && <Captions timeline={timeline} theme={theme} />}
    </AbsoluteFill>
  );
};

const SceneFrame: React.FC<{ span: Timeline["scenes"][number]; enter: (p: number) => React.CSSProperties; children: React.ReactNode }> = ({
  span,
  enter,
  children,
}) => {
  const frame = useCurrentFrame();
  const starts = span.beats.map((b) => b.from - span.from);
  let beat = 0;
  for (let i = 0; i < starts.length; i++) if (frame >= starts[i]) beat = i;
  const state: BeatState = {
    sceneFrame: frame,
    beat,
    beatFrame: frame - starts[beat],
    beatFrames: span.beats[beat].frames,
    beatStarts: starts,
  };
  return (
    <BeatContext.Provider value={state}>
      <AbsoluteFill style={enter(ramp(frame, 0, 12))}>{children}</AbsoluteFill>
    </BeatContext.Provider>
  );
};

const Captions: React.FC<{ timeline: Timeline; theme: (typeof themes)[ThemeName] }> = ({ timeline, theme }) => {
  const frame = useCurrentFrame();
  const cues = useMemo(() => captionCues(timeline), [timeline]);
  const cue = cues.find((c) => frame >= c.from && frame < c.to);
  if (!cue) return null;
  const opacity = Math.min(ramp(frame, cue.from, 4), 1 - ramp(frame, cue.to - 3, 3));
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: bottomFor(true) - 150, display: "flex", justifyContent: "center" }}>
      <theme.Caption text={displayText(cue.text)} opacity={opacity} />
    </div>
  );
};
