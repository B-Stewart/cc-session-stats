import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Event, Report, Segment, Session, Tokens } from './types.js';
import { tokenLine } from './stats.js';
const esc=(s:any)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const date=(d?:Date)=>d?d.toISOString().replace('T',' ').slice(0,19):'n/a';
const slug=(s:string)=>s.replace(/[^a-zA-Z0-9_-]+/g,'-');
const formatSessionTitle = (title: string): string => {
  if (!title) return title;
  const nameMatch = title.match(/<command-name>([\s\S]*?)<\/command-name>/i);
  const argsMatch = title.match(/<command-args>([\s\S]*?)<\/command-args>/i);
  if (nameMatch) {
    const cmd = nameMatch[1].trim();
    const args = argsMatch ? argsMatch[1].trim().replace(/\s+/g, ' ') : '';
    const cmdPrefix = cmd.startsWith('/') ? cmd : `/${cmd}`;
    return args ? `${cmdPrefix} — ${args}` : cmdPrefix;
  }
  const msgMatch = title.match(/<command-message>([\s\S]*?)<\/command-message>/i);
  if (msgMatch) {
    return msgMatch[1].trim().replace(/\s+/g, ' ');
  }
  return title.replace(/<[^>]+>/g, '').trim();
};
const durationLabel = (start?: Date, end?: Date): string => {
  if (!start || !end) return 'n/a';
  const diffMs = end.getTime() - start.getTime();
  if (diffMs < 0) return '0s';
  const secs = Math.floor(diffMs / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ${secs % 60}s`;
  const hours = Math.floor(mins / 60);
  return `${hours}h ${mins % 60}m`;
};
function page(title:string, body:string){ return `<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{margin:0;background:#0b0f14;color:#d8e2ee;font:14px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}a{color:#7dd3fc}.wrap{max-width:1180px;margin:auto;padding:24px}.card{background:#111827;border:1px solid #263244;border-radius:10px;padding:16px;margin:12px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.muted{color:#93a4b7}.pill{display:inline-block;padding:2px 8px;border:1px solid #38506b;border-radius:99px;margin:2px;color:#bfdbfe}details{border:1px solid #263244;border-radius:8px;margin:8px 0;padding:8px;background:#0f172a}summary{cursor:pointer;color:#fef3c7}pre{white-space:pre-wrap;overflow:auto}.kind{color:#86efac}.warn{color:#fca5a5}</style><script>function openAll(v){document.querySelectorAll('details').forEach(d=>d.open=v)}</script></head><body><div class=wrap>${body}</div></body></html>`; }
export function generateSite(report:Report, out:string){ rmSync(out,{recursive:true,force:true}); mkdirSync(join(out,'sessions'),{recursive:true}); mkdirSync(join(out,'segments'),{recursive:true}); writeFileSync(join(out,'index.html'),home(report)); for(const s of report.sessions){ writeFileSync(join(out,'sessions',`${slug(s.id)}.html`),sessionPage(s)); for(const seg of s.segments) writeFileSync(join(out,'segments',`${slug(seg.id)}.html`),segmentPage(s,seg)); } }
function findCommonPrefix(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) {
    const singleName = names[0];
    const match = singleName.match(/^-Users-[^-]+-[^-]+-/i) || singleName.match(/^-Users-[^-]+-/i);
    if (match) {
      return match[0];
    }
    return '';
  }

  let prefix = names[0];
  for (let i = 1; i < names.length; i++) {
    while (names[i].indexOf(prefix) !== 0) {
      prefix = prefix.substring(0, prefix.length - 1);
      if (prefix === '') return '';
    }
  }

  const lastSep = Math.max(prefix.lastIndexOf('-'), prefix.lastIndexOf('/'), prefix.lastIndexOf('_'));
  if (lastSep > 0 && lastSep < prefix.length - 1) {
    prefix = prefix.substring(0, lastSep + 1);
  }

  const minLength = Math.min(...names.map(n => n.length));
  if (prefix.length >= minLength) {
    const lastSep2 = Math.max(prefix.substring(0, prefix.length - 1).lastIndexOf('-'), prefix.substring(0, prefix.length - 1).lastIndexOf('/'), prefix.substring(0, prefix.length - 1).lastIndexOf('_'));
    if (lastSep2 > 0) {
      prefix = prefix.substring(0, lastSep2 + 1);
    } else {
      prefix = '';
    }
  }

  return prefix;
}

function cleanDisplayName(name: string): string {
  return name.replace(/^[-_/]+/, '').replace(/[-_/]+$/, '');
}

const MODEL_CONTEXT_WINDOWS: Record<string, number> = {
  'claude-opus-4-20250514': 200000,
  'claude-sonnet-4-20250514': 200000,
  'claude-sonnet-4-6': 200000,
  'claude-3-7-sonnet-20250219': 200000,
  'claude-3-5-sonnet-20241022': 200000,
  'claude-3-5-haiku-20241022': 200000,
  'claude-haiku-4-5-20251001': 200000
};

function contextWindowFor(model?: string): number | undefined {
  if (!model) return undefined;
  if (MODEL_CONTEXT_WINDOWS[model]) return MODEL_CONTEXT_WINDOWS[model];
  if (model.toLowerCase().startsWith('claude-')) return 200000;
  return undefined;
}

function contextTokens(t: Tokens): number {
  return t.input_tokens + t.cache_creation_input_tokens + t.cache_read_input_tokens;
}

function compactNumber(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function contextUsage(e: Event): { tokens: number; window?: number; percent?: number; level: string } | undefined {
  const tokens = contextTokens(e.countedUsage);
  if (!tokens) return undefined;
  const window = contextWindowFor(e.model);
  const percent = window ? tokens / window * 100 : undefined;
  const level = percent === undefined ? 'unknown' : percent >= 70 ? 'high' : percent >= 30 ? 'medium' : 'low';
  return { tokens, window, percent, level };
}

function contextUsageLabel(e: Event): string {
  const usage = contextUsage(e);
  if (!usage) return 'Context n/a';
  if (usage.window && usage.percent !== undefined) {
    return `Context ${compactNumber(usage.tokens)} / ${compactNumber(usage.window)} · ${usage.percent.toFixed(1)}%`;
  }
  return `Context ${compactNumber(usage.tokens)} · window unknown`;
}

function contextUsageBar(e: Event): string {
  const usage = contextUsage(e);
  if (!usage) return '<span class="context-empty">No counted usage</span>';
  const width = usage.percent === undefined ? 0 : Math.min(100, Math.max(0, usage.percent));
  return `<span class="context-meter context-${usage.level}" title="${esc(contextUsageLabel(e))}"><span class="context-meter-fill" style="width:${width.toFixed(1)}%"></span></span>`;
}

function home(r: Report) {
  const projectsMap = new Map<string, Session[]>();
  for (const s of r.sessions) {
    const p = s.project || 'unknown-project';
    if (!projectsMap.has(p)) {
      projectsMap.set(p, []);
    }
    projectsMap.get(p)!.push(s);
  }

  const originalProjectNames = Array.from(projectsMap.keys());
  const commonPrefix = findCommonPrefix(originalProjectNames);

  interface ProjectInfo {
    id: string;
    originalName: string;
    displayName: string;
    sessions: Session[];
    sessionCount: number;
    totalCost: number;
    mostRecent?: Date;
  }

  const projects: ProjectInfo[] = originalProjectNames.map(name => {
    const sessions = projectsMap.get(name) || [];
    
    let displayName = name;
    if (commonPrefix && name.startsWith(commonPrefix)) {
      displayName = name.substring(commonPrefix.length);
    }
    displayName = cleanDisplayName(displayName) || name;

    const sessionCount = sessions.length;
    const totalCost = sessions.reduce((sum, s) => sum + s.cost, 0);
    const sortedSessions = [...sessions].sort((a, b) => {
      const da = a.start ? new Date(a.start).getTime() : 0;
      const db = b.start ? new Date(b.start).getTime() : 0;
      return da - db;
    });

    return {
      id: slug(name),
      originalName: name,
      displayName,
      sessions: sortedSessions,
      sessionCount,
      totalCost,
      mostRecent: sortedSessions[sortedSessions.length - 1]?.start
    };
  });

  projects.sort((a, b) => a.displayName.localeCompare(b.displayName));

  const explorerHtml = `
<style>
.explorer-container {
  display: flex;
  gap: 24px;
  margin: 24px 0;
}
.project-sidebar {
  flex: 0 0 320px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.project-content {
  flex: 1;
  min-width: 0;
}
.project-card {
  background: #111827;
  border: 1px solid #263244;
  border-radius: 10px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  text-align: left;
  color: inherit;
  font: inherit;
}
.project-card:hover {
  background: #1f2937;
  border-color: #3b82f6;
  transform: translateY(-1px);
}
.project-card.active {
  background: #0f172a;
  border-color: #0ea5e9;
  box-shadow: 0 0 12px rgba(14, 165, 233, 0.15);
}
.project-card-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}
.project-title {
  font-weight: 700;
  font-size: 15px;
  color: #f8fafc;
  word-break: break-all;
}
.project-stat-pill {
  font-size: 11px;
  padding: 1px 6px;
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 99px;
  color: #94a3b8;
  white-space: nowrap;
}
.project-card.active .project-stat-pill {
  background: #0369a1;
  border-color: #0284c7;
  color: #f0f9ff;
}
.project-meta-row {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: #94a3b8;
}
.project-sessions-panel {
  display: none;
}
.project-sessions-panel.active {
  display: block;
}
.sessions-table {
  width: 100%;
  border-collapse: collapse;
}
.sessions-table th {
  text-align: left;
  padding: 10px 12px;
  border-bottom: 2px solid #1f2937;
  color: #94a3b8;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.sessions-table td {
  padding: 12px;
  border-bottom: 1px solid #1f2937;
  vertical-align: middle;
}
.sessions-table tr:hover td {
  background: #1e293b;
}
.sessions-table a {
  text-decoration: none;
  font-weight: 500;
}
.sessions-table a:hover {
  text-decoration: underline;
}
.cost-badge {
  font-weight: bold;
  color: #10b981;
}
.subagent-badge {
  background: #312e81 !important;
  border: 1px solid #4338ca !important;
  color: #c7d2fe !important;
  font-size: 10px;
}
.project-panel-title {
  margin-top: 0;
  margin-bottom: 4px;
}
.project-panel-original {
  font-size: 11px;
  color: #64748b;
  margin-bottom: 16px;
  word-break: break-all;
}
@media (max-width: 860px) {
  .explorer-container {
    flex-direction: column;
  }
  .project-sidebar {
    flex: auto;
  }
}
</style>

<div class="explorer-container">
  <div class="project-sidebar">
    ${projects.map((p, idx) => `
      <button type="button" class="project-card${idx === 0 ? ' active' : ''}" id="card-${p.id}" aria-controls="panel-${p.id}" aria-expanded="${idx === 0 ? 'true' : 'false'}" onclick="selectProject('${p.id}')">
        <div class="project-card-header">
          <span class="project-title">${esc(p.displayName)}</span>
          <span class="project-stat-pill">$${p.totalCost.toFixed(2)}</span>
        </div>
        <div class="project-meta-row">
          <span>${p.sessionCount} session${p.sessionCount === 1 ? '' : 's'}</span>
          <span class="muted">${p.mostRecent ? date(p.mostRecent).slice(0, 10) : 'n/a'}</span>
        </div>
      </button>
    `).join('')}
  </div>
  <div class="project-content">
    ${projects.map((p, idx) => `
      <div class="project-sessions-panel${idx === 0 ? ' active' : ''} card" id="panel-${p.id}"${idx === 0 ? '' : ' hidden'}>
        <h2 class="project-panel-title">${esc(p.displayName)}</h2>
        <div class="project-panel-original">Path: ${esc(p.originalName)}</div>
        <table class="sessions-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Started</th>
              <th>Cost</th>
              <th>Segments</th>
            </tr>
          </thead>
          <tbody>
            ${p.sessions.map(s => `
              <tr>
                <td>
                  <a href="sessions/${slug(s.id)}.html">${esc(formatSessionTitle(s.title))}</a>
                  ${s.isSubagent ? `<span class="pill subagent-badge">subagent</span>` : ''}
                </td>
                <td>${date(s.start)}</td>
                <td><span class="cost-badge">$${s.cost.toFixed(2)}</span></td>
                <td>${s.segments.length}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `).join('')}
  </div>
</div>

<script>
function selectProject(id) {
  document.querySelectorAll('.project-card').forEach(card => {
    if (card.id === 'card-' + id) {
      card.classList.add('active');
      card.setAttribute('aria-expanded', 'true');
    } else {
      card.classList.remove('active');
      card.setAttribute('aria-expanded', 'false');
    }
  });
  
  document.querySelectorAll('.project-sessions-panel').forEach(panel => {
    if (panel.id === 'panel-' + id) {
      panel.classList.add('active');
      panel.hidden = false;
    } else {
      panel.classList.remove('active');
      panel.hidden = true;
    }
  });
}
</script>
  `;

  const mostExpensive = [...r.sessions].sort((a,b)=>b.cost-a.cost)[0];
  const insightItems = r.insights.map(i => {
    if (i.startsWith('Most expensive session:') && mostExpensive) {
      return `<li>Most expensive session: <a href="sessions/${slug(mostExpensive.id)}.html">${esc(formatSessionTitle(mostExpensive.title))}</a> ($${mostExpensive.cost.toFixed(2)}).</li>`;
    }
    return `<li>${esc(i)}</li>`;
  }).join('');

  return page('Claude session stats', `
    <h1>Claude Code Session Stats</h1>
    <p class="muted">Generated ${date(r.generatedAt)} from ${esc(r.claudeDir)} since ${esc(r.since)}</p>
    <div class="grid">
      <div class="card"><b>Sessions</b><h2>${r.sessions.length}</h2></div>
      <div class="card"><b>Cost</b><h2>$${r.cost.toFixed(2)}</h2></div>
      <div class="card"><b>Tokens</b><p>${esc(tokenLine(r.totals))}</p></div>
    </div>
    <div class="card">
      <h2>Insights</h2>
      <ul>
        ${insightItems || '<li>No major issues detected.</li>'}
      </ul>
    </div>
    ${r.missingPrices.length ? `
      <div class="card">
        <h2>Models missing pricing</h2>
        <p class="muted">Add these model names to the pricing config to include their costs in totals.</p>
        <p>${r.missingPrices.map(m => `<span class="pill warn">${esc(m)}</span>`).join('')}</p>
      </div>
    ` : ''}
    <h2>Projects Explorer</h2>
    ${explorerHtml}
  `);
}
function sessionPage(s: Session) {
  const displayTitle = formatSessionTitle(s.title);
  return page(displayTitle, `
<p><a href="../index.html">← home</a></p>
<h1>${esc(displayTitle)}</h1>
<p class="muted">${esc(s.project)} · ${date(s.start)} to ${date(s.end)} · ${s.isSubagent ? 'subagent' : 'session'}</p>
<div class="grid">
  <div class="card"><b>Cost</b><h2>$${s.cost.toFixed(2)}</h2></div>
  <div class="card"><b>Turns</b><p>user ${s.userTurns} · assistant ${s.assistantTurns}</p></div>
  <div class="card"><b>Tools</b><p>calls ${s.toolUses} · results ${s.toolResults}</p></div>
  <div class="card"><b>Tokens</b><p>${esc(tokenLine(s.tokens))}</p></div>
</div>
<div class="card"><h2>Insights</h2><ul>${s.insights.map(i => `<li>${esc(i)}</li>`).join('') || '<li>No major issues detected.</li>'}</ul></div>
<div class="card">
  <h2>Segments</h2>
  <style>
    .segments-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 12px;
    }
    .segments-table th {
      text-align: left;
      padding: 8px 12px;
      border-bottom: 2px solid #1f2937;
      color: #94a3b8;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .segments-table td {
      padding: 10px 12px;
      border-bottom: 1px solid #1f2937;
      vertical-align: middle;
    }
    .segments-table tr:hover td {
      background: #1e293b;
    }
  </style>
  <table class="segments-table">
    <thead>
      <tr>
        <th>Segment</th>
        <th>Start / End</th>
        <th>Duration</th>
        <th>Events</th>
        <th>Cost</th>
        <th>Split Reason</th>
      </tr>
    </thead>
    <tbody>
      ${s.segments.map(g => `
        <tr>
          <td><a href="../segments/${slug(g.id)}.html">Segment ${g.index}</a></td>
          <td><span class="muted">${date(g.start)}<br>to ${date(g.end)}</span></td>
          <td>${durationLabel(g.start, g.end)}</td>
          <td>${g.events.length}</td>
          <td><span class="cost-badge">$${g.cost.toFixed(2)}</span></td>
          <td><span class="muted">${esc(g.reason)}</span></td>
        </tr>
      `).join('')}
    </tbody>
  </table>
</div>
`);
}
function segmentPage(s: Session, g: Segment) {
  const isUserInput = (e: Event) => e.content.some(b => b.kind === 'user input');

  const isLocalCommandCaveat = (e: Event): boolean => {
    return e.content.some(b => b.kind === 'user input' && b.text.includes('<local-command-caveat>'));
  };

  const isLocalCommandOutput = (e: Event): boolean => {
    return e.content.some(b => b.kind === 'user input' && (b.text.includes('<local-command-stdout>') || b.text.includes('<local-command-stderr>')));
  };

  const isLocalCommandInvocation = (e: Event): boolean => {
    return e.content.some(b => b.kind === 'user input' && b.text.includes('<command-name>'));
  };

  const shouldStartTurn = (e: Event): boolean => {
    if (!isUserInput(e)) return false;
    if (isLocalCommandCaveat(e) || isLocalCommandOutput(e)) return false;
    return true;
  };

  const renderEvent = (e: Event) => {
    const roleClass = (e.role || e.type || '').replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
    const ctx = contextUsage(e);
    
    const isCaveat = isLocalCommandCaveat(e);
    const isOutput = isLocalCommandOutput(e);
    const deEmphasizeClass = isCaveat ? ' de-emphasize-caveat' : isOutput ? ' de-emphasize-output' : '';
    
    return `
      <div class="event-section${deEmphasizeClass}">
        <div class="event-header">
          <span class="event-badge ${roleClass}">#${e.row} ${esc(e.role || e.type)}</span>
          <span class="muted">${date(e.timestamp)}</span>
          ${e.model ? `<span class="pill">${esc(e.model)}</span>` : ''}
          ${ctx ? `<span class="context-pill context-${ctx.level}" title="${esc(contextUsageLabel(e))} (Estimated from: input + cache creation + cache read. Based on known context window of ${ctx.window ? compactNumber(ctx.window) : 'unknown'} tokens for ${esc(e.model || 'model')})">${contextUsageBar(e)}<span>${esc(contextUsageLabel(e))}</span></span>` : ''}
        </div>
        <p class="muted event-meta">uuid ${esc(e.uuid)} · request ${esc(e.requestId)} · usage ${esc(tokenLine(e.countedUsage))}</p>
        
        ${e.content.map((b, bIdx) => {
          const blockId = `${e.row}-${bIdx}`;
          return `
            <div class="content-block">
              <div class="content-header">
                <b class="kind">${esc(b.kind)}</b> 
                <span class="pill">${esc(b.label)}</span>
              </div>
              <div class="message-container" id="content-${blockId}">
                <pre>${esc(b.text)}</pre>
                <div class="fade-overlay"></div>
              </div>
              <button type="button" class="show-more-btn" id="btn-${blockId}" onclick="toggleContent('${blockId}')" aria-expanded="false" style="display: none;">Show more</button>
            </div>
          `;
        }).join('')}
      </div>
    `;
  };

  const uniqueModels = (turnEvents: Event[]): string[] => {
    const models = new Set<string>();
    for (const e of turnEvents) {
      if (e.model && e.model !== '<synthetic>') {
        models.add(e.model);
      }
    }
    return Array.from(models);
  };

  const getPeakContextEvent = (turnEvents: Event[]): Event | undefined => {
    let peakEvent: Event | undefined = undefined;
    let peakPercent = -1;
    let peakTokens = -1;

    for (const e of turnEvents) {
      const usage = contextUsage(e);
      if (!usage) continue;

      if (usage.percent !== undefined) {
        if (usage.percent > peakPercent) {
          peakPercent = usage.percent;
          peakEvent = e;
        }
      } else {
        if (peakPercent === -1 && usage.tokens > peakTokens) {
          peakTokens = usage.tokens;
          peakEvent = e;
        }
      }
    }

    return peakEvent;
  };

  const turnPeakContextLabel = (e: Event): string => {
    const label = contextUsageLabel(e);
    return label.replace(/^Context/, 'Peak context');
  };

  const turnPeakContextBar = (e: Event): string => {
    const usage = contextUsage(e);
    if (!usage) return '<span class="context-empty">No counted usage</span>';
    const width = usage.percent === undefined ? 0 : Math.min(100, Math.max(0, usage.percent));
    const help = `${turnPeakContextLabel(e)} (Estimated from: input + cache creation + cache read. Based on known context window of ${usage.window ? compactNumber(usage.window) : 'unknown'} tokens for ${e.model || 'model'}.)`;
    return `<span class="context-meter context-${usage.level}" title="${esc(help)}"><span class="context-meter-fill" style="width:${width.toFixed(1)}%"></span></span>`;
  };

  const renderTurnSummary = (userInput: Event, nested: Event[]) => {
    const allEvents = [userInput, ...nested];
    const models = uniqueModels(allEvents);
    const peakEvent = getPeakContextEvent(allEvents);

    const modelPills = models.map(m => `<span class="pill turn-model-pill">${esc(m)}</span>`).join('');
    
    let peakContextHtml = '';
    if (peakEvent) {
      const ctx = contextUsage(peakEvent);
      if (ctx) {
        const help = `${turnPeakContextLabel(peakEvent)} (Estimated from: input + cache creation + cache read. Based on known context window of ${ctx.window ? compactNumber(ctx.window) : 'unknown'} tokens for ${peakEvent.model || 'model'}.)`;
        peakContextHtml = `<span class="context-pill context-${ctx.level}" title="${esc(help)}">${turnPeakContextBar(peakEvent)}<span>${esc(turnPeakContextLabel(peakEvent))}</span></span>`;
      }
    }

    if (models.length === 0 && !peakContextHtml) return '';

    return `
      <div class="turn-meta-summary">
        <span class="turn-summary-label">Turn Summary</span>
        <div class="turn-summary-metrics">
          ${modelPills}
          ${peakContextHtml}
        </div>
      </div>
    `;
  };

  const initialEvents: Event[] = [];
  const turns: { userInput: Event; nested: Event[] }[] = [];
  let currentTurn: { userInput: Event; nested: Event[] } | null = null;
  let pendingCaveats: Event[] = [];

  for (const e of g.events) {
    if (isLocalCommandCaveat(e)) {
      pendingCaveats.push(e);
    } else if (isLocalCommandInvocation(e)) {
      currentTurn = { userInput: e, nested: [...pendingCaveats] };
      turns.push(currentTurn);
      pendingCaveats = [];
    } else {
      if (pendingCaveats.length > 0) {
        if (currentTurn) {
          currentTurn.nested.push(...pendingCaveats);
        } else {
          initialEvents.push(...pendingCaveats);
        }
        pendingCaveats = [];
      }

      if (shouldStartTurn(e)) {
        currentTurn = { userInput: e, nested: [] };
        turns.push(currentTurn);
      } else {
        if (currentTurn) {
          currentTurn.nested.push(e);
        } else {
          initialEvents.push(e);
        }
      }
    }
  }

  if (pendingCaveats.length > 0) {
    if (currentTurn) {
      currentTurn.nested.push(...pendingCaveats);
    } else {
      initialEvents.push(...pendingCaveats);
    }
  }

  let initialHtml = '';
  if (initialEvents.length > 0) {
    initialHtml = `
      <details class="initial-events-details">
        <summary class="initial-events-summary">
          <span class="spawned-summary-text">Initial events (${initialEvents.length}) — setup, system/meta, etc. before user input</span>
        </summary>
        <div class="initial-events-content">
          ${initialEvents.map(renderEvent).join('')}
        </div>
      </details>
    `;
  }

  const turnsHtml = turns.map((turn) => {
    let lastAssistantOutputIndex = -1;
    for (let i = turn.nested.length - 1; i >= 0; i--) {
      const e = turn.nested[i];
      const hasOutput = e.content.some((b) => b.kind === 'assistant output');
      if (hasOutput) {
        lastAssistantOutputIndex = i;
        break;
      }
    }

    let assistantResponseHtml = '';
    let accordionEvents = turn.nested;

    if (lastAssistantOutputIndex !== -1) {
      const lastAssistantEvent = turn.nested[lastAssistantOutputIndex];
      assistantResponseHtml = `
        <div class="turn-assistant-response">
          <div class="turn-assistant-label">
            <svg style="width:14px;height:14px;fill:currentColor" viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>
            Assistant response
          </div>
          ${renderEvent(lastAssistantEvent)}
        </div>
      `;
      accordionEvents = turn.nested.filter((_, idx) => idx !== lastAssistantOutputIndex);
    }

    const counts: Record<string, number> = {};
    for (const e of accordionEvents) {
      const kinds = new Set(e.content.map(b => b.kind));
      if (kinds.size === 0) counts['system/meta'] = (counts['system/meta'] || 0) + 1;
      for (const kind of kinds) counts[kind] = (counts[kind] || 0) + 1;
    }

    const summaryParts: string[] = [];
    if (counts['thinking']) summaryParts.push(`${counts['thinking']} thinking`);
    if (counts['tool call'] || counts['tool result']) {
      const calls = counts['tool call'] || 0;
      const results = counts['tool result'] || 0;
      if (calls) summaryParts.push(`${calls} tool call${calls === 1 ? '' : 's'}`);
      if (results) summaryParts.push(`${results} tool result${results === 1 ? '' : 's'}`);
    }
    if (counts['assistant output']) summaryParts.push(`${counts['assistant output']} intermediate response${counts['assistant output'] === 1 ? '' : 's'}`);
    
    let otherCount = 0;
    for (const [k, v] of Object.entries(counts)) {
      if (k !== 'thinking' && k !== 'tool call' && k !== 'tool result' && k !== 'assistant output') {
        otherCount += v;
      }
    }
    if (otherCount > 0) {
      summaryParts.push(`${otherCount} other event${otherCount === 1 ? '' : 's'}`);
    }

    const summaryLabel = summaryParts.length > 0
      ? `Show internal execution steps (${summaryParts.join(', ')})`
      : `Show internal events (${accordionEvents.length})`;

    return `
      <div class="turn-card">
        ${renderTurnSummary(turn.userInput, turn.nested)}
        <div class="turn-user-input">
          ${renderEvent(turn.userInput)}
        </div>
        ${assistantResponseHtml}
        ${accordionEvents.length > 0 ? `
          <details class="turn-spawned-details">
            <summary class="turn-spawned-summary">
              <span class="spawned-summary-text">${summaryLabel}</span>
            </summary>
            <div class="turn-spawned-content">
              ${accordionEvents.map(renderEvent).join('')}
            </div>
          </details>
        ` : ''}
      </div>
    `;
  }).join('');

  let eventsHtml = '';
  if (turns.length === 0) {
    eventsHtml = g.events.map(renderEvent).join('');
  } else {
    eventsHtml = `
      ${initialHtml}
      ${turnsHtml}
    `;
  }

  const formattedTitle = formatSessionTitle(s.title);

  return page(`${formattedTitle} segment ${g.index}`, `
<p><a href="../sessions/${slug(s.id)}.html">← session</a> · <a href="../index.html">home</a></p>
<h1>${esc(formattedTitle)} — segment ${g.index}</h1>
<p class="muted">${date(g.start)} to ${date(g.end)} · ${esc(g.reason)}</p>

<div class="grid">
  <div class="card"><b>Cost</b><h2>$${g.cost.toFixed(2)}</h2></div>
  <div class="card"><b>Duration</b><h2>${durationLabel(g.start, g.end)}</h2><p class="muted" style="margin:0;font-size:11px">${date(g.start)} to ${date(g.end)}</p></div>
  <div class="card"><b>Events</b><h2>${g.events.length}</h2></div>
  <div class="card"><b>Tokens</b><p>${esc(tokenLine(g.tokens))}</p></div>
</div>

<div class="card">
  <h2>Insights</h2>
  <ul>
    ${g.insights.map(i => `<li>${esc(i)}</li>`).join('') || '<li>No segment-specific issues detected.</li>'}
  </ul>
</div>

<div class="controls-row">
  <button type="button" class="control-btn" onclick="openAll(true)">Expand All Events</button>
  <button type="button" class="control-btn" onclick="openAll(false)">Collapse All Events</button>
</div>

<style>
.controls-row {
  display: flex;
  gap: 12px;
  margin: 16px 0;
}
.control-btn {
  background: #1e293b;
  border: 1px solid #334155;
  color: #38bdf8;
  padding: 8px 16px;
  border-radius: 6px;
  cursor: pointer;
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  transition: all 0.2s ease;
}
.control-btn:hover {
  background: #334155;
  border-color: #475569;
}
.turn-meta-summary {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 8px 12px;
  background: #1e293b;
  border: 1px solid #263244;
  border-radius: 8px;
  margin-bottom: 16px;
}
.turn-summary-label {
  font-size: 11px;
  text-transform: uppercase;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: #94a3b8;
}
.turn-summary-metrics {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.turn-model-pill {
  background: #1e1b4b !important;
  border-color: #312e81 !important;
  color: #c7d2fe !important;
  font-size: 11px;
}
.turn-card {
  background: #111827;
  border: 1px solid #263244;
  border-radius: 12px;
  margin: 24px 0;
  padding: 20px;
  box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
}
.turn-user-input {
  border-bottom: 2px dashed #1f2937;
  padding-bottom: 16px;
  margin-bottom: 16px;
}
.turn-user-input .event-section {
  background: transparent;
  border: none;
  padding: 0;
  margin: 0;
}
.turn-assistant-response {
  background: #111c30;
  border: 1px solid #1e3a5f;
  border-radius: 10px;
  padding: 16px;
  margin-top: 16px;
  margin-bottom: 16px;
}
.turn-assistant-label {
  font-size: 11px;
  text-transform: uppercase;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: #38bdf8;
  margin-bottom: 12px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.turn-assistant-response .event-section {
  background: transparent;
  border: none;
  padding: 0;
  margin: 0;
}
.turn-spawned-details {
  background: #0f172a;
  border: 1px solid #1e293b;
  border-radius: 8px;
  margin-top: 12px;
  padding: 0;
  overflow: hidden;
}
.turn-spawned-summary {
  list-style: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: #1e293b;
  color: #38bdf8;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.2s ease;
}
.turn-spawned-summary::-webkit-details-marker {
  display: none;
}
.turn-spawned-summary:hover {
  background: #273549;
}
.spawned-summary-text {
  display: flex;
  align-items: center;
  gap: 8px;
}
.turn-spawned-summary::after {
  content: '▼';
  font-size: 10px;
  transition: transform 0.2s ease;
  color: #64748b;
}
.turn-spawned-details[open] > .turn-spawned-summary::after {
  transform: rotate(180deg);
}
.turn-spawned-content {
  padding: 16px;
  background: #0b0f14;
  border-top: 1px solid #1e293b;
  display: flex;
  flex-direction: column;
  gap: 16px;
  border-left: 3px solid #38bdf8;
}
.turn-spawned-content .event-section {
  background: #111827;
  border: 1px solid #223044;
  margin: 0;
}

/* Initial events details */
.initial-events-details {
  background: #0f172a;
  border: 1px solid #1e293b;
  border-radius: 8px;
  margin: 16px 0;
  padding: 0;
  overflow: hidden;
}
.initial-events-summary {
  list-style: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: #1e293b;
  color: #94a3b8;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.2s ease;
}
.initial-events-summary::-webkit-details-marker {
  display: none;
}
.initial-events-summary:hover {
  background: #273549;
}
.initial-events-summary::after {
  content: '▼';
  font-size: 10px;
  transition: transform 0.2s ease;
  color: #64748b;
}
.initial-events-details[open] > .initial-events-summary::after {
  transform: rotate(180deg);
}
.initial-events-content {
  padding: 16px;
  background: #0b0f14;
  border-top: 1px solid #1e293b;
  display: flex;
  flex-direction: column;
  gap: 16px;
  border-left: 3px solid #64748b;
}
.initial-events-content .event-section {
  background: #111827;
  border: 1px solid #223044;
  margin: 0;
}

.de-emphasize-caveat, .de-emphasize-output {
  opacity: 0.65;
  border-style: dotted;
  border-color: #1e293b;
  background: #0f172a;
  transform: scale(0.98);
  transition: all 0.2s ease;
}
.de-emphasize-caveat:hover, .de-emphasize-output:hover {
  opacity: 1;
  border-style: solid;
  border-color: #38bdf8;
  transform: scale(1);
}

.event-section {
  background: #111827;
  border: 1px solid #263244;
  border-radius: 10px;
  padding: 16px;
  margin: 16px 0;
}
.event-header {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.event-badge {
  font-weight: bold;
  padding: 3px 8px;
  border-radius: 6px;
  font-size: 11px;
  text-transform: uppercase;
}
.event-badge.user-input { background: #0284c7; color: #f0f9ff; }
.event-badge.assistant-output { background: #059669; color: #ecfdf5; }
.event-badge.thinking { background: #d97706; color: #fffbeb; }
.event-badge.tool-call { background: #4f46e5; color: #e0e7ff; }
.event-badge.tool-result { background: #0891b2; color: #ecfeff; }
.event-badge.system-meta { background: #4b5563; color: #f9fafb; }
.context-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid #334155;
  background: #0f172a;
  font-size: 11px;
  font-weight: 700;
}
.context-pill.context-low { color: #86efac; border-color: #166534; background: #052e16; }
.context-pill.context-medium { color: #fbbf24; border-color: #92400e; background: #451a03; }
.context-pill.context-high { color: #fca5a5; border-color: #991b1b; background: #450a0a; }
.context-pill.context-unknown { color: #cbd5e1; }
.context-meter {
  display: inline-block;
  width: 52px;
  height: 7px;
  background: #0f172a;
  border: 1px solid currentColor;
  border-radius: 999px;
  overflow: hidden;
  opacity: 0.9;
}
.context-meter-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
}
.context-meter.context-low .context-meter-fill { background: #22c55e; }
.context-meter.context-medium .context-meter-fill { background: #f59e0b; }
.context-meter.context-high .context-meter-fill { background: #ef4444; }
.context-meter.context-unknown .context-meter-fill { background: #64748b; }

.event-meta {
  font-size: 11px;
  margin-top: 4px;
  margin-bottom: 16px;
  border-bottom: 1px solid #1f2937;
  padding-bottom: 8px;
}
.content-block {
  margin: 12px 0;
  padding: 12px;
  background: #0f172a;
  border: 1px solid #1e293b;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
}
.content-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.message-container {
  position: relative;
  overflow: hidden;
  transition: max-height 0.25s ease-out;
}
.message-container.collapsed {
  max-height: 240px;
}
.message-container.collapsed .fade-overlay {
  display: block;
}
.fade-overlay {
  display: none;
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 50px;
  background: linear-gradient(to bottom, transparent, #0f172a);
  pointer-events: none;
}
.show-more-btn {
  background: #1e293b;
  border: 1px solid #334155;
  color: #38bdf8;
  padding: 6px 12px;
  border-radius: 6px;
  cursor: pointer;
  font-family: inherit;
  font-size: 12px;
  margin-top: 8px;
  align-self: flex-start;
  transition: all 0.2s ease;
}
.show-more-btn:hover {
  background: #334155;
  border-color: #475569;
}
</style>

${eventsHtml}

<script>
(function() {
  function initCollapsible() {
    document.querySelectorAll('.message-container').forEach(wrapper => {
      if (wrapper.scrollHeight > 260) {
        wrapper.classList.add('collapsed');
        const blockId = wrapper.id.substring(8);
        const btn = document.getElementById('btn-' + blockId);
        if (btn) {
          btn.style.display = 'inline-block';
        }
      }
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCollapsible);
  } else {
    initCollapsible();
  }
})();

function toggleContent(blockId) {
  const wrapper = document.getElementById('content-' + blockId);
  const btn = document.getElementById('btn-' + blockId);
  if (!wrapper || !btn) return;
  
  const isCollapsed = wrapper.classList.contains('collapsed');
  if (isCollapsed) {
    wrapper.classList.remove('collapsed');
    btn.textContent = 'Show less';
    btn.setAttribute('aria-expanded', 'true');
  } else {
    wrapper.classList.add('collapsed');
    btn.textContent = 'Show more';
    btn.setAttribute('aria-expanded', 'false');
    wrapper.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}
</script>
`);
}
