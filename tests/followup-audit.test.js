/**
 * scripts/followup-audit.js — follow-up token / Inbox checks (CLAUDE.md § No orphaned findings).
 * Pure functions on inline fixture ledgers; one CLI run against the real ledger.
 * (Default jsdom env: tests/setup.js touches `window`.)
 */
const path = require('path');
const { spawnSync } = require('child_process');
const {
  extractTokens, parseToken, auditLedger, untaggedPlanItems, planPathsFor, advisoryLeftovers
} = require('../scripts/followup-audit');

const ROOT = path.join(__dirname, '..');
const ARCHIVE = '## 🗄️ Completed & Archived Epics';

/** Build a ledger: active lines, then the archive heading, then archived lines. */
function ledger(active, archived = []) {
  return ['# Ledger', '### 🟠 P1', ...active, '', '---', '', ARCHIVE, '', ...archived, ''].join('\n');
}

describe('extractTokens', () => {
  it('finds multiple tokens on one line', () => {
    const t = extractTokens('a {FU: one → open} b {FU: two → done}');
    expect(t.map(x => x.body.trim())).toEqual(['one → open', 'two → done']);
  });
  it('uses brace depth to find the matching close', () => {
    const t = extractTokens('{FU: x {y} z → open} tail');
    expect(t[0].raw).toBe('{FU: x {y} z → open}');
  });
  it('reports an unclosed token', () => {
    expect(extractTokens('{FU: never closed → open')[0].error).toMatch(/unclosed/);
  });
  it('returns nothing for a line without tokens', () => {
    expect(extractTokens('- [ ] `a` : plain')).toEqual([]);
  });
});

describe('parseToken', () => {
  it.each([
    [' item (from review) → open', 'open'],
    [' item → done', 'done'],
    [' item -> done', 'done'],
    [' item → No task: by design', 'noTask'],
    [' item → No task: false positive', 'noTask'],
    [' item → No task: duplicate of `x`', 'noTask'],
    [' item → No task: one-off owner action', 'noTask'],
    [' item → No task: owner declined 2026-12-24', 'noTask'],
    [' item → No task: below threshold', 'noTask']
  ])('%s → %s', (body, kind) => {
    const p = parseToken(body);
    expect(p.error).toBeNull();
    expect(p.kind).toBe(kind);
  });
  it('splits on the LAST arrow', () => {
    const p = parseToken(' a → b -> c → done');
    expect(p.item).toBe('a → b -> c');
    expect(p.state).toBe('done');
  });
  it.each([
    [' no arrow here', /missing/],
    [' → open', /empty item/],
    [' item → later', /bad state/],
    [' item → No task: low priority', /bad state/],
    [' item → deferred', /bad state/],
    [' has {code} → open', /braces/]
  ])('rejects %s', (body, re) => {
    expect(parseToken(body).error).toMatch(re);
  });
});

describe('auditLedger — structure', () => {
  it('passes a clean ledger', () => {
    const r = auditLedger(ledger(['- [ ] `feat/a` : **A** - x {FU: thing (from review) → open}'], ['- [🚀] `feat/old` : **Old** {FU: none → done}']));
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.tasks).toMatchObject({ total: 2, open: 1, released: 1 });
    expect(r.tokens).toMatchObject({ total: 2, open: 1, done: 1 });
    expect(r.openTokens[0]).toMatchObject({ slug: 'feat/a', item: 'thing (from review)' });
  });
  it('accepts CRLF line endings', () => {
    const r = auditLedger(ledger(['- [ ] `feat/a` : A {FU: thing → open}']).replace(/\n/g, '\r\n'));
    expect(r.ok).toBe(true);
    expect(r.tasks.total).toBe(1);
  });
  it('errors on a malformed token', () => {
    const r = auditLedger(ledger(['- [ ] `feat/a` : A {FU: thing → later}']));
    expect(r.ok).toBe(false);
    expect(r.errors[0].msg).toMatch(/malformed token/);
  });
  it.each(['x', '🚀'])('errors on an open token on a [%s] task', (mark) => {
    const r = auditLedger(ledger([`- [${mark}] \`feat/a\` : A {FU: thing → open}`]));
    expect(r.errors[0].msg).toMatch(/closed task/);
  });
  it('allows an open token on a [/] task', () => {
    expect(auditLedger(ledger(['- [/] `feat/a` : A {FU: thing → open}'])).ok).toBe(true);
  });
  it('errors on an open token anywhere below the archive heading', () => {
    const r = auditLedger(ledger([], ['- [ ] `feat/a` : A {FU: thing → open}', 'note {FU: loose → open}']));
    expect(r.errors).toHaveLength(2);
    r.errors.forEach(e => expect(e.msg).toMatch(/below the archive/));
  });
  it('attributes tokens on indented continuation lines to the task above', () => {
    const r = auditLedger(ledger(['- [x] `feat/a` : A', '  - sub note {FU: thing → open}']));
    expect(r.errors[0].msg).toMatch(/closed task `feat\/a`/);
  });
  it('does not attribute tokens after a blank line', () => {
    const r = auditLedger(ledger(['- [x] `feat/a` : A', '', 'para {FU: thing → open}']));
    expect(r.ok).toBe(true);
    expect(r.openTokens[0].slug).toBeNull();
  });
});

describe('auditLedger — Inbox', () => {
  const inbox = (bullets) => ledger(['## 📥 Follow-up Inbox', ...bullets, '', '## 🧹 Technical Debt']);
  const good = (date, sev = 'Med') => `- 📥 ${date} · ${sev} · from ship-it review · tidy the thing [Files: a.js]`;

  it('counts bullets and finds the oldest', () => {
    const r = auditLedger(inbox([good('2026-12-20'), good('2026-12-18', 'Low')]));
    expect(r.ok).toBe(true);
    expect(r.inbox).toMatchObject({ count: 2, oldest: '2026-12-18', high: 0 });
  });
  it('errors on a malformed bullet', () => {
    const r = auditLedger(inbox(['- 📥 yesterday · Med · from x · y']));
    expect(r.errors[0].msg).toMatch(/malformed Inbox bullet/);
  });
  it('errors on an Inbox heading below the archive heading', () => {
    const r = auditLedger(ledger([], ['## 📥 Follow-up Inbox', good('2026-12-20')]));
    expect(r.errors.some(e => /above the archive/.test(e.msg))).toBe(true);
  });
  it('does not count triaged bullets in the archive', () => {
    const r = auditLedger(ledger(['- [ ] `feat/a` : A', '## 📥 Follow-up Inbox', good('2026-12-20')], ['### 📥 Triaged Follow-ups', good('2026-01-01') + ' → 📌 Tracked in feat/a']));
    expect(r.ok).toBe(true);
    expect(r.inbox.count).toBe(1);
  });
  it('--strict-inbox passes a fresh small inbox', () => {
    expect(auditLedger(inbox([good('2026-12-20')]), { strictInbox: true, today: '2026-12-24' }).ok).toBe(true);
  });
  it('--strict-inbox fails on a bullet older than 7 days', () => {
    const r = auditLedger(inbox([good('2026-12-16')]), { strictInbox: true, today: '2026-12-24' });
    expect(r.errors[0].msg).toMatch(/8 days old/);
  });
  it('--strict-inbox fails on more than 10 bullets', () => {
    const r = auditLedger(inbox(Array.from({ length: 11 }, () => good('2026-12-23'))), { strictInbox: true, today: '2026-12-24' });
    expect(r.errors[0].msg).toMatch(/11 Inbox bullets/);
  });
  it('--strict-inbox only warns on a fresh High bullet (rule 5: age or count)', () => {
    const r = auditLedger(inbox([good('2026-12-23', 'High')]), { strictInbox: true, today: '2026-12-24' });
    expect(r.ok).toBe(true);
    expect(r.warnings[0].msg).toMatch(/High-severity/);
  });
  it('flags triageDue on age or count', () => {
    expect(auditLedger(inbox([good('2026-12-10')]), { today: '2026-12-24' }).inbox.triageDue).toBe(true);
    expect(auditLedger(inbox([good('2026-12-23')]), { today: '2026-12-24' }).inbox.triageDue).toBe(false);
  });
  it('without --strict-inbox a stale inbox is only reported', () => {
    const r = auditLedger(inbox([good('2026-01-01', 'High')]), { today: '2026-12-24' });
    expect(r.ok).toBe(true);
    expect(r.inbox.high).toBe(1);
  });
});

describe('auditLedger — --closing gate', () => {
  it('READY when the task has only resolved tokens', () => {
    const r = auditLedger(ledger(['- [ ] `feat/a` : A Remaining: x {FU: x → done}']), { closing: ['feat/a'] });
    expect(r.ready).toEqual(['feat/a']);
    expect(r.ok).toBe(true);
  });
  it('READY for a plain task with no leftover phrase', () => {
    expect(auditLedger(ledger(['- [ ] `feat/a` : A shipped']), { closing: ['feat/a'] }).ready).toEqual(['feat/a']);
  });
  it('errors when the slug does not exist', () => {
    const r = auditLedger(ledger(['- [ ] `feat/a` : A']), { closing: ['feat/zzz'] });
    expect(r.errors[0].msg).toMatch(/no task line/);
  });
  it('errors when the task still has open tokens', () => {
    const r = auditLedger(ledger(['- [ ] `feat/a` : A {FU: x → open}']), { closing: ['feat/a'] });
    expect(r.errors[0].msg).toMatch(/1 open token/);
    expect(r.ready).toEqual([]);
  });
  it.each(['Remaining: polish', 'Accepted: risk', 'deferred to later', 'a follow-up', 'carried over', 'needs its own task', 'not fixed', 'out of scope', 'see Roadmap', 'parked'])(
    'HOLD on leftover phrase "%s" with no token', (phrase) => {
      const r = auditLedger(ledger([`- [ ] \`feat/a\` : A - ${phrase}`]), { closing: ['feat/a'] });
      expect(r.holds).toHaveLength(1);
      expect(r.ok).toBe(false);
    });
  it('prefers the active line over an archived duplicate slug', () => {
    const r = auditLedger(ledger(['- [ ] `feat/a` : A clean'], ['- [🚀] `feat/a` : old deferred work']), { closing: ['feat/a'] });
    expect(r.ready).toEqual(['feat/a']);
  });
});

describe('auditLedger — dangling Tracked in / Logged to slugs', () => {
  it('errors when the slug names no task', () => {
    const r = auditLedger(ledger(['- [ ] `feat/a` : A'], ['- 📥 2026-12-01 · Low · from x · y → 📌 Tracked in feat/zzz']));
    expect(r.errors[0].msg).toMatch(/feat\/zzz.*names no task/);
  });
  it('passes when the slug exists (backticked or bare) and skips "Logged to Inbox"', () => {
    const r = auditLedger(ledger(['- [ ] `feat/a` : A', 'note → 📥 Logged to `feat/a`', 'other → Logged to Inbox', 'prose: tracked in the dashboard'],
      ['- 📥 2026-12-01 · Low · from x · y → 📌 Tracked in feat/a']));
    expect(r.errors).toEqual([]);
  });
});

describe('plan follow-up sections', () => {
  const plan = (body) => ['# Plan', '## Steps', '- step one deferred', '', ...body, '', '## Verification', '- run tests'].join('\n');

  it('finds untagged bullets only in Follow-ups / Out-of-scope / Roadmap sections', () => {
    const u = untaggedPlanItems(plan(['## Out-of-scope findings', '- leaky thing', '- fixed one ✅ Fixed (abc123)',
      '- tracked 📌 Tracked in feat/a', '- logged 📥 Logged to Inbox', '- skip 🚫 No task: by design', '- tokened {FU: x → open}',
      '- resolved → done', '- (none logged yet)', '## 12. Follow-ups to log', '1. numbered leak', '   continuation ✅ Fixed (def)',
      '- another leak', '  - nested detail', '## 10. Roadmap: later batches', '- batch two']));
    expect(u.map(x => x.text)).toEqual(['- leaky thing', '- another leak', '- batch two']);
    expect(u[0]).toMatchObject({ line: 6, section: 'Out-of-scope findings' });
  });
  it('ignores fenced code and other sections', () => {
    expect(untaggedPlanItems(plan(['## Follow-ups', '```', '- not a bullet', '```', '- None']))).toEqual([]);
    expect(untaggedPlanItems('## Scope check and Roadmap\n- fine')).toEqual([]);
  });
  it('planPathsFor uses links first, then the dashed slug (+ -passN / -N)', () => {
    const plans = { 'docs/plans/feat-a.md': '', 'docs/plans/feat-a-pass2.md': '', 'docs/plans/feat-a-2.md': '', 'docs/plans/feat-ab.md': '', 'docs/plans/feat/a.md': '' };
    expect(planPathsFor('feat/a', 'x (Plan: [docs/plans/z.md](../docs/plans/z.md))', plans)).toEqual(['docs/plans/z.md']);
    expect(planPathsFor('feat/a', 'no link', plans)).toEqual(['docs/plans/feat-a-2.md', 'docs/plans/feat-a-pass2.md', 'docs/plans/feat-a.md', 'docs/plans/feat/a.md']);
  });

  const closing = (planText) => auditLedger(
    ledger(['- [/] `feat/a` : A shipped (Plan: [docs/plans/feat-a.md](../docs/plans/feat-a.md))']),
    { closing: ['feat/a'], plans: { 'docs/plans/feat-a.md': planText } });

  it('--closing HOLDs on an untagged plan bullet', () => {
    const r = closing(plan(['## Out-of-scope findings', '- duplicate id in remote-scanner']));
    expect(r.holds).toHaveLength(1);
    expect(r.holds[0].reason).toMatch(/docs\/plans\/feat-a\.md:6 \(Out-of-scope findings\)/);
    expect(r.ok).toBe(false);
  });
  it('--closing is READY when every plan bullet is tagged', () => {
    const r = closing(plan(['## Follow-ups', '- duplicate id 📥 Logged to Inbox', '- (none logged yet)']));
    expect(r.ready).toEqual(['feat/a']);
    expect(r.ok).toBe(true);
  });
  it('--closing warns (does not hold) on a linked plan that is missing', () => {
    const r = auditLedger(ledger(['- [/] `feat/a` : A (Plan: [docs/plans/gone.md](../docs/plans/gone.md))']), { closing: ['feat/a'], plans: {} });
    expect(r.ready).toEqual(['feat/a']);
    expect(r.warnings[0].msg).toMatch(/not found/);
  });
  it('--closing ignores leftover words inside the slug or plan path', () => {
    const r = auditLedger(ledger(['- [/] `fix/x-followups` : A shipped (Plan: [docs/plans/fix-x-followups.md](../docs/plans/fix-x-followups.md))']),
      { closing: ['fix/x-followups'], plans: { 'docs/plans/fix-x-followups.md': '# ok' } });
    expect(r.ready).toEqual(['fix/x-followups']);
  });
  it('counts untagged bullets on other closed tasks as advisory only', () => {
    const r = auditLedger(ledger(['- [x] `feat/a` : A']), { plans: { 'docs/plans/feat-a.md': plan(['## Roadmap', '- later']) } });
    expect(r.ok).toBe(true);
    expect(r.closedPlanBullets).toBe(1);
  });
});

describe('advisoryLeftovers', () => {
  it('flags added prose leftovers with no tag, skips headings and tagged lines', () => {
    const out = advisoryLeftovers([
      { file: 'docs/plans/a.md', text: '- Remaining: polish the modal' },
      { file: 'docs/plans/a.md', text: '## Out of scope' },
      { file: 'tools/SK8Lytz_Bucket_List.md', text: 'deferred {FU: x → open}' },
      { file: 'docs/plans/a.md', text: '- not fixed 📥 Logged to Inbox' },
      { file: 'docs/plans/a.md', text: '- plain line' }
    ]);
    expect(out).toEqual([{ file: 'docs/plans/a.md', text: '- Remaining: polish the modal', phrase: 'Remaining:' }]);
  });

  it('skips italic Epic provenance notes but still flags a leftover written in a task line', () => {
    const out = advisoryLeftovers([
      { file: 'tools/SK8Lytz_Bucket_List.md', text: '*(Recovered by the lost-items audit — roadmap batch never logged, needs its own task)*' },
      { file: 'tools/SK8Lytz_Bucket_List.md', text: '- [ ] `fix/x` : **X** - Remaining: the export button' }
    ]);
    expect(out.map(o => o.phrase)).toEqual(['Remaining:']);
  });
});

describe('CLI', () => {
  it('exits 0 on the real ledger', () => {
    const r = spawnSync(process.execPath, ['scripts/followup-audit.js'], { cwd: ROOT, encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });
  it('--json prints a parseable summary', () => {
    const r = spawnSync(process.execPath, ['scripts/followup-audit.js', '--json'], { cwd: ROOT, encoding: 'utf8' });
    const j = JSON.parse(r.stdout);
    expect(j).toHaveProperty('tasks.total');
    expect(j).toHaveProperty('inbox.count');
    expect(Array.isArray(j.errors)).toBe(true);
  });
  it('--warn reports failures but exits 0', () => {
    const r = spawnSync(process.execPath, ['scripts/followup-audit.js', '--warn', '--closing', 'feat/does-not-exist-zz'], { cwd: ROOT, encoding: 'utf8' });
    expect(r.stderr).toMatch(/no task line/);
    expect(r.status).toBe(0);
  });
  it('--staged audits the index version of the ledger', () => {
    const r = spawnSync(process.execPath, ['scripts/followup-audit.js', '--staged', '--json'], { cwd: ROOT, encoding: 'utf8' });
    const j = JSON.parse(r.stdout);
    expect(j.ledger).toMatch(/\(staged\)/);
    expect(Array.isArray(j.advisory)).toBe(true);
  });
  it('exits 2 on an unknown argument', () => {
    const r = spawnSync(process.execPath, ['scripts/followup-audit.js', '--bogus'], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status).toBe(2);
  });
});
