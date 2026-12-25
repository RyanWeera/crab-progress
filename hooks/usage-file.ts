// The account's 5-hour limit, written for programs outside the mod (the hook ~/.claude/hooks/claude-saver.js):
// %LOCALAPPDATA%/ai-workers/claude-usage.json = {"fiveHour":{"percent":91,"resetsAt":<ms>},"at":<ms>}.
// Every session writes the same file, because the limit belongs to the account.

export const USAGE_FILE = 'ai-workers/claude-usage.json'
const SAME_WINDOW_MS = 60_000
// Use only grows within a window: a slightly lower figure is an answer that arrived late from another session.
const LATE_DIP = 5

type Shared = { percent: number; resetsAt: number }

const readShared = (json: string | null): Shared | null => {
  try {
    const f = JSON.parse(json ?? '').fiveHour
    return Number.isFinite(f.percent) && Number.isFinite(f.resetsAt) ? f : null
  } catch {
    return null
  }
}

/** The text to write, or null when the file already says it or knows better. `limits` is `$.session.usage()`'s `rateLimits`. */
export function nextUsage(json: string | null, limits: readonly { kind: string; percentUsed: number; resetsAt?: string }[], at: number): string | null {
  const five = limits.find(l => l.kind === 'five_hour')
  const percent = five?.percentUsed ?? NaN
  const resetsAt = Date.parse(five?.resetsAt ?? '')
  if (!Number.isFinite(percent) || !(resetsAt > at)) return null
  const old = readShared(json)
  if (old) {
    const later = resetsAt - old.resetsAt
    if (later < -SAME_WINDOW_MS && old.resetsAt > at) return null
    if (Math.abs(later) <= SAME_WINDOW_MS && percent <= old.percent && percent > old.percent - LATE_DIP) return null
  }
  return JSON.stringify({ fiveHour: { percent, resetsAt }, at })
}
