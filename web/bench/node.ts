/**
 * Times the shipped WASM in Node, on one thread: without `initThreadPool`,
 * rayon runs everything on the calling thread. Run it with `pnpm bench`.
 */
import { readFileSync } from 'node:fs'
import { BUDGET_MS, CASES } from './cases.ts'
import { cli } from './cli.ts'
import { summarise } from './report.ts'

const { rounds, report, save } = cli({ threads: false })

// The glue imports wasm-bindgen-rayon's worker helper, which listens on the
// worker global `self` as it loads. Node has no `self`, and no thread pool
// starts here, so a listener that hears nothing will do. The glue (and the
// harness, which loads it too) can only be imported once it exists.
Object.assign(globalThis, { self: { addEventListener: () => {} } })
const { runBench } = await import('./harness.ts')
const wasm = await import('../wasm/fractal_wasm.js')
await wasm.default({
  module_or_path: readFileSync(new URL('../wasm/fractal_wasm_bg.wasm', import.meta.url)),
})

report('node, 1 thread', summarise(runBench(wasm, { ...CASES, rounds, budgetMs: BUDGET_MS })))
save()
