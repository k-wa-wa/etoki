import test from "node:test";
import assert from "node:assert/strict";
import { videoSchema } from "../src/schema";
import { audioMatches, buildTimeline, sceneBeats, speechText, voiceOf, type AudioManifest } from "../src/timeline";

test("speechText: readings の基本置換・優先順・境界・再置換なし", () => {
  const readings = {
    DNS: "ディーエヌエス",
    DNSSEC: "ディーエヌエスセック",
    API: "エーピーアイ",
    "A→B": "エーからDNS",
  };

  assert.equal(speechText("DNS と DNSSEC を使う", readings), "ディーエヌエス と ディーエヌエスセック を使う");
  // その場の {表記|よみ} を優先する
  assert.equal(speechText("{DNS|どめいん} と DNS", readings), "どめいん と ディーエヌエス");
  // 置き換えた後の読み ("エーからDNS") を再び置き換えない
  assert.equal(speechText("流れは A→B です", readings), "流れは エーからDNS です");
  // 英数字の語は単語単位・大文字小文字を区別する
  assert.equal(speechText("API と APIs と WebAPI と api と API_KEY", readings), "エーピーアイ と APIs と WebAPI と api と API_KEY");
  assert.equal(speechText("**API** と `DNS`", readings), "エーピーアイ と ディーエヌエス");
});

test("audioMatches と buildTimeline: 旧 manifest 互換と readings 変更時の古さ判定", () => {
  const baseYaml = {
    title: "テスト",
    readings: {
      DNS: "ディーエヌエス",
      API: "エーピーアイ",
    },
    scenes: [
      { id: "s1", type: "title" as const, title: "題", say: "こんにちは。" },
      { id: "s2", type: "statement" as const, text: "DNS", say: "DNS を使います。" },
      { id: "s3", type: "statement" as const, text: "override", say: "{DNS|どめいん} の話です。" },
      { id: "s4", type: "statement" as const, text: "API", say: "API を使います。" },
    ],
  };
  const v1 = videoSchema.parse(baseYaml);
  const voice = voiceOf(v1);

  // 旧 manifest.json (speech フィールドなし、readings 導入前)
  const legacyManifest: AudioManifest = {
    "s1.0": { file: "audio/s1.0.wav", duration: 1.5, text: "こんにちは。", speaker: 1, speed: 1.5 },
    "s2.0": { file: "audio/s2.0.wav", duration: 2.0, text: "DNS を使います。", speaker: 1, speed: 1.5 },
    "s3.0": { file: "audio/s3.0.wav", duration: 2.0, text: "{DNS|どめいん} の話です。", speaker: 1, speed: 1.5 },
    "s4.0": { file: "audio/s4.0.wav", duration: 2.0, text: "API を使います。", speaker: 1, speed: 1.5 },
  };
  const tlLegacy = buildTimeline(v1, legacyManifest, voice);
  // s1 と s3 は readings の影響を受けないため再利用され、s2 と s4 だけが古くなる
  assert.deepEqual(tlLegacy.missingAudio, ["s2.0", "s4.0"]);

  // 新 manifest (speech 保存あり) で DNS の読みだけ変える
  const modernManifest: AudioManifest = {
    "s1.0": { file: "audio/s1.0.wav", duration: 1.5, text: "こんにちは。", speech: "こんにちは。", speaker: 1, speed: 1.5 },
    "s2.0": { file: "audio/s2.0.wav", duration: 2.0, text: "DNS を使います。", speech: "ディーエヌエス を使います。", speaker: 1, speed: 1.5 },
    "s3.0": { file: "audio/s3.0.wav", duration: 2.0, text: "{DNS|どめいん} の話です。", speech: "どめいん の話です。", speaker: 1, speed: 1.5 },
    "s4.0": { file: "audio/s4.0.wav", duration: 2.0, text: "API を使います。", speech: "エーピーアイ を使います。", speaker: 1, speed: 1.5 },
  };
  const v2 = videoSchema.parse({
    ...baseYaml,
    readings: { DNS: "ディー・エヌ・エス", API: "エーピーアイ" },
  });
  const tlUpdated = buildTimeline(v2, modernManifest, voice);
  assert.deepEqual(tlUpdated.missingAudio, ["s2.0"]);

  // 逆に readings から DNS を消すと s2 だけ古くなる
  const v3 = videoSchema.parse({
    ...baseYaml,
    readings: { API: "エーピーアイ" },
  });
  const tlRemoved = buildTimeline(v3, modernManifest, voice);
  assert.deepEqual(tlRemoved.missingAudio, ["s2.0"]);

  // speed が変わったら不一致
  assert.equal(audioMatches(modernManifest["s1.0"], "こんにちは。", { speaker: -1, speed: 1.2 }, v1.readings), false);
});

test("sceneBeats: 画像のみの bullets のビート分割", () => {
  const withSay = videoSchema.parse({
    title: "T",
    scenes: [
      {
        id: "b1",
        type: "bullets",
        heading: "比較",
        say: "導入です。",
        images: [
          { src: "images/a.png", say: "1枚目。" },
          { src: "images/b.png", say: "2枚目。" },
        ],
      },
    ],
  }).scenes[0];
  assert.deepEqual(sceneBeats(withSay), [{ say: "導入です。" }, { say: "1枚目。" }, { say: "2枚目。" }]);

  const withoutImgSay = videoSchema.parse({
    title: "T",
    scenes: [
      {
        id: "b2",
        type: "bullets",
        heading: "一覧",
        say: "まとめて表示します。",
        images: [{ src: "images/a.png" }, { src: "images/b.png" }],
      },
    ],
  }).scenes[0];
  assert.deepEqual(sceneBeats(withoutImgSay), [{ say: "まとめて表示します。" }]);
});
