/**
 * The benchmark's timing loop, shared by the Node script (`node.ts`) and the
 * browser worker (`worker.ts`). It takes the WASM module as an argument, so it
 * runs wherever that module is loaded and can be tested with a fake one.
 */
import type { FieldName, FractalMode, NormalisationName } from '../src/settings.ts'
import { fieldEnum, kindEnum, modeEnum, paletteEnum } from '../src/wasm-enums.ts'
import { planBands } from '../src/worker/work-split.ts'
import type * as Glue from '../wasm/fractal_wasm.js'

export type BenchWasm = Pick<typeof Glue, 'Viewport' | 'compute_band' | 'colorize'>

/** A frame to compute: a view, its size, and everything the kernel needs. */
export interface ComputeCase {
  readonly name: string
  readonly re: number
  readonly im: number
  readonly zoom: number
  readonly width: number
  readonly height: number
  readonly maxIter: number
  readonly kind: FractalMode
  readonly cRe: number
  readonly cIm: number
  readonly field: FieldName
  /**
   * Whole pixels to pan the view by. The case then times only the panned
   * frame, computed over the unpanned one: the shift and the exposed strips.
   */
  readonly panBy?: { readonly dx: number; readonly dy: number }
  /**
   * A lower `maxIter` to raise the view from. The case then times only the
   * raised frame, computed over the one at `raiseFrom`.
   */
  readonly raiseFrom?: number
}

export interface BenchOptions {
  readonly compute: readonly ComputeCase[]
  /** Colour `frame` in each of `modes`; computing the frame is not timed. */
  readonly colour?: { readonly frame: ComputeCase; readonly modes: readonly NormalisationName[] }
  /**
   * How often to go through every case. Interference on a shared machine comes
   * in bursts, so each case's samples are spread over the whole run rather
   * than taken in one go. A warm-up round, not counted here, comes first.
   */
  readonly rounds: number
  /** Sample a case in each round until its samples add up to this long. */
  readonly budgetMs: number
  /**
   * Also stop sampling a case in a round once the untimed frames before its
   * samples add up to this long: a pan or a raise can take a thousandth of the
   * time of the full frame it starts from. No limit by default.
   */
  readonly setupBudgetMs?: number
  /** The clock; tests replace it. */
  readonly now?: () => number
}

/** Every sample taken, in milliseconds, by case name. */
export type Samples = Record<string, number[]>

/**
 * A tiny frame far from every view, computed before each sample. Without it
 * the kernel would see the frame it already holds, treat it as a pan by zero
 * pixels (#170) and compute nothing.
 */
const DECOY = { re: 0, im: 9, zoom: 1, width: 8, height: 8, maxIter: 1 }

/** The app's default palette. Every palette costs the same: a table lookup. */
const PALETTE = paletteEnum('viridis')

export function runBench(wasm: BenchWasm, options: BenchOptions): Samples {
  const now = options.now ?? (() => performance.now())
  const setupBudgetMs = options.setupBudgetMs ?? Number.POSITIVE_INFINITY
  let samples: Samples = {}
  for (let round = 0; round <= options.rounds; round += 1) {
    // Round 0 is a warm-up: it runs while the engine still optimises the WASM
    // and the buffers' memory is touched for the first time. Drop its samples.
    if (round === 1) samples = {}
    for (const view of options.compute) {
      const before = frameBefore(view)
      sample(view.name, () => ({
        setupMs: timeFrame(wasm, before, now),
        ms: timeFrame(wasm, view, now),
      }))
    }
    if (options.colour) {
      timeFrame(wasm, options.colour.frame, now)
      for (const name of options.colour.modes) {
        const mode = modeEnum(name)
        sample(`colour ${name}`, () => {
          const start = now()
          wasm.colorize(PALETTE, mode)
          return { setupMs: 0, ms: now() - start }
        })
      }
    }
  }
  return samples

  /** Take samples of one case until they, or their setup, use up the round's budget. */
  function sample(name: string, take: () => { setupMs: number; ms: number }): void {
    samples[name] ??= []
    let spentMs = 0
    let setupSpentMs = 0
    do {
      const { setupMs, ms } = take()
      samples[name].push(ms)
      spentMs += ms
      setupSpentMs += setupMs
    } while (spentMs < options.budgetMs && setupSpentMs < setupBudgetMs)
  }
}

/** The frame to compute, untimed, before each sample of `view`. */
function frameBefore(view: ComputeCase): ComputeCase {
  if (view.panBy) return { ...view, panBy: undefined }
  if (view.raiseFrom !== undefined) return { ...view, maxIter: view.raiseFrom }
  return { ...view, ...DECOY }
}

/** Compute one frame in the app's own bands, timing only the WASM calls. */
function timeFrame(wasm: BenchWasm, view: ComputeCase, now: () => number): number {
  let viewport = new wasm.Viewport(view.re, view.im, view.zoom, view.width, view.height)
  if (view.panBy) {
    const unpanned = viewport
    viewport = unpanned.pan_by_pixels(view.panBy.dx, view.panBy.dy)
    unpanned.free()
  }
  const bands = planBands(view.height)
  const kind = kindEnum(view.kind)
  const field = fieldEnum(view.field)
  const start = now()
  for (const [y0, y1] of bands) {
    wasm.compute_band(viewport, view.maxIter, kind, view.cRe, view.cIm, field, y0, y1)
  }
  const ms = now() - start
  viewport.free()
  return ms
}
