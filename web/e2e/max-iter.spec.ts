import { expect, type Page, test } from '@playwright/test'
import {
  boot,
  DEEP_HASH,
  hashParam,
  START_HASH,
  settledRgba,
  timeRenders,
  waitForSettledFrame,
} from './app.js'

/** Move the iterations slider up one stop; returns when, in the page's clock. */
function raiseIterations(page: Page): Promise<number> {
  return page.locator('#max-iter').evaluate((slider: HTMLInputElement) => {
    slider.stepUp()
    const at = performance.now()
    slider.dispatchEvent(new Event('change', { bubbles: true }))
    return at
  })
}

test.describe('raising the iterations', () => {
  // Small, so comparing raw pixels stays cheap.
  test.use({ viewport: { width: 480, height: 320 } })

  test('paints what a fresh render of the view does', async ({ page, context }) => {
    await boot(page, START_HASH)
    const low = await settledRgba(page)
    await raiseIterations(page)
    await expect.poll(() => hashParam(page, 'it')).toBe('320')
    const raised = await settledRgba(page)
    expect(raised.equals(low), 'the raise changed nothing on screen').toBe(false)

    // The same view, rendered from scratch in a page of its own.
    const fresh = await context.newPage()
    await boot(fresh, new URL(page.url()).hash)
    const expected = await settledRgba(fresh)
    expect(raised.equals(expected), 'the raised frame differs from a fresh one').toBe(true)
  })
})

test('raising the iterations computes only the pixels inside the set', async ({ page }) => {
  test.setTimeout(120_000)
  const renders = await timeRenders(page)
  await boot(page, DEEP_HASH)
  const full = await renders.doneAfter(await renders.ready())
  await waitForSettledFrame(page)

  // Almost every pixel of this view has escaped by 4096 iterations.
  const raise = await renders.doneAfter(await raiseIterations(page))
  await expect.poll(() => hashParam(page, 'it')).toBe('5120')

  console.log(`full frame ${Math.round(full)} ms, raise ${Math.round(raise)} ms`)
  // Computing the whole frame again would take about 100%.
  expect(raise).toBeLessThan(0.5 * full)
})
