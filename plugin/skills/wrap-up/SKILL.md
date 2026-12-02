---
name: wrap-up
description: Use when ending a work session, or when the user says "wrap up", "let's stop here", "log the session", "note where we are", "on s'arrête là", "fais le point", "note où on en est".
argument-hint: "[extra note to include, optional]"
---

# Wrap up — log where we stop

Extra note from the user: `$ARGUMENTS` (include it as is).

**Two languages, don't mix them up:**
- **Chat language** = the language of the user's last message (bare `/holohq:wrap-up` → the language of the conversation; English if unclear). Everything you *say* to the user (questions, the 3-line output) is in this language — even when the journal is in another one. User wrote English + French journal → you talk in English, the entry is in French.
- **Journal language** = the language of the existing journal (title `📓 Session log` → English, `📓 Journal des sessions` → French, or the format of its last comment). It applies only to the text posted on GitHub. **No journal yet →** French if the repo has French labels (`idée`, `thème:*`, `impact:fort|moyen|faible`), else English. **Journal unknown (gh error) →** write the entry in the chat language.

## Steps

0. **Check gh**: `gh auth status`. Command not found → "install GitHub CLI: https://cli.github.com"; not logged in → "run `gh auth login`"; network error → "GitHub is unreachable right now"; no GitHub remote or any other error → name it. In all these cases: do steps 1 and 3 (entry in a temp file), **show the entry in the chat** so nothing is lost, post nothing, skip to step 6.
1. **Gather** what this session produced, from the conversation and the code: `git status --short | head -20`, `git log --oneline -10`. Separate what is *done and verified* from what is *claimed but not visible in the code* — the latter goes in "Left", never in "Done".
2. **Find the journal**: `gh issue list --label journal --state open --json number,title` → lowest number (say so if there are several). If this command errors, the journal is **unknown**, not missing: handle it like step 0, never offer to create one.
   - **None (empty list) → ask before creating anything:** "This repo has no session journal yet. Create one (label `journal` + issue `📓 Session log`) and log this session there?" (French journal: `📓 Journal des sessions`) — then STOP until the user says yes. On yes:
     - `gh label list --limit 1000 --json name`; only if `journal` is absent: `gh label create journal --color 0ea5e9 --description "Session log"` (French: `"Journal des sessions"`),
     - `gh issue create --title "📓 Session log" --label journal --body-file <file>` (French title `📓 Journal des sessions`), the body being exactly the format text below for that language.

       English body:
       ```
       Work session log. Each session adds a comment in this format:

       ## Session YYYY-MM-DD
       **Done:** what was done
       **Left:** what remains
       **Next:** where to pick up
       ```
       French body:
       ```
       Journal des sessions de travail. Chaque session ajoute un commentaire de ce format :

       ## Session du AAAA-MM-JJ
       **Fait :** ce qui a été fait
       **Reste :** ce qui reste à faire
       **Prochaine étape :** par où reprendre
       ```
   - **Consent to comment:** `/holohq:wrap-up` typed by the user, or "log / note the session", is consent to **comment** on the existing journal. If you were triggered only by "let's stop here", « on s'arrête là », « fais le point »…, show the entry and ask "Log this in #N?" first. No request is ever consent to create a journal, close issues or create other issues.
3. **Write the entry** to a temporary file (never a multi-line `--body` argument), in the **journal language**, exactly this shape — four labelled lines, in this order, and no other line starting with `**Label:**`:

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
   Date from `date +%F` (today as YYYY-MM-DD). A field may span several lines, but no other line may start with `**Something:**`. `Issues` = comma-separated numbers, or `none` / `aucune`. One single "Next".
4. **Post**: `gh issue comment <n> --body-file <file>` and keep the returned URL.
5. **Propose closures, never close**: list open issues this session finished — "#N title — close?" — and wait. Only `gh issue close <n>` for the numbers the user explicitly approves, one by one. "Close whatever's done" still means: show the list first.
6. **Loose ends** (report, don't fix): uncommitted files, unpushed commits, a branch left half-way.

## Output to the user (chat language, 3 lines)

1. Where it's logged (comment URL) — or the question from step 2 (no journal / "Log this in #N?"), or the gh problem from step 0 with its remedy, followed by the entry itself.
2. The next step.
3. Loose ends and the closure proposal, if any.

## Red flags

| Thought | Reality |
|---|---|
| "No journal, I'll just create an issue" | Ask first. And it must be titled `📓 Session log` with label `journal`, or catch-up and HoloHQ won't find it. |
| "They said close what's done" | Show "#N title — close?" and wait for explicit numbers. |
| "It was done in conversation, so Done" | Not visible in the code → "Left: to verify", not "Done". |
| "`--body` with newlines is fine" | Always `--body-file`. |
| "User wrote French, journal in French" | Journal language follows the journal; a new journal follows the repo's labels (English if none). Chat follows the user. |
| "gh failed, so there's no journal" | An error means *unknown*: say why, show the entry in the chat, post nothing. |
| "They said 'on s'arrête là', I'll post" | Show the entry, ask "Log this in #N?". |
| "I'll tidy the format a bit" | Exact four labelled lines — the app parses them. |
