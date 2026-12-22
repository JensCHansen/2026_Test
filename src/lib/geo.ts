import type { LngLat, Place, Ring, Runway, Shape } from './types'

export const EARTH_R = 6371008.8
const RAD = Math.PI / 180
const TILE = 512
const EQUATOR = 2 * Math.PI * 6378137

/** Meter pro CSS-Pixel einer Web-Mercator-Karte */
export const resolutionAt = (zoom: number, lat: number) =>
  (EQUATOR * Math.cos(lat * RAD)) / (TILE * 2 ** zoom)

export const zoomForResolution = (res: number, lat: number) =>
  Math.log2((EQUATOR * Math.cos(lat * RAD)) / (TILE * res))

/** Zoomstufe, die an latTo denselben Bodenmaßstab ergibt wie zoom an latFrom */
export const matchZoom = (zoom: number, latFrom: number, latTo: number) =>
  zoom + Math.log2(Math.cos(latTo * RAD) / Math.cos(latFrom * RAD))

export function distance([lo1, la1]: LngLat, [lo2, la2]: LngLat) {
  const s = Math.sin(((la2 - la1) * RAD) / 2) ** 2 +
    Math.cos(la1 * RAD) * Math.cos(la2 * RAD) * Math.sin(((lo2 - lo1) * RAD) / 2) ** 2
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)))
}

/** Peilung in Radiant, 0 = Nord, im Uhrzeigersinn */
export function bearing([lo1, la1]: LngLat, [lo2, la2]: LngLat) {
  const d = (lo2 - lo1) * RAD
  return Math.atan2(
    Math.sin(d) * Math.cos(la2 * RAD),
    Math.cos(la1 * RAD) * Math.sin(la2 * RAD) - Math.sin(la1 * RAD) * Math.cos(la2 * RAD) * Math.cos(d),
  )
}

export function destination([lon, lat]: LngLat, brg: number, dist: number): LngLat {
  const d = dist / EARTH_R
  const la = lat * RAD
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(brg))
  const dLon = Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2))
  return [lon + dLon / RAD, la2 / RAD]
}

/** Lokale Meterkoordinaten (Ost, Nord), abstandstreu um den Mittelpunkt */
export function toLocal(center: LngLat, p: LngLat): [number, number] {
  const d = distance(center, p)
  const b = bearing(center, p)
  return [d * Math.sin(b), d * Math.cos(b)]
}

export const fromLocal = (center: LngLat, [x, y]: [number, number], rotation = 0): LngLat =>
  destination(center, Math.atan2(x, y) + rotation * RAD, Math.hypot(x, y))

export function ringArea(ring: Ring) {
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [lo1, la1] = ring[i]
    const [lo2, la2] = ring[(i + 1) % ring.length]
    sum += (lo2 - lo1) * RAD * (2 + Math.sin(la1 * RAD) + Math.sin(la2 * RAD))
  }
  return Math.abs((sum * EARTH_R * EARTH_R) / 2)
}

const polygonArea = (poly: Ring[]) =>
  poly.reduce((sum, ring, i) => sum + (i ? -1 : 1) * ringArea(ring), 0)

export const shapeArea = (shape: Shape) => shape.reduce((s, p) => s + polygonArea(p), 0)

export type Bounds = [number, number, number, number]

export function boundsOf(points: LngLat[]): Bounds {
  const b: Bounds = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of points) {
    if (x < b[0]) b[0] = x
    if (y < b[1]) b[1] = y
    if (x > b[2]) b[2] = x
    if (y > b[3]) b[3] = y
  }
  return b
}

const boundsCenter = (b: Bounds): LngLat => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]

/**
 * Hauptteil einer Form: das Polygon um den Ankerpunkt (sonst das größte) plus nahe
 * Teile. Lässt ferne Exklaven weg (Tokio verwaltet z. B. Inseln 1000 km südlich,
 * deren Meeresflächen größer sind als die Stadt selbst).
 */
export function mainPart(shape: Shape, anchor?: LngLat): Shape {
  if (shape.length < 2) return shape
  const biggest = (anchor && shape.find(p => inside(anchor[0], anchor[1], p))) ??
    shape.reduce((m, p) => (polygonArea(p) > polygonArea(m) ? p : m))
  const b = boundsOf(biggest[0])
  const c = boundsCenter(b)
  const reach = distance([b[0], b[1]], [b[2], b[3]])
  return shape.filter(p => p === biggest || distance(c, boundsCenter(boundsOf(p[0]))) < reach * 0.75)
}

function hull(points: [number, number][]) {
  const pts = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1])
  const half = (list: [number, number][]) => {
    const out: [number, number][] = []
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]]
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break
        out.pop()
      }
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...half(pts), ...half(pts.reverse())]
}

/** Größter Abstand zweier Punkte der Form in Metern */
export function diameter(points: LngLat[]) {
  const c = boundsCenter(boundsOf(points))
  const h = hull(points.map(p => toLocal(c, p)))
  let max = 0
  for (let i = 0; i < h.length; i++)
    for (let j = i + 1; j < h.length; j++)
      max = Math.max(max, Math.hypot(h[i][0] - h[j][0], h[i][1] - h[j][1]))
  return max
}

const perimeter = (shape: Shape) =>
  shape.reduce((s, [outer]) => s + outer.reduce((t, p, i) => t + distance(p, outer[(i + 1) % outer.length]), 0), 0)

export interface ShapeStats { area: number; extent: number; perimeter: number; compactness: number }

export function shapeStats(shape: Shape): ShapeStats {
  const main = mainPart(shape)
  const extent = diameter(main.flatMap(p => p[0]))
  return {
    area: shapeArea(shape),
    extent,
    perimeter: perimeter(main),
    // Fläche relativ zum Kreis mit gleichem Durchmesser: Kreis = 1, alles andere kleiner
    compactness: shapeArea(main) / ((Math.PI * extent ** 2) / 4),
  }
}

/** Landebahn als maßstabsgetreues Rechteck */
export function runwayRing(rw: Runway): Ring | null {
  if (!rw.ends) return null
  const p: LngLat = [rw.ends[0], rw.ends[1]]
  const q: LngLat = [rw.ends[2], rw.ends[3]]
  const b = bearing(p, q)
  const w = (rw.width ?? 45) / 2
  const [l, r] = [b - Math.PI / 2, b + Math.PI / 2]
  const c1 = destination(p, l, w)
  return [c1, destination(q, l, w), destination(q, r, w), destination(p, r, w), c1]
}

/** Punkte, die beim Einpassen sichtbar sein sollen */
export function focusPoints(place: Place): LngLat[] {
  const pts: LngLat[] = place.shape ? mainPart(place.shape).flatMap(p => p[0]) : []
  for (const r of place.runways) if (r.ends) pts.push([r.ends[0], r.ends[1]], [r.ends[2], r.ends[3]])
  if (pts.length) return pts
  const d = place.kind === 'city' ? 8000 : 2500
  return [0, 1, 2, 3].map(i => destination(place.center, (i * Math.PI) / 2, d))
}

export const focusCenter = (place: Place): LngLat => boundsCenter(boundsOf(focusPoints(place)))

/** Meter pro Pixel, bei denen der Ort in ein Feld der Größe w × h passt */
export function fitResolution(place: Place, w: number, h: number) {
  const b = boundsOf(focusPoints(place))
  const [cx, cy] = boundsCenter(b)
  return Math.max(distance([b[0], cy], [b[2], cy]) / w, distance([cx, b[1]], [cx, b[3]]) / h)
}

/** Alle Ringe eines Orts (Umriss + Bahnen) in lokalen Metern, zum Stempeln und Zeichnen */
export interface LocalShape { outline: [number, number][][][]; runways: [number, number][][] }

export function localShape(place: Place): LocalShape {
  const c = focusCenter(place)
  const conv = (ring: Ring) => ring.map(p => toLocal(c, p))
  return {
    outline: place.shape ? mainPart(place.shape).map(poly => poly.map(conv)) : [],
    runways: place.runways.map(runwayRing).filter(r => r !== null).map(conv),
  }
}

function inside(x: number, y: number, rings: [number, number][][]) {
  let hit = false
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i]
      const [xj, yj] = r[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
    }
  return hit
}

/** Schnittfläche geteilt durch Vereinigungsfläche, beide Formen mittig übereinander */
export function overlap(a: LocalShape, b: LocalShape, steps = 80) {
  const thin = (s: LocalShape) => s.outline.flat().map(r => {
    const n = Math.ceil(r.length / 500)
    return r.filter((_, i) => i % n === 0)
  })
  const [ra, rb] = [thin(a), thin(b)]
  if (!ra.length || !rb.length) return null
  const max = Math.max(...[...ra, ...rb].flat().map(p => Math.max(Math.abs(p[0]), Math.abs(p[1]))))
  let both = 0, any = 0
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < steps; j++) {
      const x = ((i + 0.5) / steps) * 2 * max - max
      const y = ((j + 0.5) / steps) * 2 * max - max
      const ia = inside(x, y, ra), ib = inside(x, y, rb)
      if (ia && ib) both++
      if (ia || ib) any++
    }
  return any ? both / any : null
}
