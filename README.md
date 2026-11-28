# token-tab

A guest check for LLM tokens. Type a count, or paste a usage object, and get a receipt you can compare, print, and hand to someone. No account. No server. Nothing is uploaded.

On 26–27 November 2026, DeepSeek started testing an in-app slip that shows the tokens and the API-priced estimate for a single turn, while the chat itself stayed free. The same week, public price cards were carrying new flagship rates, including OpenAI’s GPT-6.2 Astra and GPT-6.2 Sol. token-tab is that slip for any model, added up on your machine.

![Guest check for the reported DeepSeek turn, compared with GPT-6.2 Sol, Claude Sonnet 5.5, and Gemini 4 Hydrogen](docs/receipt.png)

![The order pad beside the check, on a desktop window](docs/app.png)

![The order form on a narrow screen](docs/mobile.png)

The page has an English / 中文 switch in the header. The choice is saved in this browser. On a first visit, a browser language starting with `zh` opens in Simplified Chinese.

页面右上角可以在 English 和中文之间切换，选择会记在这台浏览器里。第一次打开时，如果浏览器语言以 `zh` 开头，默认是简体中文。

![简体中文客人账单](docs/zh-receipt.png)

## 中文简介

token-tab 是一张可以分享的 LLM「客人账单」。2026 年 11 月 26–27 日，DeepSeek 开始灰度测试：每一轮对话结束后展示 token 用量，并按 API 价格估算费用，同时标明个人聊天仍然免费。同一时期，公开价目上已经能看到新的旗舰单价，包括 OpenAI 的 GPT-6.2 Astra 与 GPT-6.2 Sol。

这个页面不需要账号，也不连接服务器。你可以手填输入、输出和缓存 token，或粘贴 OpenAI、Anthropic，以及 `{input_tokens, output_tokens}` 这种用量 JSON。价目表注明了 2026-11-28 读取的公开来源；任何一行都能改，改动只存在这台浏览器的 localStorage 里。启发式估 token（约 4 个码位算 1 个）会标明「不是计费读数」。导出 PNG、SVG、Markdown 或纯文本，也可以直接打印。它不是服务商的正式发票。

## Demo

[https://tz0127302-cell.github.io/token-tab/](https://tz0127302-cell.github.io/token-tab/)

The site is the static build from `main`, published by GitHub Actions. The first time, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. After that, every push to `main` runs the tests and deploys `dist/`.

## Make a check

1. Enter cache-miss input, cache-hit input, and output. Typed input is the miss, not an OpenAI-style prompt total. Cache writes (Anthropic’s 5-minute and 1-hour buckets) are optional.
2. Or paste usage JSON. OpenAI chat completions (`prompt_tokens` plus `prompt_tokens_details.cached_tokens`), OpenAI Responses (`input_tokens` plus `input_tokens_details.cached_tokens`), and Anthropic (`input_tokens`, `cache_read_input_tokens`, `cache_creation` or `cache_creation_input_tokens`) are recognized, including a `usage` object nested in a larger payload. A bare `{input_tokens, output_tokens}` object is the cache miss and the output; `cached_tokens` is not subtracted.
3. Or estimate from pasted text. The count is Unicode code points ÷ 4, rounded up. The check says so. It is not a tokenizer and it is not a bill. Cache hits cannot be guessed from raw text.
4. Pick the model that the check is for, and any others to answer “what would this have cost?”. Rates are USD per 1 million tokens.
5. Copy Markdown or plain text, download PNG or SVG, or print. The print stylesheet keeps the slip and drops the chrome.

The sample loaded on a first visit is the turn described in reports from 27 November 2026: about 185,000 cache-hit tokens, 12,000 cache-miss tokens, and 1,470 output tokens, priced on DeepSeek’s published USD off-peak Flash card. The banner says it is a sample.

## Prices

Read on **28 November 2026** from public price cards. Every built-in row has `verified: true` and a `sourceUrl`. Figures below are USD per 1 million tokens.

- [OpenAI API pricing](https://developers.openai.com/api/docs/pricing) — standard tier. Where OpenAI splits short and long context, the row is the short-context rate (272K input tokens or fewer).
- [Anthropic Claude API pricing](https://platform.claude.com/docs/en/about-claude/pricing) — global list price, not the US-only 1.1× inference geo.
- [Gemini API pricing](https://aistudio.google.com/docs/pricing) — paid tier. Cached figures are implicit context-cache reads.
- [DeepSeek API pricing](https://api-docs.deepseek.com/quick_start/pricing/) — USD list. The CNY card is a different price list.

### OpenAI

| Model | Input | Cache hit | Output |
| --- | ---: | ---: | ---: |
| GPT-6.2 Astra | 8 | 0.40 | 40 |
| GPT-6.2 Sol | 2 | 0.10 | 10 |
| GPT-5 | 1.25 | 0.125 | 10 |
| GPT-5 mini | 0.25 | 0.025 | 2 |
| GPT-4.1 | 2 | 0.50 | 8 |
| GPT-4o mini | 0.15 | 0.075 | 0.60 |

GPT-5 and GPT-4.1 are still on the price card; their model pages mark them deprecated.

### Anthropic

Cache hit is the published cache-read rate (0.025× base input on Fable 5.2, 0.05× on Opus 5.5 and Sonnet 5.5, 0.1× on Haiku 4.5). Write columns are the 5-minute and 1-hour cache-write rates.

| Model | Input | Cache hit | 5-min write | 1-hour write | Output |
| --- | ---: | ---: | ---: | ---: | ---: |
| Claude Fable 5.2 | 8 | 0.20 | 10 | 16 | 40 |
| Claude Opus 5.5 | 4 | 0.20 | 5 | 8 | 20 |
| Claude Sonnet 5.5 | 2 | 0.10 | 2.50 | 4 | 10 |
| Claude Haiku 5.5, up to 100K | 0.10 | 0.01 | 0.125 | 0.20 | 0.50 |
| Claude Haiku 5.5, over 100K | 0.50 | 0.05 | 0.625 | 1 | 2.50 |
| Claude Haiku 4.5 | 1 | 0.10 | 1.25 | 2 | 5 |

Haiku 5.5’s prompt length includes cache reads and writes. Pasted JSON that names Haiku 5.5 and crosses 100K tokens selects the over-100K row.

### Google

| Model | Input | Cache hit | Output | Window on the card |
| --- | ---: | ---: | ---: | --- |
| Gemini 4 Carbon, intro | 2 | 0.10 | 10 | through 30 Nov 2026 |
| Gemini 4 Carbon, from 1 Dec | 4 | 0.20 | 20 | from 1 Dec 2026 |
| Gemini 4 Argon, intro | 2 | 0.10 | 10 | through 30 Nov 2026 |
| Gemini 4 Argon, from 1 Dec | 4 | 0.20 | 20 | from 1 Dec 2026 |
| Gemini 4 Neon | 3 | 0.15 | 15 | listed rate |
| Gemini 4 Hydrogen | 1.50 | 0.075 | 7.50 | listed rate |
| Gemini 3.8 Flash, intro | 0.75 | 0.075 | 3.75 | through 31 Dec 2026 |
| Gemini 3.5 Flash-Lite | 0.30 | 0.03 | 2.50 | listed rate |

When pasted JSON names Carbon or Argon, the check date picks the row whose window contains that date. The card lists Gemini 3.8 Flash at $1.50 / $7.50 / $0.15 from 1 January 2027; that later rate is not a separate row. Per-hour cache storage is not on the check.

### DeepSeek

| Model | Cache miss | Cache hit | Output |
| --- | ---: | ---: | ---: |
| DeepSeek Flash, off-peak | 0.15 | 0.003 | 0.60 |
| DeepSeek Flash, peak | 0.30 | 0.006 | 1.20 |
| DeepSeek V4 Pro, off-peak | 0.66 | 0.022 | 1.98 |
| DeepSeek V4 Pro, peak | 1.32 | 0.044 | 3.96 |

Off-peak is half of peak. Peak hours on the pricing page are 01:00–04:00 and 06:00–10:00 UTC, Monday through Friday, excluding Chinese public holidays. Other hours, including weekends, are off-peak. Pasted JSON that says `deepseek-flash` or `deepseek-v4-pro` selects the off-peak row; switch to peak yourself when the call fell in peak hours. `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` are documented as routing to Flash. V4 Pro is still printed with its own rates; a September 2026 notice said that id would route to Flash until V4.1-Pro, so use the Flash row if that is what the invoice does.

### What these rows leave out

Long-context OpenAI rates, OpenAI 30-minute and 12-hour cache writes, batch, fast, ultrafast, US-only inference, grounding, tool-call fees, taxes, and per-hour cache storage. Each row’s note in the app says which of those the card publishes separately. If you need one of them, edit the rate. The check will say EDITED.

### Update the book

Built-in rates live in [`src/pricebook.ts`](src/pricebook.ts).

1. Read the public card. Do not invent a number, and do not mark a guess `verified: true`.
2. Change the decimal strings, the note, and `asOf` to the day you read the card. Keep `sourceUrl`.
3. Add a second row when the card itself prints two windows (an intro price and a later price), and set `window` so a pasted model id selects the one that matches the check date.
4. Run `npm test`. The sample DeepSeek total is locked at `$0.003237`, and every row must keep an `https://` source.

A price you cannot verify belongs in the in-app **Add a row** control. It is stamped UNVERIFIED, stored only in `localStorage` under `token-tab.v1`, and is never described as a published rate. **Reset saved price book** drops overrides and custom rows. The published book stays.

## Run locally

Node.js 22 or newer.

```bash
npm install
npm run dev
```

Then open the URL Vite prints. `npm run build` typechecks and writes `dist/`. `npm run preview` serves that build. Asset paths are relative, so the same `dist/` works on GitHub Pages.

```bash
npm test
npm run build
npm run preview
```

## Tests and CI

Vitest covers the cost arithmetic, half-up currency rounding, the OpenAI / Anthropic / generic parsers, the text heuristic, model-id matching (including Gemini’s date windows and Haiku’s 100K split), and the receipt text. [`.github/workflows/test.yml`](.github/workflows/test.yml) runs `npm test` and `npm run build` on every push and pull request. [`.github/workflows/pages.yml`](.github/workflows/pages.yml) runs the same checks on `main` and then deploys.

## Contributing

Issues and pull requests are welcome, especially a dated correction to a published rate.

- Keep a pull request small enough to read.
- Use a conventional commit (`feat`, `fix`, `docs`, `test`, `chore`).
- A price change needs the public URL in the row and a test if a locked total moves.
- Do not add analytics, accounts, or a network call on the path that adds up a check. Fonts are bundled.

## Limitations

This is not an official invoice and not a charge. Provider invoices, prepaid balances, free consumer chats, and tokenizer counts can all disagree with the slip. Reasoning tokens reported inside an output total are not added a second time. The text estimate is a heuristic. Prices go stale the day a vendor edits the card. Overrides live in this browser only.

## License

[MIT](LICENSE).
