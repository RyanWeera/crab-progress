# Changelog

## 0.15.1

- Fixed: `/clear` turned the mascot back into the crab, and its banner did not show.
- Fixed: `/agents-info` closed a panel that was behind another tab. It now brings it to the front.
- Fixed: `/filetree` with a path that is no folder said that it worked and showed an empty tree. It now says that there is no folder and keeps the tree.

## 0.15.0

- New: while agents run and no view shows the Agents panel, the bar in the desktop app and in VS Code has a line "2 agents running · Show" that opens it. This is also the way back on a second computer that follows the session over Remote Control, after the panel was closed on the first.
- A panel that got lost comes back when a second computer joins. One that you closed stays closed.
- Fixed: `/agents-info` closed a panel that was open but waited unseen (a narrow terminal, or no app with a place for it). It now shows it.

## 0.14.1

- Changed: the cost header of the Agents panel shows the **Runtime** where **Other** was. What other companies' models cost is still in the total, and the small line under the amounts names it.

## 0.14.0

- New: the top of the Agents panel shows the cost of Anthropic, Google and OpenAI models and the total, also when collapsed, in the terminal and in the text for screen readers. A cost counts for the maker of the model, not for the service that ran it; other makers appear as **Other** when they cost anything.
- New: runs of other companies' models are priced from their tokens at the maker's official API price (cached input at its own price). A charge the service reports wins, and a model on this PC costs nothing. Runs without a known price are counted beside the total: "+ 2 without a price".
- Fixed: prices of Claude Fable 5.2, Opus 5.6, Opus 4.1 and 4, and cached input of Sonnet 5.6. A Claude model that is not in the price list has no price instead of a guessed one.
- `ai-workers image` and `video` runs also go under the agent that started them.

## 0.13.0

- New: the used part of the 5-hour limit is written to `%LOCALAPPDATA%/ai-workers/claude-usage.json` when it changes, so that a hook outside the mod can move work to other models near the limit. The file holds the percentage, the reset time and the time of the reading, nothing else.

## 0.12.0

- New: models of other companies, and local ones, that the `ai-workers` command runs are rows in the Agents panel, under the agent that started them. Each vendor has its own pixel creature (Codex a robot, DeepSeek a whale, Antigravity an astronaut, local a llama, any other an alien), colour, dashed border and name badge, whatever the mascot; in the terminal a `◆` and the vendor's name. Their tokens, known costs and time count in the totals. A run with no known cost shows no price, and a running one with no heartbeat for 30 s shows as failed.

## 0.11.0

- New: the Agents panel is a tree. The main chat is the first card, and every subagent sits under the agent that started it, with connector lines, a role badge, a status pill and "x/y completed". A card with children shows its own cost and the total of its branch. Parents fold. Finished branches move under **Finished**.
- New character: `/mascot chibi` (or `/chibi`), a chibi cat in a black hoodie. In the Agents panel his pose follows the agent's role. The art is vector, traced by `_tools/trace-chibi.py`.
- A resumed agent keeps its parent, tokens, cost and start time.
- Fix: the settings cog (⚙) brings the **Settings** panel to the front when it is open behind another tab.

## 0.10.0

- New: a settings cog (⚙) beside the band's arrow and size buttons opens a **Settings** panel over the window (Escape closes it). It holds the mascot picker and an **Autonomous** switch (off by default) that answers Claude's `AskUserQuestion` questions for you; permission prompts still come to you. Other mods can add rows with a `ui.render` hook on `{ component: 'Pane', plugin: '*', requestId: 'crab-settings' }`.

## 0.9.0

- The band reads Token Optimizer again, and token-lens is no longer used. The grade is Token Optimizer's own: its quality hook's `quality-cache-<session>.json` (resource health and its grade). Savings, checkpoint time, cache lifetime and compactions come from `measure.py status-bar --session <id> --json`. **Full dashboard** runs `measure.py dashboard --user`. A grade from a cache older than 6 hours is still hidden.
- measure.py runs only from the installed Token Optimizer plugin's own folder (its `installed_plugins.json` entry, under `~/.claude/plugins/`). A copy anywhere else, a registry entry pointing outside that folder, or a path with `..` is never run.
- **Start fresh** uses Token Optimizer's checkpoint and lean resume again (`compact-capture`, then `resume-lean`). When Token Optimizer is not installed or its capture fails, it builds the hand-off from the conversation itself; a missing Python 3 is reported.

## 0.8.0

- New: on `/compact` (typed, automatic or from a plugin) the crab drives a bulldozer that squeezes the fill, with a "compacting" banner (an SVG on remote views, text in the terminal) until 2 s after it ends, at most 120 s. `/clear` shows a "fresh start" banner for 2 s. A failed banner write never stops the compaction or the clear.
- The band title reads "token-lens", and a quality file with `top_drag: null` now shows no drag (it used to guess one from the breakdown). A quality file caught mid-write keeps the last known figures instead of blanking the band.
- Fix: **Start fresh** works without Token Optimizer. It used to stop with "Token Optimizer was not found" once that plugin was uninstalled. It now builds the hand-off from the conversation itself (last three prompts, files edited, lines that read like decisions, secrets redacted, the same rules as token-lens checkpoints) and runs no outside script. No checkpoint file is written any more.
- The band now reads the token-lens mod instead of Token Optimizer: the grade, savings and checkpoint time come from `~/.claude/token-lens/quality-<session>.json`, and **Full dashboard** runs `/tokens dashboard`. The band no longer looks for `measure.py` or starts Python.
- Remote Control: on a phone or web view (any surface but terminal, desktop and VS Code) the bar shows only his idle strolling, with no fill and no percent. Progress is not read there, and no model call is made.
- Mark cards open on a press, not on hover (a hover card could stay stuck open). A second press, or six seconds, closes it.
- More accurate bar: the desktop app's task list (`update_plan`: steps, `advance`, `done`, and `wrap_up`) now sets done/total like `TodoWrite` does, so a plan on step 1 of 6 shows about 17%, not 95%.
- Without a plan or `progress` call, the guessed percentage climbs about four times slower (tool calls count 0.03 each, time over ten minutes), so a long turn no longer sits at 95%.

## 0.7.1

- Fix: a running command no longer makes him ask. The question pose now comes from a real permission dialog (`classic.PermissionRequest`) instead of the permission check, which also fires for commands the rules or mode allow. It clears on a tool result, a denial, the next tool call or the end of the turn. Limit: after you allow a command that needed approval, he keeps asking until that command finishes (the engine gives no event when you answer).
- New poses: `shell` (a dark console, green prompt, output scrolling, blinking cursor) while a Bash command runs, and `pwsh` (the same console in PowerShell blue) while a PowerShell command runs.

## 0.7.0

- New `ask` pose: when Claude waits on you (a question, a plan to approve, a permission prompt) the crab stops, waves a claw, a gold question bubble bobs over his head and the bar turns gold, until you answer. A permission check that is answered in under a second does not flash it.
- README credits all three merged mods and the two used alongside it, with links and licenses; the plugin description names them too.

## 0.6.1

- Fixed a leak: every session start added another once-a-second redraw timer that was never cancelled, so a long-running app (or one that switched sessions often) redrew faster and faster. One timer now.
- A session nobody has touched for two minutes stops strolling and redraws every 15 s instead of every second.
- Session switches no longer wait on Token Optimizer's reads (git, quality files, the status command) or on registering each command in turn; both run off the start event.
- Token Optimizer's pose machinery (Clawd's 14 moods, two atom writes per tool call) is removed, along with the Clawd art. The git branch is read once per directory instead of every minute, and an idle session is read every 10 minutes instead of every minute. The theme file is polled every 10 s, not 2 s.

## 0.6.0

- Token Optimizer's desktop bar is merged in (its source is `hooks/to/`): the sentence, five marks with hover cards, details row, savings and the Clean up / Start fresh / Keep warm / Full dashboard buttons now sit under the progress row in one band. Clawd is gone; the crab is the mascot. Marks are drawn as crab-style rounded bars. The progress row has more room (padding, thicker bar, wider percent gap).
- Switch the Token Optimizer rows off with `CRAB_OPTIMIZER_BAR=0` in settings `env`; `CRAB_OPTIMIZER_BAR_SIZE=slim` starts them slim. The original plugin's own bar must stay off (`TOKEN_OPTIMIZER_STATUS_BAR=0`) or two bands draw.

## 0.5.0
n## 0.5.1

- A 1.4 s beat now sits between the run and the victory: the car brakes with smoke and brake lights (`park`), the sprinter catches his breath (`pant`), every other win crouches while sparks gather (`brace`). The done window is 9 s so the victory still gets its time.

- Ice cube no longer depends on seeing cache-tax's band: with the band out of sight, an hour since the last turn counts as cold.

- No more panting after the car: he parks and climbs out. Panting stays for the sprint.
- Reaching 100% in steps (or while the turn still runs) now plays the win at once instead of a pant,
  and a small jump right behind a big one no longer cuts the car short.
- Victory poses at 100%: out of the car after a drive, a medal after a sprint, and a pose for the
  task itself (terminal with a check after coding, a firework after fixing, a shut book after reading,
  a ticked page after writing). Each character celebrates in its own way (frog hops, creeper swells,
  slime squishes, robot shakes, cat sways).
- When keepwarm's cache-tax line says the prompt cache is cold, he is frozen in a cube of ice, shivering,
  until the next turn.

## 0.4.0

- Bigger leaps in the bar (30%+) put the crab in a little red convertible instead of sprinting.
  12-30% still sprints; both end with heavy breathing.

## 0.3.0

- File tree merged in from filetree; restyled, two-line rows on desktop.
- The crab works inside the real tree rows while files are touched: dives, throws, finds a gem,
  jumps between files and peeks out of another.
- Costume changes: he pulls the next costume out of a pocket and puts it on where it belongs, then
  lands with a squash-and-stretch.
- Sprint when the bar jumps, heavy breathing when it stops.
- Subagent rows dress for the task and idle when finished.

## 0.2.0

- Subagents panel merged in from savvy-progress; rows wear the chosen character.
- `/mascot` and shortcut commands: claude, frog, creeper, slime, robot, cat.
- Idle roaming loop with walking variants, flying, sunbathing and more poses.

## 0.1.0

- Progress bar with a walking crab that moves by itself, plus task-driven costumes.
