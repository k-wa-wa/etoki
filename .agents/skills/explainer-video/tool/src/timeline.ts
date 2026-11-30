// video.yaml と音声の長さから、ビート (ナレーション 1 本ぶん) とシーンのコマ割りを決める。
// ブラウザ (レビュー画面・Remotion) と node の両方から読むので、node の API を使わない。
import type { Scene, Video } from "./schema";

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

const LEAD = 0.3; // ビートの頭で、音声が始まるまでの間 (秒)
const TAIL = 0.45; // 音声が終わってから次のビートまでの間 (秒)
const MIN_BEAT = 1.6; // ナレーションが無いビートの長さ (秒)
const CHARS_PER_SEC = 6.5; // 音声がまだ無いときの見積もり

export type AudioEntry = {
  file: string; // プロジェクトからの相対パス
  duration: number; // 秒
  text: string;
  speaker: number;
  speed: number;
};
export type AudioManifest = Record<string, AudioEntry>;

export type Beat = {
  key: string; // "<sceneId>.<index>"
  scene: string;
  index: number; // シーン内の順番
  say?: string;
  from: number; // 動画全体でのコマ
  frames: number;
  audio?: AudioEntry; // 今の原稿と合う音声がある場合だけ
  audioFrom: number; // 音声の開始コマ (シーン内ではなく全体)
};

export type SceneSpan = {
  id: string;
  index: number;
  from: number;
  frames: number;
  beats: Beat[];
};

export type Timeline = {
  fps: number;
  frames: number;
  scenes: SceneSpan[];
  beats: Beat[];
  missingAudio: string[]; // 原稿があるのに音声が無い (または古い) ビート
};

// シーンをビートの並びに分ける。
export function sceneBeats(scene: Scene): { say?: string }[] {
  switch (scene.type) {
    case "bullets": {
      const head = scene.say ? [{ say: scene.say }] : [];
      return [
        ...head,
        ...scene.items.map((it) => ({ say: typeof it === "string" ? undefined : it.say })),
      ];
    }
    case "code":
    case "compare":
      if (scene.steps && scene.steps.length > 0) {
        const head = scene.say ? [{ say: scene.say }] : [];
        return [...head, ...scene.steps.map((s) => ({ say: s.say }))];
      }
      return [{ say: scene.say }];
    case "custom":
      return scene.steps.map((s) => ({ say: s.say }));
    default:
      return [{ say: scene.say }];
  }
}

// bullets / code / compare の先頭に scene.say のビートがあるか
export function hasHeadBeat(scene: Scene): boolean {
  if (scene.type === "bullets") return Boolean(scene.say);
  if (scene.type === "code" || scene.type === "compare") return Boolean(scene.say && scene.steps && scene.steps.length > 0);
  return false;
}

// speaker を指定していない動画は -1 (エンジンの既定の話者で作った音声なら何でも合う) とする
export function voiceOf(video: Video) {
  return { speaker: video.voice.speaker ?? -1, speed: video.voice.speed };
}

export function audioMatches(entry: AudioEntry | undefined, say: string, voice: { speaker: number; speed: number }) {
  if (!entry) return false;
  if (voice.speaker >= 0 && entry.speaker !== voice.speaker) return false;
  return entry.text === say && entry.speed === voice.speed;
}

export function buildTimeline(
  video: Video,
  manifest: AudioManifest,
  voice: { speaker: number; speed: number },
): Timeline {
  const scenes: SceneSpan[] = [];
  const beats: Beat[] = [];
  const missingAudio: string[] = [];
  let cursor = 0;
  video.scenes.forEach((scene, sIdx) => {
    const span: SceneSpan = { id: scene.id, index: sIdx, from: cursor, frames: 0, beats: [] };
    sceneBeats(scene).forEach((b, i) => {
      const key = `${scene.id}.${i}`;
      const entry = manifest[key];
      let seconds = MIN_BEAT;
      let audio: AudioEntry | undefined;
      if (b.say) {
        if (audioMatches(entry, b.say, voice)) {
          audio = entry;
          seconds = LEAD + entry!.duration + TAIL;
        } else {
          missingAudio.push(key);
          seconds = LEAD + [...b.say].length / CHARS_PER_SEC / voice.speed + TAIL;
        }
        seconds = Math.max(seconds, MIN_BEAT);
      }
      const frames = Math.ceil(seconds * FPS);
      const beat: Beat = {
        key,
        scene: scene.id,
        index: i,
        say: b.say,
        from: cursor,
        frames,
        audio,
        audioFrom: cursor + Math.round(LEAD * FPS),
      };
      cursor += frames;
      span.beats.push(beat);
      beats.push(beat);
    });
    span.frames = cursor - span.from;
    scenes.push(span);
  });
  return { fps: FPS, frames: Math.max(cursor, 1), scenes, beats, missingAudio };
}

// あるコマが、どのシーン・ビートにあたるか
export function locate(tl: Timeline, frame: number): { scene: SceneSpan; beat: Beat } {
  const beat = tl.beats.find((b) => frame >= b.from && frame < b.from + b.frames) ?? tl.beats[tl.beats.length - 1];
  const scene = tl.scenes.find((s) => s.id === beat.scene)!;
  return { scene, beat };
}

// 字幕: ビートの原稿を文で区切り、文字数に比例して時間を割り当てる
export type Cue = { from: number; to: number; text: string };

export function captionCues(tl: Timeline): Cue[] {
  const cues: Cue[] = [];
  for (const b of tl.beats) {
    if (!b.say) continue;
    const start = b.audioFrom;
    const end = b.audio ? b.audioFrom + Math.round(b.audio.duration * FPS) : b.from + b.frames - Math.round(TAIL * FPS);
    const parts = splitSentences(b.say);
    const total = parts.reduce((n, p) => n + [...p].length, 0) || 1;
    let at = start;
    parts.forEach((p, i) => {
      const len = Math.round(((end - start) * [...p].length) / total);
      const to = i === parts.length - 1 ? end : at + len;
      cues.push({ from: at, to, text: p });
      at = to;
    });
  }
  return cues;
}

const MAX_CUE = 34;

export function splitSentences(text: string): string[] {
  const sentences = text
    .split(/(?<=[。！？!?])(?![」』）)])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const s of sentences) {
    if ([...s].length <= MAX_CUE) {
      out.push(s);
      continue;
    }
    // 長い文は読点で分ける
    let buf = "";
    for (const piece of s.split(/(?<=[、，,])/)) {
      if ([...(buf + piece)].length > MAX_CUE && buf) {
        out.push(buf);
        buf = piece;
      } else buf += piece;
    }
    if (buf) out.push(buf);
  }
  return out;
}
