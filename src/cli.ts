#!/usr/bin/env node
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { parseClaudeDir, parseSince } from './parser.js';
import { loadPricing } from './pricing.js';
import { buildReport } from './stats.js';
import { generateSite } from './generator.js';

function arg(name:string, def?:string){ const i=process.argv.indexOf(name); return i>=0 ? process.argv[i+1] : def; }
function has(name:string){ return process.argv.includes(name); }
if (has('--help') || has('-h')) { console.log(`cc-session-stats\n\nFlags:\n  --claude-dir PATH   Claude config dir (default ~/.claude)\n  --out PATH          Output static site dir (default report-out)\n  --pricing-config PATH  Pricing JSON (default pricing.default.json)\n  --since 30d|7d|24h|all  Include sessions/events since now minus days/hours, or all (default 30d)\n  --idle-minutes N    Segment split threshold (default 60)\n\nSubagent JSONL files under session subdirectories are included by default.`); process.exit(0); }
const claudeDir = resolve(arg('--claude-dir', `${homedir()}/.claude`)!);
const out = resolve(arg('--out','report-out')!);
const pricingPath = resolve(arg('--pricing-config','pricing.default.json')!);
const sinceText = arg('--since','30d')!;
const idle = Number(arg('--idle-minutes','60'));
const since = parseSince(sinceText);
const pricing = loadPricing(pricingPath);
const sessions = parseClaudeDir(claudeDir, { since, idleMinutes: Number.isFinite(idle) ? idle : 60 });
const report = buildReport(sessions, pricing, claudeDir, sinceText);
generateSite(report, out);
console.log(`Generated ${sessions.length} sessions at ${out}/index.html`);
