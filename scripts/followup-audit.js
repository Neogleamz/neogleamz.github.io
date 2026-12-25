#!/usr/bin/env node
/**
 * followup-audit.js — mechanical check of follow-up tokens in the Bucket List and the
 * follow-up sections of docs/plans (CLAUDE.md § No orphaned findings).
 *
 * Token grammar:  {FU: <item in words> (from <source>) → open}
 *                 resolved: → done   |   → No task: <reason>      ("->" is accepted as "→")
 *                 reason starts with: by design | false positive | duplicate of |
 *                                     one-off owner action | owner declined | below threshold
 * Inbox:          ## 📥 Follow-up Inbox   with bullets
 *                 - 📥 YYYY-MM-DD · High|Med|Low · from <source> · <item> [Files: …]
 * Plan tags:      a bullet under a plan's "## Follow-ups" / "## Out-of-scope findings" /
 *                 "## Roadmap" heading is tagged when it carries a {FU:} token or one of
 *                 ✅ Fixed · 📌 Tracked in · 📥 Logged to · 🚫 No task: · → done  (or says "None").
 *
 * Usage:
 *   node scripts/followup-audit.js                     — structural check, exit 1 on any error
 *   node scripts/followup-audit.js --closing <slug...> — also gate closing these tasks (READY / HOLD)
 *   node scripts/followup-audit.js --staged            — audit the STAGED ledger/plans (pre-commit),
 *                                                        plus advisory leftover phrases in added lines
 *   node scripts/followup-audit.js --strict-inbox      — also fail on a stale (>7 days) or large (>10) Inbox
 *   node scripts/followup-audit.js --warn              — report everything, always exit 0
 *   node scripts/followup-audit.js --json              — machine-readable summary on stdout
 *   options: --ledger <path>  (default tools/SK8Lytz_Bucket_List.md; ignored with --staged)
 *            --today YYYY-MM-DD (default: system date; used for Inbox age)
 *
 * Errors (exit 1): malformed token; "→ open" on a [x]/[🚀] task or anywhere below the archive
 * heading; a "Tracked in <slug>" / "Logged to <slug>" naming no task in the ledger; Inbox heading
 * below the archive heading; malformed Inbox bullet; --closing slug missing or still holding open
 * tokens. HOLD (exit 1): a --closing task with a leftover phrase ("Remaining:", "deferred", …) and
 * no {FU:} token, or an untagged bullet in its plan's Follow-ups / Out-of-scope / Roadmap section.
 *
 * Advisory only (printed, never fails): prose leftover phrases outside --closing (too noisy to
 * block on: old notes use them freely), untagged plan bullets of tasks that are not being closed
 * (most plans predate the tag rule), High-severity Inbox bullets (CLAUDE.md rule 5 requires
 * triage only on age > 7 days or count > 10), and linked plans that do not exist.
 * Exit 2: bad arguments or a crash.
 */

'use strict';

const fs   = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const LEDGER_REL = 'tools/SK8Lytz_Bucket_List.md';
const DEFAULT_LEDGER = path.join(ROOT, ...LEDGER_REL.split('/'));
const PLANS_REL = 'docs/plans';

const ARCHIVE_PREFIX = '## 🗄️ Completed & Archived Epics';
const INBOX_HEADING  = '## 📥 Follow-up Inbox';
const TASK_RE        = /^\s*- \[( |\/|x|🚀)\] `([^`]+)`/u;
const INBOX_LINE_RE  = /^\s*- 📥/u;
const INBOX_BULLET_RE = /^- 📥 (\d{4}-\d{2}-\d{2}) · (High|Med|Low) · from .+ · .+/u;
const NO_TASK_RE     = /^No task: (by design|false positive|duplicate of|one-off owner action|owner declined|below threshold)\b/u;
const LEFTOVER_RE    = /Remaining:|Accepted:|deferred|follow-?up|carried over|needs its own|not fixed|out of scope|Roadmap|parked/i;
const STATE_NAMES    = { ' ': 'open', '/': 'inProgress', 'x': 'done', '🚀': 'released' };
// "Tracked in feat/x" / "Logged to `fix/y`" — slugs always contain "/", so prose and "Logged to Inbox" are skipped.
const SLUG_REF_RE    = /(?:Tracked in|Logged to)\s+`?([A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]*[A-Za-z0-9_-])`?/g;
const PLAN_LINK_RE   = /docs\/plans\/[^\s)\]`'"<>]+?\.md/g;
const PLAN_SECTION_RE = /^##\s+(?:\d+(?:\.\d+)*\.?\s+)?(Follow-?ups?|Out[- ]of[- ]scope|Roadmap)\b/i;
const TAG_RE         = /\{FU:|✅ Fixed|📌 Tracked in|📥 Logged to|🚫 No task:|(?:→|->) done\b/u;
const NONE_BULLET_RE = /^\s*(?:[-*]|\d+\.)\s+(?:\*\*|_|\()?(?:none|n\/a|nothing|0 follow-ups)\b/i;
const BULLET_RE      = /^(?:[-*]|\d+\.)\s+\S/;

// ── Token parsing ─────────────────────────────────────────────────────────────

/**
 * Find every {FU: …} token in a line using brace-depth counting.
 * @returns {{raw:string, body:string, error?:string}[]}
 */
function extractTokens(line) {
  const tokens = [];
  let from = 0;
  for (;;) {
    const start = line.indexOf('{FU:', from);
    if (start === -1) break;
    let depth = 0;
    let end = -1;
    for (let i = start; i < line.length; i++) {
      if (line[i] === '{') depth++;
      else if (line[i] === '}') {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end === -1) {
      tokens.push({ raw: line.slice(start), body: line.slice(start + 4), error: 'unclosed token (no matching "}")' });
      break;
    }
    tokens.push({ raw: line.slice(start, end + 1), body: line.slice(start + 4, end) });
    from = end + 1;
  }
  return tokens;
}

/**
 * Split a token body on the LAST " → " or " -> " and classify its state.
 * @returns {{item:string, state:string, kind:'open'|'done'|'noTask'|null, error:string|null}}
 */
function parseToken(body) {
  const a = body.lastIndexOf(' → ');
  const b = body.lastIndexOf(' -> ');
  const at = Math.max(a, b);
  if (at === -1) return { item: body.trim(), state: '', kind: null, error: 'missing " → <state>"' };
  const sepLen = at === a ? 3 : 4;
  const item = body.slice(0, at).trim();
  const state = body.slice(at + sepLen).trim();
  let kind = null;
  if (state === 'open') kind = 'open';
  else if (state === 'done') kind = 'done';
  else if (NO_TASK_RE.test(state)) kind = 'noTask';
  let error = null;
  if (!item) error = 'empty item';
  else if (/[{}]/.test(item)) error = 'item contains braces (write it in words, no code)';
  else if (!kind) error = `bad state "${state}" (use open, done, or No task: <allowed reason>)`;
  return { item, state, kind, error };
}

// ── Plan analysis ─────────────────────────────────────────────────────────────

/**
 * Bullets in a plan's Follow-ups / Out-of-scope / Roadmap (H2) sections that carry no tag.
 * A bullet owns its indented continuation lines; fenced code is skipped.
 * @returns {{line:number, section:string, text:string}[]}
 */
function untaggedPlanItems(text) {
  const out = [];
  let section = null;
  let item = null;
  let fence = false;
  const flush = () => {
    if (item && !TAG_RE.test(item.text) && !NONE_BULLET_RE.test(item.first)) {
      out.push({ line: item.line, section: item.section, text: item.first.trim().slice(0, 100) });
    }
    item = null;
  };
  String(text || '').split(/\r?\n/).forEach((line, i) => {
    if (/^\s*```/.test(line)) { fence = !fence; return; }
    if (fence) return;
    if (/^#{1,2}\s/.test(line)) {
      flush();
      section = PLAN_SECTION_RE.test(line) ? line.replace(/^#+\s*/, '').trim() : null;
      return;
    }
    if (!section) return;
    if (/^#/.test(line) || !line.trim()) { flush(); return; }
    if (BULLET_RE.test(line)) { flush(); item = { line: i + 1, section, first: line, text: line }; }
    else if (item && /^\s+\S/.test(line)) item.text += '\n' + line;
    else flush();
  });
  flush();
  return out;
}

/** Plan files for a task: its "docs/plans/…" links, else docs/plans/<slug-with-dashes>[-passN|-N].md. */
function planPathsFor(slug, taskText, plans) {
  const linked = [...new Set(String(taskText || '').match(PLAN_LINK_RE) || [])];
  if (linked.length) return linked;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const dashed = new RegExp('^' + esc(`${PLANS_REL}/${slug.replace(/\//g, '-')}`) + '(?:-pass\\d+|-\\d+)?\\.md$');
  const nested = `${PLANS_REL}/${slug}.md`;
  return Object.keys(plans).filter(k => dashed.test(k) || k === nested).sort();
}

// ── Ledger analysis ───────────────────────────────────────────────────────────

/**
 * Pure analysis of ledger text.
 * @param {string} text
 * @param {{closing?:string[], strictInbox?:boolean, today?:string,
 *          plans?:Object<string,string>}} opts  plans: repo-relative path → plan text
 */
function auditLedger(text, opts = {}) {
  const lines = String(text).split(/\r?\n/);
  const plans = opts.plans || {};
  const errors = [];
  const warnings = [];
  const holds = [];
  const ready = [];
  const tasks = [];            // { line, mark, state, slug, aboveArchive, tokens: [] }
  const openTokens = [];
  const slugRefs = [];         // { line, slug }
  const tokenCounts = { total: 0, open: 0, done: 0, noTask: 0, malformed: 0 };
  const inboxBullets = [];     // { line, date, severity }
  let archiveLine = 0;
  let inInbox = false;
  let current = null;          // task that indented continuation lines belong to

  lines.forEach((line, i) => {
    const ln = i + 1;
    const below = archiveLine > 0;

    if (line.startsWith('#')) {
      current = null;
      if (!archiveLine && line.startsWith(ARCHIVE_PREFIX)) archiveLine = ln;
      if (line.trim() === INBOX_HEADING || line.startsWith(INBOX_HEADING)) {
        inInbox = true;
        if (archiveLine) errors.push({ line: ln, msg: `"${INBOX_HEADING}" must sit above the archive heading` });
      } else if (/^##? /.test(line)) {
        inInbox = false;
      }
      return;
    }

    for (const m of line.matchAll(SLUG_REF_RE)) slugRefs.push({ line: ln, slug: m[1] });

    if (INBOX_LINE_RE.test(line)) {
      const m = line.trim().match(INBOX_BULLET_RE);
      if (!m) {
        errors.push({ line: ln, msg: 'malformed Inbox bullet (want "- 📥 YYYY-MM-DD · High|Med|Low · from <source> · <item>")' });
      } else if (inInbox && !below) {
        inboxBullets.push({ line: ln, date: m[1], severity: m[2] });
      }
    }

    const tm = line.match(TASK_RE);
    if (tm) {
      current = { line: ln, mark: tm[1], state: STATE_NAMES[tm[1]], slug: tm[2], aboveArchive: !below, text: line, tokens: [] };
      tasks.push(current);
    } else if (!/^\s+\S/.test(line)) {
      current = null;
    } else if (current) {
      current.text += '\n' + line;
    }

    for (const tok of extractTokens(line)) {
      tokenCounts.total++;
      const owner = current; // the task on this line, or the task an indented line continues
      if (tok.error) {
        tokenCounts.malformed++;
        errors.push({ line: ln, msg: `malformed token: ${tok.error}: ${tok.raw.slice(0, 80)}` });
        continue;
      }
      const p = parseToken(tok.body);
      if (p.error) {
        tokenCounts.malformed++;
        errors.push({ line: ln, msg: `malformed token: ${p.error}: ${tok.raw.slice(0, 80)}` });
        continue;
      }
      tokenCounts[p.kind]++;
      if (owner) owner.tokens.push({ line: ln, ...p });
      if (p.kind === 'open') {
        openTokens.push({ line: ln, slug: owner ? owner.slug : null, item: p.item });
        if (below) {
          errors.push({ line: ln, msg: `open token below the archive heading: "${p.item}" (resolve to → done or → No task: <reason>)` });
        } else if (owner && (owner.mark === 'x' || owner.mark === '🚀')) {
          errors.push({ line: ln, msg: `open token on closed task \`${owner.slug}\`: "${p.item}"` });
        }
      }
    }
  });

  // ── S3: dangling "Tracked in" / "Logged to" slugs ──
  const slugs = new Set(tasks.map(t => t.slug));
  for (const r of slugRefs) {
    if (!slugs.has(r.slug)) errors.push({ line: r.line, msg: `"Tracked in/Logged to ${r.slug}" names no task in the ledger` });
  }

  // ── --closing gate ──
  for (const slug of opts.closing || []) {
    const all = tasks.filter(t => t.slug === slug);
    if (!all.length) {
      errors.push({ line: 0, msg: `--closing: no task line with slug \`${slug}\`` });
      continue;
    }
    const active = all.filter(t => t.aboveArchive);
    const scope = active.length ? active : all;
    const open = scope.flatMap(t => t.tokens.filter(k => k.kind === 'open'));
    if (open.length) {
      errors.push({ line: open[0].line, msg: `--closing ${slug}: ${open.length} open token(s) — resolve each to → done or → No task: <reason>` });
      continue;
    }
    // Ignore backticked spans and plan paths: slugs like `fix/x-followups` are not leftover prose.
    const prose = (t) => t.text.replace(/`[^`]*`/g, '').replace(PLAN_LINK_RE, '');
    const leftover = scope.find(t => !t.text.includes('{FU:') && LEFTOVER_RE.test(prose(t)));
    if (leftover) {
      const phrase = prose(leftover).match(LEFTOVER_RE)[0];
      holds.push({ slug, line: leftover.line, reason: `leftover phrase "${phrase}" with no {FU:} token — tag each leftover (CLAUDE.md § No orphaned findings rule 4)` });
      continue;
    }
    const planPaths = [...new Set(scope.flatMap(t => planPathsFor(slug, t.text, plans)))];
    const untagged = [];
    for (const p of planPaths) {
      if (typeof plans[p] !== 'string') { warnings.push({ line: scope[0].line, msg: `--closing ${slug}: linked plan ${p} not found` }); continue; }
      untaggedPlanItems(plans[p]).forEach(u => untagged.push({ plan: p, ...u }));
    }
    if (untagged.length) {
      const u = untagged[0];
      holds.push({ slug, line: scope[0].line, reason: `${untagged.length} untagged plan bullet(s), first ${u.plan}:${u.line} (${u.section}): "${u.text}" — tag each with {FU:}, ✅ Fixed, 📌 Tracked in, 📥 Logged to or 🚫 No task: (rule 4)` });
      continue;
    }
    ready.push(slug);
  }

  // ── Advisory: untagged plan bullets on closed tasks not being closed now ──
  const closing = new Set(opts.closing || []);
  const seenPlans = new Set();
  let closedPlanBullets = 0;
  for (const t of tasks) {
    if ((t.mark !== 'x' && t.mark !== '🚀') || closing.has(t.slug)) continue;
    for (const p of planPathsFor(t.slug, t.text, plans)) {
      if (seenPlans.has(p) || typeof plans[p] !== 'string') continue;
      seenPlans.add(p);
      closedPlanBullets += untaggedPlanItems(plans[p]).length;
    }
  }

  // ── Inbox ──
  const dates = inboxBullets.map(b => b.date).sort();
  const oldest = dates[0] || null;
  const highCount = inboxBullets.filter(b => b.severity === 'High').length;
  const today = opts.today || new Date().toISOString().slice(0, 10);
  const ageDays = oldest
    ? Math.floor((Date.parse(today + 'T00:00:00Z') - Date.parse(oldest + 'T00:00:00Z')) / 86400000)
    : 0;
  const triageDue = ageDays > 7 || inboxBullets.length > 10;
  if (opts.strictInbox) {
    if (ageDays > 7) errors.push({ line: 0, msg: `--strict-inbox: oldest Inbox bullet is ${ageDays} days old (${oldest}); triage it` });
    if (inboxBullets.length > 10) errors.push({ line: 0, msg: `--strict-inbox: ${inboxBullets.length} Inbox bullets (max 10); triage them` });
  }
  if (highCount) warnings.push({ line: 0, msg: `${highCount} High-severity Inbox bullet(s) (advisory; a high-severity security finding gets its own task per rule 3b)` });

  const byState = { open: 0, inProgress: 0, done: 0, released: 0 };
  tasks.forEach(t => { byState[t.state]++; });

  return {
    archiveLine,
    tasks: { total: tasks.length, ...byState },
    tokens: tokenCounts,
    openTokens,
    inbox: { count: inboxBullets.length, oldest, high: highCount, triageDue },
    closedPlanBullets,
    errors,
    warnings,
    holds,
    ready,
    ok: errors.length === 0 && holds.length === 0
  };
}

/**
 * Advisory heuristic: added ledger/plan lines with a leftover phrase and no tag.
 * Skips headings and the italic provenance notes under an Epic heading (`*(Logged by …)*`,
 * `*(Recovered by …)*`): they describe where a task came from, not an untracked leftover.
 * @param {{file:string, text:string}[]} added
 */
function advisoryLeftovers(added) {
  const isMeta = (t) => /^\s*#/.test(t) || /^\s*\*\(.*\)\*\s*$/.test(t);
  return (added || []).filter(a => !isMeta(a.text) && LEFTOVER_RE.test(a.text) && !TAG_RE.test(a.text))
    .map(a => ({ file: a.file, text: a.text.trim().slice(0, 100), phrase: a.text.match(LEFTOVER_RE)[0] }));
}

// ── CLI ───────────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const opts = { ledger: DEFAULT_LEDGER, closing: [], strictInbox: false, json: false, today: null, staged: false, warn: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--ledger') opts.ledger = path.resolve(argv[++i] || '');
    else if (a === '--today') opts.today = argv[++i] || null;
    else if (a === '--strict-inbox') opts.strictInbox = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--staged') opts.staged = true;
    else if (a === '--warn') opts.warn = true;
    else if (a === '--closing') {
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) opts.closing.push(argv[++i]);
    } else throw new Error(`unknown argument "${a}"`);
  }
  if (opts.today && !/^\d{4}-\d{2}-\d{2}$/.test(opts.today)) throw new Error('--today must be YYYY-MM-DD');
  return opts;
}

const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });

/** repo-relative path → text for every docs/plans/**.md on disk. */
function loadPlans() {
  const out = {};
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, d.name);
      if (d.isDirectory()) walk(full);
      else if (d.name.endsWith('.md')) out[path.relative(ROOT, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(path.join(ROOT, ...PLANS_REL.split('/')));
  return out;
}

/** Replace on-disk ledger/plans with their staged (index) versions. */
function loadStaged(plans) {
  const staged = git(['diff', '--cached', '--name-only', '--no-renames', '--', LEDGER_REL, PLANS_REL])
    .split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  let ledgerText = null;
  for (const f of staged) {
    let blob = null;
    try { blob = git(['show', ':' + f]); } catch { blob = null; } // deleted in the index
    if (f === LEDGER_REL) ledgerText = blob;
    else if (f.endsWith('.md')) { if (blob === null) delete plans[f]; else plans[f] = blob; }
  }
  if (ledgerText === null) {
    try { ledgerText = git(['show', ':' + LEDGER_REL]); } catch { ledgerText = fs.readFileSync(DEFAULT_LEDGER, 'utf8'); }
  }
  const { addedLinesFromDiff } = require('./precommit-guards');
  const added = addedLinesFromDiff(git(['diff', '--cached', '-U0', '--no-color', '--no-ext-diff', '--', LEDGER_REL, PLANS_REL]));
  return { ledgerText, added };
}

function main(argv) {
  const opts = parseArgs(argv);
  const plans = loadPlans();
  let text;
  let added = [];
  let rel;
  if (opts.staged) {
    ({ ledgerText: text, added } = loadStaged(plans));
    rel = LEDGER_REL + ' (staged)';
  } else {
    text = fs.readFileSync(opts.ledger, 'utf8');
    rel = (path.relative(ROOT, opts.ledger) || opts.ledger).split(path.sep).join('/');
  }
  const r = auditLedger(text, { ...opts, plans });
  const advisory = advisoryLeftovers(added);
  const exit = r.ok || opts.warn ? 0 : 1;
  if (opts.json) {
    console.log(JSON.stringify({ ledger: rel, ...r, advisory }, null, 2));
    return exit;
  }
  for (const e of r.errors) console.error(`❌  ${rel}${e.line ? ':' + e.line : ''}  ${e.msg}`);
  for (const h of r.holds) console.error(`HOLD ${h.slug}  (${rel}:${h.line}) ${h.reason}`);
  for (const s of r.ready) console.log(`READY ${s}`);
  for (const w of r.warnings) console.log(`⚠️   ${w.msg}`);
  for (const a of advisory) console.log(`⚠️   advisory: ${a.file}: "${a.phrase}" with no {FU:} token or tag — "${a.text}"`);
  if (r.closedPlanBullets) console.log(`⚠️   advisory: ${r.closedPlanBullets} untagged plan bullet(s) on already-closed tasks (see --closing <slug> for detail)`);
  if (r.inbox.triageDue) console.log('⚠️   Inbox triage due (oldest > 7 days or > 10 bullets) — run it in /wind-down');
  const summary = `${r.tasks.total} tasks · ${r.tokens.total} follow-up tokens (${r.tokens.open} open) · ` +
    `Inbox ${r.inbox.count}${r.inbox.oldest ? ' (oldest ' + r.inbox.oldest + ')' : ''}`;
  if (r.ok) console.log(`✅  Follow-up audit passed — ${summary}`);
  else console.error(`🚨  Follow-up audit failed — ${r.errors.length} error(s), ${r.holds.length} hold(s) · ${summary}${opts.warn ? ' (--warn: not blocking)' : ''}`);
  return exit;
}

if (require.main === module) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (err) {
    console.error(`followup-audit: ${err.message}`);
    process.exit(2);
  }
}

module.exports = {
  extractTokens, parseToken, auditLedger, untaggedPlanItems, planPathsFor, advisoryLeftovers,
  parseArgs, main, LEFTOVER_RE, TASK_RE
};
