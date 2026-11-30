import React from "react";
import { Composition } from "remotion";
import { ExplainerVideo, type ExplainerProps } from "./Video";
import { FPS, HEIGHT, WIDTH, buildTimeline } from "../src/timeline";
import { videoSchema } from "../src/schema";

// Studio で開いたときの見本。書き出しでは inputProps で中身を渡す。
const sample = videoSchema.parse({
  title: "見本",
  scenes: [{ id: "t", type: "title", title: "見本", say: "見本です。" }],
});

export const Root: React.FC = () => (
  <Composition
    id="explainer"
    component={ExplainerVideo}
    width={WIDTH}
    height={HEIGHT}
    fps={FPS}
    durationInFrames={1}
    defaultProps={{ video: sample, timeline: buildTimeline(sample, {}, { speaker: -1, speed: 1 }), assets: { mode: "static" } } as ExplainerProps}
    calculateMetadata={({ props }) => ({ durationInFrames: props.timeline.frames })}
  />
);
