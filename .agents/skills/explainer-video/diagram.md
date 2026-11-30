# 一枚絵を作る

解説動画の中で、思い描きにくい構成や処理の流れを、1 枚の図の上で物を動かして見せる場面の作り方である。絵と動きは素材の `scenes/<名前>.tsx` に書き、セリフは `video.yaml` に書く。

```yaml
# video.yaml
roles:                         # 役割 (持ち主)。書いた順にテーマの色が割り当たり、全編で固定する (5 個まで)
  client: { label: 利用者の端末 }
  resolver: { label: 聞いて回る側 }
scenes:
  - id: flow
    type: custom
    file: scenes/flow.tsx
    heading: 問い合わせの流れ   # この図で答える問い
    steps:                     # 1 ステップ = 1 セリフ = 1 つの動き
      - say: ...
```

見本は `examples/dns-resolution/` (`video.yaml` の flow と `scenes/flow.tsx`) にある。

## 作る手順

1. この図で答える問いを 1 つ決め、`heading` に書く。
2. 登場する物と、その持ち主・役割を決める。役割は `video.yaml` の `roles` に書く。
3. 配置を決める。流れの向き (下の「構図」) に沿って、TSX の `layout()` に書く。
4. 動きの台本を書く。1 ステップにつき、セリフ 1 つと動き 1 つにする。セリフは `video.yaml` の `steps`、動きは TSX に書く。
5. 確かめる。
   ```bash
   $E check <slug>                          # 型・色の直書き・セリフの指示語
   $E still <slug> --scene <id> --at mid    # 各ステップの動きの途中
   $E still <slug> --scene <id>             # 各ステップの終わり
   $E script <slug>                         # セリフを通しで読み返す (つながり)
   ```
   静止画を見て、下の「指示」を一つずつ満たしているかを確かめてから人間に見せる。`$E` は `tool/bin/explainer` である。

## 指示

### 構図

1. 1 枚の図では 1 つの問いに答える (例:「リクエストはどう DB まで届くか」)。問いは `heading` に書く。
2. 箱の粒度を揃える。サーバーとサーバー、プロセスとプロセスのように、同じ層だけを並べる。粒度の違うものは `groups` で包み、階層として見せる。
3. 向きに意味を持たせ、全編で固定する。左から右がリクエストと時間の流れで、応答は逆向きに戻る。上が利用者側、下がデータ側である。
4. 配置は最後まで動かさない。要素を後から出してもよいが、出る場所は最初から決めておく。見る人の「あそこにあった」という記憶を崩さない。
5. 要素は 10 個までにする。超えるなら図を分けるか、`camera` で寄って見せる。
6. 線を交差させない。

### 色・形・凡例

7. 色は持ち主や役割ごとに 1 色とし、全編で固定する (`roles` と各箱の `role`)。色コードは書かない。
8. 強調は「今の話題」にだけ使う (`highlight`)。強調の色はテーマが決めていて、役割の色とは別である。
9. 形は種類で決める。人は `actor`、DB は `db`、キューは `queue`、文書は `doc`、外部の大きなまとまりは `cloud` にする。同じ種類は同じ形にする。
10. 線の種類に意味を持たせる。実線 (`sync`) は呼び出し、破線 (`async`) は非同期や通知、点線 (`logical`) は論理的なつながりである。
11. 凡例を出し続ける。凡例は `Canvas` が役割と線の種類から自動で出すので、消さない。

### 動き

12. 動きは同時に 1 つにする。並行に動くこと自体を見せたいときだけ、`seq` で同じステップに複数を並べる。
13. 動く物には、何が動いているかを書く (例: `GET /users`、`ID トークン`)。ただの点にしない。
14. 状態が変わるときは、その場で見た目を切り替える。`Token` の `was` → `label`、`Box` の `label`・`role` と `flash` を使う。別の物に置き換えない。
15. どこで生まれ、どこで消えるかを見せる。生まれる物は `start="spawn"`、消費・破棄される物は `end="consume"`、保存される物は `end="keep"` で残す。
16. 注目は 1 か所にする。`Canvas` の `focus` で、今の話題以外を薄くする。
17. 結果は積み上げる。前のステップで起きたこと (保存されたデータなど) は見えたまま残す。
18. 待ちは待ちとして見せる。時間のかかる処理では、物をその場に留める (`end="keep"`)。
19. 正常の流れを先に 1 本通す。失敗の流れはその後に、別のステップ群として見せる。
20. 最後のステップは完了状態の絵で止める。最後の静止画だけで全体が分かるようにする。

### セリフ

21. 1 セリフ = 1 つの動きにする。
22. セリフは、今動いているものについてだけ話す。画面に出ていないものを語らない。
23. 主語を一致させる。画面で動いている物を主語にする (例:「トークンが API に届きます」)。途中で視点を変えない。
24. 比喩を使わない (例:「郵便屋さん」)。実物の名前で言う。
25. セリフの中の名前は、画面のラベルと一字一句同じにする。略さず、言い換えない。
26. 「これ」「ここ」「それ」を使わず、名指しする。字幕だけを読んでも分かるようにする (`check` が警告する)。
27. セリフどうしを接続詞でつなぐ。「まず」「すると」「そこで」「次に」「ところが」「最後に」や「〜ので」で、前の動きとの関係 (順番・原因・対比) を言う。1 セリフ = 1 動きにしても、話は 1 本につながって聞こえるようにする。
28. 今起きていることを現在形で言う。予告 (「後で説明しますが」) はしない。
29. 新しい用語は 1 セリフに 1 つまでにする。初めて出る用語は、その物が画面に出てから言う。
30. 数値 (ポート・TTL・件数など) は、セリフで言うなら画面にも出す。

### 組み立て

31. 図は次の順に組む。問いを出す → 登場する物を出す → 正常の流れを 1 本通す → 変化や例外を見せる → 全体に戻って終える。
32. 図の前後のスライドと、名前と色を揃える。

## TSX の書き方

`import` できるのは `"explainer"` と `"react"` だけである。色コード・色名・書体は書かない (`check` が止める)。座標は 1600 x 760 で、箱の `x`・`y` は中心である。カメラは配置の全体が収まるよう自動で合う。

```tsx
import { Arrow, Box, Canvas, Note, Token, layout, useStep } from "explainer";

const L = layout({
  boxes: {
    pc: { label: "ブラウザ", kind: "actor", role: "client", x: 110, y: 380 },
    resolver: { label: "フルリゾルバ", sub: "代わりに聞いて回る", role: "resolver", x: 620, y: 380, w: 320 },
  },
  arrows: { q: { from: "pc", to: "resolver" } },
});

export default function Flow() {
  const s = useStep();
  return (
    <Canvas layout={L} focus={s.track({ 1: ["pc", "resolver", "q"], 3: null })}>
      <Arrow id="q" />
      <Box id="pc" />
      <Box id="resolver" highlight={s.on(1)} />
      <Token step={1} along="q" label="example.com は?" end="keep" />
    </Canvas>
  );
}
```

### 配置: `layout({ boxes, arrows?, groups? })`

| 部品 | 項目 |
| :-- | :-- |
| `boxes` | `label`、`sub` (役割を一言)、`kind` (`box`・`actor`・`db`・`queue`・`cloud`・`doc`)、`role`、`x`・`y` (中心)、`w`・`h` |
| `arrows` | `from`・`to` (箱の id)、`kind` (`sync`・`async`・`logical`)、`label`、`route` (`straight`・`elbow`)、`bend` (弧の量) |
| `groups` | `label`、`x`・`y` (左上)、`w`・`h` |

### 時間: `useStep()`

| 名前 | 意味 |
| :-- | :-- |
| `step` | 今のステップ (0 から) |
| `at(n)` | ステップ n で現れる (0→1)。`Box` などの `show` に渡す |
| `until(n)` | ステップ n で消える (1→0) |
| `on(n)` / `on([n, m])` | そのステップの間だけ 1 になる。`highlight` に渡す |
| `flash(n)` | ステップ n の頭で一瞬光る。状態が変わった合図として `Box` の `flash` に渡す |
| `pick({ 0: a, 3: b })` | ステップごとの値。ラベルや役割をその場で切り替えるときに使う |
| `track({ 0: a, 3: b })` | `pick` と同じだが、前の値から滑らかに移る。`Canvas` の `camera`・`focus` に渡す |

### 部品

| 部品 | 主な props |
| :-- | :-- |
| `Canvas` | `layout`、`camera` (`"all"` か `{ on: [...], zoom }` を `s.track` で)、`focus` (薄くしない id の配列か `null`)、`legend` |
| `Box` | `id`、`show`、`highlight`、`flash`、`label`・`sub`・`role` (切り替え) |
| `Arrow` | `id`、`show`、`highlight`、`label` |
| `Group` | `id`、`show`、`highlight` |
| `Token` | `step`、`along` (矢印の id) か `at` (箱の id)、`reverse`、`label`、`was` (前の状態)、`role`、`start` (`spawn`・`continue`)、`end` (`consume`・`keep`・`pass`)、`until`、`seq` |
| `Note` | `on` (箱の id)、`text`、`show` |
| `useColors()` | 部品で描けない絵を自分で SVG で描くときの色 (`ink`・`muted`・`highlight`・`role(id)`) |

`Token` の続き方は次のとおりである。

- `end="keep"` の物は、届いた先で次のステップの頭まで留まる (`until` で延ばせる。最後まで残すなら `Infinity`)。
- 次のステップでは、同じ場所から `start="continue"` の `Token` が引き継いで動き出す。
- 状態が変わるなら、引き継ぐ `Token` に `was` (前のラベル) を書く。ステップの頭で、その場で切り替わってから動き出す。
