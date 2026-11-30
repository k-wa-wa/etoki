// 見た目と台本の約束を機械で確かめる。error は書き出しを止め、warn は直すかどうか判断する。
import type { Video } from "./schema";

export type Finding = { level: "error" | "warn"; scene?: string; message: string };

const len = (s: string) => [...s.replace(/\{([^|{}]+)\|[^{}]+\}/g, "$1").replace(/\*\*|`/g, "")].length;
const EMOJI = /\p{Extended_Pictographic}/u;

const LIMIT = {
  heading: 22,
  title: 28,
  bulletItems: 5,
  bulletText: 30,
  statement: 48,
  codeLines: 16,
  codeCols: 70,
  roles: 5,
  say: 140,
  compareItems: 4,
};

export function lint(video: Video): Finding[] {
  const out: Finding[] = [];
  const add = (level: Finding["level"], scene: string | undefined, message: string) => out.push({ level, scene, message });

  const texts: { scene: string; text: string }[] = [];
  let runOfText = 0;
  for (const s of video.scenes) {
    const say = (t?: string) => {
      if (!t) return;
      texts.push({ scene: s.id, text: t });
      if (len(t) > LIMIT.say) add("warn", s.id, `ナレーション 1 本が長い (${len(t)} 字)。${LIMIT.say} 字以内に分けるとテンポが良い`);
    };
    switch (s.type) {
      case "title":
        if (len(s.title) > LIMIT.title) add("warn", s.id, `タイトルが長い (${len(s.title)} 字)`);
        texts.push({ scene: s.id, text: s.title + (s.subtitle ?? "") });
        say(s.say);
        break;
      case "section":
        texts.push({ scene: s.id, text: s.title });
        say(s.say);
        break;
      case "statement":
        if (len(s.text) > LIMIT.statement) add("warn", s.id, `statement は一言で言い切る (${len(s.text)} 字 > ${LIMIT.statement})`);
        texts.push({ scene: s.id, text: s.text + (s.note ?? "") });
        say(s.say);
        break;
      case "bullets":
        if (len(s.heading) > LIMIT.heading) add("warn", s.id, `見出しが長い (${len(s.heading)} 字)`);
        if (s.items.length > LIMIT.bulletItems) add("error", s.id, `箇条書きが ${s.items.length} 個ある。${LIMIT.bulletItems} 個までにし、残りは別のシーンに分ける`);
        for (const it of s.items) {
          const t = typeof it === "string" ? it : it.text;
          if (len(t) > LIMIT.bulletText) add("warn", s.id, `箇条書きの 1 行が長い: 「${t}」`);
          texts.push({ scene: s.id, text: t });
          if (typeof it !== "string") say(it.say);
        }
        say(s.say);
        if (!s.say && s.items.every((it) => typeof it === "string")) add("warn", s.id, "ナレーションが無い。scene の say か items の say を書く");
        break;
      case "code": {
        const lines = s.code.replace(/\n$/, "").split("\n");
        if (lines.length > LIMIT.codeLines) add("error", s.id, `コードが ${lines.length} 行ある。${LIMIT.codeLines} 行までに削る`);
        const wide = lines.filter((l) => l.length > LIMIT.codeCols);
        if (wide.length) add("warn", s.id, `${LIMIT.codeCols} 桁を超える行がある (${wide.length} 行)`);
        say(s.say);
        s.steps?.forEach((st) => say(st.say));
        break;
      }
      case "compare":
        for (const side of [s.left, s.right]) {
          if (side.items.length > LIMIT.compareItems) add("warn", s.id, `比較の「${side.title}」が ${side.items.length} 項目ある`);
          texts.push({ scene: s.id, text: side.title + side.items.join("") });
        }
        say(s.say);
        s.steps?.forEach((st) => say(st.say));
        break;
      case "custom": {
        s.steps.forEach((st, i) => {
          if (!st.say) add("warn", s.id, `step ${i + 1} にナレーションが無い`);
          say(st.say);
          // 一枚絵のセリフは、字幕だけでも分かるよう名指しする
          // 接続詞 (それから・そこで など) は指示語として数えない
          const plain = st.say?.replace(/それから|それで(?:も|は)?|それとも|そこで|これから|これまで|それぞれ/g, "");
          const deictic = plain?.match(/(これ|それ|あれ|ここ|そこ|こちら|そちら)(?![らぞ])/);
          if (deictic) add("warn", s.id, `step ${i + 1} のセリフに「${deictic[1]}」がある。名指しにする`);
        });
        if (Object.keys(video.roles).length === 0) add("error", s.id, "一枚絵の役割 (video.yaml の roles) が無い");
        break;
      }
    }
    // スライドばかり続かないように
    runOfText = s.type === "bullets" ? runOfText + 1 : 0;
    if (runOfText === 3) add("warn", s.id, "箇条書きのシーンが 3 つ続いている。statement・compare・図を挟む");
  }
  const roleCount = Object.keys(video.roles).length;
  if (roleCount > LIMIT.roles) add("error", undefined, `roles が ${roleCount} 個ある。色は ${LIMIT.roles} 色までにする`);
  for (const t of texts) if (EMOJI.test(t.text)) add("error", t.scene, `絵文字を使わない: 「${t.text.slice(0, 30)}」`);
  if (video.scenes[0]?.type !== "title") add("warn", video.scenes[0]?.id, "最初のシーンは title にする");
  return out;
}
