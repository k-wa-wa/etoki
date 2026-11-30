// DNS の名前解決 (見本): 問い合わせがフルリゾルバから各サーバーを回り、答えになって戻る
import { Arrow, Box, Canvas, Note, Token, layout, useStep } from "explainer";

const L = layout({
  boxes: {
    pc: { label: "ブラウザ", kind: "actor", role: "client", x: 110, y: 380 },
    resolver: { label: "フルリゾルバ", sub: "代わりに聞いて回る", role: "resolver", x: 620, y: 380, w: 320 },
    cache: { label: "キャッシュ", kind: "db", role: "resolver", x: 620, y: 640 },
    root: { label: "ルートサーバー", sub: "最上位の案内係", role: "authority", x: 1240, y: 130, w: 320 },
    tld: { label: "TLD サーバー", sub: ".com の担当", role: "authority", x: 1240, y: 380, w: 320 },
    auth: { label: "権威サーバー", sub: "答えそのものを持つ", role: "authority", x: 1240, y: 630, w: 320 },
  },
  arrows: {
    q: { from: "pc", to: "resolver" },
    r1: { from: "resolver", to: "root" },
    r2: { from: "resolver", to: "tld" },
    r3: { from: "resolver", to: "auth" },
    c: { from: "resolver", to: "cache", kind: "async" },
  },
});

const ASK = "example.com は?";
const ANSWER = "93.184.215.14";

export default function Flow() {
  const s = useStep();
  return (
    <Canvas
      layout={L}
      camera={s.track({ 0: "all", 6: { on: ["resolver", "auth"], zoom: 1.3 }, 8: "all" })}
      focus={s.track({ 1: ["pc", "resolver", "q"], 2: ["resolver", "root", "r1"], 4: ["resolver", "tld", "r2"], 6: ["resolver", "auth", "r3"], 8: null })}
    >
      {/* 配置は最初に全部出し、最後まで動かさない */}
      <Arrow id="q" />
      <Arrow id="r1" />
      <Arrow id="r2" />
      <Arrow id="r3" />
      <Arrow id="c" />
      <Box id="pc" flash={s.flash(9)} />
      <Box id="resolver" />
      <Box id="cache" highlight={s.on(10)} />
      <Box id="root" highlight={s.on([2, 3])} />
      <Box id="tld" highlight={s.on([4, 5])} />
      <Box id="auth" highlight={s.on([6, 7])} />

      {/* 1 ステップに 1 つの動き */}
      <Token step={1} along="q" label={ASK} end="keep" />
      <Token step={2} along="r1" label={ASK} end="keep" />
      <Token step={3} along="r1" reverse start="continue" was={ASK} label=".com は TLD サーバーへ" />
      <Token step={4} along="r2" label={ASK} end="keep" />
      <Token step={5} along="r2" reverse start="continue" was={ASK} label="権威サーバーへ" />
      <Token step={6} along="r3" label={ASK} end="keep" />
      <Token step={7} along="r3" reverse start="continue" was={ASK} label={ANSWER} end="keep" until={9} />
      <Token step={8} along="c" label={ANSWER} end="keep" until={Infinity} />
      <Token step={9} along="q" reverse start="continue" role="authority" label={ANSWER} end="keep" until={Infinity} />
      <Note on="cache" text="TTL の間だけ保存" show={s.on(10)} />
    </Canvas>
  );
}
