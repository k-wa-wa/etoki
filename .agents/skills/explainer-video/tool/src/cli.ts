// explainer コマンド
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isProject, loadState, loadVideo } from "./project";
import { sceneBeats } from "./timeline";
import { speechText } from "./voice";
import { acceptRequests, addReply, describeTarget, needsAgent, readComments, setStatus, type Comment } from "./comments";
import { themeNames, type ThemeName } from "./schema";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = `explainer <command> [options]

素材 (<dir>) は 1 本の動画のディレクトリ。省略するとカレントディレクトリを使う。

  init <slug> [--title <t>]          ./<slug>/ に outline.md と video.yaml の雛形を作る
  serve [dir] [--port 4580] [--host 127.0.0.1] [--no-open]
                                     レビュー画面を立てる (Orca の中ならタブを開く)
  check [dir] [--json]               video.yaml の形と見た目の約束を確かめる
  script [dir]                       すべてのセリフを順に出す (通しで読み返す)
  wait [dir] [--timeout <秒>]        画面の「対応を依頼」を待つ。依頼が来たら対応すべきコメントを出して終わる
  comments [dir] [--open|--all] [--json]
                                     コメントを一覧する (既定は依頼されて未対応のものだけ。
                                     --open は下書きを含む未解決、--all はすべて)
  reply [dir] <id> <text> [--resolve] [--as <name>]
                                     コメントに返信する
  resolve [dir] <id> [--as <name>] [--note <text>]
                                     コメントを解決にする
  reopen [dir] <id>                  解決を取り消す
  tts [dir] [--force]                ナレーションの音声を作る (変わったビートだけ)
  still [dir] [--scene <id>] [--theme <name>|all] [--at end|mid] [--scale 0.5]
                                     各ビートの静止画を stills/ に出す (見直し用)
  render [dir] [--theme <name>] [--allow-missing-audio]
                                     out/<slug>.mp4 と .srt を書き出す
  engine start|stop|status|speakers  AivisSpeech Engine を操作する
`;

type Args = { _: string[]; flags: Record<string, string | boolean> };
function parse(argv: string[]): Args {
  const out: Args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (key.startsWith("no-")) out.flags[key.slice(3)] = false;
      else if (next !== undefined && !next.startsWith("--") && !BOOL.has(key)) {
        out.flags[key] = next;
        i++;
      } else out.flags[key] = true;
    } else out._.push(a);
  }
  return out;
}
const BOOL = new Set(["json", "all", "resolve", "force", "allow-missing-audio", "open"]);

// 先頭の引数が素材ディレクトリなら取り出す
function takeDir(rest: string[], minRest = 0): string {
  if (rest.length > minRest && isProject(rest[0])) return rest.shift()!;
  if (isProject(".")) return ".";
  if (rest.length > minRest && fs.existsSync(rest[0]) && fs.statSync(rest[0]).isDirectory()) return rest.shift()!;
  throw new Error("素材ディレクトリ (video.yaml か outline.md があるところ) を指定する");
}

function printComments(list: Comment[]) {
  for (const c of list) {
    const state = c.status === "resolved" ? "解決" : c.draft ? "下書き" : needsAgent(c) ? "要対応" : "未解決";
    console.log(`[${c.id}] ${state}  ${describeTarget(c.target)}`);
    console.log(`  ${c.author}: ${c.text.replace(/\n/g, "\n  ")}`);
    for (const r of c.replies) console.log(`  └ ${r.author}: ${r.text.replace(/\n/g, "\n    ")}`);
  }
}

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

async function main() {
  const [cmd, ...argv] = process.argv.slice(2);
  const a = parse(argv);
  const rest = a._;
  const who = (a.flags.as as string) || "agent";
  switch (cmd) {
    case "init": {
      const slug = rest[0];
      if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) fail("init <slug> の slug は英小文字・数字・- で書く");
      const dir = path.resolve(slug);
      if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) fail(`${dir} は空ではない`);
      const title = (a.flags.title as string) || slug;
      fs.mkdirSync(dir, { recursive: true });
      const tpl = (name: string) => fs.readFileSync(path.join(ROOT, "templates", name), "utf8").replaceAll("{{title}}", title);
      fs.writeFileSync(path.join(dir, "outline.md"), tpl("outline.md"));
      fs.writeFileSync(path.join(dir, "video.yaml"), tpl("video.yaml"));
      console.log(`作った: ${dir}`);
      return;
    }
    case "serve": {
      const dir = takeDir(rest);
      const { serve } = await import("./server");
      await serve(dir, {
        port: Number(a.flags.port ?? 4580),
        host: (a.flags.host as string) ?? "127.0.0.1",
        open: a.flags.open !== false,
      });
      return; // サーバーは動き続ける
    }
    case "script": {
      // セリフを通しで読み返すため、すべてのナレーションを順に出す
      const dir = takeDir(rest);
      const { video, errors } = loadVideo(dir);
      if (!video) fail(errors.join("\n") || "video.yaml が無い");
      for (const scene of video!.scenes) {
        console.log(`\n## ${scene.id} (${scene.type})`);
        sceneBeats(scene).forEach((b, i) => console.log(`${String(i + 1).padStart(2)}. ${b.say ? speechText(b.say, video!.readings) : "(ナレーションなし)"}`));
      }
      return;
    }
    case "check": {
      const dir = takeDir(rest);
      const s = loadState(dir);
      if (s.video && s.errors.length === 0) {
        const { typecheckScenes } = await import("./scenes");
        s.findings.push(...typecheckScenes(dir, s.video));
      }
      if (a.flags.json) {
        console.log(JSON.stringify({ errors: s.errors, findings: s.findings, missingAudio: s.timeline?.missingAudio ?? [], seconds: s.timeline ? s.timeline.frames / 30 : 0 }, null, 2));
      } else {
        if (!s.video && s.errors.length === 0) console.log("video.yaml が無い");
        for (const f of s.findings) {
          const line = f.line ? `${f.line}行目: ` : "";
          console.log(`${f.level} [${f.scene ?? "-"}] ${line}${f.message}`);
          console.log(`  直し方: ${f.hint}`);
        }
        if (s.findings.length === 0) {
          for (const e of s.errors) console.log(`error ${e}`);
        }
        if (s.timeline) {
          console.log(`長さ ${(s.timeline.frames / 30).toFixed(1)}秒 / シーン ${s.timeline.scenes.length} / ビート ${s.timeline.beats.length}`);
          if (s.timeline.missingAudio.length) console.log(`音声が無い・古いビート: ${s.timeline.missingAudio.length} (tts で作る)`);
        }
        if (s.errors.length === 0 && s.findings.length === 0) console.log("指摘なし");
      }
      if (s.errors.length || s.findings.some((f) => f.level === "error")) process.exit(1);
      return;
    }
    case "comments": {
      const dir = takeDir(rest);
      const list = readComments(dir).comments.filter((c) => (a.flags.all ? true : a.flags.open ? c.status === "open" : needsAgent(c)));
      if (a.flags.json) return console.log(JSON.stringify(list, null, 2));
      if (list.length === 0) return console.log(a.flags.all ? "コメントは無い" : a.flags.open ? "未解決のコメントは無い" : "対応を依頼されたコメントは無い");
      printComments(list);
      return;
    }
    case "wait": {
      const dir = takeDir(rest);
      const timeout = Number(a.flags.timeout ?? 0) * 1000;
      const started = Date.now();
      // 画面の「対応を依頼」で comments.json に依頼が足される。それを受け付けたら終わる
      for (;;) {
        const got = acceptRequests(dir);
        if (got.length > 0) {
          const list = readComments(dir).comments.filter(needsAgent);
          console.log(`対応の依頼が来た (${list.length} 件)。対応したら reply で返信し、終わったらまた wait する\n`);
          printComments(list);
          return;
        }
        if (timeout && Date.now() - started > timeout) {
          console.log("時間内に依頼は来なかった");
          process.exit(2);
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    case "reply": {
      const dir = takeDir(rest, 2);
      const [id, ...text] = rest;
      if (!id || text.length === 0) fail("reply [dir] <id> <text>");
      const c = addReply(dir, id, text.join(" "), who, Boolean(a.flags.resolve));
      console.log(`返信した: ${c.id} (${c.status})`);
      return;
    }
    case "resolve":
    case "reopen": {
      const dir = takeDir(rest, 1);
      const id = rest[0];
      if (!id) fail(`${cmd} [dir] <id>`);
      if (cmd === "resolve" && a.flags.note) addReply(dir, id, String(a.flags.note), who, true);
      const c = setStatus(dir, id, cmd === "resolve" ? "resolved" : "open");
      console.log(`${c.id}: ${c.status}`);
      return;
    }
    case "tts": {
      const dir = takeDir(rest);
      const { synthesizeProject } = await import("./voice");
      const r = await synthesizeProject(dir, { force: Boolean(a.flags.force) });
      console.log(`音声: 作成 ${r.made} / 削除 ${r.removed} / 全 ${r.total} ビート (speaker ${r.speaker})`);
      return;
    }
    case "still": {
      const dir = takeDir(rest);
      const t = a.flags.theme as string | undefined;
      if (t && t !== "all" && !themeNames.includes(t as ThemeName)) fail(`theme は ${themeNames.join(" / ")} / all`);
      const { stills } = await import("./render");
      const files = await stills(dir, {
        scene: a.flags.scene as string | undefined,
        themes: t === "all" ? [...themeNames] : t ? [t as ThemeName] : undefined,
        scale: a.flags.scale ? Number(a.flags.scale) : undefined,
        at: a.flags.at === "mid" ? "mid" : "end",
      });
      for (const f of files) console.log(f);
      return;
    }
    case "render": {
      const dir = takeDir(rest);
      const t = a.flags.theme as ThemeName | undefined;
      if (t && !themeNames.includes(t)) fail(`theme は ${themeNames.join(" / ")}`);
      const { render } = await import("./render");
      const r = await render(dir, { allowMissingAudio: Boolean(a.flags["allow-missing-audio"]), theme: t });
      console.log(`書き出した: ${r.output} (${r.seconds.toFixed(1)}秒)\n字幕: ${r.srt}`);
      return;
    }
    case "engine": {
      const v = await import("./voice");
      switch (rest[0]) {
        case "start":
          console.log(`AivisSpeech Engine ${await v.ensureEngine()} が ${v.ENGINE_URL} で動いている`);
          return;
        case "stop":
          console.log(v.stopEngine() ? "止めた" : "このコマンドで起動したエンジンは無い");
          return;
        case "status": {
          const ver = await v.engineVersion();
          console.log(ver ? `動いている: ${ver} (${v.ENGINE_URL})` : `止まっている (${v.ENGINE_URL})`);
          return;
        }
        case "speakers":
          for (const s of await v.speakers()) console.log(`${s.name}: ${s.styles.map((x) => `${x.name}=${x.id}`).join(" ")}`);
          return;
        default:
          fail("engine start|stop|status|speakers");
      }
    }
    case undefined:
    case "help":
    case "--help":
      console.log(USAGE);
      return;
    default:
      fail(`知らないコマンド: ${cmd}\n\n${USAGE}`);
  }
}

// head などで出力を途中で閉じられても、誤りにしない
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EPIPE") process.exit(0);
  throw e;
});

main().catch((e) => fail(e?.message ?? String(e)));
