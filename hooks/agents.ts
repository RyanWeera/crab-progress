import type { AgentRun, Character, Outfit, Run, Sess } from '../types'
import * as chibi from './chibi'
import { CRAB_H, CRAB_W, ITEM_COLOR, ITEM_DEST, crabCss, crabSvg } from './crab'
import { CHANGE_MS, pickOutfit } from './classify'
import { COMPANIES, type Tone, type Vendor, companyOf, vendorCss, vendorOf, vendorSvg } from './vendors'

// Subagent panel drawing, ported from savvy-progress (MIT, JohnnyVizz/claude-kit) into this
// mod. Pure functions only: the hooks that feed it live in register.tsx.

const FONT = "-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif"
export const LINE_H = 24
const GRID_STEP = 16
const GRID_TILE = 4096
const DOT = '·'
const ELLIPSIS = '…'
const APPROX = '≈'

// --- model facts -----------------------------------------------------------

export const windowOf = (model: string): number => (/haiku-4|claude-3/i.test(model) ? 200_000 : 1_000_000)

export const modelName = (id: string): string => {
  const m = /(fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2})(?!\d))?/i.exec(id)
  const [, family = '', major = '', minor] = m ?? []
  if (!family) return id.replace(/^claude-/, '').replace(/\[.*\]$/, '') || '—'
  return `${family.charAt(0).toUpperCase()}${family.slice(1).toLowerCase()} ${major}${minor ? '.' + minor : ''}`
}

// Another vendor's model keeps the name it was given.
export const modelOf = (a: AgentRun): string => (a.vendor ? a.model : modelName(a.model))

// What a running agent looks like follows the task: its brief and the tools it is using.
export const taskOutfit = (a: AgentRun, at: number): Outfit =>
  pickOutfit(
    {
      busy: true,
      startedAt: a.startedAt,
      lastActive: at,
      doneAt: 0,
      tools: a.tools ?? 0,
      edits: a.edits ?? 0,
      prompt: `${a.description} ${a.type}`,
      lastTool: a.lastTool ?? (/explore/i.test(a.type) ? 'Read' : ''),
      end: '',
    },
    at,
  )

const ACTIVITY: Partial<Record<Outfit, string>> = {
  coding: 'coding',
  fixing: 'fixing',
  reading: 'reading',
  writing: 'writing',
  cool: 'reviewing',
  idle: 'planning',
  chef: 'cooking',
  working: 'thinking',
  error: 'error',
}

// What a finished agent does while it waits, a new pose every 8 s (offset per agent).
const IDLE_POSES: Outfit[] = ['idle', 'greeting', 'cool', 'dance', 'propeller', 'sunbathe', 'reading']
const hash = (s: string): number => [...s].reduce((h, ch) => (h * 31 + (ch.codePointAt(0) ?? 0)) % 100003, 7)

// The costume a working agent wears follows its model; the character under it follows /mascot.
// A finished agent cheers for a few seconds, then idles through a loop of small animations.
export const outfitFor = (a: AgentRun, at: number): Outfit => {
  if (a.status === 'done') {
    if (at - (a.endedAt ?? at) < 6_000) return 'done'
    return IDLE_POSES[(hash(a.id) + Math.floor(at / 8_000)) % IDLE_POSES.length] ?? 'idle'
  }
  if (a.status === 'failed') return 'error'
  if (a.outfit) return a.outfit
  return taskOutfit(a, at)
}

// --- formatting ------------------------------------------------------------

const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
export const sameTask = (a: string, b: string): boolean => norm(a) === norm(b)

const fmtTokens = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${Math.round(n)}`)
const fmtCost = (usd: number): string => `$${usd < 10 ? usd.toFixed(2) : usd.toFixed(1)}`
export const fmtTime = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

const xml = (s: string): string => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

// CJK and fullwidth text advances about 1em; the rest is a rough proportional estimate.
const charEm = (ch: string): number =>
  (ch.codePointAt(0) ?? 0) >= 0x2e80 ? 1 : /[\s.,:;'|!il1()[\]]/.test(ch) ? 0.3 : /[A-Z@%mw]/.test(ch) ? 0.72 : 0.56
const textWidth = (s: string, size: number): number => [...s].reduce((w, ch) => w + charEm(ch) * size, 0)
const fitText = (s: string, size: number, maxW: number): string => {
  if (textWidth(s, size) <= maxW) return s
  let out = ''
  for (const ch of s) {
    if (textWidth(out + ch + ELLIPSIS, size) > maxW) break
    out += ch
  }
  return out + ELLIPSIS
}

// --- numbers ---------------------------------------------------------------

export const elapsed = (a: AgentRun, at: number): number => (a.endedAt ?? Math.max(at, a.startedAt)) - a.startedAt

export const totals = (list: AgentRun[], at: number) => {
  const cost = list.reduce((s, a) => s + a.costUsd, 0)
  const tokens = list.reduce((s, a) => s + a.tokens, 0)
  const start = Math.min(...list.map(a => a.startedAt))
  const end = Math.max(...list.map(a => a.endedAt ?? Math.max(at, a.startedAt)))
  const by = { anthropic: 0, google: 0, openai: 0, other: 0 }
  for (const a of list) by[companyOf(a)] += a.costUsd
  return { cost, by, unpriced: list.filter(a => a.isUnpriced).length, tokens, time: list.length ? end - start : 0 }
}
export type Totals = ReturnType<typeof totals>

// The total adds up the amounts as they are shown, in whole cents, so that a reader's sum agrees.
const cents = (usd: number): number => Math.round(usd * 100)
const dollars = (usd: number, shown: number): string => (usd > 0 && shown === 0 ? '<$0.01' : `$${(shown / 100).toFixed(2)}`)
/** The cost of each of the three big companies; `usageText` names what the others add to the total. */
export const companyCosts = (t: Totals): { label: string; tone: Tone; value: string }[] =>
  COMPANIES.filter(c => c.id !== 'other').map(c => ({ label: c.label, tone: c.tone, value: dollars(t.by[c.id], cents(t.by[c.id])) }))
export const totalCost = (t: Totals): string => {
  const value = dollars(t.cost, Object.values(t.by).reduce((sum, usd) => sum + cents(usd), 0))
  return value.startsWith('<') ? value : APPROX + value
}
/** Says that the total is not complete. */
export const unpricedNote = (t: Totals): string => (t.unpriced > 0 ? `+ ${t.unpriced} without a price` : '')
export const usageText = (t: Totals): string => `${fmtTokens(t.tokens)} tokens${t.by.other > 0 ? ` ${DOT} incl. ${dollars(t.by.other, cents(t.by.other))} others` : ''}`

// --- who manages whom ------------------------------------------------------

export type TreeRow = {
  run: AgentRun
  /** 0 for an agent the main chat started. */
  depth: number
  childCount: number
  /** Direct subagents that completed. */
  doneCount: number
  isFolded: boolean
  /** The last of its siblings: its connector turns the corner and ends. */
  isLast: boolean
  /** For each level above it, whether that level's line goes on past this row. */
  lines: boolean[]
  /** Its own cost and that of everything beneath it. */
  treeCost: number
  /** How many runs in that sum have no known price. */
  treeUnpriced: number
  /** False when nothing in its whole top-level branch is running: it goes under Finished. */
  isLive: boolean
}

// The agents as an ordered tree, live branches first. An agent whose parent is not in the list
// (trimmed away, or stored by an older version) counts as started by the main chat, and so does
// each member of a cycle.
export const treeRows = (list: AgentRun[], folded: readonly string[] = []): TreeRow[] => {
  const byId = new Map(list.map(a => [a.id, a]))
  const isInCycle = (a: AgentRun): boolean => {
    const seen = new Set<string>()
    for (let up = a.parentId; up !== undefined && !seen.has(up); up = byId.get(up)?.parentId) {
      if (up === a.id) return true
      seen.add(up)
    }
    return false
  }
  const roots: AgentRun[] = []
  const under = new Map<string, AgentRun[]>()
  for (const a of [...list].sort((x, y) => x.startedAt - y.startedAt)) {
    const parent = a.parentId !== undefined && byId.has(a.parentId) && !isInCycle(a) ? a.parentId : undefined
    if (parent === undefined) roots.push(a)
    else under.set(parent, [...(under.get(parent) ?? []), a])
  }
  const kidsOf = (a: AgentRun): AgentRun[] => under.get(a.id) ?? []
  const isLive = (a: AgentRun): boolean => a.status === 'running' || kidsOf(a).some(isLive)
  const costUnder = (a: AgentRun): number => kidsOf(a).reduce((sum, k) => sum + costUnder(k), a.costUsd)
  const unpricedUnder = (a: AgentRun): number => kidsOf(a).reduce((sum, k) => sum + unpricedUnder(k), a.isUnpriced ? 1 : 0)
  const rows: TreeRow[] = []
  const add = (siblings: AgentRun[], lines: boolean[], live: boolean): void =>
    siblings.forEach((run, i) => {
      const kids = kidsOf(run)
      const isLast = i === siblings.length - 1
      const isFolded = kids.length > 0 && folded.includes(run.id)
      const doneCount = kids.filter(k => k.status === 'done').length
      rows.push({ run, depth: lines.length, childCount: kids.length, doneCount, isFolded, isLast, lines, treeCost: costUnder(run), treeUnpriced: unpricedUnder(run), isLive: live })
      if (!isFolded) add(kids, [...lines, !isLast], live)
    })
  add(roots.filter(isLive), [], true)
  // The branch that started last comes first, as nobody scrolls down for the newest result.
  add(roots.filter(a => !isLive(a)).reverse(), [], false)
  return rows
}

const ctxOf = (a: AgentRun): number => (a.contextMax ? Math.min(100, Math.round((a.contextTokens / a.contextMax) * 100)) : 0)

// The small print of a row: what it runs on, and what it has used.
const factsOf = (a: AgentRun): string => [modelOf(a), a.effort, a.round > 1 ? `round ${a.round}` : ''].filter(Boolean).join(` ${DOT} `)
// Another vendor's run reports no context, and its price only when it is known.
const vendorStats = (a: AgentRun, at: number): string =>
  [
    a.steps ? plural(a.steps, 'step') : '',
    `${fmtTokens(a.tokens)} tokens`,
    a.isUnpriced ? '' : a.costUsd > 0 && a.costUsd < 0.01 ? '<$0.01' : `${APPROX}${fmtCost(a.costUsd)}`,
    fmtTime(elapsed(a, at)),
  ]
    .filter(Boolean)
    .join(` ${DOT} `)
// A narrow card leaves out a parent's context tokens (the percent stays), so that its total fits.
const statsOf = ({ run: a, childCount, treeCost, treeUnpriced }: TreeRow, at: number, isNarrow = false): string =>
  a.vendor ? vendorStats(a, at) :
  `ctx ${ctxOf(a)}% ${DOT} ${isNarrow && childCount > 0 ? '' : `${fmtTokens(a.contextTokens)} ${DOT} `}${a.isUnpriced && a.costUsd === 0 ? 'no price' : APPROX + fmtCost(a.costUsd)}${childCount > 0 ? ` (${APPROX}${fmtCost(treeCost)} total${treeUnpriced ? ` + ${treeUnpriced} unpriced` : ''})` : ''} ${DOT} ${fmtTime(elapsed(a, at))}`

export const summaryOf = (t: Totals): string =>
  `${companyCosts(t).map(c => `${c.label} ${c.value}`).join(', ')}, Total ${[totalCost(t), unpricedNote(t)].filter(Boolean).join(' ')}, Runtime ${fmtTime(t.time)}, ${usageText(t)}`

// --- roles -----------------------------------------------------------------

type RoleKind = { label: string; tone: Tone; icon: string; pose?: chibi.ChibiPose }

// Icons are strokes in a 12 px box.
const ROLES = {
  orchestrator: { label: 'Orchestrator', tone: ['#B9540F', '#F08A3C'], icon: 'M1.5 9.5V3.5l2.7 2L6 1.8l1.8 3.7 2.7-2v6z', pose: 'boss' },
  research: { label: 'Research', tone: ['#8A34C9', '#B26BF2'], icon: 'M8.2 5a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0zM7.4 7.4l3.1 3.1', pose: 'laptop' },
  development: { label: 'Development', tone: ['#1F66C9', '#5A9BF6'], icon: 'M3.8 3L.9 6l2.9 3M8.2 3l2.9 3-2.9 3M6.9 2L5.1 10', pose: 'wrench' },
  testing: { label: 'Testing', tone: ['#177A4F', '#45BF88'], icon: 'M10.8 6a4.8 4.8 0 1 1-9.6 0 4.8 4.8 0 0 1 9.6 0zM3.9 6.2l1.5 1.5 2.8-3.1', pose: 'headset' },
  build: { label: 'Build', tone: ['#5B4BD6', '#9488FA'], icon: 'M6 1l4.4 2.4v5.2L6 11 1.6 8.6V3.4zM1.6 3.4L6 5.9l4.4-2.5M6 5.9V11', pose: 'box' },
  design: { label: 'Design', tone: ['#C02F7C', '#EE6FAE'], icon: 'M6 1l5 5-5 5-5-5zM6 4.2L7.8 6 6 7.8 4.2 6z', pose: 'palette' },
  review: { label: 'Review', tone: ['#0B7580', '#35B9C6'], icon: 'M.9 6c2.3-4.2 7.9-4.2 10.2 0-2.3 4.2-7.9 4.2-10.2 0zM7.5 6a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z' },
  docs: { label: 'Docs', tone: ['#85660A', '#D9B23C'], icon: 'M2.5 1h4.6l2.4 2.4V11h-7zM4.4 5.6h3.2M4.4 8.2h3.2' },
  other: { label: '', tone: ['#5A6675', '#9AA8B8'], icon: 'M2 3l3 3-3 3M6.4 9.2H10' },
} satisfies Record<string, RoleKind>
type Role = keyof typeof ROLES

// First match wins on the agent's type; in its description, the word that comes first does.
const ROLE_WORDS: [Role, RegExp][] = [
  ['orchestrator', /orchestrat/],
  ['testing', /\b(test|tdd|e2e|qa\b|verif)/],
  ['review', /\b(review|audit|inspect|secur|vuln)/],
  ['build', /\b(build|compil|packag|bundl|deploy|releas)/],
  ['design', /\b(design|ui\b|ux\b|mockup|style|styling)/],
  ['docs', /\b(docs?\b|document|readme|changelog)/],
  ['research', /\b(research|explor|search|fetch|find|investigat|look up|guide\b)/],
  ['development', /\b(develop|engineer|refactor|implement|cod(e|ing)\b|fix|add\b|port\b|migrat)/],
]
export const roleOf = (a: AgentRun, hasChildren: boolean): Role => {
  if (hasChildren) return 'orchestrator'
  const type = a.type.toLowerCase()
  const byType = ROLE_WORDS.find(([, re]) => re.test(type))
  if (byType) return byType[0]
  const text = a.description.toLowerCase()
  const found = ROLE_WORDS.map(([role, re]) => ({ role, at: text.search(re) })).filter(f => f.at >= 0)
  return found.sort((x, y) => x.at - y.at)[0]?.role ?? 'other'
}
// `agent-skills:web-helper` reads as "Web Helper".
const typeName = (type: string): string => (type.split(':').pop() ?? type).replace(/[-_]+/g, ' ').replace(/\b\p{L}/gu, ch => ch.toUpperCase()).trim()
export const roleName = (a: AgentRun, hasChildren: boolean): string => (a.vendor ? vendorOf(a.vendor).label : ROLES[roleOf(a, hasChildren)].label || typeName(a.type) || 'Agent')

// --- drawings --------------------------------------------------------------

const PANE_CSS = `<style>
.t{fill:#1f1f1f}.s{fill:#6b6b68}.m{fill:#9a9a96}.k{fill:#dddcd8}.cn{stroke:#b5b4ae}.tile{fill:#f4f3f0;stroke:#e2e1dc}.card{fill:#faf9f7;stroke:#e2e1dc}
@media (prefers-color-scheme: dark){.t{fill:#ececec}.s{fill:#a8a8a4}.m{fill:#7d7d79}.k{fill:#38383a}.cn{stroke:#6a6a6e}.tile{fill:#232326;stroke:#343438}.card{fill:#1a1a1c;stroke:#303034}}
.live{animation:p 1.6s ease-in-out infinite}@keyframes p{50%{opacity:.3}}
</style>`

const mascotCss = (at: number, character: Character): string => (character === 'chibi' ? chibi.chibiCss(at) : crabCss(at))
const svg = (W: number, H: number, css: string, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${css}${PANE_CSS}${body}</svg>`

// The pane's backdrop: a dotted grid as tall as the content laid over it.
export const gridTiles = (H: number): number[] => Array.from({ length: Math.ceil(H / GRID_TILE) }, (_, i) => Math.min(GRID_TILE, H - i * GRID_TILE))
export const gridSvg = (W: number, H: number): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>.d{fill:#d9d8d4}@media (prefers-color-scheme: dark){.d{fill:#3a3a38}}</style>
<defs><pattern id="g" width="${GRID_STEP}" height="${GRID_STEP}" patternUnits="userSpaceOnUse"><circle class="d" cx="${GRID_STEP / 2}" cy="${GRID_STEP / 2}" r="1"/></pattern></defs>
<rect width="${W}" height="${H}" fill="url(#g)"/>
</svg>`

const icon = (path: string, x: number, y: number, size: number, cls: string): string =>
  `<path class="${cls}" transform="translate(${x} ${y}) scale(${size / 12})" d="${path}" fill="none" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`
const label = (cls: string, x: number, y: number, size: number, s: string, more = ''): string =>
  s && `<text class="${cls}" x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-variant-numeric="tabular-nums" ${more}>${xml(s)}</text>`
const END = 'text-anchor="end"'

/** The header sets the costs and the runtime side by side, or one under the other in a narrow pane. */
const COST_W = 92
const LIST_LINE = 18
const headerCells = (t: Totals): { label: string; tone?: Tone; value: string }[] => [...companyCosts(t), { label: 'Runtime', value: fmtTime(t.time) }]
const isListed = (W: number, t: Totals): boolean => W < (headerCells(t).length + 1) * COST_W + 12
export const headerHeight = (W: number, t: Totals): number => (isListed(W, t) ? (headerCells(t).length + 1) * LIST_LINE + 37 : 66)
export const headerSvg = (W: number, t: Totals): string => {
  const H = headerHeight(W, t)
  const costs = headerCells(t)
  const note = unpricedNote(t)
  const right = W - 11
  const isList = isListed(W, t)
  const colW = (W - 12) / (costs.length + 1)
  const dot = (i: number, x: number, y: number): string => (costs[i]!.tone ? `<circle class="c${i}-f" cx="${x}" cy="${y}" r="3.5"/>` : '')
  const cost = ({ label: name, tone, value }: { label: string; tone?: Tone; value: string }, i: number): string => {
    const y = 17 + i * LIST_LINE
    const x = 11 + i * colW
    return isList
      ? `${dot(i, 14.5, y - 4)}${label('s', tone ? 24 : 11, y, 12, name)}${label('t', right, y, 13, value, `${END} font-weight="600"`)}`
      : `${dot(i, x + 3.5, 13)}${label('s', tone ? x + 12 : x, 17, 11, name)}${label('t', x, 36, 15, value, 'font-weight="600"')}`
  }
  const totalY = 21 + costs.length * LIST_LINE
  const totalX = 11 + costs.length * colW
  const total = isList
    ? `<path class="cn" d="M11 ${totalY - 15.5}H${right}"/>${label('t', 11, totalY, 13, 'Total', 'font-weight="600"')}${label('s', 46, totalY, 10.5, note)}${label('t', right, totalY, 14, totalCost(t), `${END} font-weight="700"`)}`
    : `<path class="cn" d="M${totalX - 9} 8V39"/>${label('t', totalX, 17, 11, 'Total', 'font-weight="600"')}${label('t', totalX, 36, 15, totalCost(t), 'font-weight="700"')}${totalX + textWidth(note, 10.5) <= right ? label('s', totalX, H - 13, 10.5, note) : label('s', right, H - 13, 10.5, note, END)}`
  const css = `<style>${costs.map((c, i) => (c.tone ? toneCss(`c${i}`, c.tone) : '')).join('')}</style>`
  return svg(W, H, css, `<rect class="tile" x="0.5" y="0.5" width="${W - 1}" height="${H - 5}" rx="8"/>${costs.map(cost).join('')}${total}${label('s', 11, H - 13, 11, usageText(t))}`)
}

type Status = { label: string; tone?: Tone; mark: 'dot' | 'check' | 'cross'; isLive?: boolean }
const STATUS: Record<AgentRun['status'] | 'idle', Status> = {
  running: { label: 'Running', mark: 'dot', isLive: true },
  done: { label: 'Completed', tone: ['#22774A', '#4FBF7F'], mark: 'check' },
  failed: { label: 'Failed', tone: ['#BE3A34', '#F0736C'], mark: 'cross' },
  idle: { label: 'Idle', tone: ['#5F5F5B', '#A8A8A4'], mark: 'dot' },
}

// Fill, stroke and box classes of one colour, light and dark.
const toneCss = (name: string, [light, dark]: Tone): string => {
  const rules = (c: string): string => `.${name}-f{fill:${c}}.${name}-s{stroke:${c}}.${name}-b{fill:${c};fill-opacity:.13;stroke:${c};stroke-opacity:.5}`
  return `${rules(light)}@media (prefers-color-scheme: dark){${rules(dark)}}`
}

const FOLD_W = 26
// An arrow leaving a box: the work went to another company's model.
const EXTERNAL_ICON = 'M5 2.2H1.8v8h8V7M7 1.5h3.5V5M10.3 1.7L5.4 6.6'
type Layout = 'main' | 'card' | 'compact'
// Below this width a card stacks its small print instead of setting it on the right.
const NARROW = 560
const heights = { main: 98, card: 88, compact: 64 }
const narrowHeights = { main: 88, card: 94, compact: 94 }
const layoutOf = (depth: number): Layout => (depth === 0 ? 'card' : 'compact')
const heightOf = (W: number, layout: Layout): number => (W < NARROW ? narrowHeights : heights)[layout]
export const mainHeight = (W: number): number => heightOf(W, 'main')
export const rowHeight = (W: number, row: TreeRow): number => heightOf(W, layoutOf(row.depth))

// How far each level is set in: less in a narrow pane or a deep tree, so the deepest card keeps its room.
export const indentOf = (W: number, rows: TreeRow[]): number => {
  const levels = 1 + Math.max(0, ...rows.map(r => r.depth))
  return Math.max(3, Math.min(W < NARROW ? 14 : 36, Math.floor((W - 190) / levels)))
}

type Card = {
  layout: Layout
  x: number
  role: Role
  /** Another company's model: its colour, its mark and a dashed border. */
  vendor?: Vendor
  badge: string
  status: Status
  title: string
  activity: string
  /** Model facts and usage figures, small and muted. */
  facts: string
  stats: string
  /** What the bar stands for, as "2/3 completed"; the bar and the percent show the same number. */
  count: string
  progress: number | null
  /** What a bar with no known progress shows instead, 0 to 1. */
  fallback: number
  /** Leaves the corner free for the fold button, which the pane lays over the drawing. */
  canFold: boolean
  connectors: string
  art: (x: number, y: number, size: number) => string
}

const cardSvg = (W: number, at: number, character: Character, c: Card): string => {
  const isNarrow = W < NARROW
  const isCompact = c.layout === 'compact'
  const isOneLine = isCompact && !isNarrow
  const H = heightOf(W, c.layout)
  const top = isCompact ? 2 : 3
  const cardH = H - top * 2
  const size = isNarrow ? (c.layout === 'main' ? 40 : isCompact ? 28 : 34) : { main: 68, card: 58, compact: 42 }[c.layout]
  const x0 = c.x + (isNarrow ? 8 : 12)
  const tx = x0 + size + (isNarrow ? 8 : 14)
  const right = W - (isNarrow ? 9 : 14)
  const { tone, icon: badgeIcon } = c.vendor ? { tone: c.vendor.tone, icon: EXTERNAL_ICON } : (ROLES[c.role] as RoleKind)

  // First line, from the right: the fold button, the status pill; then the badge in what is left.
  const pillRight = right - (c.canFold || !isNarrow ? FOLD_W : 0)
  const y1 = top + (isNarrow ? 7 : isCompact ? 7 : 9)
  const badgeFull = 25 + textWidth(c.badge, 11) + 9
  const pillFull = 20 + textWidth(c.status.label, 11) + 9
  const pillW = tx + badgeFull + 8 + pillFull <= pillRight ? pillFull : 22
  const pillX = pillRight - pillW
  const badge = fitText(c.badge, 11, pillX - 8 - tx - 34)
  const badgeW = 25 + textWidth(badge, 11) + 9
  const mx = pillX + 11
  const my = y1 + 9.5
  const mark =
    c.status.mark === 'dot'
      ? `<circle class="su-f${c.status.isLive ? ' live' : ''}" cx="${mx}" cy="${my}" r="3.5"/>`
      : `<path class="su-s" d="${c.status.mark === 'check' ? `M${mx - 4} ${my}l3 3 5-6` : `M${mx - 3} ${my - 3}l6 6M${mx + 3} ${my - 3}l-6 6`}" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`

  // Title, activity, bar. The right-hand facts keep their width and the text before them is cut to fit.
  const titleSize = isCompact ? 13 : c.layout === 'main' && !isNarrow ? 16 : 14
  const titleX = isOneLine ? tx + badgeW + 10 : tx
  const titleY = isOneLine ? y1 + 14 : y1 + (c.layout === 'main' && !isNarrow ? 36 : 33)
  // Another vendor's model name can be long: it never pushes the figures or the title out.
  const facts = isNarrow ? c.facts : fitText(c.facts, 10.5, isOneLine ? right - tx - textWidth(c.stats, 10.5) - 40 : (right - tx) * 0.6)
  const factsW = isNarrow || !facts ? 0 : textWidth(facts, 10.5) + 12
  const titleRoom = isOneLine ? pillX - 10 - titleX : right - titleX - factsW
  const lineY = isOneLine ? y1 + 31 : titleY + (c.layout === 'main' && !isNarrow ? 17 : 15)
  const lineRight = isOneLine && facts ? `${facts} ${DOT} ${c.stats}` : isNarrow ? '' : c.stats
  const lineLeft = isNarrow && facts ? `${facts}${c.activity ? ` ${DOT} ${c.activity}` : ''}` : c.activity
  const lineRoom = right - tx - (lineRight ? textWidth(lineRight, 10.5) + 12 : 0)
  const barY = isOneLine ? H - top - 11 : lineY + (isNarrow ? 9 : c.layout === 'main' ? 16 : 13)
  const count = c.progress === null ? '' : c.count
  const barX = tx + (count ? textWidth(count, 11) + 10 : 0)
  const barW = right - (c.progress === null ? 0 : 38) - barX
  const share = Math.max(0, Math.min(1, c.progress ?? c.fallback))
  const fillW = share > 0 ? Math.max(5, barW * share) : 0

  // The last line of a narrow card may start under the mascot when it needs the room.
  const statsX = textWidth(c.stats, 10.5) > right - tx ? x0 : tx
  const isMain = c.layout === 'main'
  return svg(
    W,
    H,
    c.vendor ? vendorCss(at) : mascotCss(at, character),
    `<style>${toneCss('ro', tone)}${toneCss('su', c.status.tone ?? tone)}.g0{stop-opacity:.2}.g1{stop-opacity:.04}</style>
${isMain ? `<defs><linearGradient id="w"><stop class="g0" offset="0" stop-color="${tone[1]}"/><stop class="g1" offset=".7" stop-color="${tone[1]}"/></linearGradient></defs>` : ''}
${c.connectors}
<rect class="card" x="${c.x + 0.5}" y="${top + 0.5}" width="${W - c.x - 1}" height="${cardH - 1}" rx="10"${c.vendor ? ' style="stroke:none"' : ''}/>
${c.vendor ? `<rect class="ro-s" x="${c.x + 1}" y="${top + 1}" width="${W - c.x - 2}" height="${cardH - 2}" rx="10" fill="${tone[1]}" fill-opacity=".05" stroke-width="1.5" stroke-dasharray="6 4"/>` : ''}
${isMain ? `<rect class="ro-s" x="${c.x + 0.5}" y="${top + 0.5}" width="${W - c.x - 1}" height="${cardH - 1}" rx="10" fill="url(#w)"/>` : ''}
${c.art(x0, top + (cardH - size) / 2, size)}
<rect class="ro-b" x="${tx + 0.5}" y="${y1 + 0.5}" width="${badgeW - 1}" height="18" rx="9"/>${icon(badgeIcon, tx + 8, y1 + 3.5, 12, 'ro-s')}${label('ro-f', tx + 25, y1 + 13.5, 11, badge, 'font-weight="600"')}
<rect class="su-b" x="${pillX + 0.5}" y="${y1 + 0.5}" width="${pillW - 1}" height="18" rx="9"/>${mark}${pillW > 22 ? label('su-f', pillX + 20, y1 + 13.5, 11, c.status.label, 'font-weight="600"') : ''}
${titleRoom > 24 ? label('t', titleX, titleY, titleSize, fitText(c.title, titleSize, titleRoom), 'font-weight="600"') : ''}
${factsW && !isOneLine ? label('s', right, titleY, 10.5, facts, END) : ''}
${lineRoom > 24 ? label('s', tx, lineY, 11, fitText(lineLeft, 11, lineRoom)) : ''}
${label('s', right, lineY, 10.5, lineRight, END)}
${label('t', tx, barY + 4, 11, count)}
<rect class="k" x="${barX}" y="${barY - 2}" width="${barW}" height="5" rx="2.5"/>${fillW ? `<rect class="${c.progress === null ? 'm' : 'ro-f'}" x="${barX}" y="${barY - 2}" width="${fillW}" height="5" rx="2.5"/>` : ''}
${c.progress === null ? '' : label('t', right, barY + 4, 11, `${Math.round(share * 100)}%`, `${END} font-weight="600"`)}
${isNarrow ? label('s', statsX, barY + 17, 10.5, fitText(c.stats, 10.5, right - statsX)) : ''}`,
  )
}

const linePath = (d: string): string => `<path class="cn" d="${d}" fill="none" stroke-width="1.5" stroke-linecap="round"/>`
// The lines from the cards above: one that goes on for each level with more to come, and the elbow into this card.
const lineAt = (level: number, step: number): number => level * step + Math.min(12, step / 2)
const stem = (level: number, step: number, H: number): string => `M${lineAt(level, step)} ${H - 5}V${H}`
const connectorSvg = (row: TreeRow, step: number, H: number): string => {
  const at = (level: number): number => lineAt(level, step)
  const on = row.lines.map((goesOn, level) => (goesOn ? `M${at(level)} 0V${H}` : '')).join('')
  const x = at(row.depth)
  const mid = H / 2
  const bend = Math.min(6, step / 3)
  const elbow = `M${x} 0V${mid - bend}Q${x} ${mid} ${x + bend} ${mid}H${(row.depth + 1) * step}${row.isLast ? '' : `M${x} ${mid - bend}V${H}`}${row.childCount > 0 && !row.isFolded ? stem(row.depth + 1, step, H) : ''}`
  return linePath(`${on}${elbow}`)
}

// The mascot at any size: the crab's own pixels scaled up, or the chibi cat in the role's pose.
const mascot = (character: Character, role: Role, outfit: Outfit, isMoving: boolean, x: number, y: number, size: number, more: [change?: Parameters<typeof crabSvg>[5], settle?: number] = []): string => {
  if (character === 'chibi') {
    const { pose } = ROLES[role] as RoleKind
    return chibi.chibiSvg(pose ?? chibi.chibiPose(outfit), x, y, size, isMoving)
  }
  const scale = size / CRAB_W
  // Hats and bubbles rise above his box, so he stands a little low in it.
  return `<g transform="translate(${x} ${y + size - CRAB_H * scale + 2}) scale(${scale})">${crabSvg(outfit, 0, 0, isMoving, character, ...more)}</g>`
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

// The number behind an agent's bar and its words. Steps it reported come first, then its own
// subagents; one that finished is at 100%, and words that say otherwise are left out.
const countOf = ({ run, childCount, doneCount }: TreeRow): { count: string; progress: number | null } => {
  const [done, total] = run.stepTotal ? [run.stepDone ?? 0, run.stepTotal] : [doneCount, childCount]
  const count = total ? `${done}/${total} completed` : ''
  if (run.status === 'done') return { count: done >= total ? count : '', progress: 1 }
  return { count, progress: total ? Math.min(1, done / total) : null }
}

export const agentSvg = (W: number, row: TreeRow, at: number, character: Character, step: number): string => {
  const a = row.run
  const role = roleOf(a, row.childCount > 0)
  const vendor = a.vendor ? vendorOf(a.vendor) : undefined
  const o = outfitFor(a, at)
  const isRunning = a.status === 'running'
  const item = ITEM_COLOR[o]
  const age = a.outfitAt === undefined ? Infinity : at - a.outfitAt
  const isChanging = isRunning && item !== undefined && age < CHANGE_MS
  const change = isChanging ? { item, age, dest: ITEM_DEST[o] } : undefined
  const settle = isRunning && !isChanging ? age - (item === undefined ? 0 : CHANGE_MS) : undefined
  const doing = vendor ? [a.status === 'failed' ? 'Error' : '', a.stepNote || (isRunning ? 'Working' : '')].filter(Boolean).join(': ') : isRunning ? a.stepNote || capital(ACTIVITY[o] ?? '') : a.status === 'failed' ? 'Error' : ''
  const activity = [row.childCount > 0 ? `Leading ${plural(row.childCount, 'subagent')}` : '', doing, a.type]
  const name = roleName(a, row.childCount > 0)
  return cardSvg(W, at, character, {
    layout: layoutOf(row.depth),
    x: (row.depth + 1) * step,
    role,
    vendor,
    badge: vendor || W < NARROW || role === 'orchestrator' ? name : `${name} Agent`,
    status: STATUS[a.status],
    title: a.description || a.type,
    activity: activity.filter(Boolean).join(` ${DOT} `),
    facts: factsOf(a),
    stats: statsOf(row, at, W < NARROW),
    ...countOf(row),
    fallback: ctxOf(a) / 100,
    canFold: row.childCount > 0,
    connectors: connectorSvg(row, step, rowHeight(W, row)),
    art: (x, y, size) => vendor ? vendorSvg(vendor, a.status, x, y, size) : mascot(character, role, isChanging ? 'changing' : o, isRunning, x, y, size, [change, settle]),
  })
}

// The main chat, at the head of the tree.
export type Main = { title: string; isRunning: boolean; outfit: Outfit; childCount: number; doneCount: number; isFolded: boolean; plan: Run | null }

// The title is the running plan's name, or how the prompt begins.
export const mainOf = (list: AgentRun[], rows: TreeRow[], s: Sess, plan: Run | null, outfit: Outfit, isFolded: boolean): Main => {
  const own = rows.filter(r => r.depth === 0)
  // A prompt that opens with a tag comes from the app, not from the person.
  const words = /^\s*</.test(s.prompt) ? '' : s.prompt.replace(/\s+/g, ' ').trim()
  return {
    title: (plan && !['todo', 'plan', 'progress'].includes(plan.title) && plan.title) || words || 'Main chat',
    isRunning: s.busy || list.some(a => a.status === 'running'),
    outfit: s.busy ? outfit : 'idle',
    childCount: own.length,
    doneCount: own.filter(r => r.run.status === 'done').length,
    isFolded,
    plan: plan && plan.total > 0 ? plan : null,
  }
}

const mainText = (m: Main): { activity: string; count: string; progress: number | null } => {
  const lead = m.childCount > 0 ? `Leading ${plural(m.childCount, 'subagent')}` : 'No subagents'
  if (m.plan) return { activity: m.childCount > 0 ? `${lead} ${DOT} ${m.doneCount} completed` : lead, count: `${m.plan.done}/${m.plan.total} steps`, progress: Math.min(1, m.plan.done / m.plan.total) }
  if (m.childCount === 0) return { activity: lead, count: '', progress: null }
  return { activity: lead, count: `${m.doneCount}/${m.childCount} completed`, progress: m.doneCount / m.childCount }
}

export const mainSvg = (W: number, m: Main, at: number, character: Character, step: number): string =>
  cardSvg(W, at, character, {
    layout: 'main',
    x: 0,
    role: 'orchestrator',
    badge: 'Orchestrator',
    status: STATUS[m.isRunning ? 'running' : 'idle'],
    title: m.title,
    facts: '',
    stats: '',
    ...mainText(m),
    fallback: 0,
    canFold: m.childCount > 0,
    connectors: m.childCount > 0 && !m.isFolded ? linePath(stem(0, step, mainHeight(W))) : '',
    art: (x, y, size) => mascot(character, 'orchestrator', m.outfit, m.isRunning, x, y, size),
  })

// The costs under the row of mascots, on as many lines as they need.
const COST_LINE = 16
const costFlow = (W: number, t: Totals): { label: string; value: string; note: string; x: number; line: number }[] => {
  let x = 0
  let line = 0
  return [...headerCells(t).map(c => ({ ...c, note: '' })), { label: 'Total', value: totalCost(t), note: unpricedNote(t) }].map(c => {
    const w = 11 + textWidth(`${c.label} ${c.value} ${c.note}`, 11)
    if (x > 0 && x + w > W) {
      x = 0
      line += 1
    }
    const at = { label: c.label, value: c.value, note: c.note, x, line }
    x += w + 12
    return at
  })
}
export const compactHeight = (W: number, t: Totals): number => 40 + (costFlow(W, t).at(-1)!.line + 1) * COST_LINE + 2

const COMPACT_STEP = 40
// In the row of mascots a vendor's creature stands on a dashed line of its colour.
const vendorChip = (v: Vendor, status: AgentRun['status'], x: number): string =>
  `${vendorSvg(v, status, x, 3, 30)}<path d="M${x + 2} 37H${x + 30}" stroke="${v.tone[1]}" stroke-width="2" stroke-dasharray="4 3"/>`
// The app refuses a drawing of more than 131072 characters; this leaves room for the styles.
const COMPACT_MAX = 100_000
export const compactSvg = (W: number, list: AgentRun[], at: number, t: Totals, character: Character): string => {
  const ordered = [...list.filter(a => a.status === 'running'), ...list.filter(a => a.status !== 'running')]
  const fit = Math.max(1, Math.floor((W - 150) / COMPACT_STEP))
  const leads = new Set(list.map(a => a.parentId))
  const poseOf = (a: AgentRun): chibi.ChibiPose => (ROLES[roleOf(a, leads.has(a.id))] as RoleKind).pose ?? chibi.chibiPose(outfitFor(a, at))
  const isChibi = character === 'chibi'
  // Each cat's drawing is written once, however many agents wear it.
  let body = isChibi ? chibi.chibiSymbols([...new Set(ordered.slice(0, fit).filter(a => !a.vendor).map(poseOf))]) : ''
  let shown = 0
  for (const a of ordered.slice(0, fit)) {
    const isMoving = a.status === 'running'
    const x = shown * COMPACT_STEP
    const next = a.vendor ? vendorChip(vendorOf(a.vendor), a.status, x) : isChibi ? chibi.chibiUse(poseOf(a), x, 2, 36, isMoving) : crabSvg(outfitFor(a, at), x, 6, isMoving, character)
    if (shown > 0 && body.length + next.length > COMPACT_MAX) break
    body += next
    shown += 1
  }
  const more = ordered.length - shown
  const costs = costFlow(W, t).map((c, i) => {
    const y = 40 + c.line * COST_LINE + 12
    const hasNoDot = c.label === 'Total' || c.label === 'Runtime'
    return `${hasNoDot ? '' : `<circle class="c${i}-f" cx="${c.x + 3.5}" cy="${y - 4}" r="3.5"/>`}<text class="s" x="${c.x + (hasNoDot ? 0 : 11)}" y="${y}" font-family="${FONT}" font-size="11">${c.label} <tspan class="t" font-weight="600">${xml(c.value)}</tspan> ${c.note}</text>`
  })
  return svg(
    W,
    compactHeight(W, t),
    `<style>${companyCosts(t).map((c, i) => toneCss(`c${i}`, c.tone)).join('')}</style>${mascotCss(at, character)}${ordered.some(a => a.vendor) ? vendorCss(at) : ''}`,
    `${body}${more ? label('s', shown * COMPACT_STEP + 4, 26, 12, `+${more}`) : ''}
${label('s', W, 26, 12, fmtTokens(t.tokens), END)}${costs.join('')}`,
  )
}

// --- terminal rows ---------------------------------------------------------

export const ctxBar = (pct: number, width: number): string => {
  const filled = Math.round((width * pct) / 100)
  return '█'.repeat(filled) + '░'.repeat(Math.max(0, width - filled))
}

/** `mark` stands before the title of another vendor's run. */
export type Line = { mark?: string; title: string; meta: string; stats: string; pct: number; color: string; first: string; next: string }

const STATUS_WORD = { running: 'running', done: 'completed', failed: 'failed' }

export const agentLine = (row: TreeRow, at: number): Line => {
  const a = row.run
  const isLead = row.childCount > 0
  const { count, progress } = countOf(row)
  const above = row.lines.map(goesOn => (goesOn ? '│ ' : '  ')).join('')
  return {
    mark: a.vendor && '◆ ',
    title: a.description || a.type,
    meta: [roleName(a, isLead), STATUS_WORD[a.status], factsOf(a), a.type, a.vendor || a.status === 'running' ? a.stepNote : ''].filter(Boolean).join(` ${DOT} `),
    stats: [count, statsOf(row, at)].filter(Boolean).join(` ${DOT} `),
    pct: progress === null ? ctxOf(a) : progress * 100,
    color: (a.vendor ? vendorOf(a.vendor) : ROLES[roleOf(a, isLead)]).tone[1],
    first: `${above}${row.isLast ? '└ ' : '├ '}`,
    next: `${above}${row.isLast ? '  ' : '│ '}`,
  }
}

export const mainLine = (m: Main): Line => {
  const { activity, count, progress } = mainText(m)
  return {
    title: m.title,
    meta: `Orchestrator ${DOT} ${m.isRunning ? 'running' : 'idle'} ${DOT} ${activity}`,
    stats: count && progress !== null ? `${count} ${DOT} ${Math.round(progress * 100)}%` : '',
    pct: (progress ?? 0) * 100,
    color: ROLES.orchestrator.tone[1],
    first: '',
    next: '',
  }
}
