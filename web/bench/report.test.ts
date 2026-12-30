import { describe, expect, it } from 'vitest'
import { formatRun, summarise } from './report.ts'

describe('summarise', () => {
  it('keeps the fastest sample, the median and the sample count of each case', () => {
    expect(summarise({ deep: [709, 703, 1200], pan: [4, 2, 3, 9] })).toEqual({
      deep: { minMs: 703, medianMs: 709, samples: 3 },
      pan: { minMs: 2, medianMs: 3.5, samples: 4 },
    })
  })
})

describe('formatRun', () => {
  const run = {
    deep: { minMs: 703.04, medianMs: 709, samples: 12 },
    'colour cycled': { minMs: 9.5, medianMs: 11.25, samples: 60 },
  }

  it('prints one aligned line per case', () => {
    expect(formatRun(run)).toBe(
      [
        'case              min ms  median ms  samples',
        'deep              703.04     709.00       12',
        'colour cycled       9.50      11.25       60',
      ].join('\n'),
    )
  })

  it('compares the fastest samples with an earlier run, marking changes over 5%', () => {
    const before = {
      deep: { minMs: 1000, medianMs: 1000, samples: 12 },
      'colour cycled': { minMs: 9.4, medianMs: 9.4, samples: 60 },
    }
    expect(formatRun(run, before)).toBe(
      [
        'case              min ms  median ms  samples  before ms   change',
        'deep              703.04     709.00       12    1000.00   -29.7% *',
        'colour cycled       9.50      11.25       60       9.40    +1.1%',
      ].join('\n'),
    )
  })

  it('does not mark a change of exactly 5% either way', () => {
    const of = (ms: number) => ({ deep: { minMs: ms, medianMs: ms, samples: 1 } })
    expect(formatRun(of(105), of(100))).toMatch(/\+5\.0%$/)
    expect(formatRun(of(95), of(100))).toMatch(/-5\.0%$/)
  })

  it('says so when the earlier run lacks a case', () => {
    const before = { deep: { minMs: 703.04, medianMs: 709, samples: 12 } }
    expect(formatRun(run, before).split('\n').slice(1)).toEqual([
      'deep              703.04     709.00       12     703.04    +0.0%',
      'colour cycled       9.50      11.25       60          -      new',
    ])
  })
})
