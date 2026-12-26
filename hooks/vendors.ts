import type { AgentRun, AgentStatus } from '../types'
import { type Company, costOf, makerOf } from './prices'

// Subagents that are other companies' models (or local ones), started with the `ai-workers`
// command: reading its run files, and how each vendor looks in the agents panel. Pure functions
// only: register.tsx reads the files.

// --- run files -------------------------------------------------------------

/** A `running` run whose heartbeat is older than this has died. */
const STALE_MS = 30_000
export const RUN_FILE_MAX = 65_536

export type ExternalRun = {
  id: string
  provider: string
  model: string
  task: string
  mode: string
  status: AgentStatus
  startedAt: number
  updatedAt: number
  endedAt: number | null
  tokensIn: number
  /** The part of `tokensIn` that came from the cache. */
  tokensCached: number
  tokensOut: number
  /** A real charge, when the service said it. */
  costUsd: number | null
  steps: number
  note: string
}

// The files come from outside: control and formatting characters go, and every text is cut to length.
const text = (v: unknown, max: number): string => (typeof v === 'string' ? [...v.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, max).join('') : '')
const amount = (v: unknown, max: number): number => (typeof v === 'number' && v > 0 ? Math.min(v, max) : 0)
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

/** One run file, or null when it is not a valid one. `name` is the file's name without `.json`. */
export const parseRun = (name: string, json: string, at: number): ExternalRun | null => {
  let r: Record<string, unknown> | null
  try {
    r = JSON.parse(json)
  } catch {
    return null
  }
  if (typeof r !== 'object' || r === null) return null
  const provider = text(r.provider, 24)
  const { status, startedAt, updatedAt, endedAt } = r
  if (!provider || (status !== 'running' && status !== 'done' && status !== 'failed') || !isTime(startedAt) || !isTime(updatedAt)) return null
  const start = Math.min(startedAt, at)
  const tokensIn = Math.round(amount(r.tokensIn, 1e12))
  const past = (t: number): number => Math.max(start, Math.min(t, at))
  return {
    id: `ext:${name}`,
    provider: provider.toLowerCase(),
    model: text(r.model, 60),
    task: text(r.task, 300),
    mode: text(r.mode, 12),
    status,
    startedAt: start,
    updatedAt: past(updatedAt),
    endedAt: isTime(endedAt) ? past(endedAt) : null,
    tokensIn,
    tokensCached: Math.round(amount(r.tokensCached, tokensIn)),
    tokensOut: Math.round(amount(r.tokensOut, 1e12)),
    costUsd: typeof r.costUsd === 'number' && r.costUsd >= 0 ? amount(r.costUsd, 1e6) : null,
    steps: Math.round(amount(r.steps, 1e6)),
    note: text(r.note, 160),
  }
}

// What a run cost in USD, or null when nobody can tell. A run holds many requests and its file only
// their sum: it is priced at the ordinary tier, not the one for long prompts, and without cache writes.
const runCost = (r: ExternalRun, status: AgentStatus): number | null => {
  if (r.provider === 'local') return 0
  if (r.costUsd !== null) return r.costUsd
  const hasTokens = r.tokensIn + r.tokensOut > 0
  // Refused before it began: no sign-in, or a limit.
  if (r.status === 'failed' && !hasTokens && r.steps === 0) return 0
  // The file does not say what the picture or video itself cost, nor what a run without figures used.
  if (r.mode === 'image' || r.mode === 'video' || (!hasTokens && (status !== 'running' || r.steps > 0))) return null
  return costOf(r.model, { input_tokens: r.tokensIn - r.tokensCached, cache_read_input_tokens: r.tokensCached, cache_creation_input_tokens: 0, output_tokens: r.tokensOut }, false, r.startedAt)
}

export const rowOf = (r: ExternalRun, at: number, parentId?: string): AgentRun => {
  const isStale = r.status === 'running' && at - r.updatedAt > STALE_MS
  const status = isStale ? 'failed' : r.status
  const cost = runCost(r, status)
  return {
    id: r.id,
    vendor: r.provider,
    parentId,
    type: r.mode,
    description: r.task || `${vendorOf(r.provider).label} run`,
    model: r.model,
    status,
    startedAt: r.startedAt,
    endedAt: status === 'running' ? undefined : r.endedAt ?? r.updatedAt,
    contextTokens: 0,
    contextMax: 0,
    tokens: r.tokensIn + r.tokensOut,
    costUsd: cost ?? 0,
    isUnpriced: cost === null || undefined,
    steps: r.steps,
    round: 1,
    stepNote: (isStale ? 'stopped responding' : r.note) || undefined,
  }
}

/** An `ai-workers` command that started: the subagent it ran in, or undefined for the main chat. */
export type WorkerCall = { agentId?: string; at: number; isUsed?: boolean }

/** Only these four start a run; `list`, `room` and a build in the project's folder do not. */
export const startsRun = (command: string): boolean => command.includes('ai-workers') && /\s(ask|code|image|video)\s+["']?[\w-]+\//.test(command)

/** A run starts at most this long after its call, unless the same command starts several runs. */
const START_MS = 5_000

/** The call that started a run: the closest one before it that has no run yet, or else the closest one. */
export const claimCall = (calls: WorkerCall[], startedAt: number): WorkerCall | undefined => {
  const before = calls.filter(c => c.at <= startedAt).sort((x, y) => y.at - x.at)
  const call = before.find(c => !c.isUsed && startedAt - c.at <= START_MS) ?? before[0]
  if (call) call.isUsed = true
  return call
}

/** The panel's rows with these runs brought up to date; the same array when nothing changed. */
export const mergeRuns = (list: AgentRun[], runs: { run: ExternalRun; parentId?: string }[], at: number, max: number): AgentRun[] => {
  const next = [...list]
  let isChanged = false
  for (const { run, parentId } of runs) {
    const i = next.findIndex(a => a.id === run.id)
    const row = rowOf(run, at, i < 0 ? parentId : next[i]!.parentId)
    if (i >= 0 && JSON.stringify(next[i]) === JSON.stringify(row)) continue
    isChanged = true
    if (i < 0) next.push(row)
    else next[i] = row
  }
  if (!isChanged) return list
  // Over the limit the oldest finished rows go first: a running agent stays in view.
  let extra = next.length - max
  return next.filter(a => a.status === 'running' || extra-- <= 0).slice(-max)
}

// --- creatures -------------------------------------------------------------

type Fill = (x: number, y: number, w: number, h: number, c: string, cls?: string) => void
type Creature = 'codex' | 'deepseek' | 'antigravity' | 'local' | 'other'
export type Tone = [light: string, dark: string]
export type Vendor = { creature: Creature; label: string; tone: Tone }

const INK = '#1F1E1D'
const OTHER: Vendor = { creature: 'other', label: '', tone: ['#4B5563', '#A9B2BE'] }
const VENDORS: Record<string, Vendor> = {
  codex: { creature: 'codex', label: 'Codex', tone: ['#0B7A66', '#2BD0AE'] },
  deepseek: { creature: 'deepseek', label: 'DeepSeek', tone: ['#2348D8', '#7093FF'] },
  antigravity: { creature: 'antigravity', label: 'Antigravity', tone: ['#6D28D9', '#B08CFF'] },
  local: { creature: 'local', label: 'Local', tone: ['#935400', '#F5AB35'] },
  openrouter: { ...OTHER, label: 'OpenRouter' },
  gemini: { ...OTHER, label: 'Gemini' },
  xai: { ...OTHER, label: 'xAI' },
}
export const vendorOf = (provider: string): Vendor =>
  Object.hasOwn(VENDORS, provider) ? VENDORS[provider]! : { ...OTHER, label: provider.charAt(0).toUpperCase() + provider.slice(1) }

// The companies the costs are shown for, in this order. A cost counts for the maker of the model, not
// for the service that ran it. Claude has the crab's orange.
export const COMPANIES: { id: Company; label: string; tone: Tone }[] = [
  { id: 'anthropic', label: 'Anthropic', tone: ['#B9540F', '#F08A3C'] },
  { id: 'google', label: 'Google', tone: VENDORS.antigravity!.tone },
  { id: 'openai', label: 'OpenAI', tone: VENDORS.codex!.tone },
  { id: 'other', label: 'Other', tone: OTHER.tone },
]
export const companyOf = (a: AgentRun): Company => (!a.vendor ? 'anthropic' : a.vendor === 'local' ? 'other' : makerOf(a.model).company)

// Open eyes while it runs, happy ones when it is done, crosses when it failed; `x`,`y` is the corner of a 3x3 box.
const eye = (f: Fill, status: AgentStatus, x: number, y: number, c: string): void => {
  if (status === 'running') f(x, y, 2, 3, c, 'v-eye')
  else if (status === 'done') {
    f(x, y + 1, 1, 1, c, 'v-eye'); f(x + 1, y, 1, 1, c, 'v-eye'); f(x + 2, y + 1, 1, 1, c, 'v-eye')
  } else {
    f(x, y, 1, 1, c, 'v-eye'); f(x + 2, y, 1, 1, c, 'v-eye'); f(x + 1, y + 1, 1, 1, c, 'v-eye'); f(x, y + 2, 1, 1, c, 'v-eye'); f(x + 2, y + 2, 1, 1, c, 'v-eye')
  }
}

// Original pixel creatures on the crab's 30-wide grid, feet at y=27. A class names the part CSS
// moves; `v-sh` stays on the ground while the rest bobs.
const DRAW: Record<Creature, (f: Fill, status: AgentStatus) => void> = {
  // A small green-teal robot with a wide visor, tapping away.
  codex: (f, s) => {
    f(14, 3, 2, 3, '#0F6B5A'); f(7, 5, 16, 1, '#2BB596'); f(6, 6, 18, 11, '#1FA588'); f(7, 17, 16, 1, '#178A72')
    f(3, 9, 3, 5, '#0F6B5A'); f(24, 9, 3, 5, '#0F6B5A')
    f(8, 8, 14, 7, '#0C2A25'); f(9, 18, 12, 6, '#178A72'); f(11, 20, 8, 2, '#0C2A25')
    f(9, 24, 4, 3, '#0F6B5A'); f(17, 24, 4, 3, '#0F6B5A')
    f(13, 1, 4, 3, '#F5C542', 'v-lamp')
    f(5, 18, 3, 5, '#2BB596', 'v-a'); f(22, 18, 3, 5, '#2BB596', 'v-b')
    eye(f, s, 10, 10, '#9DFBE0'); eye(f, s, 17, 10, '#9DFBE0')
  },
  // A blue whale that spouts and wags its tail.
  deepseek: (f, s) => {
    f(1, 26, 6, 1, '#7FC4F2', 'v-sh'); f(10, 26, 7, 1, '#7FC4F2', 'v-sh'); f(20, 26, 6, 1, '#7FC4F2', 'v-sh')
    f(24, 13, 3, 5, '#3B62E8', 'v-tail'); f(25, 10, 2, 4, '#3B62E8', 'v-tail'); f(21, 7, 4, 3, '#3B62E8', 'v-tail'); f(27, 7, 3, 3, '#3B62E8', 'v-tail'); f(24, 9, 4, 2, '#3B62E8', 'v-tail')
    f(5, 11, 15, 1, '#5C82F5'); f(3, 12, 20, 2, '#4A72F0'); f(2, 14, 23, 6, '#3B62E8'); f(3, 20, 20, 2, '#C9DBFF'); f(5, 22, 16, 2, '#C9DBFF')
    f(2, 18, 6, 1, '#1F3FA8'); f(13, 18, 6, 3, '#2A4CC4'); f(14, 21, 4, 2, '#2A4CC4')
    f(10, 6, 2, 4, '#7FC4F2', 'v-spout'); f(7, 4, 3, 2, '#7FC4F2', 'v-spout'); f(12, 4, 3, 2, '#7FC4F2', 'v-spout'); f(6, 6, 1, 2, '#7FC4F2', 'v-spout'); f(15, 6, 1, 2, '#7FC4F2', 'v-spout')
    eye(f, s, 6, 14, s === 'running' ? '#0F1B45' : '#FFFFFF')
  },
  // A violet astronaut that floats over its shadow.
  antigravity: (f, s) => {
    f(9, 27, 12, 1, 'rgba(124,92,230,.45)', 'v-sh')
    f(5, 13, 4, 8, '#5B35B5'); f(21, 13, 4, 8, '#5B35B5')
    f(9, 1, 12, 1, '#A98BFA'); f(7, 2, 16, 10, '#A98BFA'); f(9, 12, 12, 1, '#8A63EE')
    f(9, 4, 12, 7, '#241547'); f(18, 5, 2, 1, '#FFFFFF'); f(19, 6, 1, 1, '#FFFFFF')
    f(9, 13, 12, 8, '#8A63EE'); f(12, 15, 6, 3, '#E9E1FF'); f(13, 16, 1, 1, '#E0505A'); f(15, 16, 2, 1, '#5FBF8F')
    f(10, 21, 4, 3, '#7449DC'); f(16, 21, 4, 3, '#7449DC'); f(10, 23, 4, 1, '#E9E1FF'); f(16, 23, 4, 1, '#E9E1FF')
    f(3, 13, 6, 3, '#A98BFA', 'v-a'); f(21, 13, 6, 3, '#A98BFA', 'v-b')
    eye(f, s, 10, 6, '#D9FBFF'); eye(f, s, 15, 6, '#D9FBFF')
  },
  // An amber llama with a woven blanket, walking and chewing.
  local: (f, s) => {
    f(10, 22, 3, 5, '#B86F14', 'v-a'); f(19, 22, 3, 5, '#B86F14', 'v-a'); f(14, 22, 3, 5, '#B86F14', 'v-b'); f(23, 22, 3, 5, '#B86F14', 'v-b')
    f(7, 0, 2, 4, '#E8982C'); f(12, 0, 2, 4, '#E8982C'); f(9, 2, 3, 2, '#FFE2AC')
    f(6, 3, 9, 7, '#E8982C'); f(9, 10, 7, 6, '#E8982C'); f(9, 14, 17, 9, '#E8982C'); f(16, 13, 10, 1, '#F2B45A'); f(26, 14, 2, 4, '#F2B45A')
    f(9, 11, 2, 9, '#F2B45A'); f(11, 21, 14, 2, '#D08420')
    f(17, 13, 6, 7, '#B5362A'); f(17, 15, 6, 1, '#FFE2AC'); f(17, 18, 6, 1, '#FFE2AC')
    f(3, 6, 5, 4, '#FFE2AC', 'v-jaw'); f(3, 6, 2, 1, INK, 'v-jaw'); f(3, 8, 3, 1, '#B86F14', 'v-jaw')
    eye(f, s, 9, 5, INK)
  },
  // A grey alien with antennae and slanted black eyes, for every other vendor.
  other: (f, s) => {
    f(9, 2, 1, 3, '#7D8896'); f(20, 2, 1, 3, '#7D8896')
    f(8, 4, 14, 2, '#C2CAD3'); f(6, 6, 18, 6, '#A9B2BE'); f(7, 12, 16, 2, '#A9B2BE'); f(9, 14, 12, 1, '#A9B2BE'); f(11, 15, 8, 2, '#A9B2BE'); f(14, 15, 2, 1, '#4B5563')
    f(12, 17, 6, 6, '#7D8896'); f(11, 23, 3, 4, '#7D8896'); f(16, 23, 3, 4, '#7D8896')
    f(9, 17, 3, 5, '#A9B2BE', 'v-a'); f(18, 17, 3, 5, '#A9B2BE', 'v-b')
    f(8, 0, 2, 2, '#8BD13F', 'v-lamp'); f(20, 0, 2, 2, '#8BD13F', 'v-lamp')
    if (s !== 'running') {
      eye(f, s, 9, 9, INK); eye(f, s, 18, 9, INK)
      return
    }
    for (const [dy, x, w] of [[0, 7, 3], [1, 7, 5], [2, 8, 5], [3, 9, 4], [4, 10, 3]] as const) {
      f(x, 8 + dy, w, 1, INK, 'v-eye'); f(30 - x - w, 8 + dy, w, 1, INK, 'v-eye')
    }
    f(9, 9, 1, 1, '#FFFFFF', 'v-eye'); f(20, 9, 1, 1, '#FFFFFF', 'v-eye')
  },
}

const STATE = { running: 'v-run', done: 'v-done', failed: 'v-fail' }

export const vendorSvg = (v: Vendor, status: AgentStatus, x: number, y: number, size: number): string => {
  const groups = new Map<string, string>()
  const f: Fill = (cx, cy, w, h, c, cls = 'v-bd') => void groups.set(cls, `${groups.get(cls) ?? ''}<rect x="${cx}" y="${cy}" width="${w}" height="${h}" fill="${c}"/>`)
  DRAW[v.creature](f, status)
  // A mark over the shoulder: ticked off, or an exclamation mark.
  if (status === 'done') {
    for (const [mx, my] of [[25, 2], [26, 3], [27, 2], [28, 1], [29, 0]] as const) f(mx, my, 1, 2, '#35B26B', 'v-ok')
  } else if (status === 'failed') {
    f(27, 0, 2, 5, '#E0443A', 'v-ex'); f(27, 6, 2, 2, '#E0443A', 'v-ex')
  }
  const grp = (k: string): string => (groups.has(k) ? `<g class="${k}">${groups.get(k)}</g>` : '')
  const scale = size / 30
  const body = [...groups.keys()].filter(k => !['v-sh', 'v-ok', 'v-ex'].includes(k)).map(grp).join('')
  return `<g transform="translate(${x} ${y + size - 28 * scale}) scale(${scale})" shape-rendering="crispEdges"><g class="v-${v.creature} ${STATE[status]}">${grp('v-sh')}<g class="v-body">${body}</g>${grp('v-ok')}${grp('v-ex')}</g></g>`
}

// Started mid-cycle, like crabCss: the redraw each second does not restart a loop. Only a running
// creature moves; the astronaut also floats when it is done.
export const vendorCss = (at: number): string => {
  const s = at / 1000
  const d = (period: number, offset = 0): string => `${period}s infinite -${((s + offset) % period).toFixed(3)}s`
  return `<style>
.v-body,.v-body g,.v-sh{transform-box:fill-box}
.v-run .v-body{animation:v-bob ease-in-out ${d(1)}}
@keyframes v-bob{50%{transform:translateY(1px)}}
.v-run .v-eye{animation:v-blink steps(1) ${d(5)}}
@keyframes v-blink{0%,94%,100%{transform:scaleY(1)}96%{transform:scaleY(.1)}}
.v-run .v-lamp{animation:v-lamp steps(1) ${d(1)}}
@keyframes v-lamp{50%{opacity:.45}}
.v-codex.v-run .v-a{animation:v-tap steps(1) ${d(0.4)}}.v-codex.v-run .v-b{animation:v-tap steps(1) ${d(0.4, 0.2)}}
@keyframes v-tap{50%{transform:translateY(-3px)}}
.v-deepseek.v-run .v-spout{transform-origin:50% 100%;animation:v-spout ease-out ${d(1.6)}}
@keyframes v-spout{0%{opacity:0;transform:scaleY(.2)}35%,70%{opacity:1;transform:scaleY(1)}100%{opacity:0;transform:translateY(-2px)}}
.v-deepseek.v-done .v-spout,.v-deepseek.v-fail .v-spout{display:none}
.v-deepseek.v-run .v-tail{transform-origin:20% 100%;animation:v-wag ease-in-out ${d(1.2)}}
@keyframes v-wag{50%{transform:rotate(-12deg)}}
.v-deepseek.v-run .v-sh{animation:v-wave ease-in-out ${d(2)}}
@keyframes v-wave{50%{transform:translateX(3px)}}
.v-antigravity.v-run .v-body,.v-antigravity.v-done .v-body{animation:v-hover ease-in-out ${d(4)}}
@keyframes v-hover{0%,100%{transform:translateY(2px)}50%{transform:translateY(-2px)}}
.v-antigravity.v-run .v-sh,.v-antigravity.v-done .v-sh{transform-origin:50% 50%;animation:v-shade ease-in-out ${d(4)}}
@keyframes v-shade{50%{transform:scaleX(.65);opacity:.6}}
.v-antigravity.v-run .v-a{animation:v-tap ease-in-out ${d(2)}}.v-antigravity.v-run .v-b{animation:v-tap ease-in-out ${d(2, 1)}}
.v-local.v-run .v-a{animation:v-step steps(1) ${d(0.6)}}.v-local.v-run .v-b{animation:v-step steps(1) ${d(0.6, 0.3)}}
@keyframes v-step{50%{transform:translateY(-2px)}}
.v-local.v-run .v-jaw{animation:v-chew steps(1) ${d(0.8)}}
@keyframes v-chew{50%{transform:translate(1px,1px)}}
.v-other.v-run .v-a{animation:v-tap steps(1) ${d(0.8)}}.v-other.v-run .v-b{animation:v-tap steps(1) ${d(0.8, 0.4)}}
.v-fail .v-body{opacity:.75}
</style>`
}
