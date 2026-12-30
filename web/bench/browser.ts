/**
 * Times the shipped WASM in headless Chromium at several thread counts. Run it
 * with `pnpm bench:browser`.
 */
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { poolSize } from '../src/worker/work-split.ts'
import { cli } from './cli.ts'
import type { BenchReply, BenchRequest } from './worker.ts'

const { rounds, report, save, threads } = cli({ threads: true })

// The dev server sends the cross-origin isolation headers threads need and
// fixes up the pool's worker script (vite.config.ts). No file watching: an
// edit during a run must not reload the page.
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
})
try {
  await server.listen()
  const base = server.resolvedUrls?.local[0]
  if (base === undefined) throw new Error('the dev server has no local URL')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.goto(`${base}bench/index.html`)
    // By default: one thread, the app's pool and every core, by the browser's
    // own count of the cores, which is the one the app sizes its pool from.
    const cores = await page.evaluate(() => navigator.hardwareConcurrency)
    for (const count of threads ?? new Set([1, poolSize(cores), cores])) {
      const request: BenchRequest = { threads: count, rounds }
      const reply = await page.evaluate(runInWorker, request)
      if ('error' in reply) throw new Error(`at ${count} threads: ${reply.error}`)
      report(`chromium, ${count} thread${count === 1 ? '' : 's'}`, reply.samples)
    }
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
save()

/** In the page: run one benchmark in a new worker, then stop that worker. */
function runInWorker(request: BenchRequest): Promise<BenchReply> {
  return new Promise((resolve) => {
    const worker = new Worker('/bench/worker.ts', { type: 'module' })
    const finish = (reply: BenchReply): void => {
      worker.terminate()
      resolve(reply)
    }
    worker.onmessage = ({ data }: MessageEvent<BenchReply>) => finish(data)
    worker.onerror = (event) => finish({ error: event.message || 'the worker failed to load' })
    worker.postMessage(request)
  })
}
