import { describe, expect, it } from 'vitest'
import { bearing, destination, distance, fromLocal, mainPart, matchZoom, overlap, resolutionAt, shapeStats, toLocal, zoomForResolution } from './geo'
import type { LngLat, Shape } from './types'

const circle = (c: LngLat, r: number): Shape => [[Array.from({ length: 361 }, (_, i) => destination(c, (i * Math.PI) / 180, r))]]
const square = (c: LngLat, h: number): Shape => [[([[-h, -h], [h, -h], [h, h], [-h, h], [-h, -h]] as [number, number][]).map(p => fromLocal(c, p))]]
const local = (c: LngLat, s: Shape) => ({ outline: s.map(p => p.map(r => r.map(q => toLocal(c, q)))), runways: [] })

describe('Maßstab', () => {
  it('gleicht Oslo und Singapur auf dieselbe Bodenauflösung ab', () => {
    const z = matchZoom(11, 59.91, 1.35)
    expect(resolutionAt(z, 1.35)).toBeCloseTo(resolutionAt(11, 59.91), 6)
    expect(z - 11).toBeCloseTo(1, 1)
  })
  it('rechnet Auflösung und Zoom ineinander um', () => {
    expect(zoomForResolution(resolutionAt(12.3, 48), 48)).toBeCloseTo(12.3, 9)
  })
})

describe('Geometrie', () => {
  it('kennt die Luftlinie Berlin–Paris', () => {
    expect(distance([13.405, 52.52], [2.3522, 48.8566]) / 1000).toBeCloseTo(877.5, -1)
  })
  it('kehrt Zielpunkt und Peilung um', () => {
    const p = destination([10, 50], 1, 20000)
    expect(distance([10, 50], p)).toBeCloseTo(20000, 3)
    expect(bearing([10, 50], p)).toBeCloseTo(1, 6)
  })
  it('erhält Fläche und Ausdehnung beim Verschieben zum Äquator', () => {
    const src: LngLat = [10, 60]
    const at = shapeStats(square(src, 10000))
    const moved = shapeStats(square([103, 1], 10000))
    expect(at.area / 1e6).toBeCloseTo(400, 0)
    expect(moved.area / at.area).toBeCloseTo(1, 3)
    expect(moved.extent / at.extent).toBeCloseTo(1, 3)
  })
  it('bewertet einen Kreis als maximal kompakt, ein Quadrat mit 2/π', () => {
    expect(shapeStats(circle([5, 45], 8000)).compactness).toBeCloseTo(1, 2)
    expect(shapeStats(square([5, 45], 8000)).compactness).toBeCloseTo(2 / Math.PI, 2)
  })
  it('ignoriert ferne Exklaven bei der Ausdehnung, nicht bei der Fläche', () => {
    const s = shapeStats([...square([139, 35], 20000), ...square([142, 27], 2000)])
    expect(s.extent / 1000).toBeCloseTo(56.6, 0)
    expect(s.area / 1e6).toBeCloseTo(1616, -1)
  })
  it('wählt den Teil um den Stadtmittelpunkt, auch wenn ein anderer größer ist', () => {
    const [city, sea] = [square([139.5, 35.7], 20000), square([139.5, 33], 60000)]
    expect(mainPart([...sea, ...city], [139.5, 35.7])).toEqual(city)
  })
  it('berechnet die Deckung', () => {
    const c: LngLat = [5, 45]
    const [big, small] = [local(c, square(c, 2000)), local(c, square(c, 1000))]
    expect(overlap(big, big)).toBe(1)
    expect(overlap(big, small)).toBeCloseTo(0.25, 1)
  })
})
