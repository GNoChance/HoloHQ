# holohq plugin

Three session skills for Claude Code, written in English (they read and write both English and French repos):

- `/holohq:catch-up`: where the project stands at the start of a session.
- `/holohq:wrap-up`: record what was done, what is left and the next step.
- `/holohq:kickoff`: start a new project from an idea.

Part of [HoloHQ](../README.md), the cockpit for your GitHub projects.

## Requirements

- `git`
- the GitHub CLI `gh`, logged in (`gh auth login`)

Without `gh` (or when it is not logged in), the skills say so and fall back to the local git state.

## Install

```
/plugin marketplace add GNoChance/HoloHQ
/plugin install holohq@holohq
```

## The skills

### `/holohq:catch-up`

Summarises in a few lines where the project stands: recent commits, uncommitted changes, open issues, the latest journal entry and the suggested next step. **Read-only**: it never writes anything, on GitHub or locally. In a repo with no journal it says so and suggests `wrap-up`.

### `/holohq:wrap-up`

Records the session in the project's journal: what was done, what is left, the next step and the issues touched.

- It **never creates a journal (label or issue) without asking** first.
- It **never closes an issue without your explicit agreement**, issue by issue, even when you are in a hurry.
- It writes in the language of the existing journal; with no journal yet, in English.

### `/holohq:kickoff`

Starts a new project from an idea: it asks questions, then proposes a plan. **Nothing is written before you approve it.** An existing, filled `CLAUDE.md` is never overwritten: it offers to complete it instead.

## Journal format

The journal is a single GitHub issue with the label `journal`, titled `📓 Session log` (English) or `📓 Journal des sessions` (French). Each session is one comment.

English:

```
## Session YYYY-MM-DD
**Done:** …
**Left:** …
**Next:** …
**Issues:** #12, #15
```

French:

```
## Session du AAAA-MM-JJ
**Fait :** …
**Reste :** …
**Prochaine étape :** …
**Issues touchées :** #12, #15
```

`catch-up` reads both formats; `wrap-up` writes the format of the existing journal.

## Labels

The skills follow the label set already present on the repo and never create a second one. A repo with no labels uses the English set. The `journal` label is shared by both.

| | English | French |
|---|---|---|
| Idea | `idea` | `idée` |
| Impact | `impact:high`, `impact:medium`, `impact:low` | `impact:fort`, `impact:moyen`, `impact:faible` |

If both sets are present, French wins.

## Contributors

Validate the marketplace and the plugin from the repo root:

```
claude plugin validate .
claude plugin validate plugin
```

### Eval bench

`plugin/evals/` runs the skills against a fake `gh` and throwaway git repos, so no real GitHub call is ever made. Full details in [`plugin/evals/README.md`](evals/README.md).

```
node plugin/evals/make-fixture.mjs <dir> [--claude-md filled]   # throwaway git repo (dir must be empty or new)
export PATH="$PWD/plugin/evals/fake-gh:$PATH"                   # fake gh first on PATH
export FAKE_GH_SCENARIO=fr-journal FAKE_GH_LOG=/tmp/gh-calls.jsonl
```

Scenarios live in `plugin/evals/scenarios/` (`fresh-en`, `en-journal`, `fr-journal`, `gh-offline`); every `gh` call is logged for assertions.
