# video.yaml の書き方

形の定義は `tool/src/schema.ts` にある。見本は `examples/dns-resolution/video.yaml` である。

## 全体

```yaml
title: DNS の名前解決       # 動画の題。画面の隅にも出る
theme: whiteboard           # 既定。ほかに editorial | blueprint
voice:
  speaker: 888753763        # 省略するとエンジンの既定の話者。一覧は `explainer engine speakers`
  speed: 1.5                # 話す速さ (0.5〜2、既定は 1.5)
subtitles: true             # 字幕を焼き込む (.srt は常に出る)
readings:                   # 読みの一括登録。全セリフの音声に効き、画面と字幕は表記のまま
  DNS: ディーエヌエス
  kubectl: キューブコントロール
scenes: [...]
```

- `readings` よりその場の `{表記|よみ}` が優先する。登録語どうしが重なるときは長い語を優先し、置き換えた後の読みは再び置き換えない。
- 英数字の語は単語単位で合わせる (`API` は `APIs` に効かない)。大文字と小文字は区別する。

## ビート

ナレーション 1 本 (`say`) が 1 ビートである。音声の長さに合わせて、ビートの長さが決まる。画面の動き (箇条書きが 1 つ出る、パケットが動く) はビートの頭に始まる。

- `say` の中の `{表記|よみ}` は、画面と字幕では表記、音声ではよみになる。
- 画面の文字の `**強調**` はテーマの差し色、`` `コード` `` は等幅になる。

## シーン

どのシーンも `id` (英小文字・数字・`-`・`_`) と `type` を持つ。コメントは `id` で場所を指すので、作り直しても `id` は変えない。

### title / section / statement

```yaml
- id: title
  type: title
  title: DNS の名前解決
  subtitle: example.com が IP アドレスになるまで
  say: ...

- id: part2
  type: section
  title: キャッシュ
  kicker: 2 回目からが速い理由   # 省略できる
  say: ...

- id: hook
  type: statement
  text: コンピュータは **名前** ではなく **番号** で相手を探す   # 48 字まで
  note: 補足の一文                                          # 省略できる
  images:                                                   # 省略できる (3 枚まで、文の下に横に並べる。say は書けない)
    - { src: images/example.png, caption: 一行の補足 }
  say: ...
```

### bullets

項目ごとに `say` を書くと、ナレーションに合わせて 1 つずつ出る。今話している項目以外は薄くなる。`images` を付けるときは、左に文字 (3 個・15 字まで)・右に画像 (2 枚まで縦並び) になる。`items` を省いて `images` だけ (3 枚まで横並び) にすると、画像ごとに `say` を書いて 1 枚ずつ出せる。

```yaml
- id: roles
  type: bullets
  heading: 登場するサーバー
  say: 項目の前に流すナレーション (省略できる)
  images:                                     # 省略できる。形式は PNG・JPEG・WebP
    - src: images/console.png                 # 素材ディレクトリの images/ に置く
      crop: { x: 120, y: 80, w: 960, h: 540 } # 省略可。元画像のピクセル、x・y は左上
      caption: 右上の「作成」から始める       # 一行の補足 (24 字まで)。省略可
  items:
    - text: "**フルリゾルバ** — 代わりに聞いて回る係"
      sub: プロバイダや 8.8.8.8 など    # 省略できる
      say: まず、利用者の代わりに聞いて回るフルリゾルバ。
    - 文字列だけの項目は最初から出る

- id: before-after
  type: bullets
  heading: 設定の前と後
  images:                                     # items が無いときは 3 枚まで横に並び、画像ごとに say を書ける
    - { src: images/before.png, caption: 変更前, say: 変更前はこうなっています。 }
    - { src: images/after.png, caption: 変更後, say: 変更すると、こう変わります。 }
```

- キーは `images` のみ (1 枚でも配列)。付けられるのは `bullets` と `statement` だけ。
- 画像は縦横比を保って収める (`crop` は元画像を書き換えない)。`items` がある `bullets` や `statement` の画像には `say` を書けない。

### compare

```yaml
- id: ttl
  type: compare
  heading: TTL の決め方
  left: { title: 長い TTL, items: [速い, 変更が遅れる] }
  right: { title: 短い TTL, items: [変更がすぐ届く, 問い合わせが増える] }
  steps:                      # 省略すると両方を一度に出し、scene の say を流す
    - { say: ..., show: left }
    - { say: ..., show: right }   # left | right | both
```

### code

```yaml
- id: dig
  type: code
  heading: 自分で確かめる
  lang: shell
  code: |
    $ dig +trace example.com
    ...
  steps:
    - { say: ..., lines: "1" }      # 強調する行。"2-4" や "1,3" も書ける
    - { say: ..., lines: "2-4" }
```

16 行・70 桁までにする。

### custom (一枚絵)

絵と動きは素材の `scenes/<名前>.tsx` に書き、ここにはセリフの区切りだけを書く。1 ステップ = 1 セリフ = 1 つの動きである。書き方と指示は [diagram.md](diagram.md) にある。

```yaml
roles:                          # 全体に書く。一枚絵の役割 (持ち主) で、書いた順にテーマの色が割り当たる (5 個まで)
  client: { label: 利用者の端末 }
  resolver: { label: 聞いて回る側 }

scenes:
  - id: flow
    type: custom
    file: scenes/flow.tsx
    heading: 問い合わせの流れ
    steps:
      - say: 問い合わせ「example.com は?」が、ブラウザからフルリゾルバへ届きます。
      - say: ...
```

## コメントの状態 (comments.json)

| 状態 | 意味 |
| :-- | :-- |
| 下書き (`draft`) | 人間が書いたが、まだ「対応を依頼」していない。人間の返信も下書きに戻す |
| 要対応 | 依頼された (`requestedAt`) 後、エージェントがまだ返信していない (`answeredAt` が古い) |
| 解決 (`status: resolved`) | 片付いた |

「対応を依頼」1 回ぶんは `requests` に残る。`explainer wait` が受け付けると `status` が `pending` から `accepted` になる。

## コメントの付け先 (comments.json)

`explainer comments` の表示はこれを読みやすくしたものである。

| kind | 意味 |
| :-- | :-- |
| `general` | 全体 |
| `outline` | 構成案の `block` 番目のブロック (`excerpt` はその書き出し) |
| `video` | `scene` の `beat` 番目のビート、`frame` (30fps)。`x`・`y`・`w`・`h` があれば、動画の上でドラッグして選んだ範囲 (1920x1080、x・y は左上)。`w` が無ければ点。`say` はそのときのナレーション |
