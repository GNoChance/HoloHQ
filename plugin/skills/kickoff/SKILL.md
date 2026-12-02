---
name: kickoff
description: Use when starting a new project or a new idea in a repo, when the user says "kickoff", "I want to start a new project", "new idea for this project", "on démarre un projet", "quelle est ton idée aujourd'hui", or opens Claude Code in a freshly created project whose CLAUDE.md is still empty or says "to be completed by" / « à compléter par ».
argument-hint: "[the idea, optional]"
---

# Kickoff — from an idea to a ready project

Idea given: `$ARGUMENTS`.

**Language:** everything you *say* is in the language of the user's messages (English if unclear) — even when the repo's labels, CLAUDE.md or journal are in another language. Those only decide the language of what you *write* to them.

**Nothing is written before the user says yes:** no file (CLAUDE.md included), no label, no milestone, no issue, no commit. Each write below has its own approval point. A request like "set everything up" is the go-ahead to *propose*, not to create.

## Steps

1. **The question.** If no idea is given (in the arguments or the message), your whole first message is exactly:
   - "What's your idea today?" — French: « Quelle est ton idée aujourd'hui ? »

   Then STOP and wait. No repo tour, no list of questions, no plan. If the idea is given, skip to step 2.
2. **Look, then brainstorm.**
   - Read quietly first: `CLAUDE.md`, `README.md`, `git log --oneline -5`, `git status --short`. Don't ask what they answer. Never touch uncommitted changes.
   - If the `superpowers:brainstorming` skill is available, use it for this idea. When its design is approved, come back here for steps 3–5 **before** any implementation plan.
   - Otherwise, a short brainstorm: questions **one at a time** (who it's for and why, what the first usable version does, constraints); then 2–3 approaches with what each trades off and your pick; then the design in a few lines. Wait for an explicit "yes" on the design.
3. **CLAUDE.md** (after the design is approved).
   - Sections: `## Pitch`, `## Stack`, `## Commands`, `## Conventions`, `## Working rules` (French: `## Pitch`, `## Stack`, `## Commandes`, `## Conventions`, `## Règles de travail`). If a heading already exists under a longer name (e.g. "Working rules (token economy)"), use it as is — never add a second one. Keep the title line.
   - **Already filled → complete, never overwrite.** Keep every existing line, fill only empty sections, append what's missing. A section that already has content (like the prefilled working rules) stays untouched. If the new idea contradicts something written, ask which one wins.
   - **One exception:** the marker line under the title — "Started on <date> — to be completed by /…" (French: « Projet démarré le <date> — à compléter par /… ») — becomes "Started on <date>." (« Projet démarré le <date>. »), so this skill doesn't fire again on a finished project.
   - Language: the existing file's language; no file → the chat language.
   - Show what you will write (the new or changed sections), get a "yes", then write with Edit (or Write for a new file).
4. **GitHub proposal.**
   - `gh auth status`. Not found → "install GitHub CLI: https://cli.github.com"; not logged in → "run `gh auth login`"; network error → "GitHub is unreachable right now". Then skip GitHub and go to step 6.
   - No GitHub remote (`git remote -v` shows no `github.com`) → say so and skip GitHub; never create a repository unless the user asks.
   - Read: `gh label list --limit 1000 --json name`, `gh api --paginate "repos/{owner}/{repo}/milestones?state=all"`, `gh issue list --state all --limit 200 --json number,title`. Don't propose a duplicate of an existing milestone or issue.
   - **Label set:** French if the repo has `idée`, a `thème:*` or an `impact:fort|moyen|faible` label; else English (`idea`, `impact:high|medium|low`).
   - Propose in one message, then STOP:
     - one milestone: title + one-line goal (the first usable version);
     - 3–7 issues: title, one-line description, labels (the set's idea label + one impact label), and whether it goes in the milestone.

     Ask: "Create these? (you can drop or edit any)".
5. **Create what was approved** — only the approved items, as edited by the user:
   - missing labels only, with these colours and descriptions (the ones HoloHQ uses), never `--force`, never edit an existing label: `gh label create <name> --color <hex> --description "<text>"`

     | English | French | Colour | Description (en / fr) |
     |---|---|---|---|
     | `idea` | `idée` | `a78bfa` | Idea to triage / Idée à trier |
     | `impact:high` | `impact:fort` | `7c3aed` | High impact / Impact fort |
     | `impact:medium` | `impact:moyen` | `a855f7` | Medium impact / Impact moyen |
     | `impact:low` | `impact:faible` | `c4b5fd` | Low impact / Impact faible |
   - milestone: `gh api "repos/{owner}/{repo}/milestones" -f title="<title>" -f description="<goal>"`;
   - each issue: write its body to a temp file, then `gh issue create --title "<title>" --label "<labels>" [--milestone "<title>"] --body-file <file>`.
   - Run each create **once**. If the output looks wrong or a re-read doesn't show it yet, say so and let the user check — never retry, or GitHub ends up with duplicates.
   - Never create, edit or comment on the `journal` issue — that's `/holohq:wrap-up`'s job. Don't commit unless asked.
6. **End**, in the chat language, with what was created (links) and: "Run `/holohq:wrap-up` when you stop, to log this session." Only if the user writes French: « Lance `/holohq:wrap-up` quand tu t'arrêtes, pour noter la session. »

## Red flags

| Thought | Reality |
|---|---|
| "They said set it all up, so I create the milestone and issues" | Propose the list, wait for "yes". |
| "I'll draft CLAUDE.md now, they can fix it later" | Design approved first, then show the sections, then write. |
| "The CLAUDE.md is outdated, I'll rewrite it" | Complete it. Existing lines stay. |
| "I'll ask several questions at once to save time" | One question at a time. |
| "The repo has no `idea` label, I'll use French because the user writes French" | The label set comes from the repo's labels; none → English. |
| "The repo's labels are French, so I'll answer in French" | Labels decide the label names only. Chat follows the user. |
| "I'll log the session in the journal while I'm at it" | Not this skill: suggest `/holohq:wrap-up`. |
