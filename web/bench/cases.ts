/**
 * What the benchmark times. The views are the ones the 2026-12 performance
 * review measured, so its numbers and later runs can be read side by side.
 */
import { NORMALISATIONS } from '../src/settings.ts'
import type { BenchOptions, ComputeCase } from './harness.ts'

type View = Omit<ComputeCase, 'field'>

const MANDELBROT = { kind: 'mandelbrot', cRe: 0, cIm: 0 } as const
const HD = { width: 1280, height: 720 }
// A quarter of the pixels, for the views that iterate the most.
const SMALL = { width: 640, height: 360 }

/** The app's opening view: a mix of escaping and interior pixels. */
const OPENING: View = {
  name: 'opening',
  ...MANDELBROT,
  re: -0.7435,
  im: 0.1314,
  zoom: 200,
  maxIter: 256,
  ...HD,
}

/**
 * Almost every pixel escapes, after about a thousand iterations (the view of
 * the E2E suite's deep pan test).
 */
const DEEP: View = {
  name: 'deep',
  ...MANDELBROT,
  re: -0.743643887037151,
  im: 0.13182590420533,
  zoom: 2e8,
  maxIter: 4096,
  ...SMALL,
}

const VIEWS: readonly View[] = [
  OPENING,
  // Shallow: most pixels escape at once or are culled as cardioid or bulb.
  { name: 'whole set', ...MANDELBROT, re: -0.5, im: 0, zoom: 1, maxIter: 256, ...HD },
  { name: 'whole set 8192', ...MANDELBROT, re: -0.5, im: 0, zoom: 1, maxIter: 8192, ...SMALL },
  DEEP,
  // Interior-heavy, and Julia has no cardioid or bulb to cull: this leans on
  // the periodicity check.
  {
    name: 'julia rabbit',
    kind: 'julia',
    cRe: -0.123,
    cIm: 0.745,
    re: 0,
    im: 0,
    zoom: 1,
    maxIter: 4096,
    ...HD,
  },
  // The app's default Julia constant.
  {
    name: 'julia default',
    kind: 'julia',
    cRe: -0.7,
    cIm: 0.27015,
    re: 0,
    im: 0,
    zoom: 1,
    maxIter: 256,
    ...HD,
  },
]

export const CASES: Omit<BenchOptions, 'rounds' | 'now'> = {
  compute: [
    ...VIEWS.map((view): ComputeCase => ({ ...view, field: 'escape-time' })),
    ...VIEWS.map(
      (view): ComputeCase => ({ ...view, name: `${view.name} DE`, field: 'distance-estimate' }),
    ),
    // A short drag: the kept pixels move and an L-shaped strip is computed.
    { ...OPENING, name: 'opening pan', field: 'escape-time', panBy: { dx: 32, dy: 16 } },
    // `maxIter` up one stop of the slider: only the inside pixels can change.
    ...(['escape-time', 'distance-estimate'] as const).flatMap((field): ComputeCase[] => {
      const suffix = field === 'distance-estimate' ? ' DE' : ''
      return [
        { ...OPENING, name: `opening raise${suffix}`, field, maxIter: 320, raiseFrom: 256 },
        { ...DEEP, name: `deep raise${suffix}`, field, maxIter: 5120, raiseFrom: 4096 },
      ]
    }),
  ],
  colour: {
    // The app's largest render buffer (`MAX_RENDER_PIXELS`, 2.5M pixels).
    frame: { ...OPENING, field: 'escape-time', width: 2108, height: 1185 },
    modes: NORMALISATIONS,
  },
  // Long enough for several samples a round of the shorter cases.
  budgetMs: 60,
  setupBudgetMs: 500,
}
