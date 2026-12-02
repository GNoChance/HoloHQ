# {{name}}

Started on {{date}} — to be completed by /{{kickoff}}

## Pitch

## Stack

## Commands

## Conventions

## Working rules (token economy)
- Ask a short question rather than exploring the repo blindly. Read targeted excerpts, do not rewrite a whole file.
- Never read generated or huge files (`package-lock.json`, `dist/`, generated files). Do not re-read a file you just edited. Parallelize independent calls. Filter command output (`| tail`, `--oneline`). After 2 failures, stop and ask.
- Agent briefs: short and precise (files and lines already known), so they have nothing to rediscover.
- Pick the model to fit the task: small and fast for mechanical work, more capable for architecture or complex bugs. A task of 1-2 tool calls or a simple question: do it directly, without delegating.
- Short, direct answers.
