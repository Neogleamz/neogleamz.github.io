---
model: sonnet
description: "Gate for any new npm package or CDN library: checks native alternatives, presents a proposal, waits for the owner's yes, then adds it safely (exact pin, SRI hashes). (triggers: /dependency_diet, verify dependencies, check dependencies, add a library)"
allowed-tools: Bash(git status*), Bash(git diff*), Bash(npm audit*), Bash(npm view*), Bash(npm install --save-exact*), Bash(node scripts/generate-sri-hashes.js*), Read, Edit, Write, Grep, Glob
---

# Dependency Diet & Anti-Bloat Protocol

Required by CLAUDE.md § Hard constraints (Dependency gate). Whenever a plan or task needs a new external library, package or script (via `npm install` or a CDN `<script>` tag), pause and run this check. Nothing is installed or linked before step 4 approves it.

1. **Native alternative check (browser exclusivity).** Can native Web APIs (ES6+, CSS3, `fetch`, `window.crypto`, `Intl`, DOM) solve it? If yes, write the vanilla code instead and do not propose the library.
2. **Dependency Proposal.** If a library is truly unavoidable, present the proposal in the output format below (size, last commit, stars, native alternative, why native will not work).
3. **Micro-alternative.** Always compare a smaller or zero-dependency option and the native API alongside the heavy standard choice.
4. **Approval gate (HALT).** Ask in plain words, as a clickable question: *"Do I have permission to add this dependency to the project?"* The owner's "approved" / "proceed" covers the pin, the SRI hash, any CSP change and the Master Reference note below; do not ask again for those.
5. **After approval, add it safely:**
   - **Exact version pin.** No `^`/`~`, no `@latest`. npm: `npm install --save-exact <pkg>@<x.y.z>`. CDN: a versioned URL.
   - **CDN libraries:** add the entry to `CDN_SCRIPTS` in [scripts/generate-sri-hashes.js](scripts/generate-sri-hashes.js), run `node scripts/generate-sri-hashes.js`, and put the printed hash on the tag as `integrity="sha384-…" crossorigin="anonymous"`.
   - **CSP:** edit the `Content-Security-Policy` meta in [index.html](index.html) only if the library's host is new (current script hosts: cdn.jsdelivr.net, cdnjs.cloudflare.com, unpkg.com, cdn.sheetjs.com).
   - **npm packages:** run `npm audit` and report anything the new package introduces.
   - **Record it** (name, exact version, host, purpose) in the Master Reference; commit that note alone as `chore(ledger): record <lib> dependency`, after ledger hydration (CLAUDE.md § Ledger hydration gate). The code change goes in its own commit.
6. **Follow-ups.** Any audit finding or deferred idea gets a tag per CLAUDE.md § No orphaned findings.

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

When presenting the Dependency Proposal (step 2), render exactly this structure. Do not output a plain-text justification.

### 📦 Dependency Proposal — `<library-name>`

#### Justification Card
```
| Criteria | Value |
|---|---|
| 📦 Package | `<package-name>@<exact version>` |
| ⚖️ Unpacked Size | ~N kB (minified) |
| 📅 Last Commit | YYYY-MM-DD |
| ⭐ GitHub Stars | N |
| 🔗 Native Alternative | `<native API>` or "None available" |
| ❓ Why Native Won't Work | 1-sentence explanation |
```

#### 🔬 Micro-Alternative Comparison
```
| Feature | `<heavy-lib>` | `<micro-lib>` | Native API |
|---|---|---|---|
| Size | 150kB | 5kB | 0kB |
| Tree-shakeable | ✅ | ✅ | N/A |
| Browser Support | All | All | Check needed |
| Maintenance | Active | Active | Built-in |
```

#### 🎯 Approval Gate
`> [!IMPORTANT]` block: "Do I have permission to add `<package-name>` to the project? Approve it, or suggest an alternative." Then ask it as a clickable question: "Approve (Recommended)" / "Suggest an alternative" (typed replies still work).

After approval, finish with a short table: pinned version, SRI hash added, CSP changed (yes/no), `npm audit` result, Master Reference note, and a "🧷 Follow-ups: N found · N fixed · N logged · N no-task" row.
