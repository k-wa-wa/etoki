# etoki

IT の話題を、ナレーションと字幕付きの解説動画 (mp4) にするスキルと、その道具 (`explainer` コマンド) のリポジトリである。名前は絵解き (絵を指しながら語って説き明かす説明のやり方) から取った。スキル名は `explainer-video`、コマンド名は `explainer` のままにしている。

## 置き場所

| 場所 | 中身 |
| :-- | :-- |
| `.agents/skills/explainer-video/SKILL.md` | 動画を作る手順。「xxx を解説して」「この記事を動画にして」と頼まれたら、まずこれを読む |
| `.agents/skills/explainer-video/diagram.md` | 一枚絵 (物を動かして見せる図) の作り方と指示 |
| `.agents/skills/explainer-video/reference.md` | `video.yaml` の書き方とコメントの形 |
| `.agents/skills/explainer-video/tool/` | `explainer` コマンド (Remotion・レビュー画面・音声合成) |
| `.agents/skills/explainer-video/examples/` | 見本 |

`.claude/skills` は `.agents/skills` へのリンクである。スキルを足すときは `.agents/skills/` に置く。

## 道具を直すとき

```bash
cd .agents/skills/explainer-video/tool
npm ci
npx tsc --noEmit                                   # 型検査
./bin/explainer check ../examples/dns-resolution  # 見本の検査
```

- 見た目を変えるときは `tool/remotion/themes/` のテーマを直す。1 本の動画のために、その場限りの見た目を足さない。
- レビュー画面などの UI を変える前は仕様・案を、実装後は実際に動く画面を、`~/ghq/github.com/k-wa-wa/nuage-workspace/.agents/skills/design-review/SKILL.md` に従ってレビューする。
- 道具の振る舞いを変えたら、`SKILL.md`・`diagram.md`・`reference.md` の説明を合わせて直す。
- 見本 (`examples/dns-resolution`) が書き出せることを確かめる。音声・動画・静止画・コメントは生成物なので、コミットしない。
