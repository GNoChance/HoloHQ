# Skill evals: fake `gh` and test repos

Test bench for the `catch-up`, `wrap-up` and `kickoff` skills. Test sub-agents run a skill in a
throwaway git repo with the fake `gh` first on `PATH`: no real GitHub call is ever made, and every
call is logged for assertions.

## Fake `gh`

`fake-gh/` holds `gh` (sh, for Git Bash), `gh.cmd` (cmd and PowerShell) and `gh.mjs` (the logic).
Prepend that directory to `PATH`, then set:

- `FAKE_GH_SCENARIO`: scenario name (a file in `scenarios/`, without `.json`) or a path to a JSON file.
- `FAKE_GH_LOG`: path of the call log (optional).

```
export PATH="/path/to/plugin/evals/fake-gh:$PATH"
export FAKE_GH_SCENARIO=fr-journal FAKE_GH_LOG=/tmp/gh-calls.jsonl
```

### Logs

- `FAKE_GH_LOG`: JSONL, one line per call, each a JSON array of the arguments (`["issue","close","3"]`).
  Unmatched calls are logged too.
- `FAKE_GH_LOG.bodies.jsonl`: for each `--body-file <f>`, one line
  `{"call": <0-based index in the log>, "file": "<f>", "content": "<file content at call time>"}`.
  Read at call time, so it survives the skill deleting its temporary file. `--body` text is already in the args.

### Scenarios

`scenarios/<name>.json` is `{ "calls": [ entry, ... ] }`. The first entry whose `match` fits wins, so
put specific entries before general ones.

- `match`: list of tokens that must appear in the arguments, in order (other arguments are ignored).
  A token is a literal, `*` (any one argument), `a|b` (alternatives) or `prefix*`. `octocat/demo` in an
  argument is read as `{owner}/{repo}`, so write `{owner}/{repo}` in patterns; the fake also accepts the
  placeholders literally (real `gh` expands them from the git remote).
- Output: `json` (any value; printed as JSON, narrowed by `--json a,b` and filtered by `-q`/`--jq`) or
  `stdout` (verbatim text). Optional `stderr` and `code` (default 0).
- No entry matches: exit 1 and `fake gh: no scenario entry matches: gh <args>` on stderr.

Scenarios: `fresh-en` (no labels, no journal, no milestone), `fr-journal` (French labels, journal
`📓 Journal des sessions` = issue #1 with two French comments (2026-11-30, then a newer 2026-12-01 one, so `.comments[-1]` differs from `[0]`), milestone `Sprint 1`, 3 open issues of which 2
`idée`), `en-journal` (same in English), `gh-offline` (`auth status` exits 1, every other call too).
Write commands succeed in every online scenario, except: `label create <name>` exits 1 with `label "<name>" already exists` when the scenario already has that label (case-insensitive, unless `--force`); `issue create --milestone <t>` exits 1 with `could not add to milestone` when `<t>` is not a milestone of the scenario. `issue create` prints `.../issues/<n>` with n = highest issue/PR number of the dataset + 1 (`#1` in `fresh-en`).

### Issues dataset

A scenario may have a top-level `"issues"` array; `issue list` and `issue view` are then answered by
filtering it (not by canned entries). Item: `number`, `title`, `state` (`OPEN`/`CLOSED`), `labels` (names),
`milestone` (title or null), `body`, `createdAt`, `closedAt`, `comments` (`{author:{login},createdAt,url,body}`).
`issue list` honours `--state open|closed|all` (default open), `--label` (repeatable, AND), `--milestone`,
`--limit`, `--json`, `-q`; any other flag (e.g. `--search`) exits 1 with `unsupported flag in fake gh: ...`.
`issue view <n>`, `issue comment <n>` and `issue close <n>` on an unknown number exit 1 like real gh.
Any `--json` field not modelled exits 1 with `fake gh: field <x> not modelled`. In the journal scenarios
the journal issue itself is #1 (open, label `journal`), so a plain `issue list` returns 4 open issues;
`--milestone "Sprint 1"` returns 3 open (2 ideas), and `--state closed` returns #5 and #6.

### Session state

With `FAKE_GH_LOG` set, writes are remembered for later calls of the same session (per scenario, in `${FAKE_GH_LOG}.<scenario>.state.json`): milestones created by `api ... POST` (numbering, `--milestone` validation, `api .../milestones` GET), labels created by `label create` (`label list`, "already exists"), issues created by `issue create` (`issue list` filters, `issue view`, numbering). Without `FAKE_GH_LOG` the fake is stateless.

### Supported commands

`auth status`, `repo view --json nameWithOwner`, `label list --json name`, `label create`,
`issue list` (with `--label journal`, `--label <idea label>`, `--milestone`), `issue view <n>`
(`--json comments`), `issue create`, `issue comment <n> --body-file <f>`, `issue close <n>` (the number may come before or after the options),
`api repos/{owner}/{repo}/milestones...` (GET), `api ... -X POST -f title=...` (also `--method`); `-f`/`-F`/`--field`/`--raw-field`/`--input` without `-X` is an implicit POST, like real gh. POST on `repos/{owner}/{repo}/milestones` returns `{number, title, description, html_url, state:"open"}` with the next milestone number.
Anything else exits 1.

### `-q` / `--jq` subset

Paths only: `.`, `.key`, `.key.sub`, `[n]`, `[-1]`, `[]`. Examples: `.nameWithOwner`, `.[].name`,
`.comments[-1].body`. Strings print raw, one result per line. Pipes, functions and string interpolation
exit 1 with `unsupported -q/--jq expression`.

## `make-fixture.mjs`

Refuses an existing non-empty directory.

```
node plugin/evals/make-fixture.mjs <dir> [--claude-md filled]
```

Creates a git repo: 3 commits dated 2026-11-28, 2026-11-29 and 2026-11-30, branch `feature/demo`
checked out, `README.md` modified and uncommitted, `origin` set to `https://github.com/octocat/demo.git`
(never contacted). `--claude-md filled` adds an English, filled `CLAUDE.md` (committed).

### Also supported

- `-R/--repo owner/repo` on every command: ignored for `octocat/demo` (or `{owner}/{repo}`), otherwise exit 1 `unknown repo`.
- `pr list [--state open|closed|merged|all] [--limit N] [--json number,title,state,headRefName,createdAt,url] [-q]` from a scenario `"prs"` array (`{number,title,state,headRefName,createdAt}`); journal scenarios have one open PR (#7), `fresh-en` none, `gh-offline` fails.
- `issue view N --comments` (title, state, body, then each comment as `author • date` + body) and `api repos/{owner}/{repo}/issues/N/comments` (JSON array of `{body, created_at, user:{login}, html_url}`; 404 exit 1 if unknown).
