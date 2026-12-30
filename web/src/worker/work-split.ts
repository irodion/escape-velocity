/**
 * How the render worker splits its work: a frame into bands, the cores into a
 * thread pool. Apart from the worker and its handler so the benchmark
 * (`web/bench/`) can follow the same rules without loading the WASM glue.
 */

/** How many bands to split a frame into (P2, #78). The worker yields to its
 *  event loop between bands and can abandon the rest when a newer viewport
 *  supersedes the in-flight one, so this sets the cancellation granularity:
 *  more bands = a doomed render stops sooner, at the cost of one extra
 *  WASM call + yield + progress post each. ~12 keeps per-band overhead
 *  negligible while bounding the worst-case wasted work to ~1/12 of a frame. */
const TARGET_BANDS = 12

/**
 * Split a frame of `height` rows into a contiguous partition of at most
 * {@link TARGET_BANDS} horizontal bands, each `[y0, y1)`. Bands are at least
 * one row tall (a short frame yields fewer bands, never empty ones) and the
 * last band absorbs the remainder. Pure and total.
 */
export function planBands(height: number): Array<readonly [number, number]> {
  const bandCount = Math.min(TARGET_BANDS, Math.max(1, height))
  const bandRows = Math.ceil(height / bandCount)
  const bands: Array<readonly [number, number]> = []
  for (let y0 = 0; y0 < height; y0 += bandRows) {
    bands.push([y0, Math.min(y0 + bandRows, height)] as const)
  }
  return bands
}

/**
 * The thread-pool size for a device with `cores` logical cores: one *fewer*,
 * because the pool runs alongside the coordinating worker and the main thread,
 * so claiming every core oversubscribes and can starve the compositor the
 * wheel Preview is composited on (P7, #83). A single-core device gets a pool
 * of one.
 */
export function poolSize(cores: number): number {
  return Math.max(1, cores - 1)
}
