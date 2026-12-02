---
name: catch-up
description: Use when starting a work session on a project, or when the user asks "where were we", "catch me up", "what's next", "on en était où", "on reprend", or opens a session without saying what to do.
argument-hint: "[topic to focus on, optional]"
---

# Catch up — where the project stands, in 5 lines

Optional focus: `$ARGUMENTS`. If given, keep only what relates to it.

**Language:** answer in the language of the user's message (English if unclear), whatever the language of the repo's journal.

**Read-only:** never write to GitHub, never `git fetch`/`pull`/commit. This skill only reads.

## Steps

1. **Check gh first:** `gh auth status`.
   - Command not found → GitHub part unavailable; say "install GitHub CLI: https://cli.github.com", continue with step 3 only.
   - Exit ≠ 0 mentioning "not logged" / "auth login" → say "run `gh auth login`", continue with step 3 only.
   - Network error (e.g. "error connecting") → say GitHub is unreachable right now, continue with step 3 only.
   - Any other gh error (e.g. no GitHub remote) → name the error in one phrase, continue with step 3 only.
2. **Read GitHub** (in parallel where possible):
   - **Journal**: `gh issue list --label journal --state open --json number,title` → take the lowest number (journal title is `📓 Session log` or `📓 Journal des sessions`). Then its **last comment**: `gh issue view <n> --json comments -q '.comments[-1].body'`. Empty/null → "journal has no entry yet".
     Parse either format, by line labels:
     - English: `## Session YYYY-MM-DD`, `**Done:**`, `**Left:**`, `**Next:**`, `**Issues:**`
     - French: `## Session du AAAA-MM-JJ`, `**Fait :**`, `**Reste :**`, `**Prochaine étape :**`, `**Issues touchées :**`
     Anything else → treat the whole comment as "Done".
   - **No journal issue** (empty list) → put "no session journal yet" in the **Last work** line, and in **Blocked / for you** that `/holohq:wrap-up` at the end of this session will offer to create one. If the command **errors**, the journal is "unknown" (name the error), not missing.
   - **Current milestone**: `gh api "repos/{owner}/{repo}/milestones?state=open"` → among open milestones that have a `due_on`, the one with the **earliest** `due_on` (even if overdue); if none has a due date, the most recently created. Then its open issues: `gh issue list --milestone "<title>" --state open --json number,title,labels`.
   - **Open PRs**: `gh pr list --limit 5` (empty output = none; an error = write "PRs: unknown").
3. **Read git**: `git status --short | head -20` (if more than 20 lines, count: untracked = `git status --short | grep -c '^??'`, modified = `git status --short | grep -vc '^??'`), `git branch --show-current`, `git log --oneline -8`.
4. **Cross-check**: if the journal contradicts the code (e.g. "Next" already committed, unknown branch), note it inside the **Last work** line.

## Output — exactly this, nothing else

- **Project**: name — branch, clean / N modified, M untracked.
- **Last work**: the journal's "Done" (with its date) or, without a journal, what the last commits say — one sentence.
- **In progress**: current milestone (title, closed/total) and its open issues `#N title`; open PRs; the journal's "Left".
- **Blocked / for you**: things only the user can do — the gh remedy from step 1 (install / `gh auth login` / offline), a PR to review, uncommitted changes to decide on, and, when there is no journal, "run `/holohq:wrap-up` at the end of the session to start one". "Nothing" if nothing.
- **Suggested next step**: the journal's "Next" if there is one; otherwise one concrete step from the milestone or the code.

Then one last line: "Shall we go with that?" (French: « On part là-dessus ? »). Every message from the steps above goes inside one of these five lines — never as an extra paragraph.

Labels in French, one per line:
- Project → **Projet**
- Last work → **Dernier travail**
- In progress → **En cours**
- Blocked / for you → **Bloquant / à faire par toi**
- Suggested next step → **Prochaine étape proposée**

## Don't

- Don't guess state that no source shows: say "unknown" and name the missing source.
- Don't suggest other tracking tools; the only follow-up skill to mention is `/holohq:wrap-up`.
- Don't explore the codebase; only the sources above. Filter outputs (`head`, `--oneline`).
