/** Turns the harness's samples into the numbers and tables the scripts print. */
import type { Samples } from './harness.ts'

interface CaseResult {
  /**
   * The fastest sample: what the scripts compare. Interference from the rest
   * of the machine only ever adds time, so this repeats better than the median.
   */
  readonly minMs: number
  readonly medianMs: number
  readonly samples: number
}

/** One run's results by case name. */
export type RunResult = Record<string, CaseResult>

export function summarise(samples: Samples): RunResult {
  return Object.fromEntries(
    Object.entries(samples).map(([name, ms]) => {
      const sorted = ms.toSorted((a, b) => a - b)
      const mid = sorted.length / 2
      const medianMs = (sorted[Math.floor(mid)] + sorted[Math.ceil(mid) - 1]) / 2
      return [name, { minMs: sorted[0], medianMs, samples: sorted.length }]
    }),
  )
}

/**
 * How far two runs of the same build may differ on a quiet machine. The
 * comparison marks anything beyond it.
 */
const AGREEMENT_PERCENT = 5

/**
 * A table of `run`, one line per case. Given an earlier run, each line also
 * shows that run's fastest sample and the change from it.
 */
export function formatRun(run: RunResult, before?: RunResult): string {
  const nameWidth = Math.max(...Object.keys(run).map((name) => name.length))
  const lines = [
    `${'case'.padEnd(nameWidth)}     min ms  median ms  samples${before ? '  before ms   change' : ''}`,
  ]
  for (const [name, { minMs, medianMs, samples }] of Object.entries(run)) {
    const line =
      name.padEnd(nameWidth) +
      minMs.toFixed(2).padStart(11) +
      medianMs.toFixed(2).padStart(11) +
      String(samples).padStart(9)
    lines.push(before ? line + formatChange(minMs, before[name]?.minMs) : line)
  }
  return lines.join('\n')
}

function formatChange(minMs: number, beforeMs: number | undefined): string {
  if (beforeMs === undefined) return `${'-'.padStart(11)}${'new'.padStart(9)}`
  const percent = ((minMs / beforeMs - 1) * 100).toFixed(1)
  const sign = percent.startsWith('-') ? '' : '+'
  // Judge the figure as printed, so a line showing 5.0% is never marked.
  const mark = Math.abs(Number(percent)) > AGREEMENT_PERCENT ? ' *' : ''
  return `${beforeMs.toFixed(2).padStart(11)}${`${sign}${percent}%`.padStart(9)}${mark}`
}
