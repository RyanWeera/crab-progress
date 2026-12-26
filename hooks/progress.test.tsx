import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { CHARACTERS, ITEM_COLOR, crabCss, crabSvg } from './crab'
import { digSvg } from './dig'
import { IDLE_LOOP_MS, IDLE_SCRIPT, MOVING, autoRatio, isCacheCold, isIcedNow, pickOutfit, roamAt, winPose } from './classify'
import { agentLine, agentSvg, compactHeight, compactSvg, headerHeight, headerSvg, mainOf, mainSvg, outfitFor, roleName, summaryOf, totals, treeRows } from './agents'
import { costOf, makerOf } from './prices'
import { claimCall, companyOf, mergeRuns, parseRun, rowOf, startsRun, vendorOf, vendorSvg } from './vendors'
import { NO_PYTHON_REASON, checkpointPathFrom, dashboardFailed, freshHandoff, handoffFromMessages, isStubCheckpoint, prepareHandoff, type HandoffPort, type Msg } from './to/src/actions.ts'
import { NOT_FOUND, findTokenOptimizerRoot, gather, resetLauncher, type DataIo } from './to/hooks/data.ts'
import { nextUsage } from './usage-file'
import type { AgentRun, Sess } from '../types'

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 4, bodyColumns: 100 } as never } as const
const PROGRESS = 'mcp__crab-progress__progress'
const busy = (p: Partial<Sess>): Sess => ({ busy: true, startedAt: 0, lastActive: 0, doneAt: 0, tools: 0, edits: 0, prompt: '', lastTool: '', end: '', ...p })

test('new poses', () => {
  expect(pickOutfit(busy({ prompt: 'where is the config?', lastTool: 'Grep' }), 1000)).toBe('reading')
  expect(pickOutfit(busy({ prompt: 'write up the readme' }), 1000)).toBe('writing')
  expect(pickOutfit(busy({ busy: false, doneAt: 1_000, end: 'long' }), 2_000)).toBe('crown')
  expect(pickOutfit(busy({ busy: false, doneAt: 1_000, end: 'fail' }), 2_000)).toBe('error')
})

test('every pose in the idle loop draws', () => {
  for (const [pose] of IDLE_SCRIPT) {
    const svg = crabSvg(pose, 0, 0, MOVING.has(pose))
    expect(svg).toContain('<rect')
    expect(svg).toContain(`c-${pose}`)
  }
})

test('every character draws every pose', () => {
  for (const c of CHARACTERS) {
    for (const [pose] of IDLE_SCRIPT) {
      const svg = crabSvg(pose, 0, 0, false, c)
      expect(svg).toContain('<rect')
    }
  }
})

test('/mascot switches the character and remembers it', async ($, on) => {
  mock.store(on)
  mock.clock(on, { now: 1_000_000 })
  const listed = await $.command.run({ command: 'mascot', args: 'list' } as never)
  expect(String((listed as { text?: string }).text)).toContain('frog')
  const done = await $.command.run({ command: 'mascot', args: 'frog' } as never)
  expect(String((done as { text?: string }).text)).toContain('frog')
  const bad = await $.command.run({ command: 'mascot', args: 'dragon' } as never)
  expect(String((bad as { text?: string }).text)).toContain('Unknown')
})

const agent = (p: Partial<AgentRun>): AgentRun => ({
  id: 'a1', type: 'general-purpose', description: 'Demo', model: 'claude-haiku-5-5', status: 'running', startedAt: 0,
  contextTokens: 1000, contextMax: 1_000_000, tokens: 1000, costUsd: 0.01, steps: 1, round: 1, ...p,
})

test('agent rows wear the chosen character and animate', () => {
  for (const c of CHARACTERS) {
    const running = agentSvg(300, treeRows([agent({})])[0]!, 5_000, c, 14)
    if (c !== 'chibi') expect(running).toContain('walk')
    expect(running).toContain('<rect')
  }
  // finished: cheers first, then idles through other poses
  expect(outfitFor(agent({ status: 'done', endedAt: 1_000 }), 2_000)).toBe('done')
  const later = new Set([20_000, 28_000, 36_000, 44_000, 52_000].map(t => outfitFor(agent({ status: 'done', endedAt: 1_000 }), t)))
  expect(later.size).toBeGreaterThan(1)
  // running agents dress for the task, not the model
  expect(outfitFor(agent({ description: 'Fix the login bug' }), 0)).toBe('fixing')
  expect(outfitFor(agent({ description: 'Add a settings page', edits: 2 }), 0)).toBe('coding')
  expect(outfitFor(agent({ description: 'Where is config?', lastTool: 'Grep' }), 0)).toBe('reading')
  expect(outfitFor(agent({ description: 'Review the diff' }), 0)).toBe('cool')
  expect(outfitFor(agent({ description: 'Plan the rollout' }), 0)).toBe('idle')
  expect(outfitFor(agent({ description: 'Fix it', outfit: 'coding' }), 0)).toBe('coding')
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: the agents pane draws`, async ($, on) => {
    mock.clock(on, { now: 1_000_000 })
    const pane = { title: '', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } as never
    const ui = await $.ui.mount({ plugin: 'crab-progress', surface, component: 'Pane', requestId: 'crab-agents', props: pane })
    expect(await ui.find({ text: /No subagents yet/ })).toBeDefined()
    await ui.unmount()
  })
}

const shape = (list: AgentRun[], folded?: string[]): string[] => treeRows(list, folded).map(r => `${'-'.repeat(r.depth)}${r.run.id}`)

test('the tree sets each agent under the one that started it', () => {
  const list = [
    agent({ id: 'old', status: 'done', startedAt: 1 }),
    agent({ id: 'lead', status: 'done', startedAt: 2, costUsd: 1 }),
    agent({ id: 'late', startedAt: 9 }),
    agent({ id: 'b', parentId: 'lead', startedAt: 5, costUsd: 0.5 }),
    agent({ id: 'a', parentId: 'lead', status: 'done', startedAt: 4, costUsd: 0.25 }),
    agent({ id: 'a1', parentId: 'a', status: 'failed', startedAt: 6, costUsd: 0.125 }),
    agent({ id: 'orphan', parentId: 'trimmed', startedAt: 7 }),
  ]
  // A finished lead stays among the live ones while a subagent of it runs.
  expect(shape(list)).toEqual(['lead', '-a', '--a1', '-b', 'orphan', 'late', 'old'])
  const [lead, a, a1, b] = treeRows(list)
  expect(lead).toMatchObject({ childCount: 2, doneCount: 1, treeCost: 1.875, isLive: true, isLast: false, lines: [] })
  expect(a).toMatchObject({ childCount: 1, doneCount: 0, treeCost: 0.375, isLast: false, lines: [true] })
  expect(a1).toMatchObject({ isLast: true, lines: [true, true] })
  expect(b).toMatchObject({ isLast: true, lines: [true], childCount: 0 })
  expect(treeRows(list).at(-1)?.isLive).toBe(false)
  // Folding hides everything beneath, and the row still counts it.
  expect(shape(list, ['lead'])).toEqual(['lead', 'orphan', 'late', 'old'])
  expect(treeRows(list, ['lead'])[0]).toMatchObject({ isFolded: true, childCount: 2, treeCost: 1.875 })
})

test('a cycle of parents still draws every agent once', () => {
  expect(shape([agent({ id: 'self', parentId: 'self' })])).toEqual(['self'])
  const list = [agent({ id: 'x', parentId: 'y' }), agent({ id: 'y', parentId: 'x' }), agent({ id: 'z', parentId: 'y' })]
  expect(shape(list)).toEqual(['x', 'y', '-z'])
})

test('roles come from the type first, then the brief, then the type name', () => {
  const name = (type: string, description = '', lead = false): string => roleName(agent({ type, description }), lead)
  expect(name('task-orchestrator', 'Test it')).toBe('Orchestrator')
  expect(name('general-purpose', 'Fix it', true)).toBe('Orchestrator')
  expect(name('Explore')).toBe('Research')
  expect(name('agent-skills:test-engineer')).toBe('Testing')
  expect(name('code-reviewer', 'Build it')).toBe('Review')
  expect(name('build-error-resolver')).toBe('Build')
  expect(name('general-purpose', 'Fix the latest tests')).toBe('Development')
  expect(name('general-purpose', 'Design the badge, then build it')).toBe('Design')
  expect(name('doc-updater')).toBe('Docs')
  expect(name('statusline-setup')).toBe('Statusline Setup')
})

test('the bar, the percent and the words on a card agree', () => {
  const draw = (list: AgentRun[], width = 760): string => agentSvg(width, treeRows(list)[0]!, 5_000, 'claude', 20)
  const kids = [agent({ id: 'k1', parentId: 'a1', status: 'done' }), agent({ id: 'k2', parentId: 'a1' })]
  expect(draw([agent({}), ...kids])).toContain('1/2 completed')
  expect(draw([agent({}), ...kids])).toContain('50%<')
  // no steps and no subagents: the bar shows context, and claims no percent
  expect(draw([agent({})])).not.toMatch(/completed|\d%</)
  // finished before its last step was reported: 100%, without "2/3" beside it
  const done = draw([agent({ status: 'done', endedAt: 1, stepDone: 2, stepTotal: 3 })])
  expect(done).toContain('100%<')
  expect(done).not.toContain('2/3')

  const s = busy({ prompt: 'Make the  panel a tree' })
  const list = [agent({ status: 'done' }), agent({ id: 'a2' }), agent({ id: 'a3', parentId: 'a2' })]
  const main = mainOf(list, treeRows(list), s, null, 'coding', false)
  expect(main).toMatchObject({ title: 'Make the panel a tree', isRunning: true, childCount: 2, doneCount: 1 })
  const drawn = mainSvg(760, main, 5_000, 'claude', 20)
  expect(drawn).toContain('1/2 completed')
  expect(drawn).toContain('50%<')
  // An explicit plan of the main chat is the better number, for the words as well.
  const planned = mainSvg(760, mainOf(list, treeRows(list), s, { title: 'plan', done: 3, total: 4 }, 'coding', false), 5_000, 'claude', 20)
  expect(planned).toContain('3/4 steps')
  expect(planned).toContain('75%<')
  expect(mainOf([], [], busy({ busy: false }), null, 'idle', false)).toMatchObject({ title: 'Main chat', isRunning: false })
})

test('the drawings stay under the size the app accepts', () => {
  const list = Array.from({ length: 60 }, (_, i) => agent({ id: `a${i}`, parentId: i % 3 ? `a${i - 1}` : undefined, description: 'Cook a very long description '.repeat(20) }))
  for (const c of CHARACTERS) {
    expect(compactSvg(900, list, 5_000, totals(list, 5_000), c).length).toBeLessThan(131_072)
    for (const r of treeRows(list).slice(0, 3)) expect(agentSvg(900, r, 5_000, c, 30).length).toBeLessThan(131_072)
  }
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: a spawn inside a subagent draws under it, folds away, and a resume keeps the row`, async ($, on) => {
    const clock = mock.clock(on, { now: 1_000_000 })
    on('agent.spawn', (_, e) => ({ model: 'claude-opus-5-5', agentId: e.resume?.agentId ?? e.description }) as never)
    on('turn.complete', () => ({ text: '' }) as never)
    const spawn = (description: string, parentAgentId?: string, more = {}): Promise<unknown> =>
      $.agent.spawn({ prompt: 'go', description, subagentType: 'general-purpose', parentAgentId, ...more } as never)
    await spawn('lead')
    await spawn('worker', 'lead')
    await spawn('stray', 'gone')
    const usage = { model: 'claude-opus-5-5', input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
    await $.turn.complete({ agentId: 'worker', reason: 'answer', answer: 'ok', usage } as never)
    await clock.advance(60_000)
    await spawn('worker', undefined, { resume: { agentId: 'worker' } })

    // The panel starts out as an older version stored it, without `folded`.
    const props = { title: '', isFocused: false, bodyColumns: 100, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } as never
    const ui = await $.ui.mount({ plugin: 'crab-progress', surface, component: 'Pane', requestId: 'crab-agents', props })
    const seen = async (): Promise<string[]> => {
      const found = surface === 'desktop' ? (await ui.findAll({ type: 'Svg' })).map(n => String(n.props.alt)) : (await ui.findAll({ type: 'Text' })).filter(n => n.props.bold).map(n => String(n.text))
      return ['lead', 'worker', 'stray'].filter(name => found.some(f => f.startsWith(name))).sort((x, y) => found.findIndex(f => f.startsWith(x)) - found.findIndex(f => f.startsWith(y)))
    }
    expect(await seen()).toEqual(['lead', 'worker', 'stray'])
    if (surface === 'desktop') {
      const worker = (await ui.findAll({ type: 'Svg' })).find(n => String(n.props.alt).startsWith('worker'))
      const source = String(worker?.props.source)
      expect(source).toContain('Running')
      // 1M input tokens before the resume, and the clock still counts from the first start
      expect(source).toContain('$4.00')
      expect(source).toContain('1:00')
      expect(source).toContain('round 2')
    }
    await ui.press({ key: 'fold-lead' })
    expect(await seen()).toEqual(['lead', 'stray'])
    await ui.press({ key: 'fold-lead' })
    expect(await seen()).toEqual(['lead', 'worker', 'stray'])
    await ui.press({ key: 'fold-main' })
    expect(await seen()).toEqual([])
    await ui.unmount()
  })
}

test('the cog opens the settings panel, which switches the mascot and keeps rows of other mods', async ($, on) => {
  mock.store(on)
  mock.clock(on, { now: 1_000_000 })
  // The engine's pane rules with `focus` refused: a new pane is shown, an open one keeps its place.
  let panes: string[] = ['files']
  let shown: string | undefined = 'files'
  on('ui.open', (_, e) => {
    if (!panes.includes(e.id)) {
      panes.push(e.id)
      shown = e.id
    }
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    panes = panes.filter(id => id !== e.id)
    if (shown === e.id) shown = panes.at(-1)
    return { value: undefined }
  })
  on('ui.panes', () => ({ value: panes.map(id => ({ id, title: id, isShown: id === shown, isFocused: false, isPlaced: true })) }))
  on('ui.render', { component: 'Pane', requestId: 'crab-settings' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>row of another mod</Text>
  })
  const band = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', ...BAND })
  await band.press({ key: 'settings' })
  expect(shown).toBe('crab-settings')
  // the person switches to another tab: the cog brings the panel back to the front
  shown = 'files'
  await band.press({ key: 'settings' })
  expect(shown).toBe('crab-settings')
  expect(panes).toEqual(['files', 'crab-settings'])
  await band.unmount()
  const props = { title: '', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } as never
  const ui = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', component: 'Pane', requestId: 'crab-settings', props })
  expect(await ui.find({ text: /row of another mod/ })).toBeDefined()
  await ui.press({ key: 'mascot-frog' })
  expect((await ui.find({ key: 'mascot-frog' }))?.props.variant).toBe('primary')
  await ui.unmount()
})

test('Autonomous answers questions only while it is on, and leaves other tools alone', async ($, on) => {
  mock.store(on)
  mock.clock(on, { now: 1_000_000 })
  on('tool.call', () => ({ result: 'reached the person' }) as never)
  const ask = { tool: 'AskUserQuestion', questions: [{ question: 'Which one?', header: 'Pick', multiSelect: false, options: [{ label: 'A', description: '' }, { label: 'B', description: '' }] }] } as never
  expect(await $.tool.call(ask)).toMatchObject({ result: 'reached the person' })

  const props = { title: '', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } as never
  const ui = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', component: 'Pane', requestId: 'crab-settings', props })
  await ui.press({ key: 'autonomous' })
  expect((await ui.find({ key: 'autonomous' }))?.props.label).toBe('Turn off')
  expect(await $.tool.call(ask)).toMatchObject({
    result: { answers: { 'Which one?': 'You are an autonomous system. Make the best decision based on previous history with the user.' } },
  })
  expect(await $.tool.call({ tool: 'Bash', command: 'ls' } as never)).toMatchObject({ result: 'reached the person' })

  await ui.press({ key: 'autonomous' })
  expect(await $.tool.call(ask)).toMatchObject({ result: 'reached the person' })
  await ui.unmount()
})

test('the dig scene shows the touched files for every character', () => {
  for (const c of CHARACTERS) {
    const svg = digSvg(12_345, ['register.tsx', 'crab.ts'], c)
    expect(svg).toContain('@keyframes path')
    expect(svg).toContain('crab.ts')
  }
})

test('costume changes draw an item from the pocket', () => {
  const svg = crabSvg('changing', 0, 0, false, 'claude', { item: '#6A50AA', age: 300 })
  expect(svg).toContain('c-changing')
  expect(svg).toContain('#6A50AA')
  expect(svg).toContain('animation-delay:-300ms')
  expect(ITEM_COLOR.fixing).toBeDefined()
  // a pose just reached is changing, then settles
  expect(roamAt(0).age).toBeGreaterThanOrEqual(0)
})

const PANE_PROPS = { title: '', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } as never

test('touching a file brings the digging crab into the agents panel, and only then', async ($, on) => {
  mock.clock(on, { now: 5_000_000 })
  on('tool.call', () => ({ result: 'ok' }) as never)
  // the file tree beside the crab reads the cwd and the file system when a file is touched
  on('session.cwd', () => ({ value: 'C:/Users/dev/project' }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('process.run', () => ({ value: { stdout: '', stderr: '', exitCode: 0 } }) as never)
  on('fs.stat', () => {
    throw new Error('no such file')
  })
  const dug = async (): Promise<boolean> => {
    const ui = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', component: 'Pane', requestId: 'crab-agents', props: PANE_PROPS })
    const sources = (await ui.findAll({ type: 'Svg' })).map(s => String(s.props.source))
    await ui.unmount()
    return sources.some(s => s.includes('@keyframes path'))
  }
  expect(await dug()).toBe(false)
  await $.tool.call({ tool: 'Read', file_path: 'C:\\Users\\dev\\project\\register.tsx' } as never)
  expect(await dug()).toBe(true)
})

test('the merged file tree pane draws, wears the crab icon, and the crab works inside the rows while files are touched', async ($, on) => {
  mock.clock(on, { now: 5_000_000 })
  mock.env(on, { HOME: '/home/dev', USERPROFILE: 'C:\\Users\\dev' })
  on('tool.call', () => ({ result: 'ok' }) as never)
  on('session.cwd', () => ({ value: '/home/dev/project' }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('process.run', () => ({ value: { stdout: '', stderr: '', exitCode: 0 } }) as never)
  on('fs.stat', () => ({ value: { kind: 'dir', size: 0, mtimeMs: 1, isLink: false } }) as never)
  on('fs.list', () =>
    ({
      value: ['crab.ts', 'dig.ts', 'agents.ts', 'classify.ts', 'register.tsx'].map(name => ({ name, kind: 'file', size: 10, mtimeMs: 1, isLink: false })),
    }) as never,
  )
  const look = async (): Promise<{ icon: boolean; dig: unknown; tall: unknown }> => {
    const ui = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', component: 'Pane', requestId: 'filetree', props: PANE_PROPS })
    const icon = (await ui.findAll({ type: 'Svg' })).some(s => String(s.props.source).includes('c-stroll') || String(s.props.source).includes('c-idle'))
    const client = (await ui.findAll({ type: 'Client' })).find(c => String((c.props as { module?: string }).module).includes('ft-rows'))
    const p = (client?.props as { props?: { dig?: unknown; tall?: unknown } } | undefined)?.props
    await ui.unmount()
    return { icon, dig: p?.dig, tall: p?.tall }
  }
  const before = await look()
  expect(before.icon).toBe(true)
  expect(before.tall).toBe(true)
  expect(before.dig).toBeUndefined()
  await $.tool.call({ tool: 'Edit', file_path: '/home/dev/project/crab.ts' } as never)
  const after = await look()
  const dig = after.dig as { rows: number[] } | undefined
  expect(dig).toBeDefined()
  expect(dig?.rows.length).toBe(3)
})
test('a big jump in the bar sends him sprinting', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  await $.tool.call({ tool: PROGRESS, title: 'Demo', total: 4, done: 0 } as never)
  await $.tool.call({ tool: PROGRESS, title: 'Demo', total: 4, done: 1 } as never)
  const ui = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', ...BAND })
  const svgs = await ui.findAll({ type: 'Svg' })
  expect(String(svgs[0]?.props.source)).toContain('c-run')
  await ui.unmount()
})

test('/clear keeps the mascot and plays a banner that goes away', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.store(on)
  mock.env(on, {})
  on('classic.SessionStart', () => ({}) as never)
  // the file tree starts over on the same event
  on('session.cwd', () => ({ value: '/p' }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('process.run', () => ({ value: { stdout: '', stderr: '', exitCode: 1 } }) as never)
  on('fs.list', () => ({ value: [] }))
  // The engine's /clear: every value the mod set so far is gone, and the classic event follows.
  const gone = new Set<string>()
  on('state.get', (_, e, next) => (gone.has(e.key) ? { value: { value: undefined, version: 0 } } : next(e)) as never)
  on('state.set', (_, e, next) => {
    gone.delete(e.key)
    return next(e)
  })
  on('command.run', { command: 'clear' }, () => {
    for (const key of ['char', 'fx']) gone.add(key)
    return { text: '' } as never
  })
  await $.command.run({ command: 'mascot', args: 'frog' } as never)
  await $.command.run({ command: 'clear', args: '' } as never)
  await $.classic.SessionStart({ source: 'clear' } as never)
  const has = async () => {
    const ui = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', ...BAND })
    const found = (await ui.findAll({ type: 'Svg' })).some(s => String(s.props.source).includes('@keyframes a{'))
    await ui.unmount()
    return found
  }
  expect(await has()).toBe(true)
  await clock.advance(5_000)
  expect(await has()).toBe(false)
  const settings = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', component: 'Pane', requestId: 'crab-settings', props: PANE_PROPS })
  expect((await settings.find({ key: 'mascot-frog' }))?.props.variant).toBe('primary')
  await settings.unmount()
})

test('/agents-info brings a panel behind another tab to the front, and closes one that shows', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  // As the desktop app has them: a new pane comes to the front, an open one keeps its place.
  let panes = ['crab-agents', 'filetree']
  let shown: string | undefined = 'filetree'
  on('ui.open', (_, e) => {
    if (!panes.includes(e.id)) {
      panes.push(e.id)
      shown = e.id
    }
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    panes = panes.filter(id => id !== e.id)
    if (shown === e.id) shown = panes.at(-1)
    return { value: undefined }
  })
  on('ui.panes', () => ({ value: panes.map(id => ({ id, title: id, isShown: id === shown, isFocused: false, isPlaced: true })) }))
  const toggle = async () => (await $.command.run({ command: 'agents-info', args: '' } as never)).text
  expect(await toggle()).toBe('Agents panel opened.')
  expect(shown).toBe('crab-agents')
  expect(await toggle()).toBe('Agents panel closed.')
  expect(panes).toEqual(['filetree'])
})

test('/filetree refuses a path that is no folder and keeps the tree', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  mock.env(on, {})
  const titles: string[] = []
  on('session.cwd', () => ({ value: '/p' }) as never)
  on('session.surfaces', () => ({ value: ['desktop'] }) as never)
  on('ui.open', (_, e) => {
    titles.push(String(e.title))
    return { value: { isPlaced: true } }
  })
  on('process.run', () => ({ value: { stdout: '', stderr: '', exitCode: 1 } }) as never)
  on('fs.list', () => ({ value: [] }))
  on('fs.stat', (_, e) => {
    if (e.path.endsWith('nope')) throw new Error('no such file')
    return { value: { kind: e.path.endsWith('a.ts') ? 'file' : 'dir', size: 0, mtimeMs: 1, isLink: false } } as never
  })
  const show = async (args: string) => (await $.command.run({ command: 'filetree', args } as never)).text
  expect(await show('src')).toBe('File tree on /p/src.')
  expect(await show('nope')).toBe('No folder at /p/nope.')
  expect(await show('a.ts')).toBe('No folder at /p/a.ts.')
  expect(titles).toEqual(['Files: src'])
  expect(await show('')).toContain('File tree on /p (follows the cwd)')
})

test('/compact puts him in a bulldozer that squashes the bar, in every character', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const kept = [{ role: 'user', text: 'hi', toolUses: [], toolResults: [] }]
  on('session.compact', { trigger: 'manual' }, () => ({ messages: kept }) as never)
  await $.session.compact({ trigger: 'manual', messages: kept } as never)
  const ui = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', ...BAND })
  const src = String((await ui.findAll({ type: 'Svg' }))[0]?.props.source)
  expect(src).toContain('c-dozer')
  expect(src).toContain('compacting')
  await ui.unmount()
  for (const c of CHARACTERS) expect(crabSvg('dozer', 0, 0, false, c)).toContain('c-dozer')
})

test('a Remote Control view only idles: no progress, no percent', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  await $.tool.call({ tool: PROGRESS, title: 'Demo', total: 4, done: 3 } as never)
  const ui = await $.ui.mount({ plugin: 'crab-progress', surface: 'mobile', ...BAND })
  const src = String((await ui.findAll({ type: 'Svg' }))[0]?.props.source)
  expect(src).toContain('<rect')
  expect(src).not.toContain('class="fill"')
  expect(src).not.toContain('<text')
  expect(src).not.toContain('class="c-drive')
  await ui.unmount()
})

// The engine's record of the Agents pane: absent, waiting unseen, or placed. `opens` counts the calls.
type Seat = { pane?: 'waiting' | 'placed'; opens: number }
const seatAgents = (on: Parameters<TestBody>[1], seat: Seat): void => {
  on('ui.open', (_, e) => {
    if (e.id === 'crab-agents') {
      seat.pane = 'placed'
      seat.opens += 1
    }
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    if (e.id === 'crab-agents') seat.pane = undefined
    return { value: undefined }
  })
  on('ui.panes', () => ({ value: seat.pane ? [{ id: 'crab-agents', title: 'Agents', isShown: true, isFocused: false, isPlaced: seat.pane === 'placed' }] : [] }))
}

for (const surface of ['desktop', 'vscode'] as const) {
  test(`${surface}: the band offers the agents panel only while no view shows it and an agent runs`, async ($, on) => {
    const clock = mock.clock(on, { now: 1_000_000 })
    const seat: Seat = { pane: 'placed', opens: 0 }
    seatAgents(on, seat)
    on('agent.spawn', (_, e) => ({ model: 'claude-opus-5-5', agentId: e.description }) as never)
    on('turn.complete', () => ({ text: '' }) as never)
    const band = await $.ui.mount({ plugin: 'crab-progress', surface, ...BAND })
    const offer = async (): Promise<unknown> => (await band.find({ key: 'show-agents' }))?.props.label

    // Closed with no agent at work: as before.
    await $.command.run({ command: 'agents-info', args: '' } as never)
    expect(seat.pane).toBeUndefined()
    expect(await offer()).toBeUndefined()
    await $.command.run({ command: 'agents-info', args: '' } as never)
    expect(seat.pane).toBe('placed')

    for (const description of ['one', 'two']) await $.agent.spawn({ prompt: 'go', description, subagentType: 'general-purpose' } as never)
    expect(await offer()).toBeUndefined()

    // The person closes it on one computer: every band shows the way back at once.
    await $.command.run({ command: 'agents-info', args: '' } as never)
    await clock.advance(100)
    expect(await offer()).toBe('2 agents running \u00b7 Show')
    await $.turn.complete({ agentId: 'one', reason: 'answer', answer: 'ok' } as never)
    await clock.advance(100)
    expect(await offer()).toBe('1 agent running \u00b7 Show')
    await band.press({ key: 'show-agents' })
    await clock.advance(100)
    expect(seat.pane).toBe('placed')
    expect(await offer()).toBeUndefined()
    await band.unmount()

    // Open, but waiting for a view that has room.
    seat.pane = 'waiting'
    const other = await $.ui.mount({ plugin: 'crab-progress', surface, ...BAND })
    expect((await other.find({ key: 'show-agents' }))?.props.label).toBe('1 agent running \u00b7 Show')
    await $.command.run({ command: 'agents-info', args: '' } as never)
    expect(seat.pane).toBe('placed')
    await other.unmount()
    const phone = await $.ui.mount({ plugin: 'crab-progress', surface: 'mobile', ...BAND })
    seat.pane = undefined
    expect(await phone.find({ key: 'show-agents' })).toBeUndefined()
    await phone.unmount()
  })
}

test('a second computer that joins gets a lost agents panel back, and never one the person closed', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  mock.store(on)
  mock.env(on, {})
  const seat: Seat = { opens: 0 }
  seatAgents(on, seat)
  on('session.start', (_, e) => ({ cwd: e.cwd }) as never)
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  on('session.cwd', () => ({ value: '/p' }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('tool.register', () => ({ value: undefined }) as never)
  on('process.run', () => ({ value: { stdout: '', stderr: '', exitCode: 1 } }) as never)
  on('fs.list', () => ({ value: [] }))
  await $.session.start({ cwd: '/p', surface: 'desktop', isInteractive: true } as never)
  expect(seat).toEqual({ pane: 'placed', opens: 1 })
  const join = (surface: 'desktop' | 'mobile' = 'desktop') => $.session.attach({ surface, clientId: 'laptop-2' })

  // Open, or waiting for the engine to seat it: left alone, so that it does not come before other tabs.
  expect(await join()).toEqual({ clientId: 'laptop-2' })
  seat.pane = 'waiting'
  await join()
  expect(seat.opens).toBe(1)

  // The engine dropped it, which raises no `ui.close` here.
  seat.pane = undefined
  await join('mobile')
  expect(seat.pane).toBeUndefined()
  await join()
  expect(seat).toEqual({ pane: 'placed', opens: 2 })

  const toggle = () => $.command.run({ command: 'agents-info', args: '' } as never)
  await toggle()
  await join()
  expect(seat).toEqual({ pane: undefined, opens: 2 })
  // Opened again by the person, it counts as open once more.
  await toggle()
  seat.pane = undefined
  await join()
  expect(seat).toEqual({ pane: 'placed', opens: 4 })
})

test('hitting 100% in steps never pants: the car, then the win', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  await $.tool.call({ tool: PROGRESS, title: 'Demo', total: 20, done: 0 } as never)
  await $.tool.call({ tool: PROGRESS, title: 'Demo', total: 20, done: 8 } as never)
  await $.tool.call({ tool: PROGRESS, title: 'Demo', total: 20, done: 12 } as never)
  await $.tool.call({ tool: PROGRESS, title: 'Demo', total: 20, done: 20 } as never)
  const ui = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', ...BAND })
  const src = String((await ui.findAll({ type: 'Svg' }))[0]?.props.source)
  expect(src).toContain('c-drive')
  expect(src).not.toContain('class="c-pant')
  await ui.unmount()
})

test('a huge jump in the bar puts him in a car', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  await $.tool.call({ tool: PROGRESS, title: 'Demo', total: 4, done: 0 } as never)
  await $.tool.call({ tool: PROGRESS, title: 'Demo', total: 4, done: 3 } as never)
  const ui = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', ...BAND })
  const svgs = await ui.findAll({ type: 'Svg' })
  expect(String(svgs[0]?.props.source)).toContain('c-drive')
  await ui.unmount()
})

test('victory pose follows how the turn went', () => {
  const done = (p: Partial<Sess>): Sess => busy({ busy: false, doneAt: 5_000, ...p })
  expect(winPose(done({}), 0.4, true)).toBe('exitCar')
  expect(winPose(done({}), 0.2, true)).toBe('medal')
  expect(winPose(done({ edits: 2 }), 0, false)).toBe('winCode')
  expect(winPose(done({ prompt: 'fix the bug' }), 0, false)).toBe('winFix')
  expect(winPose(done({ lastTool: 'Read' }), 0, false)).toBe('winRead')
  expect(winPose(done({ prompt: 'write the readme' }), 0, false)).toBe('winWrite')
  expect(winPose(done({ prompt: 'what is this?' }), 0, false)).toBe('done')
})

test('every character gets its own victory flourish and the car stays parked', () => {
  for (const name of CHARACTERS) {
    expect(crabSvg('medal', 0, 0, false, name)).toContain(`vc-${name}`)
  }
  const svg = crabSvg('exitCar', 0, 0)
  expect(svg).toContain('class="car"')
  expect(svg.indexOf('class="body"')).toBeLessThan(svg.indexOf('class="car"'))
  expect(crabSvg('drive', 0, 0)).not.toContain('class="win')
})

test('the beat between the run and the victory has its own drawing, and is not a win', () => {
  const park = crabSvg('park', 0, 0)
  expect(park).toContain('c-park')
  expect(park).toContain('class="car"')
  expect(park).not.toContain('class="win')
  const brace = crabSvg('brace', 0, 0)
  expect(brace).toContain('c-brace')
  expect(brace).not.toContain('class="win')
  expect(crabCss(0)).toContain('.c-park .body')
  expect(crabCss(0)).toContain('.c-brace .body')
})

test('a cold cache band freezes him', () => {
  const band = { type: 'Box', props: { children: [{ type: 'Text', props: { children: [' cache-tax · ', { type: 'Text', props: { color: '#d97757', children: ['cold'] } }, ' · keepwarm 5h left'] } }] } }
  expect(isCacheCold(band)).toBe(true)
  expect(isCacheCold(JSON.parse(JSON.stringify(band).replace('"cold"', '"warm"')))).toBe(false)
  expect(isCacheCold(null)).toBe(false)
  expect(isIcedNow(null, 1000, 1000 + 3_600_000)).toBe(true)
  expect(isIcedNow(null, 1000, 1000 + 60_000)).toBe(false)
  expect(isIcedNow(null, 0, 9e9)).toBe(false)
  expect(isIcedNow(JSON.parse(JSON.stringify(band).replace('"cold"', '"warm"')), 1000, 9e9)).toBe(false)
  expect(crabSvg('frozen', 0, 0)).toContain('class="ice"')
})

test('pose switches settle with a squash-and-stretch', () => {
  const svg = crabSvg('fixing', 0, 0, false, 'claude', undefined, 120)
  expect(svg).toContain('class="pop"')
  expect(svg).toContain('animation-delay:-120ms')
  expect(crabSvg('fixing', 0, 0, false, 'claude', undefined, 900)).not.toContain('class="pop"')
  expect(crabSvg('changing', 0, 0, false, 'claude', { item: '#000', age: 0, dest: 'face' })).toContain('--tx:-9px')
})

test('roaming loops without teleporting', () => {
  const loop = IDLE_LOOP_MS
  expect(Math.abs(roamAt(0).x - roamAt(loop).x)).toBeLessThan(1e-9)
  for (let t = 0; t < loop; t += 500) {
    const a = roamAt(t).x
    expect(Math.abs(roamAt(t + 500).x - a)).toBeLessThan(0.1)
    expect(a).toBeGreaterThanOrEqual(0)
    expect(a).toBeLessThanOrEqual(1)
  }
})

test('outfit follows the task', () => {
  expect(pickOutfit(busy({ prompt: 'fix the login bug' }), 1000)).toBe('fixing')
  expect(pickOutfit(busy({ prompt: 'add a settings page' }), 1000)).toBe('coding')
  expect(pickOutfit(busy({ prompt: 'what is this?', edits: 2 }), 1000)).toBe('coding')
  expect(pickOutfit(busy({ prompt: 'what is this?' }), 1000)).toBe('working')
  expect(pickOutfit(busy({ prompt: 'fix it', startedAt: 0 }), 3 * 60_000)).toBe('chef')
  expect(pickOutfit(busy({ tools: 30 }), 1000)).toBe('chef')
})

test('outfit when not busy', () => {
  const s = busy({ busy: false, lastActive: 1_000, doneAt: 1_000 })
  expect(pickOutfit(s, 2_000)).toBe('done')
  expect(pickOutfit(s, 60_000)).toBe('idle')
  expect(pickOutfit(s, 10 * 60_000)).toBe('sleeping')
})

test('auto progress rises with tools and never reaches 100% while busy', () => {
  const a = autoRatio(busy({ tools: 1 }), 0)
  const b = autoRatio(busy({ tools: 10 }), 0)
  expect(b).toBeGreaterThan(a)
  expect(autoRatio(busy({ tools: 500 }), 0)).toBeLessThanOrEqual(0.95)
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: explicit progress shows on the band`, async ($, on) => {
    mock.clock(on, { now: 1_000_000 })
    expect(await $.tool.call({ tool: PROGRESS, title: 'Demo', total: 4, done: 3 } as never)).toMatchObject({ result: 'ok: 75%' })
    const ui = await $.ui.mount({ plugin: 'crab-progress', surface, ...BAND })
    // Desktop: the crab's progress row plus the Token Optimizer marks and icons drawn beneath it.
    const svgs = (await ui.findAll({ type: 'Svg' })).length
    expect(surface === 'desktop' ? svgs > 1 : svgs === 0).toBe(true)
    await ui.unmount()
  })
}

test('the desktop task list (update_plan) sets the bar: 1 of 4 done fills a quarter, advance fills half', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  on('tool.call', async () => ({ result: 'ok' }))
  const alt = async (): Promise<string> => {
    const ui = await $.ui.mount({ plugin: 'crab-progress', surface: 'desktop', ...BAND })
    const text = JSON.stringify(await ui.findAll({ type: 'Svg' }))
    await ui.unmount()
    return text
  }
  const items = [{ status: 'completed' }, { status: 'in_progress' }, { status: 'pending' }, { status: 'pending' }]
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', items } as never)
  expect(await alt()).toContain('to{width:174px}')
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', advance: true } as never)
  expect(await alt()).toContain('to{width:347px}')
})

test('input outside the schema is clamped', async ($, on) => {
    mock.clock(on, { now: 1_000_000 })
  expect(await $.tool.call({ tool: PROGRESS, total: 1e9, done: -5 } as never)).toMatchObject({ result: 'ok: 0%' })
})

test('waiting on the user draws a question bubble and waves, in every character', () => {
  const ask = crabSvg('ask', 0, 0)
  expect(ask).toContain('c-ask')
  expect(ask).toContain('class="qb"')
  expect(ask).toContain('class="wv"')
  expect(ask).not.toContain('class="win')
  expect(crabCss(0)).toContain('.c-ask .qb')
  for (const c of CHARACTERS) expect(crabSvg('ask', 0, 0, false, c)).toContain('c-ask')
})

test('running a command gets its own console, one for Bash and one for PowerShell', () => {
  const shell = crabSvg('shell', 0, 0)
  const pwsh = crabSvg('pwsh', 0, 0)
  expect(shell).toContain('c-shell')
  expect(pwsh).toContain('c-pwsh')
  expect(shell).toContain('class="cur"')
  expect(shell).not.toEqual(pwsh)
  expect(shell).not.toContain('c-ask')
  expect(crabCss(0)).toContain('.c-shell .sc1')
  expect(crabCss(0)).toContain('.c-pwsh .sc1')
  for (const c of CHARACTERS) {
    expect(crabSvg('shell', 0, 0, false, c)).toContain('c-shell')
    expect(crabSvg('pwsh', 0, 0, false, c)).toContain('c-pwsh')
  }
})

test('without Token Optimizer, Start fresh builds its hand-off from the conversation', () => {
  const msgs: Msg[] = [
    { role: 'user', text: '<system-reminder>not a prompt</system-reminder>', toolUses: [] },
    { role: 'user', text: 'fix the login bug, token=abcdef123456', toolUses: [] },
    {
      role: 'assistant',
      text: 'We decided to keep the old API. Done.',
      toolUses: [
        { tool: 'Edit', input: { file_path: 'src/login.ts' } },
        { tool: 'Read', input: { file_path: 'src/other.ts' } },
      ],
    },
  ]
  const result = handoffFromMessages(msgs, { sessionId: 'abcdef12-3456', cwd: '/p', now: 0 })
  if (!result.ok) throw new Error(result.reason)
  const { text } = result.handoff
  expect(text).toContain('session abcdef12')
  expect(text).toContain('Active task: fix the login bug, token=[redacted]')
  expect(text).not.toContain('abcdef123456')
  expect(text).toContain('- src/login.ts')
  expect(text).not.toContain('src/other.ts')
  expect(text).toContain('- We decided to keep the old API.')
  expect(text).not.toContain('not a prompt')
  expect(result.handoff).toMatchObject({ fromSessionId: 'abcdef12-3456', cwd: '/p', createdAt: 0 })
  expect(result.handoff.checkpointPath).toBe(undefined)
  expect(handoffFromMessages([], { sessionId: 's', cwd: '/p', now: 0 })).toEqual({ ok: false, reason: 'the session had nothing to save' })
})

test('the band reads its grade from Token Optimizer and its savings from measure.py status-bar', async () => {
  resetLauncher()
  const sid = 'abcd1234ef'
  const NOW = 60_000_000
  const install = '/h/.claude/plugins/cache/alexgreensh-token-optimizer/token-optimizer/5.13.73'
  const scripts = `${install}/skills/token-optimizer/scripts`
  const cache = `/h/.claude/plugins/data/token-optimizer-alexgreensh-token-optimizer/token-optimizer/quality-cache-${sid}.json`
  const files: Record<string, string> = {
    '/h/.claude/plugins/installed_plugins.json': JSON.stringify({
      plugins: { 'token-optimizer@alexgreensh-token-optimizer': [{ installPath: install, lastUpdated: '2026-11-20T00:00:00Z' }] },
    }),
    [cache]: JSON.stringify({
      score: 60, grade: 'C', resource_health: 60, resource_health_grade: 'C',
      top_drag: { key: 'stale_reads', label: 'stale file reads', points: 12 },
      tool_calls: 12, compactions: 1, fill_pct: 42, last_checkpoint_epoch: 5000,
    }),
  }
  const mtimes: Record<string, number> = { [cache]: NOW - 3600_000 }
  const exists = new Set([`${scripts}/measure.py`, `${install}/hooks/module_runner.py`])
  const runs: string[][] = []
  const statusJson = JSON.stringify({
    schema: 1, session_id: sid,
    savings: { unit: 'tokens', session_tokens: 900, total_30d_tokens: 4000, daily: [{ date: '2026-11-19', tokens: 3100 }, { date: '2026-11-20', tokens: 900 }] },
    savings_state: 'fresh', savings_reason: null, last_request_epoch: 59_000, cache_lifetime: '1h',
    compactWindow: { tokens: null, source: 'model default' }, last_checkpoint_epoch: 5000, earlier_checkpoint: null, compactions: 1,
  })
  const io = (id: string): DataIo => ({
    now: async () => NOW,
    sessionId: async () => id,
    cwd: async () => '/p',
    envHome: async () => '/h',
    envUserProfile: async () => undefined,
    usage: async () => null,
    list: async path => (path === '/h/.claude/plugins/data' ? [{ name: 'token-optimizer-alexgreensh-token-optimizer' }] : []),
    stat: async path => {
      if (path in files || exists.has(path)) return { kind: 'file', mtimeMs: mtimes[path] ?? NOW }
      throw new Error('ENOENT')
    },
    read: async path => {
      if (path in files) return files[path]!
      throw new Error('ENOENT')
    },
    run: async argv => {
      runs.push(argv)
      if (argv.includes('git')) return { exitCode: 1, stdout: '' }
      return { exitCode: 0, stdout: argv.includes('status-bar') ? statusJson : '' }
    },
  })
  const s = await gather(io(sid), null, { savings: true })
  expect(s.quality).toMatchObject({ score: 60, grade: 'C', drag: 'stale file reads', compactions: 1 })
  expect(s.savings).toMatchObject({ sessionTokens: 900, last30Tokens: 4000 })
  expect(s.savingsState).toBe('fresh')
  expect(s.checkpointEpoch).toBe(5000)
  const call = runs.find(a => a.includes('status-bar'))!
  expect(call.slice(-7)).toEqual([`${install}/hooks/module_runner.py`, scripts, 'measure', 'status-bar', '--session', sid, '--json'])
  // A file caught mid-write keeps what the band knew.
  files[cache] = '{"score": 8'
  expect((await gather(io(sid), s, { savings: true })).quality).toMatchObject({ score: 60, grade: 'C' })
  // A grade written more than 6 hours ago is not shown.
  files[cache] = JSON.stringify({ resource_health: 90, resource_health_grade: 'S' })
  mtimes[cache] = NOW - 7 * 3600_000
  expect((await gather(io(sid), null, { savings: true })).quality).toBe(null)
  mtimes[cache] = NOW - 3600_000
  expect((await gather(io(sid), null, { savings: true })).quality).toMatchObject({ score: 90, grade: 'S' })
  // No cache for this session: no grade.
  expect((await gather(io('ffff0000aa'), null)).quality).toBe(null)
  // measure.py is run only from the installed plugin's own folder: an entry pointing anywhere
  // else, or climbing out with `..`, is never run, and without an install the band says so.
  for (const installPath of ['/elsewhere/token-optimizer', '/h/.claude/plugins/../../evil', '/h/.claude/skills/token-optimizer']) {
    files['/h/.claude/plugins/installed_plugins.json'] = JSON.stringify({ plugins: { 'token-optimizer@m': [{ installPath }] } })
    exists.add(`${installPath}/skills/token-optimizer/scripts/measure.py`)
    expect(await findTokenOptimizerRoot(io(sid), '/h')).toBe(null)
  }
  delete files['/h/.claude/plugins/installed_plugins.json']
  expect((await gather(io(sid), null, { savings: true })).savingsReason).toBe(NOT_FOUND)
  expect(dashboardFailed({ exitCode: 0, stdout: 'Dashboard: /h/x.html' })).toBe(false)
  expect(dashboardFailed({ exitCode: 0, stdout: '  Could not auto-open browser. Open manually:' })).toBe(true)
  expect(dashboardFailed(null)).toBe(true)
})

test("Start fresh uses Token Optimizer's checkpoint and lean resume, and falls back when they fail", async () => {
  const input = { sessionId: 'abcdef12-3456', transcriptPath: '/t.jsonl', cwd: '/p', now: 0 }
  const real = `# Checkpoint\n\n${'Working on the login bug; next step is the token refresh. '.repeat(6)}`
  const ok = (over: Partial<{ capture: string; file: string; lean: string; leanExit: number; throwRun: Error }> = {}) => {
    const runs: { args: string[]; stdin?: string }[] = []
    const port: HandoffPort = {
      run: async (args, stdin) => {
        runs.push({ args, stdin })
        if (over.throwRun) throw over.throwRun
        if (args[0] === 'compact-capture') return { exitCode: 0, stdout: over.capture ?? '[Token Optimizer] Checkpoint saved: /cp/one.md\n' }
        return { exitCode: over.leanExit ?? 0, stdout: over.lean ?? 'Resume: the login bug.\n' }
      },
      read: async () => over.file ?? real,
    }
    return { port, runs }
  }

  expect(checkpointPathFrom('noise\n[Token Optimizer] Checkpoint saved: /cp/one.md  \n')).toBe('/cp/one.md')
  expect(checkpointPathFrom('nothing saved')).toBe(null)
  expect(isStubCheckpoint('# Checkpoint\nNo transcript data available\n')).toBe(true)
  expect(isStubCheckpoint(`${real}\nNo transcript data available`)).toBe(false)
  expect(isStubCheckpoint(real)).toBe(false)

  const good = ok()
  const r = await prepareHandoff(good.port, input)
  expect(r).toEqual({ ok: true, handoff: { fromSessionId: input.sessionId, cwd: '/p', checkpointPath: '/cp/one.md', text: 'Resume: the login bug.', createdAt: 0 } })
  expect(good.runs[0]?.args).toEqual(['compact-capture', '--trigger', 'start-fresh', '--budget-seconds', '25'])
  expect(JSON.parse(good.runs[0]?.stdin ?? '{}')).toEqual({ session_id: input.sessionId, transcript_path: '/t.jsonl' })
  expect(good.runs[1]?.args).toEqual(['resume-lean', input.sessionId, '--print'])
  expect(await prepareHandoff(ok({ capture: 'no path' }).port, input)).toEqual({ ok: false, reason: 'the checkpoint could not be saved' })
  expect(await prepareHandoff(ok({ file: 'No transcript data available' }).port, input)).toEqual({ ok: false, reason: 'the checkpoint came out empty' })
  expect(await prepareHandoff(ok({ leanExit: 1 }).port, input)).toEqual({ ok: false, reason: 'the hand-off text came out empty' })
  const noPython = Object.assign(new Error('python launcher not found'), { name: 'PythonNotFoundError' })
  expect(await prepareHandoff(ok({ throwRun: noPython }).port, input)).toEqual({ ok: false, reason: NO_PYTHON_REASON })

  const msgs: Msg[] = [{ role: 'user', text: 'fix the login bug', toolUses: [] }]
  // Token Optimizer worked: its hand-off, and the messages are never read.
  let read = 0
  const messages = async () => {
    read += 1
    return msgs
  }
  expect(await freshHandoff(ok().port, messages, input)).toMatchObject({ ok: true, handoff: { checkpointPath: '/cp/one.md' } })
  expect(read).toBe(0)
  // Its capture failed: the hand-off is built from the conversation instead.
  const fallback = await freshHandoff(ok({ file: 'No transcript data available' }).port, messages, input)
  if (!fallback.ok) throw new Error(fallback.reason)
  expect(fallback.handoff.checkpointPath).toBe(undefined)
  expect(fallback.handoff.text).toContain('Active task: fix the login bug')
  expect(await freshHandoff(ok({ throwRun: new Error('boom') }).port, messages, input)).toMatchObject({ ok: true })
  // No Python 3 is reported, not papered over.
  expect(await freshHandoff(ok({ throwRun: noPython }).port, messages, input)).toEqual({ ok: false, reason: NO_PYTHON_REASON })
  // Not installed: straight to the messages; unreadable messages stop it.
  expect(await freshHandoff(null, messages, input)).toMatchObject({ ok: true })
  expect(await freshHandoff(null, async () => null, input)).toEqual({ ok: false, reason: 'the conversation could not be read' })
  expect(await freshHandoff(ok({ capture: 'x' }).port, async () => null, input)).toEqual({ ok: false, reason: 'the checkpoint could not be saved' })
})

// --- the 5-hour limit for programs outside the mod ---

const five = (percentUsed: number, resetsAt = 20_000_000) => [{ kind: 'five_hour', percentUsed, resetsAt: new Date(resetsAt).toISOString() }]

test('the limit file changes only for news: not for the same value, a late answer, an older window or a missing figure', () => {
  const at = 9_000_000
  const has = (percent: number, resetsAt = 20_000_000) => JSON.stringify({ fiveHour: { percent, resetsAt }, at: at - 1 })
  expect(nextUsage(null, five(91.5), at)).toBe('{"fiveHour":{"percent":91.5,"resetsAt":20000000},"at":9000000}')
  for (const bad of ['', '{"fiveHour":{"per', 'null', '{"fiveHour":{"percent":"91"}}']) expect(nextUsage(bad, five(91), at)).toContain('"percent":91')
  expect(nextUsage(has(91), five(91), at)).toBe(null)
  expect(nextUsage(has(91), five(90), at)).toBe(null)
  expect(nextUsage(has(91), five(92), at)).toContain('"percent":92')
  // A much lower figure is real (another plan); so is a low one in a new window.
  expect(nextUsage(has(91), five(20), at)).toContain('"percent":20')
  expect(nextUsage(has(91), five(90, 38_000_000), at)).toContain('"percent":90')
  expect(nextUsage(has(3, 38_000_000), five(99), at)).toBe(null)
  expect(nextUsage(null, five(99, at - 1), at)).toBe(null)
  expect(nextUsage(null, [{ kind: 'five_hour', percentUsed: 0 }], at)).toBe(null)
  expect(nextUsage(null, [{ ...five(95)[0]!, kind: 'seven_day' }], at)).toBe(null)
})

test('a measured change of the limit is written once, with no session id', async ($, on) => {
  mock.clock(on, { now: 9_000_000 })
  mock.env(on, { LOCALAPPDATA: 'C:/Data' })
  const writes: { path: string; text: string }[] = []
  on('fs.read', () => {
    const last = writes[writes.length - 1]
    if (!last) throw new Error('ENOENT')
    return { value: last.text } as never
  })
  on('fs.write', (_, e) => {
    writes.push({ path: e.path.replace(/\\/g, '/'), text: e.text })
    return { value: undefined } as never
  })
  on('session.measure', (_, e) => ({ changed: e.changed }) as never)
  const measure = (percent: number, changed: string[]) => $.session.measure({ context: { window: 1 }, rateLimits: five(percent), changed } as never)
  await measure(90, ['context'])
  expect(writes).toEqual([])
  await measure(90, ['context', 'rateLimits'])
  await measure(90, ['rateLimits'])
  await measure(92, ['rateLimits'])
  expect(writes).toEqual([90, 92].map(percent => ({ path: 'C:/Data/ai-workers/claude-usage.json', text: `{"fiveHour":{"percent":${percent},"resetsAt":20000000},"at":9000000}` })))
})

// --- external agents (ai-workers) ---

const T0 = 9_000_000
const runFile = (p: Record<string, unknown> = {}): string =>
  JSON.stringify({
    id: 'r1', session: 'sess-1', provider: 'deepseek', model: 'deepseek-reasoner-v4', task: 'Review the parser', mode: 'ask', status: 'running',
    startedAt: T0, updatedAt: T0, endedAt: null, tokensIn: 40_000, tokensOut: 2_000, costUsd: 0.12, steps: 7, note: 'reading parse.ts', pid: 1, exit: null, ...p,
  })
const parsed = (p: Record<string, unknown> = {}, at = T0): AgentRun => rowOf(parseRun('r1', runFile(p), at)!, at)
const card = (a: AgentRun, width = 760, at = T0, character: (typeof CHARACTERS)[number] = 'claude'): string => agentSvg(width, treeRows([a])[0]!, at, character, 20)

test('each vendor has its own creature, colour, dashed border and badge at every size, whatever the mascot', () => {
  const looks = new Set<string>()
  for (const [provider, creature, label] of [['codex', 'codex', 'Codex'], ['deepseek', 'deepseek', 'DeepSeek'], ['antigravity', 'antigravity', 'Antigravity'], ['local', 'local', 'Local'], ['mistral', 'other', 'Mistral'], ['constructor', 'other', 'Constructor']]) {
    const lead = agent({ id: 'lead' })
    for (const width of [300, 760]) {
      for (const [status, cls] of [['running', 'v-run'], ['done', 'v-done'], ['failed', 'v-fail']]) {
        const a = parsed({ provider, status })
        const drawn = card(a, width)
        expect(drawn).toContain(`class="v-${creature} ${cls}"`)
        expect(drawn).toContain('stroke-dasharray')
        expect(drawn).toContain(`>${label}<`)
        expect(drawn).toContain('deepseek-reasoner-v4')
        expect(card(a, width, T0, 'chibi')).toBe(drawn)
        const nested = treeRows([lead, { ...a, parentId: 'lead' }])[1]!
        expect(agentSvg(width, nested, T0, 'claude', 20)).toContain(`class="v-${creature} ${cls}"`)
        for (const c of ['claude', 'chibi'] as const) expect(compactSvg(width, [lead, a], T0, totals([lead, a], T0), c)).toContain(`class="v-${creature} ${cls}"`)
      }
    }
    looks.add(vendorSvg(vendorOf(provider!), 'running', 0, 0, 30))
  }
  expect(looks.size).toBe(5)
  // Claude's own agents keep their look.
  expect(card(agent({}))).not.toMatch(/stroke-dasharray|class="v-/)
  expect(agentLine(treeRows([agent({})])[0]!, T0).mark).toBe(undefined)
})

test('a malformed run file is ignored, and what a valid one says is bounded and escaped', () => {
  const bad = ['', '{"id":', 'null', '[]', '7', runFile({ provider: 5 }), runFile({ provider: ' ' }), runFile({ status: 'paused' }), runFile({ startedAt: '1' }), runFile({ updatedAt: null })]
  for (const json of bad) expect(parseRun('r1', json, T0)).toBe(null)
  const wild = parsed({ task: `<script>&"\u001b[31m\u202e${'x'.repeat(5_000)}`, model: '<b>'.repeat(200), note: '</text><image href="http://x"/>', provider: '<i>"&', mode: '<u>', tokensIn: -5, tokensOut: 'many', steps: 1e300, startedAt: T0 + 1e9 })
  expect(wild.description.length).toBe(300)
  expect(wild.model.length).toBe(60)
  expect(wild).toMatchObject({ tokens: 0, steps: 1e6, startedAt: T0 })
  for (const width of [240, 300, 560, 900]) {
    const drawn = card(wild, width) + agentSvg(width, treeRows([agent({ id: 'lead' }), { ...wild, parentId: 'lead' }])[1]!, T0, 'claude', 20)
    expect(drawn).not.toMatch(/<(script|b|i|u|image)\b/)
    expect(drawn).not.toMatch(/[\u001b\u202e]/)
  }
  expect(card(wild, 760)).toContain('&lt;script&gt;')
})

test('no price without a cost: not on the card, not in the text rows, not in the total', () => {
  const free = parsed({ provider: 'codex', model: 'gpt-reserve', costUsd: null })
  expect(card(free)).toContain('gpt-reserve')
  expect(card(free)).not.toContain('$')
  expect(agentLine(treeRows([free])[0]!, T0).stats).toBe('7 steps \u00b7 42k tokens \u00b7 0:00')
  expect(card(parsed({}))).toContain('$0.12')
  expect(card(parsed({ costUsd: 0.002 }))).toContain('&lt;$0.01')
  const list = [agent({ costUsd: 1, tokens: 8_000, startedAt: T0 - 5_000, status: 'done', endedAt: T0 - 4_000 }), free, { ...parsed({}), id: 'ext:r2' }]
  expect(totals(list, T0)).toEqual({ cost: 1.12, by: { anthropic: 1, google: 0, openai: 0, other: 0.12 }, unpriced: 1, tokens: 92_000, time: 5_000 })
})

/** Rounded to a billionth of a dollar, as sums of floats differ in the last digit. */
const nano = (usd: number | null): number => Math.round((usd ?? NaN) * 1e9)
const priced = (provider: string, model: string, p: Record<string, unknown> = {}): AgentRun =>
  parsed({ provider, model, status: 'done', costUsd: null, tokensIn: 1_000_000, tokensOut: 100_000, ...p })

test('a run costs the official price of its model, and cached input costs less', () => {
  // [provider, model, 1M input + 100k output, the same with 800k of the input cached], summed by hand
  const cases: [string, string, number, number][] = [
    ['antigravity', 'claude-opus-5-5-high', 4 + 2, 0.8 + 0.16 + 2],
    ['antigravity', 'claude-sonnet-5-5-low', 2 + 1, 0.4 + 0.08 + 1],
    ['antigravity', 'gemini-4-neon-xhigh', 3 + 1.5, 0.6 + 0.12 + 1.5],
    ['antigravity', 'gemini-4-carbon-medium', 4 + 2, 0.8 + 0.16 + 2],
    ['antigravity', 'gemini-helium-xhigh', 1.5 + 0.75, 0.3 + 0.06 + 0.75],
    ['codex', 'gpt-6-luna', 0.1 + 0.05, 0.02 + 0.008 + 0.05],
    ['codex', 'gpt-5.6-luna', 0.2 + 0.12, 0.04 + 0.016 + 0.12],
    ['openrouter', 'openai/gpt-6.2-sol', 2 + 1, 0.4 + 0.08 + 1],
  ]
  for (const [provider, model, full, cached] of cases) {
    // An older run file has no `tokensCached`.
    expect(nano(priced(provider, model).costUsd)).toBe(nano(full))
    expect(nano(priced(provider, model, { tokensCached: 800_000 }).costUsd)).toBe(nano(cached))
    expect(priced(provider, model).isUnpriced).toBe(undefined)
  }
  expect(card(priced('antigravity', 'gemini-4-neon-xhigh'))).toContain('$4.50')
  // Never more cached than there was input, whatever the file says.
  expect(nano(priced('codex', 'gpt-6-luna', { tokensCached: 9e9 }).costUsd)).toBe(nano(0.01 + 0.05))
  expect(nano(priced('codex', 'gpt-6-luna', { tokensCached: 'all' }).costUsd)).toBe(nano(0.15))
  // A real charge wins, also one of nothing; a model on this PC is free whatever its name.
  expect(priced('openrouter', 'openai/gpt-6.2-sol', { costUsd: 0.5 }).costUsd).toBe(0.5)
  expect(priced('openrouter', 'openai/gpt-6.2-sol', { costUsd: 0 }).costUsd).toBe(0)
  expect(priced('local', 'claude-opus-5-5')).toMatchObject({ costUsd: 0, isUnpriced: undefined })
  expect(priced('local', 'wan2.2', { mode: 'video', tokensIn: 0, tokensOut: 0 })).toMatchObject({ costUsd: 0, isUnpriced: undefined })
  // Gemini Flash costs twice as much from 2027.
  const day = Date.UTC(2027, 0, 1)
  for (const [at, usd] of [[day - 1, 0.75 + 0.375], [day, 1.5 + 0.75]] as const) {
    expect(nano(parsed({ provider: 'gemini', model: 'gemini-3.8-flash', status: 'done', costUsd: null, tokensIn: 1_000_000, tokensOut: 100_000, startedAt: at, updatedAt: at }, at).costUsd)).toBe(nano(usd))
  }
})

test('Claude versions have their own prices, and an unknown model has none', () => {
  const usage = { input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000 }
  const cases: [string, number][] = [
    ['claude-fable-5-2', 8 + 0.2 + 16], ['claude-fable-5-1', 10 + 0.25 + 20], ['claude-fable-5', 10 + 1 + 20],
    ['claude-opus-5-6[1m]', 4 + 0.2 + 8], ['claude-opus-5-20260801', 5 + 0.5 + 10], ['claude-opus-4-5-20251101', 5 + 0.5 + 10], ['us.anthropic.claude-opus-4-1-20250805-v1:0', 15 + 1.5 + 30],
    ['claude-sonnet-5-6', 2 + 0.1 + 4], ['claude-sonnet-5', 2 + 0.2 + 4], ['anthropic/claude-sonnet-4.6', 3 + 0.3 + 6],
    ['claude-haiku-5-5', 0.1 + 0.01 + 0.2], ['claude-haiku-4-5-20251001', 1 + 0.1 + 2],
  ]
  for (const [model, usd] of cases) expect(nano(costOf(model, usage, false))).toBe(nano(usd))
  expect(nano(costOf('claude-haiku-5-5', usage, true))).toBe(nano(0.5 + 0.05 + 1))
  for (const model of ['claude-opus-7', 'claude-opus-5-7', 'gpt-6-luna-pro', 'gpt-oss-120b', 'gemini-pro-orchestrator', 'gemini-3.1-flash-lite-image', 'x-ai/grok-5', 'someone/gpt-6-luna', 'constructor/gpt-6-luna', '']) expect(costOf(model, usage, false)).toBe(null)
})

test('a cost counts for the maker of the model, not for the service that ran it', () => {
  const makers: [string, string, string][] = [
    ['antigravity', 'claude-opus-5-5-high', 'anthropic'], ['openrouter', 'anthropic/claude-opus-5.5', 'anthropic'],
    ['antigravity', 'gemini-4-carbon-low', 'google'], ['gemini', 'models/gemini-3.8-flash', 'google'], ['openrouter', 'google/nano-banana', 'google'],
    ['codex', 'gpt-6-luna', 'openai'], ['antigravity', 'gpt-oss-120b-medium', 'openai'], ['openrouter', 'openai/gpt-6-sol', 'openai'],
    ['deepseek', 'deepseek-v4.1-flash', 'other'], ['openrouter', 'x-ai/grok-5', 'other'], ['openrouter', 'someone/gpt-6-luna', 'other'], ['local', 'gpt-oss:20b', 'other'],
  ]
  for (const [provider, model, company] of makers) expect(companyOf(priced(provider, model))).toBe(company)
  expect(companyOf(agent({}))).toBe('anthropic')
  expect(makerOf('gemini-3.1-pro-preview-high').name).toBe('gemini-3.1-pro')
})

test('the header, the small picture and the text show each company, and the sum of what they show', () => {
  // Three companies at 0.4 cents over a whole cent: the total adds the amounts as shown.
  const list = [agent({ costUsd: 1.004 }), { ...priced('antigravity', 'gemini-4-neon'), costUsd: 2.004 }, { ...priced('codex', 'gpt-6-luna'), costUsd: 3.004 }]
  const t = totals(list, T0)
  expect(summaryOf(t)).toMatch(/^Anthropic \$1\.00, Google \$2\.00, OpenAI \$3\.00, Total \u2248\$6\.00, /)
  const more = totals([...list, { ...parsed({ costUsd: 0.002 }), id: 'ext:o' }, priced('codex', 'gpt-reserve'), priced('gemini', 'gemini-9')], T0)
  expect(summaryOf(more)).toContain('OpenAI $3.00, Total \u2248$6.00 + 2 without a price, Runtime ')
  expect(summaryOf(more)).toContain('incl. <$0.01 others')
  const none = totals([], T0)
  expect(summaryOf(none)).toBe('Anthropic $0.00, Google $0.00, OpenAI $0.00, Total \u2248$0.00, Runtime 0:00, 0 tokens')
  for (const width of [240, 480, 900]) {
    for (const drawn of [headerSvg(width, more), compactSvg(width, list, T0, more, 'claude')]) {
      for (const s of ['Anthropic', '$1.00', 'Google', '$2.00', 'OpenAI', '$3.00', 'Runtime', 'Total', '\u2248$6.00', '+ 2 without a price', '0:00']) expect(drawn).toContain(s)
    }
    expect(headerSvg(width, more)).toContain('incl. &lt;$0.01 others')
    expect(headerSvg(width, more)).toContain(`height="${headerHeight(width, more)}"`)
    expect(compactSvg(width, list, T0, more, 'claude')).toContain(`height="${compactHeight(width, more)}"`)
    expect(headerSvg(width, none).match(/\$0\.00</g)?.length).toBe(4)
    expect(headerSvg(width, none)).not.toMatch(/others|without a price/)
  }
})

test('a run whose figures are missing has no price, and a parent says how many it holds', () => {
  const unpriced = (p: Record<string, unknown>): boolean | undefined => parsed({ provider: 'codex', model: 'gpt-6-luna', costUsd: null, ...p }).isUnpriced
  // The file does not hold what a picture cost.
  expect(unpriced({ status: 'done', mode: 'image' })).toBe(true)
  const empty = { tokensIn: 0, tokensOut: 0 }
  expect(unpriced({ ...empty, status: 'done' })).toBe(true)
  expect(unpriced({ ...empty, status: 'failed', steps: 1 })).toBe(true)
  // Refused before it began, or not yet begun: nothing was spent.
  expect(unpriced({ ...empty, status: 'failed', steps: 0, model: 'x' })).toBe(undefined)
  expect(unpriced({ ...empty, status: 'running', steps: 0 })).toBe(undefined)
  expect(unpriced({ status: 'done', costUsd: -1 })).toBe(undefined)

  const list = [agent({ id: 'lead', costUsd: 1 }), { ...priced('antigravity', 'gemini-4-neon'), parentId: 'lead' }, { ...priced('codex', 'gpt-reserve'), id: 'ext:r2', parentId: 'lead' }]
  const lead = treeRows(list)[0]!
  expect(lead).toMatchObject({ treeCost: 5.5, treeUnpriced: 1 })
  expect(agentLine(lead, T0).stats).toContain('\u2248$1.00 (\u2248$5.50 total + 1 unpriced)')
  expect(agentSvg(312, lead, T0, 'claude', 14)).toContain('(\u2248$5.50 total + 1 unpriced)')
})

test('a run goes under the call that started it, also when one command starts several runs', () => {
  const calls = [{ agentId: 'a', at: 10_000 }, { agentId: undefined, at: 10_100 }, { agentId: 'b', at: 20_000 }]
  const owner = (startedAt: number) => claimCall(calls, startedAt)
  expect(owner(9_000)).toBe(undefined)
  // Two calls at almost the same time get one run each.
  expect(owner(10_200)?.at).toBe(10_100)
  expect(owner(10_300)?.agentId).toBe('a')
  // The command of b starts two runs, the second one much later.
  expect(owner(20_100)?.agentId).toBe('b')
  expect(owner(40_000)?.agentId).toBe('b')
  for (const c of ['ai-workers.exe ask codex/m --task "x"', 'W="C:/x/ai-workers.exe"; $W code codex/m --dir .', '"C:/a b/ai-workers.exe" ask "deepseek/m"', 'ai-workers image local/z-image --task "x"', 'ai-workers video local/wan2.2']) expect(startsRun(c)).toBe(true)
  for (const c of ['ai-workers list', 'ai-workers room', 'cd Projects/ai-workers && cargo test', 'grep code src/x.ts', 'ls']) expect(startsRun(c)).toBe(false)
})

test('over the row limit, finished rows go before running ones', () => {
  const runs = [1, 2, 3].map(i => ({ run: parseRun(`r${i}`, runFile({ status: 'done', endedAt: T0 }), T0)! }))
  const list = mergeRuns([agent({ id: 'busy' }), agent({ id: 'old', status: 'done' })], runs, T0, 3)
  expect(list.map(a => a.id)).toEqual(['busy', 'ext:r2', 'ext:r3'])
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: run files become rows under the agent that started them, and a dead one shows as failed`, async ($, on) => {
    const clock = mock.clock(on, { now: T0 })
    mock.store(on)
    mock.env(on, { LOCALAPPDATA: 'C:/Data' })
    const dir = 'C:/Data/ai-workers/runs/sess-1'
    const files: Record<string, string> = {}
    const reads: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }) as never)
    on('command.register', () => ({ value: undefined }) as never)
    on('tool.register', () => ({ value: undefined }) as never)
    on('session.id', () => ({ value: 'sess-1' }))
    on('session.cwd', () => ({ value: '/p' }) as never)
    on('ui.open', () => ({ value: { isPlaced: true } }) as never)
    on('process.run', () => ({ value: { stdout: '', stderr: '', exitCode: 1 } }) as never)
    on('fs.list', (_, e) => {
      if (e.path.replace(/\\/g, '/') !== dir) return { value: [] }
      const names = Object.keys(files)
      if (names.length === 0) throw new Error('ENOENT')
      return { value: names.map(name => ({ name, kind: 'file', size: files[name]!.length, mtimeMs: files[name]!.length, isLink: false })) } as never
    })
    on('fs.read', (_, e) => {
      const name = e.path.slice(dir.length + 1)
      reads.push(name)
      if (!files[name]) throw new Error('ENOENT')
      return { value: files[name] } as never
    })
    on('tool.call', () => ({ result: 'ok' }) as never)
    on('agent.spawn', (_, e) => ({ model: 'claude-opus-5-5', agentId: e.description }) as never)

    await $.session.start({ cwd: '/p', surface, isInteractive: true } as never)
    await $.agent.spawn({ prompt: 'go', description: 'lead', subagentType: 'task-orchestrator' } as never)
    await $.tool.call({ tool: 'PowerShell', command: 'ai-workers ask deepseek/m', agentId: 'lead' } as never)
    await clock.advance(1_000)
    files['r1.json'] = runFile({ startedAt: T0 + 500, updatedAt: T0 + 900 })
    files['r2.json'] = runFile({ provider: 'codex', task: 'Write the tests', status: 'done', startedAt: T0 + 800, updatedAt: T0 + 900, endedAt: T0 + 900, costUsd: null })
    files['r3.json'] = '{"provider": "codex", "task": "half wri'
    await clock.advance(2_000)

    const props = { title: '', isFocused: false, bodyColumns: 100, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } as never
    const ui = await $.ui.mount({ plugin: 'crab-progress', surface, component: 'Pane', requestId: 'crab-agents', props })
    const seen = async (): Promise<string[]> =>
      surface === 'desktop' ? (await ui.findAll({ type: 'Svg' })).map(n => `${n.props.alt} ${n.props.source}`) : (await ui.findAll({ type: 'Text' })).map(n => String(n.text))
    const all = async (): Promise<string> => (await seen()).join('\n')
    expect(await all()).toContain('Review the parser')
    expect(await all()).toContain('Write the tests')
    expect(await all()).not.toContain('half wri')
    for (const s of ['Anthropic', 'Google', 'OpenAI', 'Runtime', 'incl. $0.12 others', 'Total \u2248$0.12', '+ 1 without a price']) expect(await all()).toContain(s)
    if (surface === 'desktop') {
      const drawn = await seen()
      const whale = drawn.find(s => s.startsWith('Review the parser'))!
      expect(whale).toContain('v-deepseek v-run')
      expect(whale).toContain('reading parse.ts')
      expect(whale.startsWith('Review the parser: DeepSeek, deepseek-reasoner-v4, running')).toBe(true)
      expect(drawn.find(s => s.startsWith('lead'))).toContain('Leading 2 subagents')
    } else {
      expect(await all()).toContain('  \u251c \n\u25c6 \nReview the parser')
      expect(await all()).toContain('  \u2514 \n\u25c6 \nWrite the tests')
      expect(await all()).toMatch(/DeepSeek \u00b7 running \u00b7 deepseek-reasoner-v4/)
    }
    // Finished and unchanged files are read once.
    await clock.advance(3_000)
    expect(reads.filter(n => n === 'r2.json').length).toBe(1)
    expect(reads.filter(n => n === 'r1.json').length).toBe(1)

    // No heartbeat for 30 s: failed. A heartbeat brings it back, still under the same agent.
    await $.tool.call({ tool: 'Read', file_path: '/p/x' } as never)
    await clock.advance(32_000)
    expect(await all()).toContain('stopped responding')
    files['r1.json'] = runFile({ startedAt: T0 + 500, updatedAt: T0 + 38_000, note: 'back at work again' })
    await clock.advance(1_000)
    expect(await all()).toContain('back at work again')
    expect(await all()).not.toContain('stopped responding')
    await ui.press({ key: 'fold-lead' })
    expect(await all()).not.toContain('Review the parser')
    expect(await all()).not.toContain('Write the tests')
    await ui.unmount()
  })
}
