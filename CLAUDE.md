# crab-progress

A Claude Code mod: progress bar with a pixel mascot, subagents panel, file tree, `/mascot` characters.
Plugin name is `crab-progress` because `claude-*` names are reserved.

@DIRECTORY_MAP.md

## Commands
- Validate: `claude plugin validate .`
- Test: `claude plugin test .` (files: `hooks/progress.test.tsx`, `hooks/chibi.test.ts`)

## How it works
- The bar moves by itself: toward 95% with tool calls and time, 100% on turn end. The `progress` tool
  or main-session `TodoWrite` set exact done/total. A rise of 12%+ plays `run`, 30%+ plays `drive` (car; he then climbs out, no pant), else `pant`. At 100% a `TRANS_MS` beat plays first (`park` after the car, `pant` after the sprint, `brace` otherwise), then `winPose` picks the victory (`WIN` set in `crab.ts`, per-character CSS `vc-<name>`). A cold cache-tax line (read from the element below ours, `isCacheCold`) draws `frozen`.
- Outfit comes from `classify.ts` (keyword scores over prompt and tools, no model call). Idle roams a
  looping script (`IDLE_SCRIPT`). Outfit changes play a 1.4 s pocket routine (`ITEM_COLOR`, `ITEM_DEST`).
- Art is rects in `crab.ts` on a 30-wide grid; CSS lives in `crabCss(at)` and starts mid-cycle so the
  once-a-second redraw does not restart animations. `CHARS` swaps body/eyes/legs/arms per character.
- `chibi.ts` is the chibi cat: vector poses traced by `_tools/trace-chibi.py` (rewrites the block between its two markers). `crab.ts` draws him through `chibiCrab`. The desktop app strips `<image>` from an `Svg`, so art must stay vector.
- `agents.ts` draws the subagents panel as a tree (`treeRows`, from `AgentRun.parentId`); the hooks that feed it are in `register.tsx`.
- Open panes belong to the session, not to a client: a desktop app that joins over Remote Control asks for the list and seats what is `isPlaced`. `openPane`, `isPaneUp` and `Panel.isClosed` (set by `ui.close`) decide the "Show" line in the band and the reopening on `session.attach`. A pane can be placed for one client and not fit another; no field tells the mod.
- `vendors.ts` holds other companies' models as rows (`AgentRun.vendor`, id `ext:<run>`): parsing and look. `readRuns` in `register.tsx` reads `%LOCALAPPDATA%/ai-workers/runs/<session id>/*.json` in the world tick (untrusted content; `runCost` prices it); a run goes under the agent whose Bash or PowerShell call (`startsRun`) started it (`claimCall`).
- `prices.ts` has the official API prices (`PRICES`, with source and date) and `makerOf`, the company a cost counts for. Patterns match whole names: a new model shows "without a price" until it gets a row. `totals` adds up per company, `headerSvg` and `compactSvg` draw it; their heights depend on width and rows (`headerHeight`, `compactHeight`).
- `usage-file.ts` decides what `shareUsage` (hook `session.measure`) writes to `%LOCALAPPDATA%/ai-workers/claude-usage.json`: the account's 5-hour limit, read by `~/.claude/hooks/claude-saver.js`.
- `hooks/to/` is token-optimizer's desktop bar (v5.13.73, PolyForm-Noncommercial, the fork in `../token-optimizer/`): `registerOptimizer` is called last from `register.tsx` and adds its own AbovePrompt band, which the crab row draws beneath itself (`below`). Marks are crab-style bars (`markSvg`). Atoms are `to-*` keys. Its env switches are `CRAB_OPTIMIZER_BAR[_SIZE]`. The grade comes from Token Optimizer's own `quality-cache-<sid>.json` (hidden after 6 h); savings and checkpoint from `measure.py status-bar --json`; **Full dashboard** runs `measure.py dashboard --user`. measure.py is run only from the `installed_plugins.json` install under `~/.claude/plugins/`. Without it, or when its capture fails, Start fresh falls back to a hand-off built from `$.session.messages()`.
- The ⚙ button in `hooks/to/` opens the `crab-settings` pane, drawn in `register.tsx`: the mascot picker, the Autonomous switch (`$.store` key `isAutonomous`; a `tool.call` hook answers `AskUserQuestion` from the engine only, never permission prompts or another mod's `$.ui.ask`), then rows other mods add through `next(e)`.
- `dig.ts` is the SVG digging scene, used in the Agents panel. In the file tree (`ft-*.ts*`, upstream filetree) the crab is part of the rows: `ft-rows.tsx` draws rows two cells high on desktop (`tall`) and, when `dig` is set, a 4-line burrow strip under three real rows, with the crab as half-block pixels on a 112-tick loop (`script`). A client module only gets the terminal element table (no Svg), so everything there is text cells.

## Gotchas
- `$` cannot be passed into a function imported from another file, so cross-file pieces register their own hooks. Two matcherless hooks on one event are refused: `to/` hooks carry match-all matchers (`ANY`).
- One hooks module per plugin. `register.tsx` calls the tree's `register`; the tree's hooks carry
  matchers (`isInteractive`, `wait`, `tool`) so they do not duplicate ours.
- `atom({ plugin: '...' })` needs string literals. A function that takes `$` must be a top-level
  function declaration in the module.
- Do not add a `prefers-reduced-motion` rule: some systems report it and it disables every animation.
- Render with the real clock (`$.clock.now()`), not the `now` atom, or redraws between ticks jitter.
- Write files without a BOM.
