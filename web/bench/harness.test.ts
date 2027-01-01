import { describe, expect, it } from 'vitest'
import { type BenchWasm, type ComputeCase, runBench } from './harness.ts'

/**
 * A stand-in for the WASM module with its own clock: every call costs a known
 * time, so a sample's value says exactly which calls were inside the timer.
 */
function fakeWasm({ firstColorizeMs = 7 } = {}): {
  wasm: BenchWasm
  now: () => number
  calls: string[]
} {
  let clock = 0
  let colorizeMs = firstColorizeMs
  const calls: string[] = []
  class Viewport {
    constructor(
      readonly re: number,
      readonly im: number,
      readonly zoom: number,
      readonly w: number,
      readonly h: number,
    ) {
      clock += 1000
    }
    pan_by_pixels(dx: number, dy: number): Viewport {
      return new Viewport(this.re - dx, this.im + dy, this.zoom, this.w, this.h)
    }
    free(): void {
      clock += 1000
    }
  }
  const wasm = {
    Viewport,
    compute_band: (vp: Viewport, ...args: number[]) => {
      const [maxIter, , , , , y0, y1] = args
      clock += y1 - y0
      calls.push(`compute re=${vp.re} ${vp.w}x${vp.h} it=${maxIter} [${y0},${y1})`)
    },
    colorize: (_palette: number, mode: number) => {
      clock += colorizeMs
      colorizeMs = 7
      calls.push(`colorize mode=${mode}`)
      return 0
    },
  } as unknown as BenchWasm
  return { wasm, now: () => clock, calls }
}

/** The frames computed, one entry each: their first bands, without the rows. */
const framesIn = (calls: string[]): string[] =>
  calls.filter((call) => call.includes('[0,')).map((call) => call.split(' [')[0])

const VIEW: ComputeCase = {
  name: 'view',
  re: -0.5,
  im: 0,
  zoom: 1,
  width: 40,
  height: 24,
  maxIter: 256,
  kind: 'mandelbrot',
  cRe: 0,
  cIm: 0,
  field: 'escape-time',
}

describe('runBench', () => {
  it('times a whole frame, and only its compute_band calls', () => {
    const { wasm, now } = fakeWasm()
    const samples = runBench(wasm, { compute: [VIEW], rounds: 2, budgetMs: 1, now })
    // 24 rows at 1 ms a row; the viewports around them cost 1000 ms each.
    expect(samples).toEqual({ view: [24, 24] })
  })

  it('discards a first round, which runs cold', () => {
    const { wasm, now } = fakeWasm({ firstColorizeMs: 100 })
    const colour = { frame: VIEW, modes: ['cycled'] } as const
    const samples = runBench(wasm, { compute: [], colour, rounds: 2, budgetMs: 1, now })
    expect(samples).toEqual({ 'colour cycled': [7, 7] })
  })

  it('computes another frame before each sample, so none is a free repeat of the last', () => {
    // compute_band reuses the frame it holds when the view hasn't moved (#170).
    const { wasm, now, calls } = fakeWasm()
    // The warm-up round and one more.
    runBench(wasm, { compute: [VIEW], rounds: 1, budgetMs: 1, now })
    const frames = framesIn(calls)
    expect(frames).toHaveLength(4)
    expect(frames[1]).toBe('compute re=-0.5 40x24 it=256')
    expect(frames[3]).toBe('compute re=-0.5 40x24 it=256')
    expect(frames[0]).not.toBe(frames[1])
    expect(frames[2]).not.toBe(frames[3])
  })

  it('times a pan from the unpanned view, which it computes untimed first', () => {
    const { wasm, now, calls } = fakeWasm()
    const pan = { ...VIEW, name: 'pan', panBy: { dx: 4, dy: 2 } }
    const samples = runBench(wasm, { compute: [pan], rounds: 1, budgetMs: 1, now })
    // The fake viewport moves its centre by -dx, so -0.5 becomes -4.5.
    expect(framesIn(calls).slice(-2)).toEqual([
      'compute re=-0.5 40x24 it=256',
      'compute re=-4.5 40x24 it=256',
    ])
    expect(samples).toEqual({ pan: [24] })
  })

  it('times a raised max_iter from the frame at the lower one, which it computes untimed first', () => {
    const { wasm, now, calls } = fakeWasm()
    const raise = { ...VIEW, name: 'raise', raiseFrom: 64 }
    const samples = runBench(wasm, { compute: [raise], rounds: 1, budgetMs: 1, now })
    expect(framesIn(calls).slice(-2)).toEqual([
      'compute re=-0.5 40x24 it=64',
      'compute re=-0.5 40x24 it=256',
    ])
    expect(samples).toEqual({ raise: [24] })
  })

  it('stops sampling a case for the round once the untimed frames cost too much', () => {
    // Each sample of a cheap raise still pays for the full frame before it.
    const { wasm, now } = fakeWasm()
    const raise = { ...VIEW, name: 'raise', raiseFrom: 64 }
    const options = { compute: [raise], rounds: 1, budgetMs: 1000, now }
    // 24 ms of setup a sample: the third one passes 50 ms.
    expect(runBench(wasm, { ...options, setupBudgetMs: 50 })).toEqual({ raise: [24, 24, 24] })
  })

  it('samples a short case again until it has used its time budget for the round', () => {
    const { wasm, now } = fakeWasm()
    const long = { ...VIEW, name: 'long', height: 120 }
    const samples = runBench(wasm, { compute: [VIEW, long], rounds: 1, budgetMs: 60, now })
    expect(samples).toEqual({ view: [24, 24, 24], long: [120] })
  })

  it('times colorize alone in each mode, over a frame it computes untimed', () => {
    const { wasm, now, calls } = fakeWasm()
    const colour = { frame: VIEW, modes: ['cycled', 'clamped'] } as const
    const samples = runBench(wasm, { compute: [], colour, rounds: 1, budgetMs: 1, now })
    expect(samples).toEqual({ 'colour cycled': [7], 'colour clamped': [7] })
    // The warm-up round and one more. The enum values from fractal-wasm:
    // Cycled = 0, Clamped = 5.
    expect(calls.filter((call) => call.startsWith('colorize'))).toEqual([
      'colorize mode=0',
      'colorize mode=5',
      'colorize mode=0',
      'colorize mode=5',
    ])
    expect(calls[0]).toBe('compute re=-0.5 40x24 it=256 [0,2)')
  })
})
