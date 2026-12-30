/// <reference lib="webworker" />
/**
 * Runs the benchmark in the browser, in a worker as the app's renderer does.
 * A WASM instance can start its thread pool only once, so `browser.ts` starts
 * a new worker for each thread count.
 */
import init, * as wasm from '../wasm/fractal_wasm.js'
import { BUDGET_MS, CASES } from './cases.ts'
import { runBench, type Samples } from './harness.ts'

export interface BenchRequest {
  readonly threads: number
  readonly rounds: number
}

/** The samples, or why there are none. */
export type BenchReply = { readonly samples: Samples } | { readonly error: string }

const ctx = self as unknown as DedicatedWorkerGlobalScope

ctx.onmessage = async ({ data }: MessageEvent<BenchRequest>): Promise<void> => {
  let reply: BenchReply
  try {
    await init()
    await wasm.initThreadPool(data.threads)
    reply = { samples: runBench(wasm, { ...CASES, rounds: data.rounds, budgetMs: BUDGET_MS }) }
  } catch (err) {
    // A rejection in a worker's async handler never reaches the page's
    // `onerror`, so send it as the reply.
    reply = { error: String(err) }
  }
  ctx.postMessage(reply)
}
