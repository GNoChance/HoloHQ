# HoloHQ

**A holographic cockpit for all your GitHub projects: see where each one stands at a glance, resume in one click.**

[English](README.md) · [Français](README.fr.md)

[![CI](https://github.com/GNoChance/HoloHQ/actions/workflows/ci.yml/badge.svg)](https://github.com/GNoChance/HoloHQ/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/holohq)](https://www.npmjs.com/package/holohq)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![HoloHQ home: a 3D globe of your projects](docs/assets/globe.gif)

## Why

You work on many repos with Claude Code. Some are active, some went quiet, and you forget where each one stopped.

HoloHQ shows every project on one screen, ordered by how recently you touched it. Each one shows its next deadline, what needs attention and where the last session ended. One click reopens it.

It runs on your machine and reads through `git` and `gh`. It talks only to GitHub, through your own `gh` login, and has no telemetry.

## Features

- **Project globe.** Your projects orbit by activity: active (7 days or less), recent (7 to 30 days), dormant (over 30 days). The most recent ones pulse. Falls back to SVG orbits without WebGL.
- **Resume, Deadlines, To do.** The last project you worked on, open milestones, and what needs you: PRs to review, uncommitted files, missing journal.
- **Project page.** A "Where I am" thread mixing your latest Claude Code conversations, the last journal sessions and recent commits (with "unpushed" badges), a "To handle" card (open PRs with titles, unpushed commits, modified files, open bugs) and a compact sprint card.
- **Ideas map.** An impact/effort matrix of your ideas.
- **One click to resume.** "Continue" reopens the exact last conversation with `claude --resume`, and skips one that looks open in another terminal (written in the last 2 minutes, shown as "in progress", with a confirmation). A "New session" menu offers the last conversation, a new one with the resume skill, or any skill. "+ New skill" opens Claude with a built-in prompt to suggest and create skills for the project.
- **Plugin skills.** `/holohq:catch-up`, `/holohq:wrap-up` and `/holohq:kickoff` keep the journal and plan in GitHub.
- **Themes.** Holo, Mars, Terminal, Nebula, Day, or your own, with a full/subtle effects switch.
- **English and French.**

![Home: globe and panels](docs/assets/home.png)
![A project page](docs/assets/project.png)
![The ideas map](docs/assets/ideas.png)

## The floor: your agents at work

![The floor: Claude Code sessions and subagents by project](docs/assets/floor.gif)

Click **Floor** in the sidebar (or add `?view=floor` to the URL) to see every Claude Code session and subagent, grouped by project, live. Pick the rendering in Settings → "Floor view": **Planets** (default), **Tower** or **Open space**. Agents are working (animated, with a bubble of their last action), waiting for you (a pulsing "!") or resting ("z"), and subagents sit next to their session with a short "role · model" tag.
It only reads Claude Code's local transcript files: nothing to install, nothing leaves your machine. Known limitations: a pending permission prompt looks like "working", and a closed terminal can still show "waiting for you" for a while.

## Install

Requirements: Node 22 or later, `git`, and the [GitHub CLI](https://cli.github.com) logged in. [Claude Code](https://claude.com/claude-code) (`claude`) is optional: only the "Open in Claude" buttons need it.

```
gh auth login
npx holohq
```

For daily use and autostart: `npm i -g holohq`, then `holohq autostart on`.

HoloHQ opens in your browser at `http://localhost:4242` (`127.0.0.1` works too). A Welcome screen checks `git`, `gh` and `claude`, detects your GitHub account, and proposes your project folders and language. It is read-only on GitHub: labels, journal and milestones are only created when you ask.

To add the session skills, in Claude Code:

```
/plugin marketplace add GNoChance/HoloHQ
/plugin install holohq@holohq
```

See [plugin/README.md](plugin/README.md) for what each skill does.

## Demo

No projects yet, or just curious?

```
npx holohq --demo
```

Demo mode runs on port 4243 with fictional projects. It never calls `git` or `gh`, and writes nothing. The demo data follows your system language; `--lang en|fr` forces one.

## Configuration

CLI:

| Command | What it does |
| --- | --- |
| `holohq` or `holohq start` | start the server and open the browser |
| `--no-open` | do not open the browser |
| `--port <n>` | use another port (default 4242) |
| `holohq autostart on\|off` | start HoloHQ now and at every login (or stop doing so) |
| `holohq convention <owner/repo> [--lang en\|fr]` | set up the journal convention on a repo |
| `holohq config path` | print the config file path |
| `holohq config import <file>` | import a config (validated, merged with defaults, old file kept as `.bak`) |
| `--version`, `--help` | the usual |

The config file is created when you save the Welcome screen:

- Windows: `%APPDATA%\holohq\config.json`
- macOS: `~/Library/Application Support/holohq/config.json`
- Linux: `$XDG_CONFIG_HOME/holohq/config.json` (else `~/.config/holohq/config.json`)

Main fields:

| Field | Purpose |
| --- | --- |
| `owner` | GitHub login (detected with `gh api user`) |
| `projectsRoot` | folder for new projects (absolute path, one of `roots`) |
| `roots` | scanned folders (absolute paths) |
| `exclude` | folder names or absolute paths to ignore |
| `language` | `en` or `fr` |
| `labelSet` | GitHub label set to create: `en` or `fr` |
| `editorCommand` | editor executable (`code` by default) |
| `terminal` | terminal executable, or `null` for automatic |
| `skills` | `resume`, `wrapUp`, `kickoff`: names of the skills launched |
| `globalSkillsDir` | folder of your global Claude Code skills (`~/.claude/skills` by default) |
| `port` | local port (4242 by default) |
| `appearance` | theme and effects level; a custom theme is stored here |

Environment variables:

- `HOLOHQ_CONFIG`: path to another config file.
- `HOLOHQ_PORT`: force the port for one run (dev, tests, a second instance). Never saved to the file.

Autostart (`holohq autostart on`) uses a scheduled task on Windows, a LaunchAgent on macOS, and a systemd user service on Linux (XDG autostart without `systemctl`, which only starts HoloHQ at your next login). Run `on` again if Node or your `PATH` changes.

## How it works

- A local server bound to `127.0.0.1` only, with Host and Origin checks.
- It reads through `git` and `gh`. It talks only to GitHub, through your own `gh` login, and has no telemetry.
- Conversation history is read locally from Claude Code's own files (`~/.claude/projects`, or `$CLAUDE_CONFIG_DIR/projects`) and never sent anywhere.
- It writes to GitHub only on an explicit action.
- The plugin skills need only `git` and `gh`; they ask before creating anything.

## Development

```
npm install
npm run dev
npm test
npm run typecheck
```

Run the dev instance with its own `HOLOHQ_PORT` and `HOLOHQ_CONFIG` so it does not clash with your daily one. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

Not affiliated with Anthropic. Claude Code is a product of Anthropic.

## License

[MIT](LICENSE)
