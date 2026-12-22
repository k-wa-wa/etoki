// video.yaml の形を定める。エージェントが書き、レビュー画面と書き出しが読む。
import { z } from "zod";

const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]*$/, "id は英小文字・数字・-・_ で書く");

// ナレーションは 1 つの「ビート」(音声 1 本) に対応する。
const say = z.string().min(1).optional();

export const cropSchema = z.strictObject({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  w: z.number().int().positive(),
  h: z.number().int().positive(),
});

export const imageItemSchema = z.strictObject({
  src: z.string().min(1),
  crop: cropSchema.optional(),
  caption: z.string().min(1).optional(),
  say,
});

const titleScene = z.strictObject({
  id,
  type: z.literal("title"),
  title: z.string(),
  subtitle: z.string().optional(),
  say,
});

const sectionScene = z.strictObject({
  id,
  type: z.literal("section"),
  title: z.string(),
  kicker: z.string().optional(),
  say,
});

const statementScene = z
  .strictObject({
    id,
    type: z.literal("statement"),
    text: z.string(),
    note: z.string().optional(),
    images: z.array(imageItemSchema).min(1).optional(),
    say,
  })
  .superRefine((s, ctx) => {
    if (!s.images) return;
    if (s.images.length > 3) {
      ctx.addIssue({
        code: "custom",
        path: ["images"],
        message: `画像は 3 枚まで (${s.images.length} 枚ある)`,
        params: { hint: "画像を 3 枚までに減らし、残りは別シーンに分ける" },
      });
    }
    s.images.forEach((img, idx) => {
      if (img.say) {
        ctx.addIssue({
          code: "custom",
          path: ["images", idx, "say"],
          message: "statement シーンでは画像に say を書けない",
          params: { hint: "画像側の say を消す (ナレーションはシーンの say に書く)" },
        });
      }
    });
  });

const bulletItem = z.union([
  z.string(),
  z.strictObject({ text: z.string(), sub: z.string().optional(), say }),
]);

const bulletsScene = z
  .strictObject({
    id,
    type: z.literal("bullets"),
    heading: z.string(),
    items: z.array(bulletItem).min(1).optional(),
    images: z.array(imageItemSchema).min(1).optional(),
    // items / images の前に流すナレーション
    say,
  })
  .superRefine((s, ctx) => {
    const hasItems = Boolean(s.items && s.items.length > 0);
    const hasImages = Boolean(s.images && s.images.length > 0);
    if (!hasItems && !hasImages) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "bullets シーンに items も images も無い",
        params: { hint: "items か images (または両方) を書く" },
      });
    }
    if (!hasImages) return;
    if (hasItems) {
      if (s.items!.length > 3) {
        ctx.addIssue({
          code: "custom",
          path: ["items"],
          message: `画像付きの箇条書きが ${s.items!.length} 個ある (3 個まで)`,
          params: { hint: "項目を 3 個までにし、残りは別シーンに分ける" },
        });
      }
      if (s.images!.length > 2) {
        ctx.addIssue({
          code: "custom",
          path: ["images"],
          message: `items がある bullets シーンの画像は 2 枚まで (${s.images!.length} 枚ある)`,
          params: { hint: "画像を 2 枚までに減らすか、items を外して別シーンに分ける" },
        });
      }
      s.images!.forEach((img, idx) => {
        if (img.say) {
          ctx.addIssue({
            code: "custom",
            path: ["images", idx, "say"],
            message: "items がある bullets シーンでは画像に say を書けない",
            params: { hint: "画像側の say を消す (ナレーションは scene か items に書く)" },
          });
        }
      });
    } else if (s.images!.length > 3) {
      ctx.addIssue({
        code: "custom",
        path: ["images"],
        message: `画像は 3 枚まで (${s.images!.length} 枚ある)`,
        params: { hint: "画像を 3 枚までに減らし、残りは別シーンに分ける" },
      });
    }
  });

const codeStep = z.strictObject({
  say,
  lines: z.string().optional(), // "3-5" や "2,4"
});

const codeScene = z.strictObject({
  id,
  type: z.literal("code"),
  heading: z.string(),
  lang: z.string().optional(),
  code: z.string(),
  say,
  steps: z.array(codeStep).optional(),
});

const compareSide = z.strictObject({
  title: z.string(),
  items: z.array(z.string()),
});

const compareScene = z.strictObject({
  id,
  type: z.literal("compare"),
  heading: z.string(),
  left: compareSide,
  right: compareSide,
  say,
  steps: z.array(z.strictObject({ say, show: z.enum(["left", "right", "both"]).optional() })).optional(),
});

// 一枚絵。絵と動きは素材ディレクトリの TSX (file) に書き、ナレーションの区切りはここに書く
const customScene = z.strictObject({
  id,
  type: z.literal("custom"),
  file: z.string().regex(/^scenes\/[a-z0-9_-]+\.tsx$/, "file は scenes/<名前>.tsx に置く"),
  heading: z.string().optional(),
  steps: z.array(z.strictObject({ say })).min(1),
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

export const videoSchema = z.strictObject({
  title: z.string(),
  theme: z.enum(themeNames).default("whiteboard"),
  voice: z
    .strictObject({
      speaker: z.number().int().optional(), // AivisSpeech のスタイル ID
      speed: z.number().min(0.5).max(2).default(1.5),
    })
    .default({ speed: 1.5 }),
  subtitles: z.boolean().default(true),
  // 一括の読み登録。表記をキーに、音声用の読みを値に書く
  readings: z.record(z.string().min(1, "表記は空にできない"), z.string().min(1, "読みは空にできない")).default({}),
  // 一枚絵の役割 (持ち主)。書いた順にテーマの色が 1 色ずつ割り当たり、全編で固定する
  roles: z.record(id, z.strictObject({ label: z.string() })).default({}),
  scenes: z.array(sceneSchema).min(1),
});

export type Video = z.infer<typeof videoSchema>;
export type Scene = z.infer<typeof sceneSchema>;
export type Crop = z.infer<typeof cropSchema>;
export type ImageItem = z.infer<typeof imageItemSchema>;
export type StatementScene = z.infer<typeof statementScene>;
export type CustomScene = z.infer<typeof customScene>;
export type BulletsScene = z.infer<typeof bulletsScene>;
export type CodeScene = z.infer<typeof codeScene>;
export type CompareScene = z.infer<typeof compareScene>;

// スペルミス候補を出すため、場所ごとのキー一覧を持っておく
export const VIDEO_KEYS = ["title", "theme", "voice", "subtitles", "readings", "roles", "scenes"] as const;
export const VOICE_KEYS = ["speaker", "speed"] as const;
export const ROLE_KEYS = ["label"] as const;
export const SCENE_KEYS: Record<Scene["type"], readonly string[]> = {
  title: ["id", "type", "title", "subtitle", "say"],
  section: ["id", "type", "title", "kicker", "say"],
  statement: ["id", "type", "text", "note", "images", "say"],
  bullets: ["id", "type", "heading", "items", "images", "say"],
  code: ["id", "type", "heading", "lang", "code", "say", "steps"],
  compare: ["id", "type", "heading", "left", "right", "say", "steps"],
  custom: ["id", "type", "file", "heading", "steps"],
};
export const BULLET_ITEM_KEYS = ["text", "sub", "say"] as const;
export const IMAGE_ITEM_KEYS = ["src", "crop", "caption", "say"] as const;
export const CROP_KEYS = ["x", "y", "w", "h"] as const;
export const CODE_STEP_KEYS = ["say", "lines"] as const;
export const COMPARE_SIDE_KEYS = ["title", "items"] as const;
export const COMPARE_STEP_KEYS = ["say", "show"] as const;
export const CUSTOM_STEP_KEYS = ["say"] as const;

export type SemanticError = { path: PropertyKey[]; scene?: string; message: string; hint: string };

// 形以外の約束 (id の重複、存在しない参照) を確かめる。
export function semanticErrors(video: Video): SemanticError[] {
  const errors: SemanticError[] = [];
  const sceneIds = new Set<string>();
  const seenFiles = new Set<string>();
  video.scenes.forEach((s, i) => {
    if (sceneIds.has(s.id)) {
      errors.push({
        path: ["scenes", i, "id"],
        scene: s.id,
        message: `scene id が重複している: ${s.id}`,
        hint: "各シーンの id を一意の名前に変える",
      });
    }
    sceneIds.add(s.id);
    if (s.type === "custom" && seenFiles.has(s.file)) {
      errors.push({
        path: ["scenes", i, "file"],
        scene: s.id,
        message: `${s.id}: ${s.file} は別のシーンでも使っている`,
        hint: "シーンごとに別の TSX ファイルを指定する",
      });
    }
    if (s.type === "custom") seenFiles.add(s.file);
  });
  return errors;
}
