import { describe, expect, it } from 'vitest'
import { type BenchWasm, type ComputeCase, runBench } from './harness.ts'

/**
 * A stand-in for the WASM module with its own clock: every call costs a known
 * time, so a sample's value says exactly which calls were inside the timer.
 */
function fakeWasm(): { wasm: BenchWasm; now: () => number; calls: string[] } {
  let clock = 0
  const calls: string[] = []
  class Viewport {
    readonly re: number
    readonly im: number
    readonly zoom: number
    readonly w: number
    readonly h: number
    constructor(re: number, im: number, zoom: number, w: number, h: number) {
      this.re = re
      this.im = im
      this.zoom = zoom
      this.w = w
      this.h = h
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
      clock += 7
      calls.push(`colorize mode=${mode}`)
      return 0
    },
  } as unknown as BenchWasm
  return { wasm, now: () => clock, calls }
}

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

  it('computes another frame before each sample, so none is a free repeat of the last', () => {
    // compute_band reuses the frame it holds when the view hasn't moved (#170).
    const { wasm, now, calls } = fakeWasm()
    runBench(wasm, { compute: [VIEW], rounds: 2, budgetMs: 1, now })
    const frames = calls.filter((call) => call.includes('[0,')).map((call) => call.split(' [')[0])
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
    const frames = calls.filter((call) => call.includes('[0,')).map((call) => call.split(' [')[0])
    // The fake viewport moves its centre by -dx, so -0.5 becomes -4.5.
    expect(frames.slice(-2)).toEqual([
      'compute re=-0.5 40x24 it=256',
      'compute re=-4.5 40x24 it=256',
    ])
    expect(samples).toEqual({ pan: [24] })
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
    const samples = runBench(wasm, { compute: [], colour, rounds: 2, budgetMs: 1, now })
    expect(samples).toEqual({ 'colour cycled': [7, 7], 'colour clamped': [7, 7] })
    // The enum values from fractal-wasm: Cycled = 0, Clamped = 5.
    expect(calls.filter((call) => call.startsWith('colorize'))).toEqual([
      'colorize mode=0',
      'colorize mode=5',
      'colorize mode=0',
      'colorize mode=5',
    ])
    expect(calls[0]).toBe('compute re=-0.5 40x24 it=256 [0,2)')
  })
})
