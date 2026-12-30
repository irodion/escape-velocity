/** The options and output the Node and browser scripts share. */
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import type { Samples } from './harness.ts'
import { formatRun, type RunResult, summarise } from './report.ts'

const OPTIONS = {
  rounds: { type: 'string', default: '12' },
  json: { type: 'string' },
  compare: { type: 'string' },
  threads: { type: 'string' },
} as const

interface Cli {
  readonly rounds: number
  /** Thread counts to run at; only the browser script accepts them. */
  readonly threads: readonly number[] | undefined
  /** Print one finished run, compared with the `--compare` file if given. */
  readonly report: (label: string, samples: Samples) => void
  /** Write every reported run to the `--json` file, if given. */
  readonly save: () => void
}

/**
 * Parse the command line. The `--compare` file is read here, before the run,
 * so a wrong path fails at once and the same path can be passed to `--json`.
 */
export function cli(accepts: { threads: boolean }): Cli {
  const { json, compare, threads, rounds } = parseArgs({ options: OPTIONS }).values
  if (threads !== undefined && !accepts.threads) {
    throw new Error('--threads: only the browser benchmark has a thread pool')
  }
  const before: Record<string, RunResult> | undefined =
    compare === undefined ? undefined : JSON.parse(readFileSync(compare, 'utf8'))
  const runs: Record<string, RunResult> = {}
  return {
    rounds: positiveInteger('--rounds', rounds),
    threads: threads?.split(',').map((count) => positiveInteger('--threads', count)),
    report: (label, samples) => {
      const run = summarise(samples)
      runs[label] = run
      console.log(`\n${label}\n${formatRun(run, before && (before[label] ?? {}))}`)
    },
    save: () => {
      if (json !== undefined) writeFileSync(json, `${JSON.stringify(runs, null, 2)}\n`)
    },
  }
}

function positiveInteger(option: string, text: string): number {
  const value = Number(text)
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${option}: expected a whole number of at least 1, got "${text}"`)
  }
  return value
}
