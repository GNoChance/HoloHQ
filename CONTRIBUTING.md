# Contributing to HoloHQ

Thanks for helping. Small, focused pull requests are easiest to review.

## Setup

`npm install`, then start a separate dev instance (`HOLOHQ_PORT` and `HOLOHQ_CONFIG`, see the README).
macOS / Linux:

```
HOLOHQ_PORT=4300 HOLOHQ_CONFIG=./dev-config.json npm run dev
```

Windows (PowerShell):

```
$env:HOLOHQ_PORT=4300; $env:HOLOHQ_CONFIG='./dev-config.json'; npm run dev
```

## Checks

Run `npm test` and `npm run typecheck`. For the plugin, validate with `claude plugin validate .` and run the evals in `plugin/evals`.

## Conventions

- No hardcoded UI text: every visible string goes through `t()` (en and fr).
- No hardcoded colors: use the theme tokens.
- Run commands with `execFile` and an argument array, never a shell string.
