import { expect, test } from 'claude-code/testing'

import { CHARACTERS, ITEM_COLOR, crabCss, crabSvg } from './crab'
import { chibiCss, chibiPose, chibiSvg, chibiSymbols, chibiUse, type ChibiPose } from './chibi'
import type { Outfit } from '../types'

const POSES: ChibiPose[] = ['boss', 'laptop', 'wrench', 'headset', 'box', 'palette']

test('each chibi pose is plain vector art within its size budget', () => {
  let total = 0
  for (const pose of POSES) {
    const svg = chibiSvg(pose, 0, 0, 30, true)
    total += svg.length
    expect(svg.length).toBeLessThan(12_288)
    expect(svg).toContain('<path')
    expect(svg).toContain('chibi-eyes')
    expect(/<image|foreignObject|<script|https?:|NaN|undefined/.test(svg)).toBe(false)
  }
  expect(total).toBeLessThan(65_536)
})

test('a chibi cat moves only while it is told to', () => {
  expect(chibiSvg('boss', 1, 2, 80, true)).toContain('chibi-on')
  expect(chibiSvg('boss', 1, 2, 80, false)).not.toContain('chibi-on')
  expect(chibiSvg('boss', 1, 2, 80, false)).toContain('translate(1 2) scale(0.2)')
  expect(chibiCss(1_000)).toContain('-1.000s')
})

test('a strip of chibi cats holds each pose once', () => {
  const defs = chibiSymbols(['boss', 'box', 'boss'])
  expect(defs.split('<symbol').length - 1).toBe(2)
  expect(defs).toContain('id="chibi-boss"')
  const use = chibiUse('boss', 0, 0, 30, true)
  expect(use).toContain('href="#chibi-boss"')
  expect(use.length).toBeLessThan(2_500)
})

test('the chibi character draws in the crab slot, beside the pixel cat', () => {
  expect(CHARACTERS).toContain('chibi')
  expect(CHARACTERS).toContain('cat')
  expect(crabSvg('idle', 0, 0, false, 'cat')).not.toContain('chibi')
  expect(crabCss(0)).toContain('@keyframes chibi-blink')
  const outfits = [...(Object.keys(ITEM_COLOR) as Outfit[]), 'done', 'ask', 'frozen', 'dozer', 'stroll', 'run', 'drive', 'error'] as Outfit[]
  for (const outfit of outfits) {
    expect(POSES).toContain(chibiPose(outfit))
    const svg = crabSvg(outfit, 0, 0, true, 'chibi')
    expect(svg).toContain(`c-${outfit}`)
    expect(svg).toContain('chibi-eyes')
  }
  expect(crabSvg('ask', 0, 0, false, 'chibi')).toContain('class="qb"')
  expect(crabSvg('frozen', 0, 0, false, 'chibi')).toContain('class="ice"')
  expect(crabSvg('frozen', 0, 0, false, 'chibi')).not.toContain('chibi-on')
  expect(crabSvg('stroll', 0, 0, true, 'chibi')).toContain('amble')
})
