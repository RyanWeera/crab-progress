// What a model costs: the official API price of the company that made it.

type Price = [input: number, output: number, cacheRead: number, cacheWrite?: number]
export type Company = 'anthropic' | 'google' | 'openai' | 'other'

// USD per million tokens, read 2026-12-26 from
//   https://platform.claude.com/docs/en/about-claude/pricing
//   https://ai.google.dev/gemini-api/docs/pricing
//   https://developers.openai.com/api/docs/pricing
// Each pattern is a whole name as `makerOf` cleans it, so a new model has no price until it gets a
// row here. Claude's cache writes are priced at the 1-hour rate (2x input), which is what Claude
// Code writes on a subscription. OpenAI's `pro` models have no cached price: they pay full input.
const PRICES: [RegExp, Price][] = [
  [/^claude-(fable|mythos)-5-2$/, [8, 40, 0.2, 16]],
  [/^claude-(fable|mythos)-5-1$/, [10, 50, 0.25, 20]],
  [/^claude-(fable|mythos)-5$/, [10, 50, 1, 20]],
  [/^claude-opus-5-[56]$/, [4, 20, 0.2, 8]],
  [/^claude-opus-(5|4-[5-8])$/, [5, 25, 0.5, 10]],
  [/^claude-opus-4(-1)?$/, [15, 75, 1.5, 30]],
  [/^claude-sonnet-5-[56]$/, [2, 10, 0.1, 4]],
  [/^claude-sonnet-5$/, [2, 10, 0.2, 4]],
  [/^claude-sonnet-4(-[56])?$/, [3, 15, 0.3, 6]],
  [/^claude-haiku-5-5$/, [0.1, 0.5, 0.01, 0.2]],
  [/^claude-haiku-4-5$/, [1, 5, 0.1, 2]],

  [/^gemini-4-carbon$/, [4, 20, 0.2]],
  [/^gemini-4-neon$/, [3, 15, 0.15]],
  [/^gemini-(helium|4-hydrogen)$/, [1.5, 7.5, 0.075]],
  [/^gemini-3\.[68]-flash$/, [0.75, 3.75, 0.075]],
  [/^gemini-3\.5-flash-lite$/, [0.3, 2.5, 0.03]],
  [/^gemini-3\.1-flash-lite$/, [0.25, 1.5, 0.025]],
  [/^gemini-3\.1-pro$/, [2, 12, 0.2]],

  [/^gpt-6\.[23]-astra$/, [8, 40, 0.4]],
  [/^gpt-6-astra$/, [10, 50, 1]],
  [/^gpt-6\.[12]-sol$/, [2, 10, 0.1]],
  [/^gpt-6-sol$/, [2, 10, 0.2]],
  [/^gpt-6\.1-terra$/, [1, 5, 0.05]],
  [/^gpt-6-luna$/, [0.1, 0.5, 0.01]],
  [/^gpt-5\.6-sol$/, [5, 30, 0.5]],
  [/^gpt-5\.6-terra$/, [2, 12, 0.2]],
  [/^gpt-5\.6-luna$/, [0.2, 1.2, 0.02]],
  [/^gpt-5\.5$/, [5, 30, 0.5]],
  [/^gpt-5\.[45]-pro$/, [30, 180, 30]],
  [/^gpt-5\.4$/, [2.5, 15, 0.25]],
  [/^gpt-5\.4-mini$/, [0.75, 4.5, 0.075]],
  [/^gpt-5\.4-nano$/, [0.2, 1.25, 0.02]],
  [/^gpt-5\.2$/, [1.75, 14, 0.175]],
  [/^gpt-5\.2-pro$/, [21, 168, 21]],
  [/^gpt-5\.1$/, [1.25, 10, 0.125]],
]
const HAIKU_LONG_PROMPT = 100_000
const HAIKU_LONG: Price = [0.5, 2.5, 0.05, 1]
// The price of Gemini 3.6 and 3.8 Flash doubles on this day.
const FLASH_RISE = Date.UTC(2027, 0, 1)
const FLASH_2027: Price = [1.5, 7.5, 0.15]

const ORGS: Record<string, Company> = { anthropic: 'anthropic', google: 'google', openai: 'openai' }

/** Who made a model, and its bare name: no `openai/` before it, no effort, date or `[1m]` after it. */
export const makerOf = (model: string): { company: Company; name: string } => {
  const id = model.toLowerCase().replace(/^models\//, '')
  const slash = id.lastIndexOf('/')
  const name = id
    .slice(slash + 1)
    .replace(/\[.*\]$/, '')
    .replace(/^.*\.(?=claude-)/, '') // Bedrock's `us.anthropic.`
    .replace(/-(low|medium|high|xhigh)$/, '')
    .replace(/-v\d+(:\d+)?$/, '')
    .replace(/[-@](20\d{6}|20\d\d-\d\d-\d\d)$/, '')
    .replace(/-preview$/, '')
  const org = slash < 0 ? '' : id.slice(0, slash)
  const company = org ? (Object.hasOwn(ORGS, org) ? ORGS[org]! : 'other') : /^claude-/.test(name) ? 'anthropic' : /^gemini/.test(name) ? 'google' : /^gpt-/.test(name) ? 'openai' : 'other'
  // OpenRouter writes Claude's versions with a dot.
  return { company, name: company === 'anthropic' ? name.replace(/\./g, '-') : name }
}

const priceOf = (model: string, prompt: number, at: number): Price | undefined => {
  const { company, name } = makerOf(model)
  if (company === 'other') return undefined
  if (prompt > HAIKU_LONG_PROMPT && name === 'claude-haiku-5-5') return HAIKU_LONG
  if (at >= FLASH_RISE && /^gemini-3\.[68]-flash$/.test(name)) return FLASH_2027
  return PRICES.find(([re]) => re.test(name))?.[1]
}

export type Usage = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
}

// USD, or null for a model without an official price. `isRequest` says the usage is one model
// request, which is what a prompt-length price is set by; a turn's sum is priced at the model's
// ordinary prices.
export const costOf = (model: string, u: Usage, isRequest: boolean, at = 0): number | null => {
  const prompt = isRequest ? (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) : 0
  const price = priceOf(model, prompt, at)
  if (!price) return null
  const [i, o, r, w = i] = price
  return (
    ((u.input_tokens || 0) * i + (u.output_tokens || 0) * o + (u.cache_read_input_tokens || 0) * r + (u.cache_creation_input_tokens || 0) * w) /
    1e6
  )
}
