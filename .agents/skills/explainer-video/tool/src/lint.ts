// 見た目と台本の約束を機械で確かめる。error は書き出しを止め、warn は直すかどうか判断する。
import type { Video } from "./schema";
import { findUsedReadings } from "./timeline";

export type Finding = {
  level: "error" | "warn";
  line?: number;
  scene?: string;
  message: string;
  hint: string;
};

export function formatFinding(f: Finding): string {
  const line = f.line ? `${f.line}行目: ` : "";
  return `${f.level} [${f.scene ?? "-"}] ${line}${f.message}\n  直し方: ${f.hint}`;
}

export function formatFindings(findings: Finding[]): string {
  return findings.map(formatFinding).join("\n");
}

export type LineLocator = (path: PropertyKey[], preferKey?: boolean) => number | undefined;

const len = (s: string) => [...s.replace(/\{([^|{}]+)\|[^{}]+\}/g, "$1").replace(/\*\*|`/g, "")].length;
const EMOJI = /\p{Extended_Pictographic}/u;

export const LIMIT = {
  heading: 22,
  title: 28,
  bulletItems: 5,
  bulletItemsWithImages: 3,
  bulletText: 30,
  bulletTextWithImages: 15,
  caption: 24,
  statement: 48,
  codeLines: 16,
  codeCols: 70,
  roles: 5,
  say: 140,
  compareItems: 4,
};

// {表記|よみ} の書き間違い (閉じ忘れ・空・入れ子など) を確かめる
export function checkRubySyntax(text: string, isSay: boolean): { message: string; hint: string } | undefined {
  const src = isSay ? text : text.replace(/`[^`]*`/g, "");
  let inBrace = false;
  let hasPipe = false;
  let notationLen = 0;
  let readingLen = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") {
      if (inBrace) {
        if (isSay || hasPipe) {
          return { message: "{表記|よみ} が入れ子になっている", hint: "外側の } を閉じてから次の { を書く" };
        }
        // 表示用テキストで前の '{' に '|' が無ければ単なる '{' として扱い、ここから新しく判定する
      }
      inBrace = true;
      hasPipe = false;
      notationLen = 0;
      readingLen = 0;
    } else if (ch === "|" && inBrace) {
      if (hasPipe) {
        return { message: "{表記|よみ} に '|' が複数ある", hint: "{表記|よみ} の形にする" };
      }
      hasPipe = true;
    } else if (ch === "}") {
      if (!inBrace) {
        if (isSay) {
          return { message: "対応する '{' が無い '}' がある", hint: "{表記|よみ} の形に直すか、不要な '}' を消す" };
        }
        continue;
      }
      if (!hasPipe) {
        if (isSay) {
          return { message: "'{...}' に '|' が無い", hint: "{表記|よみ} の形にするか、読みが不要なら { } を外す" };
        }
        inBrace = false;
        continue;
      }
      if (notationLen === 0 || readingLen === 0) {
        return { message: "{表記|よみ} の表記または読みが空である", hint: "表記と読みの両方を書く" };
      }
      inBrace = false;
      hasPipe = false;
    } else if (inBrace) {
      if (hasPipe) readingLen++;
      else notationLen++;
    }
  }
  // 表示用テキストでは '|' を含む未閉鎖 '{...|...' だけをエラーにし、"f(x) {" のような '{' 単独は許す
  if (inBrace && (isSay || hasPipe)) {
    return { message: "'{表記|よみ}' が '}' で閉じられていない", hint: "末尾に '}' を補う" };
  }
  return undefined;
}

export function validateLinesSpec(spec: string, totalLines: number): { message: string; hint: string } | undefined {
  const trimmed = spec.trim();
  if (!trimmed) {
    return { message: "lines が空である", hint: '"3-5" や "2,4" の形で指定するか、lines を消す' };
  }
  const parts = trimmed.split(",");
  for (const rawPart of parts) {
    const part = rawPart.trim();
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) {
      return {
        message: `lines の書式が正しくない: "${spec}"`,
        hint: '"1" や "2-4" や "1,3-5" のように数字とハイフン・カンマで書く',
      };
    }
    const a = Number(m[1]);
    const b = m[2] !== undefined ? Number(m[2]) : a;
    if (a < 1 || b < 1 || a > totalLines || b > totalLines) {
      return {
        message: `lines "${spec}" がコードの行数 (1〜${totalLines} 行) の範囲外である`,
        hint: `1 から ${totalLines} の範囲で指定する`,
      };
    }
    if (a > b) {
      return {
        message: `lines "${spec}" の開始行 (${a}) が終了行 (${b}) より大きい`,
        hint: `"${b}-${a}" のように小さい番号から書く`,
      };
    }
  }
  return undefined;
}

export function lint(video: Video, lineAt?: LineLocator): Finding[] {
  const out: Finding[] = [];
  const lineOf = (p: PropertyKey[], preferKey = false) => lineAt?.(p, preferKey);
  const add = (level: Finding["level"], scene: string | undefined, p: PropertyKey[], message: string, hint: string, preferKey = false) =>
    out.push({ level, line: lineOf(p, preferKey), scene, message, hint });

  const texts: { scene: string; path: PropertyKey[]; text: string }[] = [];
  let runOfText = 0;

  video.scenes.forEach((s, si) => {
    const base: PropertyKey[] = ["scenes", si];
    const checkText = (p: PropertyKey[], text: string, isSay: boolean) => {
      const ruby = checkRubySyntax(text, isSay);
      if (ruby) add("error", s.id, p, ruby.message, ruby.hint);
    };
    const say = (p: PropertyKey[], t?: string) => {
      if (!t) return;
      checkText(p, t, true);
      texts.push({ scene: s.id, path: p, text: t });
      if (len(t) > LIMIT.say) {
        add("warn", s.id, p, `ナレーション 1 本が長い (${len(t)} 字)`, `${LIMIT.say} 字以内に分けるとテンポが良い`);
      }
    };

    switch (s.type) {
      case "title":
        checkText([...base, "title"], s.title, false);
        if (s.subtitle) checkText([...base, "subtitle"], s.subtitle, false);
        if (len(s.title) > LIMIT.title) {
          add("warn", s.id, [...base, "title"], `タイトルが長い (${len(s.title)} 字)`, `${LIMIT.title} 字以内にする`);
        }
        texts.push({ scene: s.id, path: [...base, "title"], text: s.title });
        if (s.subtitle) texts.push({ scene: s.id, path: [...base, "subtitle"], text: s.subtitle });
        say([...base, "say"], s.say);
        break;

      case "section":
        checkText([...base, "title"], s.title, false);
        if (s.kicker) checkText([...base, "kicker"], s.kicker, false);
        texts.push({ scene: s.id, path: [...base, "title"], text: s.title });
        say([...base, "say"], s.say);
        break;

      case "statement":
        checkText([...base, "text"], s.text, false);
        if (s.note) checkText([...base, "note"], s.note, false);
        if (len(s.text) > LIMIT.statement) {
          add("warn", s.id, [...base, "text"], `statement は一言で言い切る (${len(s.text)} 字 > ${LIMIT.statement})`, `${LIMIT.statement} 字以内の短い文にまとめる`);
        }
        texts.push({ scene: s.id, path: [...base, "text"], text: s.text });
        if (s.note) texts.push({ scene: s.id, path: [...base, "note"], text: s.note });
        s.images?.forEach((img, ii) => {
          if (img.caption) {
            checkText([...base, "images", ii, "caption"], img.caption, false);
            texts.push({ scene: s.id, path: [...base, "images", ii, "caption"], text: img.caption });
            if (len(img.caption) > LIMIT.caption) {
              add("warn", s.id, [...base, "images", ii, "caption"], `画像の補足が長い (${len(img.caption)} 字)`, `${LIMIT.caption} 字以内の一行にまとめる`);
            }
          }
        });
        say([...base, "say"], s.say);
        break;

      case "bullets": {
        checkText([...base, "heading"], s.heading, false);
        if (len(s.heading) > LIMIT.heading) {
          add("warn", s.id, [...base, "heading"], `見出しが長い (${len(s.heading)} 字)`, `${LIMIT.heading} 字以内にする`);
        }
        const items = s.items ?? [];
        const images = s.images ?? [];
        const hasImages = images.length > 0;
        if (!hasImages && items.length > LIMIT.bulletItems) {
          add("error", s.id, [...base, "items"], `箇条書きが ${items.length} 個ある`, `${LIMIT.bulletItems} 個までにし、残りは別のシーンに分ける`);
        }
        const textLimit = hasImages ? LIMIT.bulletTextWithImages : LIMIT.bulletText;
        items.forEach((it, ii) => {
          const itemPath = [...base, "items", ii];
          const t = typeof it === "string" ? it : it.text;
          const textPath = typeof it === "string" ? itemPath : [...itemPath, "text"];
          checkText(textPath, t, false);
          if (typeof it !== "string" && it.sub) checkText([...itemPath, "sub"], it.sub, false);
          if (len(t) > textLimit) {
            add(
              "warn",
              s.id,
              textPath,
              `箇条書きの 1 行が長い (${len(t)} 字): 「${t}」`,
              `${textLimit} 字以内にする${hasImages ? " (画像があるときは幅が狭い)" : ""}`,
            );
          }
          texts.push({ scene: s.id, path: textPath, text: t });
          if (typeof it !== "string") say([...itemPath, "say"], it.say);
        });
        images.forEach((img, ii) => {
          const imgPath = [...base, "images", ii];
          if (img.caption) {
            checkText([...imgPath, "caption"], img.caption, false);
            texts.push({ scene: s.id, path: [...imgPath, "caption"], text: img.caption });
            if (len(img.caption) > LIMIT.caption) {
              add("warn", s.id, [...imgPath, "caption"], `画像の補足が長い (${len(img.caption)} 字)`, `${LIMIT.caption} 字以内の一行にまとめる`);
            }
          }
          say([...imgPath, "say"], img.say);
        });
        say([...base, "say"], s.say);
        const hasItemSay = items.some((it) => typeof it !== "string" && Boolean(it.say));
        const hasImageSay = images.some((img) => Boolean(img.say));
        if (!s.say && !hasItemSay && !hasImageSay) {
          add(
            "warn",
            s.id,
            base,
            "ナレーションが無い",
            items.length > 0 ? "scene の say か items の say を書く" : "scene の say か images の say を書く",
          );
        }
        break;
      }

      case "code": {
        checkText([...base, "heading"], s.heading, false);
        const lines = s.code.replace(/\n$/, "").split("\n");
        if (lines.length > LIMIT.codeLines) {
          add("error", s.id, [...base, "code"], `コードが ${lines.length} 行ある`, `${LIMIT.codeLines} 行までに削るか、別シーンに分ける`);
        }
        const wide = lines.filter((l) => l.length > LIMIT.codeCols);
        if (wide.length) {
          add("warn", s.id, [...base, "code"], `${LIMIT.codeCols} 桁を超える行がある (${wide.length} 行)`, `${LIMIT.codeCols} 桁以内に折り返すか略す`);
        }
        say([...base, "say"], s.say);
        s.steps?.forEach((st, sti) => {
          say([...base, "steps", sti, "say"], st.say);
          if (st.lines !== undefined) {
            const err = validateLinesSpec(st.lines, lines.length);
            if (err) add("error", s.id, [...base, "steps", sti, "lines"], err.message, err.hint);
          }
        });
        break;
      }

      case "compare":
        checkText([...base, "heading"], s.heading, false);
        (["left", "right"] as const).forEach((sideKey) => {
          const side = s[sideKey];
          checkText([...base, sideKey, "title"], side.title, false);
          side.items.forEach((it, ii) => checkText([...base, sideKey, "items", ii], it, false));
          if (side.items.length > LIMIT.compareItems) {
            add("warn", s.id, [...base, sideKey, "items"], `比較の「${side.title}」が ${side.items.length} 項目ある`, `${LIMIT.compareItems} 項目以内に絞る`);
          }
          texts.push({ scene: s.id, path: [...base, sideKey], text: side.title + side.items.join("") });
        });
        say([...base, "say"], s.say);
        s.steps?.forEach((st, sti) => say([...base, "steps", sti, "say"], st.say));
        break;

      case "custom": {
        if (s.heading) checkText([...base, "heading"], s.heading, false);
        s.steps.forEach((st, i) => {
          const stepSayPath = [...base, "steps", i, "say"];
          if (!st.say) {
            add("warn", s.id, [...base, "steps", i], `step ${i + 1} にナレーションが無い`, "step ごとに say を書く");
          }
          say(stepSayPath, st.say);
          // 一枚絵のセリフは、字幕だけでも分かるよう名指しする
          // 接続詞 (それから・そこで など) は指示語として数えない
          const plain = st.say?.replace(/それから|それで(?:も|は)?|それとも|そこで|これから|これまで|それぞれ/g, "");
          const deictic = plain?.match(/(これ|それ|あれ|ここ|そこ|こちら|そちら)(?![らぞ])/);
          if (deictic) {
            add("warn", s.id, stepSayPath, `step ${i + 1} のセリフに「${deictic[1]}」がある`, "指示語ではなく画面のラベル名で名指しする");
          }
        });
        if (Object.keys(video.roles).length === 0) {
          add("error", s.id, base, "一枚絵の役割 (video.yaml の roles) が無い", "video.yaml のトップに roles: を定義する");
        }
        break;
      }
    }

    // スライドばかり続かないように
    runOfText = s.type === "bullets" ? runOfText + 1 : 0;
    if (runOfText === 3) {
      add("warn", s.id, base, "箇条書きのシーンが 3 つ続いている", "間に statement・compare・図を挟む");
    }
  });

  const roleCount = Object.keys(video.roles).length;
  if (roleCount > LIMIT.roles) {
    add("error", undefined, ["roles"], `roles が ${roleCount} 個ある`, `色は ${LIMIT.roles} 色までに減らす`);
  }

  for (const t of texts) {
    if (EMOJI.test(t.text)) {
      add("error", t.scene, t.path, `絵文字を使わない: 「${t.text.slice(0, 30)}」`, "絵文字を削って言葉で書く");
    }
  }

  if (video.scenes[0]?.type !== "title") {
    add("warn", video.scenes[0]?.id, ["scenes", 0], "最初のシーンは title にする", "先頭に type: title のシーンを置く");
  }

  const usedReadings = findUsedReadings(video);
  for (const key of Object.keys(video.readings)) {
    if (!usedReadings.has(key)) {
      add(
        "warn",
        undefined,
        ["readings", key],
        `readings の '${key}' がどのナレーションにも使われていない`,
        "使わないなら削除するか、綴り・大文字小文字を確かめる",
        true,
      );
    }
  }

  return out;
}
