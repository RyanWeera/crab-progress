import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionRateLimit } from 'claude-code'

import type { AgentRun, Bar, Character, Fx, Outfit, Panel, Run, Sess } from '../types'
import { DIG_H, DIG_W, digSvg } from './dig'
import { register as registerTree } from './ft-register'
import { registerOptimizer } from './to/hooks/register'
import type { Dest } from './crab'
import { BAR_H, BAR_Y, CHARACTERS, CRAB_H, CRAB_W, ITEM_COLOR, ITEM_DEST, PX, ROW_H, WIN, codeWindow, crabCss, crabSvg } from './crab'
import { CHANGE_MS, MOVING, autoRatio, isIcedNow, isLong, pickOutfit, roamAt, winPose } from './classify'
import {
  LINE_H,
  agentLine,
  agentSvg,
  companyCosts,
  compactHeight,
  compactSvg,
  taskOutfit,
  ctxBar,
  fmtTime,
  gridSvg,
  gridTiles,
  headerHeight,
  headerSvg,
  indentOf,
  mainHeight,
  mainLine,
  mainOf,
  mainSvg,
  modelOf,
  roleName,
  rowHeight,
  sameTask,
  summaryOf,
  totalCost,
  totals,
  treeRows,
  unpricedNote,
  usageText,
  windowOf,
} from './agents'
import type { Line, TreeRow } from './agents'
import { type ExternalRun, RUN_FILE_MAX, type WorkerCall, claimCall, mergeRuns, parseRun, startsRun } from './vendors'
import { type Usage, costOf } from './prices'
import { cleanId } from './to/hooks/data'
import { USAGE_FILE, nextUsage } from './usage-file'

const BLANK: Sess = { busy: false, startedAt: 0, lastActive: 0, doneAt: 0, tools: 0, edits: 0, prompt: '', lastTool: '', end: '' }
const FLAT: Bar = { from: 0, to: 0, at: 0, ref: 0, movedAt: 0, bigAt: 0 }

const run = atom({ plugin: 'crab-progress', key: 'run' } as const, null)
const sess = atom({ plugin: 'crab-progress', key: 'sess' } as const, BLANK)
const look = atom({ plugin: 'crab-progress', key: 'look' } as const, { outfit: 'idle', since: 0 })
const now = atom({ plugin: 'crab-progress', key: 'now' } as const, 0)
const bar = atom({ plugin: 'crab-progress', key: 'bar' } as const, FLAT)
const char = atom({ plugin: 'crab-progress', key: 'char' } as const, 'claude')
// Counts clicks on a settings switch, only to redraw the panel; the switches are in $.store, shared by all sessions.
const flips = atom({ plugin: 'crab-progress', key: 'flips' } as const, 0)
const agents = atom({ plugin: 'crab-progress', key: 'agents' } as const, [])
const panel = atom({ plugin: 'crab-progress', key: 'panel' } as const, { isCompact: false, isDoneCollapsed: false })
const files = atom({ plugin: 'crab-progress', key: 'files' } as const, { at: 0, names: [], paths: [] })
const fx = atom({ plugin: 'crab-progress', key: 'fx' } as const, { kind: '', at: 0, until: 0 })

const TOOL = 'mcp__crab-progress__progress'
const STEP_TOOL = 'mcp__crab-progress__step'
const PANE = 'crab-agents'
const SETTINGS = 'crab-settings' // opened by the cog in to/hooks/register.tsx
const AUTO_REPLY = 'You are an autonomous system. Make the best decision based on previous history with the user.'
const AUTO_NOTE =
  "This reply was sent automatically by the user's Autonomous setting; the user did not see the question. It is not approval for an action that needs the user's permission: leave that action undone and report it."
const MAX_AGENTS = 200
const FILE_TOOLS = new Set(['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep'])
const DIG_ACTIVE_MS = 8_000
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const TASK_OUTFITS = new Set<Outfit>(['coding', 'fixing', 'chef', 'working', 'reading', 'writing'])
// Tools that stop and wait for the person, and how long a pending request waits before he reacts
// (an auto-approved permission check is over in a blink and should not flash a question).
const AWAIT_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode'])
const ASK_MS = 800
// Shell tools: while one is in flight the crab sits at a console of its own.
const CMD_TOOLS: Record<string, 'shell' | 'pwsh'> = { Bash: 'shell', PowerShell: 'pwsh' }
const HOLD_MS = 15_000
const EASE_MS = 1_200
// A rise of this much at once sends him sprinting; when it stops he pants.
const BIG_JUMP = 0.12
// An even bigger rise and he takes a car instead.
const CAR_JUMP = 0.3
const DRIVE_MS = 3_000
const EXIT_MS = 1_500
const RUN_MS = 1_800
const PANT_MS = 3_500
// The beat between the run (or the bar reaching its end) and the victory pose.
const TRANS_MS = 1_400
const SETTLE_MS = 400
const STALL_MS = 5_000
const MAX = 200
const CLAY = '#D97757'
const DONE = '#5fbf8f'
const GOLD_BAR = '#D9A23A'
const FONT = "-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif"
// Room around the bar: padding above the crab, a thicker bar, space below, and a wider gap before the percent.
const PAD = 10
const THICK = 14
const H = ROW_H + 19

const WORD: Record<Outfit, string> = {
  idle: 'idle',
  changing: 'changing',
  run: 'running',
  drive: 'driving',
  exitCar: 'done',
  medal: 'done',
  winCode: 'done',
  winFix: 'done',
  winRead: 'done',
  winWrite: 'done',
  frozen: 'frozen',
  pant: 'panting',
  park: 'parking',
  dozer: 'compacting',
  brace: 'finishing',
  stroll: 'idle',
  coding: 'coding',
  fixing: 'fixing',
  chef: 'cooking',
  reading: 'reading',
  writing: 'writing',
  sleeping: 'zzz',
  working: 'working',
  done: 'done',
  crown: 'done',
  error: 'error',
  greeting: 'hi',
  walkCool: 'idle',
  walkWizard: 'idle',
  walkChef: 'idle',
  walkCode: 'idle',
  walkCmd: 'idle',
  fly: 'idle',
  sunbathe: 'chilling',
  propeller: 'idle',
  cool: 'idle',
  dance: 'idle',
  ask: 'waiting for you',
  shell: 'running a command',
  pwsh: 'running PowerShell',
}

const FX_MS = 2_000
const FX_LABEL = { compact: 'compacting the conversation', clear: 'conversation cleared: fresh start' } as const

// The banner shown for /compact (a bar squeezed to a fifth) and /clear (a bar swept away).
const fxOn = (f: Fx, at: number): f is Fx & { kind: 'compact' | 'clear' } => f.kind !== '' && (f.until === 0 ? at - f.at < 120_000 : at < f.until)

const fxSvg = (kind: 'compact' | 'clear', width: number): string => {
  const w = Math.max(120, width)
  const body =
    kind === 'compact'
      ? `@keyframes a{0%{transform:scaleX(1)}60%,100%{transform:scaleX(.2)}}.b{transform-box:fill-box;transform-origin:center;animation:a 1.2s ease-in-out infinite alternate}`
      : `@keyframes a{0%{transform:scaleX(1);opacity:1}70%,100%{transform:scaleX(0);opacity:0}}.b{transform-box:fill-box;transform-origin:right;animation:a 1.4s ease-in forwards}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="26" viewBox="0 0 ${w} 26"><style>${body}</style><rect x="0" y="4" width="${w - 8}" height="6" rx="3" fill="${CLAY}" opacity=".25"/><rect class="b" x="0" y="4" width="${w - 8}" height="6" rx="3" fill="${CLAY}"/><text x="0" y="24" font-family="${FONT}" font-size="12" fill="${CLAY}">${FX_LABEL[kind]}</text></svg>`
}

const fxText = (kind: 'compact' | 'clear', age: number, width: number): string => {
  const step = Math.floor(age / 500) % 4
  const fill = kind === 'compact' ? Math.round(width * [1, 0.6, 0.3, 0.6][step]) : Math.round(width * [1, 0.6, 0.2, 0][step])
  return '█'.repeat(fill) + '░'.repeat(width - fill) + ' ' + FX_LABEL[kind]
}

const clean = (n: unknown): number => (Number.isFinite(n) ? Math.min(MAX, Math.max(0, Math.round(n as number))) : 0)

const targetOf = (r: Run | null, s: Sess, at: number): number =>
  r && r.total > 0 ? Math.min(1, r.done / r.total) : autoRatio(s, at)

// Where the eased bar is at time `at`.
const shownAt = (b: Bar, at: number): number => b.from + (b.to - b.from) * Math.min(1, Math.max(0, (at - b.at) / EASE_MS))

const isStalled = (s: Sess, b: Bar, at: number): boolean => s.busy && at - b.movedAt > STALL_MS

// One step of the world: new clock, outfit, and the bar's next ease segment.
async function refresh($: EngineInterface): Promise<void> {
  const at = await $.clock.now()
  const s = await read($, sess)
  const target = targetOf(await read($, run), s, at)
  await update($, now, () => at)
  const b = await update($, bar, prev => {
    // A drop (new prompt, done window over) snaps; a rise eases.
    if (target < prev.to - 0.05) return { from: target, to: target, at, ref: target, movedAt: at, bigAt: 0 }
    const isMoved = Math.abs(target - prev.ref) >= 0.02
    const isChanged = Math.abs(target - prev.to) > 0.0005
    return {
      from: isChanged ? shownAt(prev, at) : prev.from,
      to: isChanged ? target : prev.to,
      at: isChanged ? at : prev.at,
      ref: isMoved ? target : prev.ref,
      movedAt: isMoved ? at : prev.movedAt,
      bigAt: isChanged && target - prev.to >= BIG_JUMP ? at : prev.bigAt,
      // A smaller jump right behind a big one keeps the big one's gear (no car cut short into a pant).
      bigBy: isChanged && target - prev.to >= BIG_JUMP ? Math.max(target - prev.to, at - prev.bigAt < DRIVE_MS + PANT_MS ? prev.bigBy ?? 0 : 0) : prev.bigBy,
    }
  })
  // A bar that has stopped moving falls back to the idle animations.
  const want: Outfit = isStalled(s, b ?? FLAT, at) ? 'idle' : pickOutfit(s, at)
  await update($, look, prev => {
    if (prev.outfit === want) return prev
    const isSticky = TASK_OUTFITS.has(prev.outfit) && TASK_OUTFITS.has(want) && at - prev.since < HOLD_MS
    return isSticky ? prev : { outfit: want, since: at }
  })
}

// The once-a-second world tick. A session nobody has touched for QUIET_MS stops strolling (the
// crab stands still) and is redrawn every SLOW_MS: a mod that redraws by the second all day
// slows the whole app.
// Surfaces that run on the host itself; any other (`mobile`, a web client) is a Remote Control view.
const LOCAL_SURFACES = new Set<string>(['terminal', 'desktop', 'vscode'])
const QUIET_MS = 120_000
const SLOW_MS = 15_000
let worldTimer: { cancel: () => void } | null = null
let worldAt = 0

const isQuiet = (s: Sess, at: number): boolean => !s.busy && at - Math.max(s.lastActive, s.doneAt) > QUIET_MS

async function worldTick($: EngineInterface): Promise<void> {
  const at = await $.clock.now()
  if (at - worldAt < SLOW_MS && isQuiet(await read($, sess), at)) return
  worldAt = at
  await readRuns($, at)
  await refresh($)
}

// Models of other companies (and local ones) that the `ai-workers` command runs. It keeps one file
// for each run; an unchanged file, or that of a finished run, is not read again.
type RunFile = { mtimeMs: number; size: number; run: ExternalRun | null; parentId?: string; isSettled: boolean }
const runFiles = new Map<string, RunFile>()
const workerCalls: WorkerCall[] = []
const MAX_CALLS = 50
let isReadingRuns = false

async function readRuns($: EngineInterface, at: number): Promise<void> {
  if (isReadingRuns) return
  isReadingRuns = true
  try {
    const base = await $.env.get('LOCALAPPDATA')
    if (!base) return
    const dir = `${base}/ai-workers/runs/${cleanId(await $.session.id())}`
    const entries = (await $.fs.list(dir)).filter(f => f.kind === 'file' && !f.isLink && f.name.endsWith('.json') && f.size <= RUN_FILE_MAX)
    const newest = [...entries].sort((x, y) => y.mtimeMs - x.mtimeMs).slice(0, MAX_AGENTS)
    const fresh: RunFile[] = []
    const open: RunFile[] = []
    for (const { name, mtimeMs, size } of newest) {
      const path = `${dir}/${name}`
      let file = runFiles.get(path)
      if (file?.isSettled) continue
      if (!file || file.mtimeMs !== mtimeMs || file.size !== size) {
        const json = await $.fs.read(path).catch(() => null)
        if (json === null) continue // tried again on the next tick
        const run = parseRun(name.slice(0, -5), json, at)
        if (run && !file?.run) fresh.push((file = { mtimeMs, size, run, isSettled: false }))
        else file = { mtimeMs, size, run: run ?? file?.run ?? null, parentId: file?.parentId, isSettled: false }
        runFiles.set(path, file)
      }
      if (file.run) open.push(file)
    }
    if (open.length === 0) return
    fresh.sort((x, y) => x.run!.startedAt - y.run!.startedAt)
    for (const file of fresh) file.parentId = claimCall(workerCalls, file.run!.startedAt)?.agentId
    open.sort((x, y) => x.run!.startedAt - y.run!.startedAt)
    await update($, agents, list => mergeRuns(list, open.map(f => ({ run: f.run!, parentId: f.parentId })), at, MAX_AGENTS))
    for (const file of open) file.isSettled = file.run!.status !== 'running'
  } catch {
    // no folder: no external run in this session
  } finally {
    isReadingRuns = false
  }
}

// A model without an official price adds nothing to the row's cost, and marks it.
const addCost = (a: AgentRun, model: string, usage: Usage, isRequest: boolean): Partial<AgentRun> => {
  const cost = costOf(model, usage, isRequest)
  return cost === null ? { isUnpriced: true } : { costUsd: a.costUsd + cost }
}

// Tells programs outside the mod how much of the 5-hour limit is used (see usage-file.ts).
async function shareUsage($: EngineInterface, limits: SessionRateLimit[]): Promise<void> {
  try {
    const base = await $.env.get('LOCALAPPDATA')
    if (!base) return
    const path = `${base}/${USAGE_FILE}`
    const text = nextUsage(await $.fs.read(path).catch(() => null), limits, await $.clock.now())
    if (text) await $.fs.write(path, text)
  } catch {
    // the next change of the limit writes it
  }
}

// A question or permission prompt is over (or at least something else happened): he is back at work.
async function clearAsk($: EngineInterface): Promise<void> {
  await update($, sess, s => (s.ask ? { ...s, ask: 0 } : s))
}

// Whether some view shows the agents panel. An open pane can also wait unseen: in a narrow terminal,
// or while no attached app has a place for panes.
async function isPaneUp($: EngineInterface): Promise<boolean> {
  return (await $.ui.panes()).some(p => p.id === PANE && p.isPlaced)
}

async function openPane($: EngineInterface): Promise<void> {
  await $.ui.open({ id: PANE, title: 'Agents' })
  await update($, panel, prev => ({ ...prev, isClosed: false }))
}

// Opens the agents panel, or closes it when it is up; true when it ends up open. A panel behind another
// tab is closed first and then opened: only a new pane comes to the front (see openSettings in to/).
async function togglePane($: EngineInterface): Promise<boolean> {
  const pane = (await $.ui.panes()).find(p => p.id === PANE && p.isPlaced)
  if (pane) await $.ui.close({ id: PANE })
  if (pane?.isShown) return false
  await openPane($)
  return true
}

async function isAutonomous($: EngineInterface): Promise<boolean> {
  return (await $.store.get('isAutonomous')) === true
}

async function flipAutonomous($: EngineInterface): Promise<void> {
  await $.store.set('isAutonomous', !(await isAutonomous($)))
  await update($, flips, n => n + 1)
}

// The saved mascot, if there is one.
async function loadMascot($: EngineInterface): Promise<void> {
  const saved = await $.store.get('mascot')
  if (typeof saved === 'string' && (CHARACTERS as string[]).includes(saved)) await update($, char, () => saved as Character)
}

async function switchTo($: EngineInterface, name: Character): Promise<{ text: string }> {
  await update($, char, () => name)
  await $.store.set('mascot', name)
  return { text: name === 'claude' ? 'Mascot is back to the crab.' : `Mascot is now the ${name}.` }
}

const foldMark = (isFolded: boolean): string => (isFolded ? '\u25b8' : '\u25be')

// Folds one agent's own subagents away, or shows them again; 'main' is the main chat.
async function toggleFold($: EngineInterface, id: string): Promise<void> {
  await update($, panel, prev => {
    const folded = prev.folded ?? []
    return { ...prev, folded: folded.includes(id) ? folded.filter(f => f !== id) : [...folded, id] }
  })
}

// `roam` is set while nothing is happening: he strolls about the empty bar on his own.
// `change` is set during a costume change: he digs the next one out of a pocket.
const rowSvg = (b: Bar, at: number, outfit: Outfit, W: number, isWalking: boolean, roam: { from: number; to: number } | null, character: Character, change?: { item: string; age: number; dest?: Dest }, settle?: number, idleOnly = false): string => {
  const barW = Math.max(60, W - 66)
  const px = (r: number): number => {
    const w = Math.round(barW * r)
    return w ? Math.max(w, THICK) : 0
  }
  const crabAt = (r: number): number => Math.max(0, Math.min(barW - CRAB_W, Math.round(barW * r) - CRAB_W / 2))
  const cur = shownAt(b, at)
  const rem = roam ? 1000 : Math.max(0, b.at + EASE_MS - at)
  const travel = (x: number): number => Math.round((barW - CRAB_W) * x)
  const fromW = px(cur)
  const toW = px(b.to)
  const crabX = roam ? travel(roam.to) : crabAt(b.to)
  const dx = (roam ? travel(roam.from) : crabAt(cur)) - crabX
  const color = outfit === 'ask' ? GOLD_BAR : WIN.has(outfit) && outfit !== 'crown' ? DONE : CLAY
  const winW = Math.round(40 * PX)
  const codeX = crabX + CRAB_W + winW + 10 > barW ? crabX - winW - 8 : crabX + CRAB_W + 8
  const slide = rem > 0 ? `@keyframes gw{from{width:${fromW}px}to{width:${toW}px}}@keyframes cm{from{transform:translateX(${dx}px)}to{transform:translateX(0)}}.fill{animation:gw ${rem}ms linear forwards}.cm{animation:cm ${rem}ms linear forwards}` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${crabCss(at)}<style>${slide}</style><g transform="translate(0 ${PAD})">
<rect class="k" x="0" y="${BAR_Y}" width="${barW}" height="${THICK}" rx="${THICK / 2}"/>
${idleOnly ? '' : `<rect class="fill" x="0" y="${BAR_Y}" width="${toW}" height="${THICK}" rx="${THICK / 2}" fill="${color}"/>`}
${outfit === 'idle' ? codeWindow(Math.round(codeX), BAR_Y - Math.round(19 * PX)) : ''}
<g class="cm">${crabSvg(outfit, crabX, BAR_Y - CRAB_H, isWalking, character, change, settle)}</g>
${idleOnly ? '' : `<text class="m" x="${W}" y="${BAR_Y + THICK}" text-anchor="end" font-family="${FONT}" font-size="16" font-variant-numeric="tabular-nums">${Math.round(cur * 100)}%</text>`}
</g>
</svg>`
}

// /compact on the desktop: he drives a bulldozer along the bar and squashes the fill to a quarter.
// Started `since` ms ago, so the once-a-second redraw carries on instead of restarting.
const DOZE_MS = 3_500
const dozerSvg = (b: Bar, at: number, W: number, character: Character, since: number): string => {
  const barW = Math.max(60, W - 66)
  const full = Math.max(THICK, Math.round(barW * Math.max(0.3, shownAt(b, at))))
  const small = Math.max(THICK, Math.round(full * 0.25))
  const maxX = barW - CRAB_W
  const x0 = Math.min(maxX, full)
  const dx = Math.min(maxX, small) - x0
  const delay = `-${Math.round(Math.min(DOZE_MS, Math.max(0, at - since)))}ms`
  const style = `@keyframes dw{from{width:${full}px}to{width:${small}px}}@keyframes dx{to{transform:translateX(${dx}px)}}.dwf{animation:dw ${DOZE_MS}ms ease-in-out ${delay} forwards}.dxg{animation:dx ${DOZE_MS}ms ease-in-out ${delay} forwards}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${crabCss(at)}<style>${style}</style><g transform="translate(0 ${PAD})">
<rect class="k" x="0" y="${BAR_Y}" width="${barW}" height="${THICK}" rx="${THICK / 2}"/>
<rect class="dwf" x="0" y="${BAR_Y}" width="${full}" height="${THICK}" rx="${THICK / 2}" fill="${CLAY}"/>
<g class="dxg">${crabSvg('dozer', x0, BAR_Y - CRAB_H, false, character)}</g>
<text class="m" x="${W}" y="${BAR_Y + THICK}" text-anchor="end" font-family="${FONT}" font-size="16">compacting</text>
</g>
</svg>`
}

export const register: Register = (on, options) => {
  // The file tree (merged from the filetree mod) registers its own hooks beside ours.
  registerTree(on, options)

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    const at = await $.clock.now()
    await update($, sess, s => ({ ...s, lastActive: at }))
    await update($, now, () => at)
    // The registrations are independent: made together, they do not hold a session switch one by one.
    await Promise.all([
      loadMascot($),
      $.tool.register({
        name: 'progress',
        description:
          "Optional: report the main task's progress to the bar above the prompt. The bar already moves by itself; call with total (planned steps) and done (finished steps) only to show exact step progress.",
        inputSchema: {
          type: 'object',
          properties: {
            done: { type: 'integer', minimum: 0, description: 'Steps finished so far.' },
            total: { type: 'integer', minimum: 1, description: 'Steps planned.' },
            title: { type: 'string', description: 'Few-word name of the task.' },
          },
          required: ['done'],
        },
        isDeferred: false,
      }),
      $.tool.register({
        name: 'step',
        description:
          'For subagents: report progress on your own task to the agents panel. Right after reading the brief, call it with `total` (your plan in 3-8 steps) and `done: 0`; call it again as each step finishes. Cheap and silent: it only draws a bar.',
        inputSchema: {
          type: 'object',
          properties: {
            done: { type: 'integer', minimum: 0, description: 'Steps finished so far.' },
            total: { type: 'integer', minimum: 1, description: 'Steps planned; may change if the plan changes.' },
            note: { type: 'string', description: 'The step in progress, a few words.' },
          },
          required: ['done'],
        },
        isDeferred: false,
      }),
      $.command.register({
        name: 'mascot',
        description: `Change the mascot: /mascot ${CHARACTERS.join(' | ')}, or /mascot list`,
      }),
      $.command.register({
        name: 'agents-info',
        description: 'Show or hide the panel of subagents: running and finished, with model, context, cost and time',
      }),
      ...CHARACTERS.filter(name => name !== 'claude').map(name => $.command.register({ name, description: `Turn the mascot into the ${name}` })),
    ])
    void openPane($)
    // One timer however many sessions start: a second one would double every redraw for good.
    worldTimer?.cancel()
    worldTimer = $.clock.every(1000, () => void worldTick($))
    return started
  })

  // A second computer joins over Remote Control. The engine seats an open pane there by itself, also
  // one that waits; this brings back a lost one (the engine drops a pane whose drawing failed), and
  // never one that the person closed. Before `session.start` there is none to bring back.
  on('session.attach', { surface: /^(desktop|vscode)$/ }, async ($, e, next) => {
    const joined = await next(e)
    if (worldTimer && !(await read($, panel)).isClosed && !(await $.ui.panes()).some(p => p.id === PANE)) await openPane($)
    return joined
  })

  // The close mark, on any computer, or `/agents-info`. A pane that the engine drops does not come here.
  on('ui.close', { id: PANE }, async ($, e, next) => {
    const closed = await next(e)
    await update($, panel, prev => ({ ...prev, isClosed: true }))
    return closed
  })

  // Raised after a turn and when a limit moves a whole point, so an idle session never writes an old figure.
  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits')) await shareUsage($, e.rateLimits)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const at = await $.clock.now()
    const text = String((e as unknown as { text?: unknown }).text ?? '')
    await update($, sess, () => ({ busy: true, startedAt: at, lastActive: at, doneAt: 0, tools: 0, edits: 0, prompt: text.slice(0, 300), lastTool: '', end: '' }))
    await update($, run, () => null)
    await update($, bar, () => ({ from: 0, to: 0, at, ref: 0, movedAt: at, bigAt: 0 }))
    await refresh($)
    return next(e)
  })

  // The engine's own /compact (and the auto one): a banner while it runs, then for FX_MS.
  // A failed banner write never stops or changes the compaction.
  on('session.compact', { trigger: /^(manual|auto|plugin)$/ }, async ($, e, next) => {
    if (e.agentId) return next(e)
    try {
      const start = await $.clock.now()
      await update($, fx, () => ({ kind: 'compact', at: start, until: 0 }))
    } catch {
      // no banner
    }
    try {
      return await next(e)
    } finally {
      try {
        const end = await $.clock.now()
        await update($, fx, f => ({ ...f, until: end + FX_MS }))
      } catch {
        // the banner ends on its own after 120 s
      }
    }
  })

  // After a /clear, which drops every atom and is followed by no `session.start`: the mascot again, and a banner.
  on('classic.SessionStart', { source: 'clear' }, async ($, e, next) => {
    const cleared = await next(e)
    try {
      await loadMascot($)
      const at = await $.clock.now()
      await update($, fx, () => ({ kind: 'clear', at, until: at + FX_MS }))
    } catch {
      // no banner
    }
    return cleared
  })

  on('tool.call', { tool: TOOL }, async ($, e) => {
    if (e.agentId) return { result: 'ignored: only the main session reports' }
    const input = e as unknown as { done?: number; total?: number; title?: string }
    const next = await update($, run, prev => {
      const total = clean(input.total ?? prev?.total)
      return { title: input.title?.trim().slice(0, 120) || prev?.title || 'progress', total, done: Math.min(total || MAX, clean(input.done)) }
    })
    await refresh($)
    return { result: `ok: ${next && next.total ? Math.round((next.done / next.total) * 100) : 0}%` }
  })

  // Autonomous setting: answers Claude's own questions. Another mod's $.ui.ask is that mod's confirmation, left to the person.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    if (next.origin.plugin !== 'engine' || !(await isAutonomous($))) return next(e)
    return { result: { questions: e.questions, answers: Object.fromEntries(e.questions.map(q => [q.question, AUTO_REPLY])) }, context: [AUTO_NOTE] }
  })
  on('tool.call', async ($, e, next) => {
    const at = await $.clock.now()
    // Remembered so that the run it starts is drawn under the agent that started it.
    if (CMD_TOOLS[e.tool] && startsRun(String((e as unknown as { command?: unknown }).command ?? ''))) {
      workerCalls.push({ agentId: e.agentId, at })
      workerCalls.splice(0, workerCalls.length - MAX_CALLS)
    }
    if (FILE_TOOLS.has(e.tool)) {
      const input = e as unknown as { file_path?: string; notebook_path?: string; path?: string; pattern?: string }
      const target = input.file_path ?? input.notebook_path ?? input.path ?? input.pattern
      if (typeof target === 'string' && target) {
        const name = target.split(/[\\/]/).filter(Boolean).pop() ?? target
        await update($, files, f => ({ at, names: [name, ...f.names.filter(n => n !== name)].slice(0, 3), paths: [target, ...f.paths.filter(p => p !== target)].slice(0, 3) }))
      }
    }    // A subagent's tool call changes its own row (and costume), not the main session's state.
    if (e.agentId) {
      await update($, sess, s => (s.ask ? { ...s, ask: 0 } : s))
      const agentId = e.agentId
      await update($, agents, list =>
        list.map((a): AgentRun => {
          if (a.agentId !== agentId) return a
          const grown = { ...a, tools: (a.tools ?? 0) + 1, lastTool: e.tool, edits: (a.edits ?? 0) + (EDIT_TOOLS.has(e.tool) ? 1 : 0) }
          const want = taskOutfit(grown, at)
          const held = a.outfit && a.outfitAt !== undefined && at - a.outfitAt < HOLD_MS && TASK_OUTFITS.has(a.outfit) && TASK_OUTFITS.has(want)
          return held ? grown : { ...grown, outfit: want, outfitAt: at }
        }),
      )
      return next(e)
    }    if (e.tool === 'TodoWrite' && !e.agentId) {
      const todos = (e as unknown as { todos?: { status?: string }[] }).todos
      if (Array.isArray(todos) && todos.length > 0) {
        const list = todos.slice(0, MAX)
        await update($, run, () => ({ title: 'todo', total: list.length, done: list.filter(t => t.status === 'completed').length }))
      }
    }
    // The desktop app's own task list (update_plan) is a plan with steps, like TodoWrite.
    if (e.tool === 'mcp__ccd_turn__update_plan' || e.tool === 'mcp__ccd_turn__wrap_up') {
      const plan = e as unknown as { items?: { status?: string }[]; advance?: boolean; done?: unknown[] }
      await update($, run, prev => {
        if (e.tool === 'mcp__ccd_turn__wrap_up') return prev && prev.total > 0 ? { ...prev, done: prev.total } : prev
        if (Array.isArray(plan.items) && plan.items.length > 0) {
          const list = plan.items.slice(0, MAX)
          return { title: 'plan', total: list.length, done: list.filter(t => t.status === 'completed').length }
        }
        if (!prev || prev.total <= 0) return prev
        const more = (plan.advance ? 1 : 0) + (Array.isArray(plan.done) ? plan.done.length : 0)
        return more ? { ...prev, done: Math.min(prev.total, prev.done + more) } : prev
      })
    }
    await update($, sess, s => ({
      ...s,
      busy: true,
      startedAt: s.busy ? s.startedAt : at,
      lastActive: at,
      doneAt: 0,
      tools: s.tools + 1,
      lastTool: e.tool,
      edits: s.edits + (EDIT_TOOLS.has(e.tool) ? 1 : 0),
      ask: AWAIT_TOOLS.has(e.tool) ? at : 0,
      cmd: CMD_TOOLS[e.tool],
    }))
    await refresh($)
    if (!AWAIT_TOOLS.has(e.tool) && !CMD_TOOLS[e.tool]) return next(e)
    // The call returns when the person answers a question, or when the command finishes: the
    // bubble, or the console, lasts exactly that long.
    try {
      return await next(e)
    } finally {
      await update($, sess, s => (s.ask || s.cmd ? { ...s, ask: 0, cmd: undefined } : s))
      await refresh($)
    }
  })

  // A permission dialog the person has to answer. Only a real dialog fires this: a command that
  // the rules or the mode allow never does, so running commands do not make him ask. He reacts
  // once it has waited a moment; the next sign of life (a tool call or result, the end of the turn)
  // puts him back to work.
  on('classic.PermissionRequest', async ($, e, next) => {
    const at = await $.clock.now()
    await update($, sess, s => (s.busy ? { ...s, ask: at } : s))
    return next(e)
  })
  on('classic.PostToolUse', async ($, e, next) => {
    await clearAsk($)
    return next(e)
  })
  on('classic.PostToolUseFailure', async ($, e, next) => {
    await clearAsk($)
    return next(e)
  })
  on('classic.PermissionDenied', async ($, e, next) => {
    await clearAsk($)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (!e.agentId) {
      const at = await $.clock.now()
      const reason = (e as unknown as { reason?: string }).reason
      await update($, sess, s => ({ ...s, ask: 0, cmd: undefined, busy: false, lastActive: at, doneAt: at, end: reason !== 'answer' ? 'fail' : isLong(s, at) ? 'long' : 'ok' }))
      await update($, run, () => null)
      await refresh($)
    } else {
      const at = await $.clock.now()
      const agentId = e.agentId
      const reason = (e as unknown as { reason?: string }).reason
      const usage = (e as unknown as { usage?: { model?: string; input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number } }).usage
      await update($, agents, list =>
        list.map((a): AgentRun => {
          if (a.agentId !== agentId) return a
          // A run whose steps went unseen still gets the turn's own sum.
          const fallback = a.steps === 0 && usage
          return {
            ...a,
            status: reason === 'answer' ? 'done' : 'failed',
            endedAt: at,
            ...(fallback && usage
              ? {
                  model: usage.model || a.model,
                  tokens: a.tokens + usage.input_tokens + usage.output_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens,
                  ...addCost(a, usage.model || a.model, usage, false),
                }
              : {}),
          }
        }),
      )
    }
    return next(e)
  })

  // A worker's own progress: the call runs in the worker's loop, so agentId names it.
  on('tool.call', { tool: STEP_TOOL }, async ($, e) => {
    const input = e as unknown as { done?: number; total?: number; note?: string }
    const agentId = e.agentId
    if (!agentId) return { result: 'ignored: only subagents report steps' }
    let matched = false
    await update($, agents, list =>
      list.map(a => {
        if (a.agentId !== agentId) return a
        matched = true
        const total = Math.max(0, Math.round(input.total ?? a.stepTotal ?? 0))
        const done = Math.max(0, Math.round(input.done ?? a.stepDone ?? 0))
        return { ...a, stepTotal: total, stepDone: total ? Math.min(total, done) : done, stepNote: input.note?.trim() || undefined }
      }),
    )
    return { result: matched ? 'ok' : `ignored: no panel row for agent ${agentId}` }
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    if (started.deny !== undefined) return started
    const at = await $.clock.now()
    await update($, agents, list => {
      // A resumed run keeps its row: who started it, since when, and what it has cost so far.
      const resumed = e.resume && list.find(a => a.agentId !== undefined && a.agentId === started.agentId)
      if (resumed) {
        const run: AgentRun = { ...resumed, model: started.model, contextMax: windowOf(started.model), status: 'running', endedAt: undefined, round: resumed.round + 1 }
        // A finished plan is over; one that was cut short goes on.
        if ((run.stepDone ?? 0) >= (run.stepTotal ?? 0)) run.stepDone = run.stepTotal = run.stepNote = undefined
        return [...list.filter(a => a !== resumed), run]
      }
      const round = 1 + list.filter(a => !a.vendor && e.description && sameTask(a.description, e.description)).length
      const run: AgentRun = {
        id: started.agentId ?? e.tool_use_id,
        agentId: started.agentId,
        parentId: e.parentAgentId,
        type: e.subagentType,
        description: e.description,
        model: started.model,
        status: 'running',
        startedAt: at,
        contextTokens: 0,
        contextMax: windowOf(started.model),
        tokens: 0,
        costUsd: 0,
        steps: 0,
        round,
      }
      return [...list.filter(a => a.id !== run.id), run].slice(-MAX_AGENTS)
    })
    return started
  })

  // Each model request of a subagent: live context, tokens and cost.
  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    const agentId = e.agentId
    const usage = result.usage
    if (!agentId || !usage) return result
    const model = usage.model || e.model
    await update($, agents, list =>
      list.map((a): AgentRun => {
        if (a.agentId !== agentId) return a
        const prompt = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0)
        return {
          ...a,
          model,
          effort: typeof e.effort === 'string' ? e.effort : a.effort,
          status: 'running',
          endedAt: undefined,
          contextTokens: prompt + (usage.output_tokens || 0),
          contextMax: windowOf(model),
          tokens: a.tokens + prompt + (usage.output_tokens || 0),
          ...addCost(a, model, usage, true),
          steps: a.steps + 1,
        }
      }),
    )
    return result
  })

  on('command.run', { command: 'agents-info' }, async $ => {
    const isOpen = await togglePane($)
    return { text: isOpen ? 'Agents panel opened.' : 'Agents panel closed.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const list = await read($, agents)
    const p: Panel = await read($, panel)
    await read($, now) // redraw on every tick
    const at = await $.clock.now()
    const character = await read($, char)
    const touched = await read($, files)
    const isDigging = touched.at > 0 && at - touched.at <= DIG_ACTIVE_MS
    const folded = p.folded ?? []
    const isMainFolded = folded.includes('main')
    const rows = treeRows(list, folded)
    const main = mainOf(list, rows, await read($, sess), await read($, run), (await read($, look)).outfit, isMainFolded)
    const live = isMainFolded ? [] : rows.filter(r => r.isLive)
    const finished = isMainFolded ? [] : rows.filter(r => !r.isLive)
    const shownDone = p.isDoneCollapsed ? [] : finished
    const doneBranches = finished.filter(r => r.depth === 0).length
    const t = totals(list, at)

    const toggleCompact = (
      <Button key="compact" label={p.isCompact ? 'Expand' : 'Collapse'} plain onPress={() => update($, panel, prev => ({ ...prev, isCompact: !prev.isCompact }))} />
    )
    const toggleDone = (
      <Button
        key="done"
        label={`${foldMark(p.isDoneCollapsed)} Finished \u00b7 ${doneBranches}`}
        plain
        onPress={() => update($, panel, prev => ({ ...prev, isDoneCollapsed: !prev.isDoneCollapsed }))}
      />
    )

    if (e.surface !== 'terminal' && 'Svg' in ui) {
      const { Svg } = ui
      const W = Math.max(240, Math.min(900, (e.props.bodyColumns || 40) * 8 - 8))
      if (list.length > 0 && p.isCompact) {
        return (
          <Box flexDirection="column" gap={1}>
            {isDigging && <Svg source={digSvg(at, touched.names, character)} alt="Claude digging through files" width={DIG_W} height={DIG_H} />}
            <Svg source={compactSvg(W, list, at, t, character)} alt={`${list.length} agents, ${summaryOf(t)}`} width={W} height={compactHeight(W, t)} />
            {toggleCompact}
          </Box>
        )
      }
      const lines = 1 + (list.length === 0 ? 1 : 0) + (finished.length > 0 ? 1 : 0)
      const gridH = (isDigging ? DIG_H : 0) + headerHeight(W, t) + lines * LINE_H + mainHeight(W) + [...live, ...shownDone].reduce((sum, r) => sum + rowHeight(W, r), 0)
      const step = indentOf(W, rows)
      // An Svg takes no presses: the fold button lies over the corner its card leaves free.
      const card = (id: string, source: string, alt: string, height: number, fold: boolean | null) => (
        <Box key={id} alignSelf="flex-start">
          <Svg source={source} alt={alt} width={W} height={height} />
          {fold !== null && (
            <Box position="absolute" top={0} right={1}>
              <Button key={`fold-${id}`} label={foldMark(fold)} plain onPress={() => toggleFold($, id)} />
            </Box>
          )}
        </Box>
      )
      const agentCard = (r: TreeRow) => {
        const about = `${roleName(r.run, r.childCount > 0)}, ${modelOf(r.run)}, ${r.run.status === 'running' ? 'running' : 'finished'}`
        return card(r.run.id, agentSvg(W, r, at, character, step), `${r.run.description}: ${about}`, rowHeight(W, r), r.childCount > 0 ? r.isFolded : null)
      }
      return (
        <Box flexDirection="column">
          {gridTiles(gridH).map((tileH, i) => (
            <Svg key={`grid-${i}`} source={gridSvg(W, tileH)} alt="dotted grid" width={W} height={tileH} />
          ))}
          <Box flexDirection="column" position="absolute" top={0} left={0} right={0}>
            {isDigging && <Svg source={digSvg(at, touched.names, character)} alt="Claude digging through files" width={DIG_W} height={DIG_H} />}
            <Svg source={headerSvg(W, t)} alt={summaryOf(t)} width={W} height={headerHeight(W, t)} />
            {toggleCompact}
            {card('main', mainSvg(W, main, at, character, step), `${main.title}: main chat, ${main.doneCount} of ${main.childCount} subagents completed`, mainHeight(W), main.childCount > 0 ? isMainFolded : null)}
            {list.length === 0 && <Text dimColor>No subagents yet.</Text>}
            {live.map(agentCard)}
            {finished.length > 0 && toggleDone}
            {shownDone.map(agentCard)}
          </Box>
        </Box>
      )
    }

    // Terminal: the same tree in text.
    const cols = Math.max(24, e.props.bodyColumns || 40)
    const barW = Math.max(6, Math.min(20, cols - 34))
    const lineRow = (id: string, l: Line, fold: boolean | null) => (
      <Box key={id} flexDirection="column">
        <Box flexDirection="row">
          <Text dimColor>{l.first}</Text>
          {fold !== null && <Button key={`fold-${id}`} label={`${foldMark(fold)} `} plain onPress={() => toggleFold($, id)} />}
          {l.mark && <Text color={l.color}>{l.mark}</Text>}
          <Text bold wrap="truncate-end">{l.title}</Text>
        </Box>
        <Text dimColor wrap="truncate-end">{l.next + l.meta}</Text>
        <Text wrap="truncate-end">
          <Text dimColor>{l.next}</Text>
          <Text color={l.color}>{ctxBar(l.pct, barW)}</Text>
          <Text dimColor>{` ${l.stats}`}</Text>
        </Text>
      </Box>
    )
    const row = (r: TreeRow) => lineRow(r.run.id, agentLine(r, at), r.childCount > 0 ? r.isFolded : null)
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Text dimColor>{usageText(t)}</Text>
          {toggleCompact}
        </Box>
        <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
          {companyCosts(t).map(c => (
            <Text key={`cost-${c.label}`} color={c.tone[1]}>{`${c.label} ${c.value}`}</Text>
          ))}
          <Text key="cost-runtime">{`Runtime ${fmtTime(t.time)}`}</Text>
          <Text key="cost-total" bold>{`Total ${totalCost(t)}`}</Text>
          {t.unpriced > 0 && <Text key="cost-note" dimColor>{unpricedNote(t)}</Text>}
        </Box>
        {!p.isCompact && lineRow('main', mainLine(main), main.childCount > 0 ? isMainFolded : null)}
        {list.length === 0 && <Text dimColor>No subagents yet.</Text>}
        {!p.isCompact && live.map(row)}
        {finished.length > 0 && toggleDone}
        {!p.isCompact && shownDone.map(row)}
      </Box>
    )
  })

  // Another mod adds its own rows with a ui.render hook on
  // { component: 'Pane', plugin: '*', requestId: 'crab-settings' }.
  on('ui.render', { component: 'Pane', requestId: SETTINGS }, async ($, e, next) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const current = await read($, char)
    await read($, flips)
    const isAuto = await isAutonomous($)
    const drawn = await Promise.resolve(next(e)).catch(() => null)
    const others = drawn && typeof drawn === 'object' && (drawn as { type?: string }).type !== 'engine' ? drawn : null
    return (
      <Box flexDirection="column" rowGap={1}>
        <Text bold>Mascot</Text>
        <Box flexDirection="row" flexWrap="wrap" columnGap={1} rowGap={1}>
          {CHARACTERS.map(name => (
            <Button key={`mascot-${name}`} label={name === 'claude' ? 'crab' : name} variant={name === current ? 'primary' : 'secondary'} onPress={() => switchTo($, name)} />
          ))}
        </Box>
        <Box flexDirection="row" justifyContent="space-between" gap={2}>
          <Box flexDirection="column">
            <Text bold>Autonomous</Text>
            <Text dimColor>{isAuto ? 'On. Questions from Claude are answered for you.' : 'Off. Claude waits for your answer.'}</Text>
            <Text dimColor>Applies to all sessions. Permission prompts still come to you.</Text>
          </Box>
          <Button key="autonomous" label={isAuto ? 'Turn off' : 'Turn on'} variant={isAuto ? 'secondary' : 'primary'} onPress={() => flipAutonomous($)} />
        </Box>
        {others}
      </Box>
    )
  })

  on('command.run', { command: 'mascot' }, async ($, e) => {
    const arg = (e.args ?? '').trim().toLowerCase()
    const list = `Mascots: ${CHARACTERS.join(', ')}. Use /mascot <name>.`
    if (!arg || arg === 'list') return { text: list }
    const name = CHARACTERS.find(c => c === arg)
    return name ? switchTo($, name) : { text: `Unknown mascot "${arg}". ${list}` }
  })

  for (const name of CHARACTERS) {
    if (name !== 'claude') on('command.run', { command: name }, async $ => switchTo($, name))
  }

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const s = await read($, sess)
    const b = await read($, bar)
    await read($, now) // redraw on every tick; the drawing itself uses the real clock
    const at = await $.clock.now()
    const lk = await read($, look)
    const outfit = lk.outfit
    const character = await read($, char)
    const cur = shownAt(b, at)
    const pct = `${Math.round(cur * 100)}%`
    const drawn = await Promise.resolve(next(e)).catch(() => null)
    const below = drawn && typeof drawn === 'object' && (drawn as { type?: string }).type !== 'engine' ? drawn : null
    const f = await read($, fx)
    const fxKind = fxOn(f, at) ? f.kind : null
    // Remote Control (the phone or web client): he only strolls through his idle script. The
    // session's progress stays on the host, so nothing here reads it.
    if (!LOCAL_SURFACES.has(e.surface)) {
      const remote = $.ui.resolve(e)
      if (!('Svg' in remote)) return below
      const { Box, Svg } = remote
      const width = Math.max(180, Math.min(1600, (e.props.bodyColumns || 100) * 8 - 40))
      const here = roamAt(at)
      const next1 = roamAt(at + 1000)
      const idle = { from: 0, to: 0, at: 0, ref: 0, movedAt: 0, bigAt: 0 }
      return (
        <Box flexDirection="column" rowGap={1}>
          <Svg source={rowSvg(idle, at, here.pose, width, MOVING.has(here.pose) && here.pose !== 'fly', { from: here.x, to: next1.x }, character, undefined, undefined, true)} alt="Claude, idle" width={width} height={H} />
          {fxKind && <Svg source={fxSvg(fxKind, width)} alt={FX_LABEL[fxKind]} width={width} height={26} />}
          {below}
        </Box>
      )
    }
    // keepwarm's cache-tax line says the prompt cache is cold: he is frozen in a cube of ice.
    const isIced = !s.busy && isIcedNow(below, s.doneAt, at)
    // Claude is waiting on you (a question, a plan, a permission prompt): a bubble and a gold bar.
    const isAsk = !isIced && s.busy && Boolean(s.ask) && at - (s.ask ?? 0) > ASK_MS
    // A Bash or PowerShell command is running: his own console, unless he is waiting on you.
    const isCmd = !isIced && !isAsk && s.busy && Boolean(s.cmd)
    const isRoaming = !s.busy && outfit === 'idle' && !isIced && !isQuiet(s, at)
    const roam = isRoaming ? { now: roamAt(at), next: roamAt(at + 1000) } : null
    // An explicit progress that hits 100% while the turn still runs is a win too: no panting.
    const isFull = !isIced && b.to >= 0.999 && outfit !== 'error'
    const isWin = WIN.has(outfit) || isFull
    const jumped = b.bigAt > 0 && b.bigAt >= s.startedAt
    // Victory depends on how the turn went: out of the car, a medal, or the task's own pose.
    const pose: Outfit = roam ? roam.now.pose : outfit === 'done' || (isFull && !WIN.has(outfit)) ? winPose(s, b.bigBy ?? 0, jumped) : outfit
    const jumpAge = b.bigAt > 0 ? at - b.bigAt : Infinity
    const isCar = (b.bigBy ?? 0) >= CAR_JUMP
    const sprintMs = isCar ? DRIVE_MS : RUN_MS
    const isRun = !roam && !isIced && jumpAge < sprintMs
    // Between the run (or the bar reaching its end) and the victory pose: a short beat of its own.
    const arriveAt = b.to >= 0.999 ? b.at + EASE_MS : lk.since
    const transEnd = Math.max(arriveAt, jumped ? b.bigAt + sprintMs : 0) + TRANS_MS
    const isTrans = !roam && !isIced && !isRun && isWin && at < transEnd
    const age = roam ? roam.now.age : isWin ? at - transEnd : at - lk.since
    const item = ITEM_COLOR[pose]
    // After a sprint he pants; after the car he just climbs out. Neither once the turn is won.
    const isPant = !roam && !isIced && !isRun && !isCar && !isWin && jumpAge < sprintMs + PANT_MS
    const isExit = !roam && !isIced && !isRun && isCar && !isWin && jumpAge < sprintMs + EXIT_MS
    const isChanging = !isIced && !isRun && !isTrans && !isPant && !isExit && item !== undefined && age < CHANGE_MS
    const transPose: Outfit = pose === 'exitCar' ? 'park' : pose === 'medal' ? 'pant' : 'brace'
    const shown: Outfit = isIced ? 'frozen' : isAsk ? 'ask' : isCmd ? s.cmd ?? 'shell' : isRun ? (isCar ? 'drive' : 'run') : isTrans ? transPose : isPant ? 'pant' : isExit ? 'exitCar' : isChanging ? 'changing' : pose
    // Just landed in a new look: a quick squash-and-stretch settle.
    const settle = isIced || isAsk || isCmd || isRun || isTrans || isPant || isExit || isChanging ? undefined : age - (item === undefined ? 0 : CHANGE_MS)
    const isWalking = isIced || isAsk || isCmd || isRun || isTrans || isPant || isExit || isWin ? false : roam ? MOVING.has(pose) && pose !== 'fly' : s.busy && !isStalled(s, b, at) && outfit !== 'idle'
    const word = isIced ? 'frozen' : WORD[shown]

    const ui = $.ui.resolve(e)
    const { Box, Text } = ui

    if (e.surface !== 'terminal' && 'Svg' in ui) {
      const { Svg, Button } = ui
      // The way back to a panel that no view shows. The agents are read only then: each step of
      // one would redraw the band. `panel` is read so that a close redraws it at once.
      await read($, panel)
      const running = (await isPaneUp($).catch(() => true)) ? 0 : (await read($, agents)).filter(a => a.status === 'running').length
      const width = Math.max(180, Math.min(1600, (e.props.bodyColumns || 100) * 8 - 40))
      // `below` holds the Token Optimizer rows (its hook sits beneath ours), so the gap sets them apart.
      const dozing = fxKind === 'compact'
      return (
        <Box flexDirection="column" rowGap={1}>
          <Svg source={dozing ? dozerSvg(b, at, width, character, f.at) : rowSvg(b, at, shown, width, isWalking, roam ? { from: roam.now.x, to: roam.next.x } : null, character, isChanging ? { item, age, dest: ITEM_DEST[pose] } : undefined, settle)} alt={dozing ? 'compacting' : `${word}: ${pct}`} width={width} height={H} />
          {fxKind && !dozing && <Svg source={fxSvg(fxKind, width)} alt={FX_LABEL[fxKind]} width={width} height={26} />}
          {running > 0 && <Button key="show-agents" label={`${running} agent${running === 1 ? '' : 's'} running \u00b7 Show`} plain onPress={() => openPane($)} />}
          {below}
        </Box>
      )
    }

    const width = Math.max(6, Math.min(60, (e.props.bodyColumns || 80) - 24))
    const filled = Math.round(width * cur)
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={1}>
          <Text color={outfit === 'done' ? DONE : CLAY}>{'█'.repeat(filled) + '░'.repeat(width - filled)}</Text>
          <Text dimColor>{pct}</Text>
          <Text dimColor>{isIced ? 'frozen' : WORD[outfit]}</Text>
        </Box>
        {fxKind && <Text color={CLAY}>{fxText(fxKind, at - f.at, width)}</Text>}
        {below}
      </Box>
    )
  })

  // Last, so its AbovePrompt band sits beneath the crab's row (see `below`). Token Optimizer's
  // bar, merged from its desktop mod, feeds on the same turn events.
  registerOptimizer(on, options)
}
