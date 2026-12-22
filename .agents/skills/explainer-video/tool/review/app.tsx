// レビュー画面。構成案と動画のプレビューにコメントを付け、まとめてエージェントに対応を依頼する。
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Player, type PlayerRef } from "@remotion/player";
import { marked } from "marked";
import { ExplainerVideo } from "../remotion/Video";
import { FPS, HEIGHT, WIDTH, locate, type Timeline } from "../src/timeline";
import type { Video } from "../src/schema";
import type { Comment, Request, Target } from "../src/comments";
import type { Finding } from "../src/lint";
import type { ImageMeta } from "../src/images";

type ApiState = {
  dir: string;
  name: string;
  video?: Video;
  timeline?: Timeline;
  imageInfo?: Record<string, ImageMeta>;
  assetVersions?: Record<string, number>;
  errors: string[];
  findings: Finding[];
  outline?: string;
};
type Tab = "outline" | "video";
type Rect = { x: number; y: number; w: number; h: number }; // 1920x1080 の座標

const api = {
  state: () => fetch("/api/state").then((r) => r.json() as Promise<ApiState>),
  comments: () => fetch("/api/comments").then((r) => r.json() as Promise<{ comments: Comment[]; requests: Request[] }>),
  post: async (url: string, body: unknown) => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? r.statusText);
    return j;
  },
};

// src/comments.ts の needsAgent と同じ判定 (node の API を画面に持ち込まないよう複製している)
const needsAgent = (c: Comment) => c.status === "open" && Boolean(c.requestedAt) && (!c.answeredAt || c.answeredAt < c.requestedAt!);
const unsent = (c: Comment) => c.status === "open" && Boolean(c.draft);

// 00:36 の形
const mmss = (frame: number) => {
  const s = Math.floor(frame / FPS);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

function describe(t: Target): string {
  switch (t.kind) {
    case "general":
      return "全体";
    case "outline":
      return `構成案 #${t.block + 1}`;
    case "video":
      return `${t.scene} · ${mmss(t.frame)}${t.w ? " · 範囲" : t.x !== undefined ? " · 位置" : ""}`;
  }
}

const App: React.FC = () => {
  const [state, setState] = useState<ApiState>();
  const [comments, setComments] = useState<Comment[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) === "outline" ? "outline" : "video"));
  const [frame, setFrame] = useState(0);
  const [general, setGeneral] = useState(false); // 「全体」に付ける
  const [picking, setPicking] = useState(false); // 「範囲を選択」を押して、ドラッグを待っている
  const [outlinePick, setOutlinePick] = useState<Target | null>(null);
  const [region, setRegion] = useState<(Rect & { beat: string; frame: number }) | null>(null);
  const [error, setError] = useState<string>();
  const player = useRef<PlayerRef>(null);
  const [sideW, setSideW] = useState(() => {
    try {
      return Number(localStorage.getItem("explainer.sideW")) || 400;
    } catch {
      return 400;
    }
  });
  // 左右の境目をドラッグして、右の幅を変える。幅はこのブラウザだけに覚える
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sideW;
    let w = startW;
    const clamp = (v: number) => Math.round(Math.min(Math.max(v, 340), window.innerWidth * 0.6));
    const move = (ev: PointerEvent) => {
      w = clamp(startW + (startX - ev.clientX));
      setSideW(w);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("resizing");
      try {
        localStorage.setItem("explainer.sideW", String(w));
      } catch {}
    };
    document.body.classList.add("resizing");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const reload = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([api.state(), api.comments()]);
      setState(s);
      setComments(c.comments);
      setRequests(c.requests);
      setError(undefined);
    } catch (e: any) {
      setError(`読み込みに失敗した: ${e.message}`);
    }
  }, []);

  useEffect(() => {
    reload();
    const es = new EventSource("/events");
    let serverVersion: string | undefined;
    es.addEventListener("hello", (ev) => {
      const next = JSON.parse((ev as MessageEvent).data).version as string;
      if (serverVersion && serverVersion !== next) location.reload();
      serverVersion = next;
    });
    es.addEventListener("change", (ev) => {
      const what = JSON.parse((ev as MessageEvent).data).what as string;
      if (what === "app") location.reload();
      else reload();
    });
    return () => es.close();
  }, [reload]);

  useEffect(() => {
    location.hash = tab;
    if (tab === "outline" && state && !state.outline && state.video) setTab("video");
    if (tab === "video" && state && !state.video && state.outline !== undefined) setTab("outline");
  }, [tab, state]);

  // プレイヤーの今のコマを追う
  useEffect(() => {
    const p = player.current;
    if (!p) return;
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    p.addEventListener("frameupdate", onFrame);
    return () => p.removeEventListener("frameupdate", onFrame);
  }, [state?.timeline, tab]);

  const video = state?.video;
  const timeline = state?.timeline;
  const here = timeline ? locate(timeline, Math.min(frame, timeline.frames - 1)) : undefined;

  // 選んだ範囲は、そのビートを離れたら外す
  useEffect(() => {
    if (region && here && here.beat.key !== region.beat) setRegion(null);
  }, [here?.beat.key, region]);

  const target: Target = useMemo(() => {
    if (general) return { kind: "general" };
    if (tab === "outline") return outlinePick ?? { kind: "general" };
    if (here) {
      const r = region ? { frame: region.frame, x: region.x, y: region.y, w: region.w, h: region.h } : { frame };
      return { kind: "video", scene: here.beat.scene, beat: here.beat.index, say: here.beat.say, ...r };
    }
    return { kind: "general" };
  }, [general, tab, outlinePick, here, frame, region]);

  const addComment = async (text: string) => {
    await api.post("/api/comments", { target, text });
    setRegion(null);
    setGeneral(false);
    setPicking(false);
    setOutlinePick(null);
    await reload();
  };

  const jump = (c: Comment) => {
    const t = c.target;
    if (t.kind === "video") {
      setTab("video");
      setTimeout(() => player.current?.seekTo(t.frame), 50);
    } else if (t.kind === "outline") setTab("outline");
  };

  if (!state) return <div className="empty">{error ?? "読み込み中"}</div>;

  const waiting = comments.filter(needsAgent).length;
  const showTabs = state.outline !== undefined && Boolean(video);
  const beatComments = comments.filter(
    (c) => c.status === "open" && c.target.kind === "video" && c.target.scene === here?.beat.scene && c.target.beat === here?.beat.index,
  );

  return (
    <div className="app">
      <header className="bar">
        <div className="title">
          <span className="name">{video?.title ?? state.name}</span>
          <span className="meta">{state.dir}</span>
        </div>
        {showTabs && (
          <nav className="tabs">
            <TabButton id="outline" tab={tab} setTab={setTab} label="構成案" />
            <TabButton id="video" tab={tab} setTab={setTab} label="動画" />
          </nav>
        )}
        <div className="badges">
          {timeline && timeline.missingAudio.length > 0 && <span className="badge warn">音声なし {timeline.missingAudio.length}</span>}
          {waiting > 0 && <span className="badge accent">依頼中 {waiting}</span>}
        </div>
      </header>
      {error && <div className="banner warn">{error}</div>}
      {state.errors.length > 0 && (
        <div className="banner warn">
          <b>video.yaml を読めない</b>
          {state.errors.map((e, i) => (
            <div key={i} className="mono">{e}</div>
          ))}
        </div>
      )}
      <main className="main" style={{ "--side-w": `${sideW}px` } as React.CSSProperties}>
        <section className="stage">
          {tab === "outline" && (
            <Outline
              md={state.outline ?? ""}
              comments={comments}
              picked={outlinePick?.kind === "outline" ? outlinePick.block : undefined}
              onPick={(block, excerpt) => {
                setOutlinePick({ kind: "outline", block, excerpt });
                setGeneral(false);
              }}
            />
          )}
          {tab === "video" && video && timeline && (
            <>
              <div className="player-wrap">
                <Player
                  ref={player}
                  component={ExplainerVideo}
                  inputProps={{
                    video,
                    timeline,
                    imageInfo: state.imageInfo,
                    assets: { mode: "url", base: "/files/", versions: state.assetVersions },
                  }}
                  durationInFrames={timeline.frames}
                  fps={FPS}
                  compositionWidth={WIDTH}
                  compositionHeight={HEIGHT}
                  controls
                  clickToPlay={!picking}
                  style={{ width: "100%", aspectRatio: "16 / 9" }}
                  acknowledgeRemotionLicense
                />
                <Selector
                  comments={beatComments}
                  selected={region}
                  active={picking}
                  onSelect={(r) => {
                    setRegion({ ...r, beat: here!.beat.key, frame });
                    setGeneral(false);
                    setPicking(false);
                  }}
                />
              </div>
              {here && (
                <div className="now">
                  {here.beat.say && !here.beat.audio && (
                    <div className="meta">
                      <span className="badge warn">音声なし (長さは見積もり)</span>
                    </div>
                  )}
                  <div className="say">{here.beat.say ?? "(ナレーションなし)"}</div>
                </div>
              )}
              <Strip timeline={timeline} video={video} frame={frame} onSeek={(f) => player.current?.seekTo(f)} />
              <Findings findings={state.findings} />
            </>
          )}
        </section>
        <div className="splitter" onPointerDown={startResize} title="ドラッグで幅を変える" />
        <aside className="side">
          <CommentList comments={comments} onJump={jump} reload={reload} />
          <Composer
            tab={tab}
            target={target}
            general={general}
            hereLabel={tab === "outline" ? (outlinePick?.kind === "outline" ? `構成案 #${outlinePick.block + 1}` : undefined) : `現在の再生位置 ${mmss(region?.frame ?? frame)}`}
            region={tab !== "video" ? undefined : picking ? "picking" : region ? "selected" : "none"}
            onHere={() => setGeneral(false)}
            onGeneral={() => {
              setGeneral(true);
              setPicking(false);
              setRegion(null);
            }}
            onPick={() => {
              setGeneral(false);
              setRegion(null);
              if (picking) return setPicking(false);
              player.current?.pause();
              setPicking(true);
            }}
            onClearRegion={() => {
              setRegion(null);
              setPicking(false);
            }}
            onAdd={addComment}
            comments={comments}
            requests={requests}
            reload={reload}
          />
        </aside>
      </main>
    </div>
  );
};

const TabButton: React.FC<{ id: Tab; tab: Tab; setTab: (t: Tab) => void; label: string }> = ({ id, tab, setTab, label }) => (
  <button className={`tab ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>
    {label}
  </button>
);

// 「範囲を選択」を押したあと、動画の上でドラッグして範囲を選ぶ
const Selector: React.FC<{
  comments: Comment[];
  selected: Rect | null;
  active: boolean;
  onSelect: (r: Rect) => void;
}> = ({ comments, selected, active, onSelect }) => {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ sx: number; sy: number; x: number; y: number; px: number; py: number } | null>(null);
  const toVideo = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return {
      x: Math.min(Math.max(((e.clientX - r.left) / r.width) * WIDTH, 0), WIDTH),
      y: Math.min(Math.max(((e.clientY - r.top) / r.height) * HEIGHT, 0), HEIGHT),
    };
  };
  const rectOf = (d: NonNullable<typeof drag>): Rect => ({
    x: Math.min(d.sx, d.x),
    y: Math.min(d.sy, d.y),
    w: Math.abs(d.x - d.sx),
    h: Math.abs(d.y - d.sy),
  });
  const moved = (e: React.PointerEvent) => drag && Math.hypot(e.clientX - drag.px, e.clientY - drag.py) > 6;
  const shown = drag ? rectOf(drag) : selected;
  const pct = (r: Rect) => ({
    left: `${(r.x / WIDTH) * 100}%`,
    top: `${(r.y / HEIGHT) * 100}%`,
    width: `${(r.w / WIDTH) * 100}%`,
    height: `${(r.h / HEIGHT) * 100}%`,
  });
  return (
    <div className="selector-area">
      {active && (
      <div
        ref={box}
        className="selector"
        onPointerDown={(e) => {
          const p = toVideo(e);
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          setDrag({ sx: p.x, sy: p.y, x: p.x, y: p.y, px: e.clientX, py: e.clientY });
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          const p = toVideo(e);
          setDrag({ ...drag, x: p.x, y: p.y });
        }}
        onPointerUp={(e) => {
          if (!drag) return;
          if (moved(e)) onSelect(rectOf({ ...drag, ...toVideo(e) }));
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
      >
        {!drag && <span className="selector-guide">ドラッグして範囲を選ぶ</span>}
      </div>
      )}
      {comments.map((c, i) =>
        c.target.kind === "video" && c.target.x !== undefined ? (
          c.target.w ? (
            <span key={c.id} className="region existing" style={pct(c.target as Rect)} title={c.text}>
              <span className="region-num">{i + 1}</span>
            </span>
          ) : (
            <span key={c.id} className="pin" style={{ left: `${(c.target.x / WIDTH) * 100}%`, top: `${(c.target.y! / HEIGHT) * 100}%` }} title={c.text}>
              {i + 1}
            </span>
          )
        ) : null,
      )}
      {shown && shown.w > 0 && <span className="region current" style={pct(shown)} />}
    </div>
  );
};

const Strip: React.FC<{ timeline: Timeline; video: Video; frame: number; onSeek: (f: number) => void }> = ({ timeline, video, frame, onSeek }) => (
  <div className="strip">
    {timeline.scenes.map((s, i) => {
      const scene = video.scenes[i];
      const current = frame >= s.from && frame < s.from + s.frames;
      return (
        <div key={s.id} className={`scene ${current ? "on" : ""}`}>
          <button className="scene-head" onClick={() => onSeek(s.from + Math.min(20, s.frames - 1))}>
            <span className="mono">{String(i + 1).padStart(2, "0")}</span>
            <span className="kind">{scene.type}</span>
            <span className="id">{s.id}</span>
          </button>
          <div className="beats">
            {s.beats.map((b) => (
              <button
                key={b.key}
                className={`beat ${frame >= b.from && frame < b.from + b.frames ? "on" : ""} ${b.say && !b.audio ? "noaudio" : ""}`}
                style={{ flexGrow: b.frames }}
                onClick={() => onSeek(b.from + Math.min(20, b.frames - 1))}
                title={b.say}
              />
            ))}
          </div>
        </div>
      );
    })}
  </div>
);

const Findings: React.FC<{ findings: Finding[] }> = ({ findings }) => {
  if (findings.length === 0) return <div className="findings ok">check: 指摘なし</div>;
  const errors = findings.filter((f) => f.level === "error").length;
  return (
    <details className="findings" open={errors > 0}>
      <summary>
        check: error {errors} / warn {findings.length - errors}
      </summary>
      {findings.map((f, i) => (
        <div key={i} className={`finding ${f.level}`}>
          <span className="mono">{f.scene ?? "-"}{f.line ? `:${f.line}` : ""}</span> {f.message}
          {f.hint && <div className="meta">直し方: {f.hint}</div>}
        </div>
      ))}
    </details>
  );
};

const Outline: React.FC<{ md: string; comments: Comment[]; picked?: number; onPick: (block: number, excerpt: string) => void }> = ({ md, comments, picked, onPick }) => {
  const blocks = useMemo(() => marked.lexer(md).filter((t) => t.type !== "space"), [md]);
  if (!md) return <div className="empty">outline.md がまだ無い</div>;
  return (
    <div className="outline">
      {blocks.map((t, i) => {
        const count = comments.filter((c) => c.status === "open" && c.target.kind === "outline" && c.target.block === i).length;
        return (
          <div key={i} className={`block ${picked === i ? "on" : ""}`}>
            <div className="md" dangerouslySetInnerHTML={{ __html: marked.parser([t] as any) }} />
            <button className={`btn small ${count ? "has" : ""}`} onClick={() => onPick(i, t.raw.trim().slice(0, 80))}>
              {count ? `コメント ${count}` : "コメント"}
            </button>
          </div>
        );
      })}
    </div>
  );
};

// チャットのような入力欄。コメントを溜めて、まとめて対応を依頼する
const Composer: React.FC<{
  tab: Tab;
  target: Target;
  general: boolean;
  hereLabel?: string;
  region?: "none" | "picking" | "selected"; // 動画のときだけ
  onHere: () => void;
  onGeneral: () => void;
  onPick: () => void;
  onClearRegion: () => void;
  onAdd: (text: string) => Promise<void>;
  comments: Comment[];
  requests: Request[];
  reload: () => Promise<void>;
}> = ({ general, hereLabel, region, onHere, onGeneral, onPick, onClearRegion, onAdd, comments, requests, reload }) => {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const pending = comments.filter(unsent).length;
  const last = requests[requests.length - 1];
  const lastLeft = last ? comments.filter((c) => last.comments.includes(c.id) && needsAgent(c)).length : 0;
  const status = !last
    ? undefined
    : last.status === "pending"
      ? "依頼済み。エージェントの受け付け待ち"
      : lastLeft > 0
        ? `エージェントが対応中 (残り ${lastLeft} 件)`
        : "前回の依頼は対応済み";

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      setErr(undefined);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const add = () =>
    text.trim() &&
    run(async () => {
      await onAdd(text);
      setText("");
    });
  const request = () =>
    run(async () => {
      await api.post("/api/submit", {});
      await reload();
    });

  return (
    <div className="composer">
      <div className="composer-top">
        {/* どこへのコメントか */}
        <div className="seg target">
          {hereLabel && (
            <button className={!general ? "on" : ""} onClick={onHere}>
              {hereLabel}
            </button>
          )}
          <button className={general || !hereLabel ? "on" : ""} onClick={onGeneral}>
            全体
          </button>
        </div>
        {/* 画面の中の範囲を添える (動画のときだけ) */}
        {region === "none" && (
          <button className="btn small" onClick={onPick}>
            範囲を選択
          </button>
        )}
        {region === "picking" && (
          <span className="region-chip picking">
            選択中
            <button className="chip-close" onClick={onClearRegion} aria-label="選択をやめる" title="選択をやめる">
              ×
            </button>
          </span>
        )}
        {region === "selected" && (
          <span className="region-chip">
            範囲あり
            <button className="link" onClick={onClearRegion}>
              外す
            </button>
          </span>
        )}
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="直してほしいこと・気づいたこと"
        rows={3}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) add();
        }}
      />
      {err && <div className="finding error">{err}</div>}
      <div className="composer-actions">
        <span className={`meta status ${last?.status === "pending" || lastLeft > 0 ? "busy" : ""}`}>{status}</span>
        <button className="btn" disabled={busy || !text.trim()} onClick={add}>
          コメント
        </button>
        <button className="btn primary" disabled={busy || pending === 0} onClick={request}>
          対応を依頼{pending > 0 ? ` (${pending})` : ""}
        </button>
      </div>
    </div>
  );
};

const CommentList: React.FC<{ comments: Comment[]; onJump: (c: Comment) => void; reload: () => Promise<void> }> = ({ comments, onJump, reload }) => {
  const [filter, setFilter] = useState<"open" | "resolved">("open");
  const shown = comments.filter((c) => c.status === filter);
  const scroller = useRef<HTMLDivElement>(null);
  // チャットのように、増えたら一番下へ (一覧の中だけを動かし、ページは動かさない)
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [comments.length]);
  return (
    <div className="comments">
      <div className="comments-head">
        <span>コメント</span>
        <div className="seg">
          <button className={filter === "open" ? "on" : ""} onClick={() => setFilter("open")}>
            未解決
          </button>
          <button className={filter === "resolved" ? "on" : ""} onClick={() => setFilter("resolved")}>
            解決済み
          </button>
        </div>
      </div>
      <div className="comments-scroll" ref={scroller}>
        {shown.length === 0 && <div className="empty small">{filter === "open" ? "未解決のコメントは無い" : "解決済みのコメントは無い"}</div>}
        {shown.map((c) => (
          <CommentCard key={c.id} c={c} onJump={() => onJump(c)} reload={reload} />
        ))}
      </div>
    </div>
  );
};

const CommentCard: React.FC<{ c: Comment; onJump: () => void; reload: () => Promise<void> }> = ({ c, onJump, reload }) => {
  const [reply, setReply] = useState("");
  const toggle = async () => {
    await api.post(`/api/comments/${c.id}/status`, { status: c.status === "open" ? "resolved" : "open" });
    await reload();
  };
  const send = async () => {
    if (!reply.trim()) return;
    await api.post(`/api/comments/${c.id}/replies`, { text: reply });
    setReply("");
    await reload();
  };
  return (
    <div className={`card ${c.status}`}>
      <div className="card-head">
        <button className="card-target mono" onClick={onJump}>
          {describe(c.target)}
        </button>
        {unsent(c) && <span className="badge">未依頼</span>}
        {needsAgent(c) && <span className="badge accent">依頼済み</span>}
      </div>
      <div className="msg">
        <span className={`who ${c.author === "human" ? "" : "agent"}`}>{c.author === "human" ? "あなた" : c.author}</span>
        {c.text}
      </div>
      {c.replies.map((r, i) => (
        <div key={i} className="msg reply">
          <span className={`who ${r.author === "human" ? "" : "agent"}`}>{r.author === "human" ? "あなた" : r.author}</span>
          {r.text}
        </div>
      ))}
      <div className="card-actions">
        <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="返信" onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && send()} />
        <button className="btn small" onClick={toggle}>
          {c.status === "open" ? "解決" : "再開"}
        </button>
      </div>
    </div>
  );
};

createRoot(document.getElementById("root")!).render(<App />);
