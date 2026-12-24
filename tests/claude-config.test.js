/**
 * Workflow config lint for .claude/commands, .claude/skills, .claude/agents and CLAUDE.md
 * (CLAUDE.md § Model & Effort Tiering, § Workflows). Fails on broken YAML headers, model
 * mismatches between a command and its skill, dead /command or subagent references, and
 * banned legacy (Gemini-era) strings. Each test lists every offender with its file:line.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..');
const CLAUDE_DIR = path.join(ROOT, '.claude');
const MODELS = new Set(['haiku', 'sonnet', 'opus']);

// Claude Code built-in slash commands the workflows may name (CLAUDE.md / overhaul spec list).
const BUILTIN_COMMANDS = [
  'model', 'mcp', 'config', 'clear', 'compact', 'help', 'hooks', 'code-review', 'simplify',
  'security-review', 'fewer-permission-prompts', 'init'
];
// Tokens the slash regex catches that are not commands. Add an entry only for a real false
// positive, with the reason.
const NOT_COMMANDS = [
  'dev', 'null', 'tmp', // POSIX paths when not followed by "/" (e.g. "> /dev/null" is already skipped)
  'command',            // the placeholder "`/command`" in prose ("name the right `/command`")
  'name'                // the placeholder "(triggers: /name, ...)" in description-format guidance
];
const ALLOWED_SLASH = new Set([...BUILTIN_COMMANDS, ...NOT_COMMANDS]);

// Built-in / plugin-agnostic subagent types the workflows may dispatch.
const BUILTIN_AGENTS = new Set(['general-purpose', 'Explore', 'Plan', 'claude']);

// Banned legacy strings. "negationOk" strings may appear only on a line that says not to use them
// (file:/// is negationOk because the canonical rule text itself says "never `file:///`").
const BANNED = [
  { label: 'file:///', re: /file:\/\/\//, negationOk: true },
  { label: 'run_command', re: /\brun_command\b/ },
  { label: 'grep_search', re: /\bgrep_search\b/ },
  { label: 'list_dir', re: /\blist_dir\b/ },
  { label: 'invoke_subagent', re: /\binvoke_subagent\b/ },
  { label: 'browser_subagent', re: /\bbrowser_subagent\b/ },
  { label: '[!SUCCESS]', re: /\[!SUCCESS\]/ },
  { label: 'STRICT LINKING MANDATE', re: /STRICT LINKING MANDATE/ },
  { label: 'SQL Editor', re: /SQL Editor/, negationOk: true },
  { label: 'db push', re: /\bdb push\b/, negationOk: true },
  { label: 'view_file', re: /\bview_file\b/ },
  { label: 'write_to_file', re: /\bwrite_to_file\b/ },
  { label: 'replace_file_content', re: /\breplace_file_content\b/ },
  { label: '// turbo', re: /\/\/ turbo/ },
  { label: 'always_on', re: /\balways_on\b/ },
  // Archived Gemini rule names: cite the CLAUDE.md section instead (overhaul spec §2). The two
  // generic names only count when used as a rule title, so "UI Architecture:" as a heading is fine.
  { label: 'archived rule name', re: /Corporate Memory Synchronization Rule|Surgical Strike|Vanilla DOM Mastery|Web Native Exclusivity|\b(?:UI Architecture|Clean Code) (?:rule|protocol|mandate)s?\b/i }
];
const NEGATION_RE = /\b(never|not|forbidden|banned|instead|unsafe)\b|\bdon['’]t\b/i;

// ── File collection ───────────────────────────────────────────────────────────

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const read = (p) => fs.readFileSync(p, 'utf8');
const listMd = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.md')).map(f => path.join(dir, f)) : []);

const commandFiles = listMd(path.join(CLAUDE_DIR, 'commands'));
const agentFiles = listMd(path.join(CLAUDE_DIR, 'agents'));
const skillDirs = fs.existsSync(path.join(CLAUDE_DIR, 'skills'))
  ? fs.readdirSync(path.join(CLAUDE_DIR, 'skills'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
  : [];
const skillFiles = skillDirs.map(d => path.join(CLAUDE_DIR, 'skills', d, 'SKILL.md')).filter(f => fs.existsSync(f));
const claudeMd = path.join(ROOT, 'CLAUDE.md');

const commandNames = new Set(commandFiles.map(f => path.basename(f, '.md')));
const agentNames = new Set(agentFiles.map(f => path.basename(f, '.md')));

/** Parse the YAML header. Returns { data, error }. */
function frontmatter(file) {
  const m = read(file).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return { data: null, error: 'no --- frontmatter block' };
  try {
    const data = yaml.load(m[1]);
    if (!data || typeof data !== 'object') return { data: null, error: 'frontmatter is not a mapping' };
    return { data, error: null };
  } catch (e) {
    return { data: null, error: 'YAML: ' + e.message.split('\n')[0] };
  }
}

const KINDS = [
  ['command', commandFiles],
  ['skill', skillFiles],
  ['agent', agentFiles]
];
const allConfigFiles = [...commandFiles, ...skillFiles, ...agentFiles];
const scannedFiles = [...allConfigFiles, claudeMd];

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('.claude config — inventory', () => {
  it('found commands, skills and agents', () => {
    expect(commandFiles.length).toBeGreaterThan(0);
    expect(skillFiles.length).toBeGreaterThan(0);
    expect(agentFiles.length).toBeGreaterThan(0);
  });
});

describe('.claude config — frontmatter', () => {
  it('every header parses as YAML and has a description and a valid model', () => {
    const problems = [];
    for (const [kind, files] of KINDS) {
      for (const f of files) {
        const { data, error } = frontmatter(f);
        if (error) { problems.push(`${rel(f)}: ${error}`); continue; }
        if (typeof data.description !== 'string' || !data.description.trim()) problems.push(`${rel(f)}: missing description`);
        if (!MODELS.has(data.model)) problems.push(`${rel(f)}: ${kind} model "${data.model}" not in haiku|sonnet|opus`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('every skill dir has a SKILL.md whose name matches the dir', () => {
    const problems = [];
    for (const d of skillDirs) {
      const f = path.join(CLAUDE_DIR, 'skills', d, 'SKILL.md');
      if (!fs.existsSync(f)) { problems.push(`.claude/skills/${d}: no SKILL.md`); continue; }
      const { data } = frontmatter(f);
      if (data && data.name !== undefined && data.name !== d) problems.push(`${rel(f)}: name "${data.name}" != dir "${d}"`);
    }
    expect(problems).toEqual([]);
  });

  it('each skill pins the same model as its command', () => {
    const problems = [];
    for (const f of skillFiles) {
      const name = path.basename(path.dirname(f));
      if (!commandNames.has(name)) continue;
      const skill = frontmatter(f).data;
      const cmd = frontmatter(path.join(CLAUDE_DIR, 'commands', name + '.md')).data;
      if (skill && cmd && skill.model !== cmd.model) problems.push(`${name}: skill model "${skill.model}" != command model "${cmd.model}"`);
    }
    expect(problems).toEqual([]);
  });

  it('every .claude/commands/<x>.md a skill points to exists', () => {
    const problems = [];
    for (const f of skillFiles) {
      for (const m of read(f).matchAll(/\.claude\/commands\/([A-Za-z0-9_-]+)\.md/g)) {
        if (!commandNames.has(m[1])) problems.push(`${rel(f)}: points to missing .claude/commands/${m[1]}.md`);
      }
    }
    expect(problems).toEqual([]);
  });
});

/**
 * Slash-command tokens on a line (lowercased, so "/PANIC" is checked too), excluding paths
 * (followed by "/" or ".ext") and a "/" right after a CLOSING backtick ("`textContent`/DOM").
 */
function slashTokens(line) {
  const out = [];
  const re = /(^|[\s(`'"])\/([a-z][a-z0-9_-]+)\b/gi;
  let m;
  while ((m = re.exec(line))) {
    const after = line.slice(m.index + m[0].length);
    if (after.startsWith('/') || /^\.[A-Za-z0-9]/.test(after)) continue;
    if (m[1] === '`' && (line.slice(0, m.index).match(/`/g) || []).length % 2 === 1) continue;
    out.push(m[2].toLowerCase());
  }
  return out;
}

const SUBAGENT_RES = [/subagent_type\s*[:=]\s*[`'"]?([A-Za-z][\w:-]*)/g, /\(`([A-Za-z][\w:-]*)` ·/g];
function subagentTypes(line) {
  return SUBAGENT_RES.flatMap(re => [...line.matchAll(re)].map(m => m[1]));
}

/** [name, tier] pairs from CLAUDE.md's "**Named subagents**" roster line ("`x` (haiku)"). */
function rosterEntries(line) {
  return [...line.matchAll(/`([a-z][\w-]*)` \((haiku|sonnet|opus)\)/g)].map(m => [m[1], m[2]]);
}

function bannedHits(line) {
  return BANNED.filter(b => b.re.test(line) && !(b.negationOk && NEGATION_RE.test(line))).map(b => b.label);
}

describe('self-check of the matchers (inline fixtures)', () => {
  it.each([
    ['run /ship-it now', ['ship-it']],
    ['then /wind-down.', ['wind-down']],
    ['(`/release` or "/release-silent")', ['release', 'release-silent']],
    ['see scripts/xss-audit.js and docs/plans/x.md', []],
    ['echo x > /dev/null 2>&1', []],
    ['open /tools/file.md', []],
    ['https://neogleamz.github.io/index', []],
    ['type /PANIC to stop', ['panic']],
    ['build with `textContent`/DOM nodes', []],
    ['run `/Ship-It` now', ['ship-it']]
  ])('slashTokens(%j)', (line, want) => expect(slashTokens(line)).toEqual(want));

  it.each([
    ['dispatch with `subagent_type: implementer`', ['implementer']],
    ['subagent_type="xss-validator"', ['xss-validator']],
    ['**Explore agent** (`explore-mapper` · haiku)', ['explore-mapper']],
    ['no agents here', []]
  ])('subagentTypes(%j)', (line, want) => expect(subagentTypes(line)).toEqual(want));

  it.each([
    ['paste it into the SQL Editor', ['SQL Editor']],
    ['the owner never pastes SQL into the SQL Editor', []],
    ['run supabase db push', ['db push']],
    ['Never `supabase db push`', []],
    ['link with file:///d:/x', ['file:///']],
    ['never `file:///`', []],
    ['use grep_search then list_dir', ['grep_search', 'list_dir']],
    ['mcp__fs__list_directory is fine', []],
    ['> [!SUCCESS]', ['[!SUCCESS]']],
    ['open it with view_file', ['view_file']],
    ['write_to_file then replace_file_content', ['write_to_file', 'replace_file_content']],
    ['// turbo', ['// turbo']],
    ['trigger: always_on', ['always_on']],
    ['follow the Surgical Strike Protocol', ['archived rule name']],
    ['per the Corporate Memory Synchronization Rule', ['archived rule name']],
    ['Vanilla DOM Mastery applies', ['archived rule name']],
    ['honour Web Native Exclusivity', ['archived rule name']],
    ['see the UI Architecture rule', ['archived rule name']],
    ['the Clean Code mandate', ['archived rule name']],
    ['- **UI Architecture:** explicit HTML structure patterns', []]
  ])('bannedHits(%j)', (line, want) => expect(bannedHits(line)).toEqual(want));

  it.each([
    ['**Named subagents** ... `explore-mapper` (haiku), `diff-reviewer` (sonnet).', [['explore-mapper', 'haiku'], ['diff-reviewer', 'sonnet']]],
    ['plain `implementer` with no tier', []]
  ])('rosterEntries(%j)', (line, want) => expect(rosterEntries(line)).toEqual(want));
});

describe('.claude config — references', () => {
  it('every /command resolves to a command file or a Claude Code built-in', () => {
    const problems = [];
    for (const f of scannedFiles) {
      read(f).split(/\r?\n/).forEach((line, i) => {
        for (const name of slashTokens(line)) {
          if (!commandNames.has(name) && !ALLOWED_SLASH.has(name)) problems.push(`${rel(f)}:${i + 1}: /${name}`);
        }
      });
    }
    expect(problems).toEqual([]);
  });

  it('every subagent_type resolves to an agent file or a built-in', () => {
    const problems = [];
    for (const f of scannedFiles) {
      read(f).split(/\r?\n/).forEach((line, i) => {
        for (const t of subagentTypes(line)) {
          if (!agentNames.has(t) && !BUILTIN_AGENTS.has(t)) problems.push(`${rel(f)}:${i + 1}: ${t}`);
        }
      });
    }
    expect(problems).toEqual([]);
  });
});

describe('.claude config — named subagent roster (CLAUDE.md § Model & Effort Tiering)', () => {
  const rosterLine = read(claudeMd).split(/\r?\n/).find(l => l.startsWith('**Named subagents**')) || '';
  const roster = rosterEntries(rosterLine);

  it('CLAUDE.md has a **Named subagents** line with entries', () => {
    expect(roster.length).toBeGreaterThan(0);
  });

  it('every listed subagent has an agent file pinning the listed tier', () => {
    const problems = [];
    for (const [name, tier] of roster) {
      const file = path.join(CLAUDE_DIR, 'agents', name + '.md');
      if (!fs.existsSync(file)) { problems.push(`${name}: no .claude/agents/${name}.md`); continue; }
      const { data } = frontmatter(file);
      if (!data || data.model !== tier) problems.push(`${name}: CLAUDE.md says ${tier}, agent file model is "${data && data.model}"`);
    }
    expect(problems).toEqual([]);
  });

  it('every agent file is listed in the roster', () => {
    const listed = new Set(roster.map(([n]) => n));
    expect([...agentNames].filter(n => !listed.has(n)).sort()).toEqual([]);
  });
});

describe('.claude config — banned legacy strings', () => {
  it('no Gemini-era tool names, rule names, file:/// links, SQL Editor or db push instructions', () => {
    const problems = [];
    for (const f of scannedFiles) {
      read(f).split(/\r?\n/).forEach((line, i) => {
        for (const label of bannedHits(line)) problems.push(`${rel(f)}:${i + 1}: ${label}`);
      });
    }
    expect(problems).toEqual([]);
  });
});
