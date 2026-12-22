import { expect, it } from 'vitest'
import { decodeState, encodeState } from './share'
import { founding, latest, quantity, summarize } from './api'

it('übersteht den Weg durch die URL', () => {
  const s = { kind: 'city' as const, a: 'R62422', b: 'R7444', locked: true, views: { a: { center: [13.4, 52.5] as [number, number], zoom: 10.5 }, b: { center: [2.35, 48.85] as [number, number], zoom: 10.6 } } }
  expect(decodeState(encodeState(s))).toEqual(s)
})
it('weist kaputte Links ab', () => {
  for (const h of ['', '#city/x/y', '#planet/R1/R2', '#city/R1&x=2/R2']) expect(decodeState(h)).toBeNull()
})

const claim = (amount: string, unit: string, rank = 'normal', year?: string) => ({
  rank, mainsnak: { datavalue: { value: { amount, unit: `http://www.wikidata.org/entity/${unit}` } } },
  qualifiers: year ? { P585: [{ datavalue: { value: { time: `+${year}-12-31T00:00:00Z` } } }] } : undefined,
})
it('liest Wikidata-Werte mit Jahr, Rang und Einheit', () => {
  const c = {
    P1082: [claim('+100', '1', 'normal', '2010'), claim('+130', '1', 'normal', '2023'), claim('+999', '1', 'deprecated', '2025')],
    P2046: [claim('+1000', 'Q35852')],
    P571: [{ rank: 'normal', mainsnak: { datavalue: { value: { time: '-0753-04-21T00:00:00Z', precision: 11 } } } }],
  }
  expect(latest(c, 'P1082')).toEqual({ value: 130, year: 2023 })
  expect(quantity(c, 'P2046', { Q35852: 0.01 })).toBeCloseTo(10)
  expect(founding(c)?.year).toBe(-753)
  expect(latest({}, 'P1082')).toBeUndefined()
})
it('fasst Tageswerte zu Monaten zusammen', () => {
  const time = Array.from({ length: 12 }, (_, m) => `2025-${String(m + 1).padStart(2, '0')}-01`)
  const c = summarize(2025, { time, temperature_2m_mean: time.map((_, i) => i), precipitation_sum: time.map(() => 10) })
  expect(c.temps[6]).toBe(6)
  expect(c.totalRain).toBe(120)
})
