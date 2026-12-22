import type { Map as GlMap } from 'maplibre-gl'
import { MAP_COLORS, niceScale } from '../components/MapPane'
import { resolutionAt } from './geo'
import { fmtMeters } from './format'
import type { Place, Side } from './types'

/** Beide Karten samt Titel, Maßstab und Quellen als PNG */
export async function exportImage(maps: Record<Side, GlMap>, places: Record<Side, Place>) {
  const src = maps.a.getCanvas()
  const k = src.width / src.clientWidth
  const [w, h, head, foot, gap] = [src.width, src.height, 84 * k, 34 * k, 4 * k]
  const cv = document.createElement('canvas')
  cv.width = w * 2 + gap
  cv.height = h + head + foot
  const g = cv.getContext('2d')!
  const font = (px: number, weight: number) => `${weight} ${px * k}px "Instrument Sans Variable", sans-serif`
  g.fillStyle = '#0a0f15'
  g.fillRect(0, 0, cv.width, cv.height)
  ;(['a', 'b'] as const).forEach((side, i) => {
    const x = i * (w + gap)
    g.drawImage(maps[side].getCanvas(), x, head, w, h)
    g.fillStyle = MAP_COLORS[side]
    g.beginPath(); g.arc(x + 26 * k, 34 * k, 7 * k, 0, 7); g.fill()
    g.fillStyle = '#eef4f8'
    g.font = font(24, 650)
    g.fillText(places[side].name, x + 44 * k, 42 * k, w - 60 * k)
    g.fillStyle = '#9aabb9'
    g.font = font(14, 450)
    g.fillText(places[side].sub, x + 44 * k, 64 * k, w - 60 * k)

    const { meters, px } = niceScale(resolutionAt(maps[side].getZoom(), maps[side].getCenter().lat), 160)
    const [bx, by] = [x + 24 * k, head + h - 28 * k]
    g.fillStyle = 'rgba(6,10,15,.7)'
    g.fillRect(bx - 10 * k, by - 26 * k, px * k + 20 * k, 40 * k)
    g.fillStyle = '#fff'
    g.fillRect(bx, by, px * k, 4 * k)
    g.font = font(14, 600)
    g.fillText(fmtMeters(meters), bx, by - 8 * k)
  })
  g.fillStyle = '#9aabb9'
  g.font = font(12, 450)
  g.fillText('Bilder © Esri, Maxar, Earthstar Geographics · Grenzen © OpenStreetMap-Mitwirkende · Flughäfen: OurAirports', 24 * k, cv.height - 12 * k, cv.width - 48 * k)

  const blob = await new Promise<Blob | null>(r => cv.toBlob(r, 'image/png'))
  if (!blob) throw new Error('Bild konnte nicht erzeugt werden.')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${places.a.name} vs ${places.b.name}.png`.replace(/[\\/:*?"<>|]/g, '-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
