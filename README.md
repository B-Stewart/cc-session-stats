# cc-session-stats

TypeScript/Node CLI that statically parses Claude Code JSONL logs and generates a multi-page HTML report. No AI calls are made; all stats, costs, segments, and insights are computed at generation time.

## Commands

```sh
npm install
npm run build
npm run generate -- --claude-dir ~/.claude --out report-out --since 30d
npm run generate:sample
```

Open `report-out/index.html` (or `site-out/index.html` for the sample script).

## CLI flags

- `--claude-dir PATH`: Claude directory, default `~/.claude`.
- `--out PATH`: output static site directory, default `report-out`.
- `--pricing-config PATH`: pricing JSON, default `pricing.default.json`.
- `--since 30d|7d|24h|all`: include events/sessions since now minus days (`d`) or hours (`h`), or all history. Parser accepts any integer with `d` or `h`, plus `all`.
- `--idle-minutes N`: split sessions into segments after timestamp gaps above this threshold, default `60`.

Subagent JSONL files nested under session folders are included by default. Zone identifier files are ignored.

Unknown model prices are listed as missing and cost `$0` for that model until added to the pricing config.
