// 素材ごとに作る scenes/*.tsx の一覧 (src/scenes-registry.ts が生成する)
declare module "explainer-scenes" {
  import type React from "react";
  const scenes: Record<string, React.FC>;
  export default scenes;
}
