// video.yaml の形を定める。エージェントが書き、レビュー画面と書き出しが読む。
import { z } from "zod";

const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]*$/, "id は英小文字・数字・-・_ で書く");
const ids = z.array(z.string()).optional();

// ナレーションは 1 つの「ビート」(音声 1 本) に対応する。
const say = z.string().min(1).optional();

const titleScene = z.object({
  id,
  type: z.literal("title"),
  title: z.string(),
  subtitle: z.string().optional(),
  say,
});

const sectionScene = z.object({
  id,
  type: z.literal("section"),
  title: z.string(),
  kicker: z.string().optional(),
  say,
});

const statementScene = z.object({
  id,
  type: z.literal("statement"),
  text: z.string(),
  note: z.string().optional(),
  say,
});

const bulletItem = z.union([
  z.string(),
  z.object({ text: z.string(), sub: z.string().optional(), say }),
]);

const bulletsScene = z.object({
  id,
  type: z.literal("bullets"),
  heading: z.string(),
  items: z.array(bulletItem).min(1),
  // items の前に流すナレーション
  say,
});

const codeStep = z.object({
  say,
  lines: z.string().optional(), // "3-5" や "2,4"
});

const codeScene = z.object({
  id,
  type: z.literal("code"),
  heading: z.string(),
  lang: z.string().optional(),
  code: z.string(),
  say,
  steps: z.array(codeStep).optional(),
});

const compareSide = z.object({
  title: z.string(),
  items: z.array(z.string()),
});

const compareScene = z.object({
  id,
  type: z.literal("compare"),
  heading: z.string(),
  left: compareSide,
  right: compareSide,
  say,
  steps: z.array(z.object({ say, show: z.enum(["left", "right", "both"]).optional() })).optional(),
});

// 一枚絵。絵と動きは素材ディレクトリの TSX (file) に書き、ナレーションの区切りはここに書く
const customScene = z.object({
  id,
  type: z.literal("custom"),
  file: z.string().regex(/^scenes\/[a-z0-9_-]+\.tsx$/, "file は scenes/<名前>.tsx に置く"),
  heading: z.string().optional(),
  steps: z.array(z.object({ say })).min(1),
});

export const sceneSchema = z.discriminatedUnion("type", [
  titleScene,
  sectionScene,
  statementScene,
  bulletsScene,
  codeScene,
  compareScene,
  customScene,
]);

export const themeNames = ["whiteboard", "editorial", "blueprint"] as const;
export type ThemeName = (typeof themeNames)[number];

export const videoSchema = z.object({
  title: z.string(),
  theme: z.enum(themeNames).default("whiteboard"),
  voice: z
    .object({
      speaker: z.number().int().optional(), // AivisSpeech のスタイル ID
      speed: z.number().min(0.5).max(2).default(1.5),
    })
    .default({ speed: 1.5 }),
  subtitles: z.boolean().default(true),
  // 一枚絵の役割 (持ち主)。書いた順にテーマの色が 1 色ずつ割り当たり、全編で固定する
  roles: z.record(id, z.object({ label: z.string() })).default({}),
  scenes: z.array(sceneSchema).min(1),
});

export type Video = z.infer<typeof videoSchema>;
export type Scene = z.infer<typeof sceneSchema>;
export type CustomScene = z.infer<typeof customScene>;
export type BulletsScene = z.infer<typeof bulletsScene>;
export type CodeScene = z.infer<typeof codeScene>;
export type CompareScene = z.infer<typeof compareScene>;

// 形以外の約束 (id の重複、存在しない参照) を確かめる。
export function semanticErrors(video: Video): string[] {
  const errors: string[] = [];
  const sceneIds = new Set<string>();
  const seenFiles = new Set<string>();
  for (const s of video.scenes) {
    if (sceneIds.has(s.id)) errors.push(`scene id が重複している: ${s.id}`);
    sceneIds.add(s.id);
    if (s.type === "custom" && seenFiles.has(s.file)) errors.push(`${s.id}: ${s.file} は別のシーンでも使っている`);
    if (s.type === "custom") seenFiles.add(s.file);
  }
  return errors;
}
