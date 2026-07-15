# cc-session-stats

`cc-session-stats` is a Node 20+ TypeScript CLI that parses Claude Code JSONL logs and generates a static, multi-page HTML usage report.

No AI calls are made. Stats, cost estimates, session segmentation, turn grouping, and insights are computed at generation time. Generated pages use only small inline JavaScript for UI behavior such as accordions and expand/collapse controls.

## Quick start

```sh
npm install
npm run build
npm run generate -- --claude-dir ~/.claude --out report-out --since 30d
```

Open the generated report:

```sh
npm run serve
```

Then visit `http://localhost:8080/index.html`.

To generate the included sample fixture report:

```sh
npm run generate:sample
npm run serve
```

`npm run generate:sample` reads `examples/claude-folders/brayden.claude` and writes `report-out/`.

## CLI flags

```txt
--claude-dir PATH      Claude config/log directory. Default: ~/.claude
--out PATH             Output static site directory. Default: report-out
--pricing-config PATH  Pricing JSON file. Default: pricing.default.json
--since VALUE          all, integer days like 30d, or integer hours like 24h. Default: 30d
--idle-minutes N       Segment split threshold. Default: 60
```

Logs are read from `<claude-dir>/projects/**/*.jsonl`, including nested `subagents/*.jsonl` files. Files ending in `:Zone.Identifier` are ignored.

`generateSite()` deletes and recreates the output directory. Do not point `--out` at a directory that contains files you want to keep.

## Report structure

The generated site has three levels:

```txt
index.html              Project/session overview
sessions/*.html         One parsed JSONL session per page
segments/*.html         One segment detail page per split segment
```

### Home page

The home page groups sessions by project and shows:

- total sessions, cost estimate, and token totals
- report-level insights, including a link to the most expensive session
- any models missing pricing, with exact model names to add to the pricing config
- project/session explorer with readable session titles

Session titles are selected from the first meaningful user prompt when possible. Noisy setup rows are skipped, including local-command caveats, empty slash commands such as `/sandbox`, and interruption status text. Slash-command rows with non-empty `<command-args>` are treated as meaningful and displayed as `/command — args` instead of raw XML.

### Session pages

Session pages show session-level totals and a segment table with:

- segment number
- start/end timestamps
- duration
- event count
- cost
- split reason

### Segment pages

Segment pages are organized around the human conversation:

- initial setup/meta events appear in an accordion
- each top-level user input becomes a turn card
- local command helper rows are grouped under their command invocation
  - `<local-command-caveat>`
  - `<local-command-stdout>`
  - `<local-command-stderr>`
- the final assistant response for a turn is shown inline under the user input
- internal execution details stay hidden in an accordion until expanded
  - thinking
  - tool calls
  - tool results
  - system/meta rows
  - intermediate assistant responses

Turn cards also surface summary metadata when available:

- model names used in the turn
- peak context usage with a small progress bar
- internal event counts in accordion summaries

Long message blocks are collapsed with a “Show more” button.

## Segmentation rules

Each JSONL file is parsed as one session. A session is split into segments when:

1. the timestamp gap between rows is greater than `--idle-minutes`
2. a `system` row has `subtype: "away_summary"`

Segments are also annotated when a large cache write appears after idle time, because that often indicates a cache miss or resume context rewrite. This annotation does not split by itself.

Segment start/end times use the first and last timestamped event in the segment, so untimestamped metadata rows do not cause `n/a` starts.

Subagent JSONL files are included as separate sessions. They are not merged into the parent session page.

## Token and context accounting

Tracked token fields:

- `input_tokens`
- `output_tokens`
- `cache_creation_input_tokens`
- `cache_read_input_tokens`

Nested usage fields under `usage.cache_creation` are folded into cache creation:

- `ephemeral_5m_input_tokens`
- `ephemeral_1h_input_tokens`

Claude transcript usage can repeat across multiple JSONL rows for one assistant response. Totals are de-duplicated by:

```txt
message.id || requestId || uuid
```

Context usage bars are estimates based on:

```txt
input + cache creation + cache read
```

They are compared against a known or assumed model context window. Current Claude-family unknown aliases default to a 200k context window for visualization.

Context color thresholds:

- green: below 30%
- yellow: 30% to below 70%
- red: 70% and above

## Pricing

Pricing is config-driven via `pricing.default.json`. Rates are USD per 1M tokens:

```json
{
  "models": {
    "model-name": {
      "input": 3,
      "output": 15,
      "cache_creation": 3.75,
      "cache_read": 0.3,
      "notes": "Explain source/assumption."
    }
  }
}
```

Unknown model prices are reported in the generated site and cost `$0` until added to the pricing config.

Default pricing includes observed sample aliases and public-estimate entries. Treat notes in `pricing.default.json` as assumptions, especially if you use enterprise/API-direct pricing.

Current notable estimate entries include:

- `claude-sonnet-5`
- `claude-opus-4-8`

Update these if your contract rates differ.

## Development

```sh
npm install
npm run build
npm run generate:sample
npm run serve
```

There is no automated test suite yet. Use `npm run build` plus `npm run generate:sample` as the focused verification path.

Do not edit generated `dist/`, `report-out/`, or report HTML directly. Change source files and regenerate.
