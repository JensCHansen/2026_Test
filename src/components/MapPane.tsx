import { useEffect, useMemo, useRef, useState } from 'react'
import { Map as GlMap, setWorkerUrl, type GeoJSONSource, type MapMouseEvent, type MapTouchEvent, type StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { focusCenter, fromLocal, localShape, resolutionAt, runwayRing } from '../lib/geo'
import { fmtMeters } from '../lib/format'
import type { RefObject } from '../lib/objects'
import type { LngLat, Place, Side } from '../lib/types'
import { Icon } from './Icon'

setWorkerUrl(workerUrl)

export const MAP_COLORS = { a: '#2ec9e6', b: '#ff9350' }
export interface Layers { labels: boolean; roads: boolean; outline: boolean; focus: boolean }

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/'
const raster = (path: string, maxzoom: number, attribution = '') =>
  ({ type: 'raster' as const, tiles: [`${ESRI}${path}/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom, attribution })
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const geojson = () => ({ type: 'geojson' as const, data: EMPTY })

function makeStyle(side: Side): StyleSpecification {
  const own = MAP_COLORS[side]
  const other = MAP_COLORS[side === 'a' ? 'b' : 'a']
  return {
    version: 8,
    sources: {
      img: raster('World_Imagery', 18, 'Bilder © Esri, Maxar, Earthstar Geographics · Grenzen © OpenStreetMap-Mitwirkende'),
      roads: raster('Reference/World_Transportation', 18),
      labels: raster('Reference/World_Boundaries_and_Places', 18),
      mask: geojson(), outline: geojson(), runways: geojson(), stamp: geojson(), ref: geojson(), measure: geojson(),
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#0b1219' } },
      { id: 'img', type: 'raster', source: 'img', paint: { 'raster-brightness-min': 0.1, 'raster-saturation': 0.15, 'raster-contrast': 0.08 } },
      { id: 'roads', type: 'raster', source: 'roads', paint: { 'raster-opacity': 0.75 } },
      { id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': '#060a0f', 'fill-opacity': 0.38, 'fill-antialias': false } },
      { id: 'labels', type: 'raster', source: 'labels' },
      { id: 'outline-glow', type: 'line', source: 'outline', paint: { 'line-color': own, 'line-width': 12, 'line-blur': 10, 'line-opacity': 0.6 } },
      { id: 'outline', type: 'line', source: 'outline', layout: { 'line-join': 'round' }, paint: { 'line-color': own, 'line-width': 2 } },
      { id: 'runways', type: 'fill', source: 'runways', paint: { 'fill-color': own, 'fill-opacity': 0.55 } },
      { id: 'runways-line', type: 'line', source: 'runways', layout: { 'line-join': 'round' }, paint: { 'line-color': own, 'line-width': 1.5 } },
      { id: 'stamp', type: 'fill', source: 'stamp', paint: { 'fill-color': other, 'fill-opacity': 0.3 } },
      { id: 'stamp-line', type: 'line', source: 'stamp', layout: { 'line-join': 'round' }, paint: { 'line-color': other, 'line-width': 2 } },
      { id: 'ref', type: 'fill', source: 'ref', paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.55 } },
      { id: 'ref-line', type: 'line', source: 'ref', paint: { 'line-color': '#ffffff', 'line-width': 2 } },
      { id: 'measure-back', type: 'line', source: 'measure', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#060a0f', 'line-width': 7, 'line-opacity': 0.6 } },
      { id: 'measure', type: 'line', source: 'measure', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 3 } },
    ],
  }
}

const poly = (coordinates: LngLat[][]): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates } })
const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features })
const WORLD: LngLat[] = [[-360, -85], [360, -85], [360, 85], [-360, 85], [-360, -85]]

interface Props {
  side: Side
  place: Place | null
  other: Place | null
  layers: Layers
  stampOn: boolean
  onStamp: (on: boolean) => void
  refObject: RefObject | null
  measuring: boolean
  line: [LngLat, LngLat] | null
  onPoint: (side: Side, type: 'click' | 'move', p: LngLat) => void
  onMap: (side: Side, map: GlMap | null) => void
  children?: React.ReactNode
}

export function MapPane(props: Props) {
  const { side, place, other, layers, stampOn, onStamp, refObject, measuring, line } = props
  const box = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<GlMap | null>(null)
  const [stampPos, setStampPos] = useState<LngLat | null>(null)
  const [refPos, setRefPos] = useState<LngLat | null>(null)
  const [angle, setAngle] = useState(0)
  const live = useRef({ ...props, stampPos, refPos })
  live.current = { ...props, stampPos, refPos }

  useEffect(() => {
    const m = new GlMap({
      container: box.current!, style: makeStyle(side), center: [10, 30], zoom: 1.5, minZoom: 1, maxZoom: 20,
      dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: { compact: true },
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    })
    // Schmale Karten: Quellen eingeklappt starten, sie stehen vollständig in der Fußzeile
    if (box.current!.clientWidth < 420) {
      m.once('idle', () => box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))
    }
    m.touchZoomRotate.disableRotation()
    m.keyboard.disableRotation()
    m.once('style.load', () => { setMap(m); live.current.onMap(side, m) })

    // Stempel und Referenzobjekt sind mit Maus und Finger verschiebbar
    let drag: { layer: 'stamp' | 'ref'; from: LngLat; start: LngLat } | null = null
    const begin = (layer: 'stamp' | 'ref') => (e: MapMouseEvent | MapTouchEvent) => {
      const start = layer === 'stamp' ? live.current.stampPos : live.current.refPos
      if (drag || live.current.measuring || !start || ('points' in e && e.points.length > 1)) return
      e.preventDefault()
      drag = { layer, from: [e.lngLat.lng, e.lngLat.lat], start }
      m.getCanvas().style.cursor = 'grabbing'
    }
    const move = (e: MapMouseEvent | MapTouchEvent) => {
      const p: LngLat = [e.lngLat.lng, e.lngLat.lat]
      if (drag) {
        const next: LngLat = [drag.start[0] + p[0] - drag.from[0], Math.max(-84, Math.min(84, drag.start[1] + p[1] - drag.from[1]))]
        ;(drag.layer === 'stamp' ? setStampPos : setRefPos)(next)
      } else if (live.current.measuring) live.current.onPoint(side, 'move', p)
    }
    const end = () => { if (drag) { drag = null; m.getCanvas().style.cursor = '' } }
    for (const l of ['ref', 'stamp'] as const) {
      m.on('mousedown', l, begin(l))
      m.on('touchstart', l, begin(l))
      m.on('mouseenter', l, () => { if (!live.current.measuring && !drag) m.getCanvas().style.cursor = 'grab' })
      m.on('mouseleave', l, () => { if (!drag) m.getCanvas().style.cursor = '' })
    }
    m.on('mousemove', move)
    m.on('touchmove', move)
    m.on('touchend', end)
    window.addEventListener('mouseup', end)
    m.on('click', e => { if (live.current.measuring) live.current.onPoint(side, 'click', [e.lngLat.lng, e.lngLat.lat]) })
    return () => { window.removeEventListener('mouseup', end); live.current.onMap(side, null); m.remove() }
  }, [side])

  const put = (id: string, features: GeoJSON.Feature[]): void => { (map?.getSource(id) as GeoJSONSource | undefined)?.setData(collection(features)) }

  useEffect(() => {
    const shape = place?.shape
    put('outline', shape ? shape.map(poly) : [])
    put('mask', shape ? [poly([WORLD, ...shape.map(p => p[0])]), ...shape.flatMap(p => p.slice(1).map(h => poly([h])))] : [])
    put('runways', (place?.runways ?? []).map(runwayRing).filter(r => r !== null).map(r => poly([r])))
  }, [map, place])

  useEffect(() => {
    if (!map) return
    const show = (id: string, on: boolean) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    show('labels', layers.labels)
    show('roads', layers.roads)
    show('mask', layers.focus)
    for (const id of ['outline', 'outline-glow', 'runways', 'runways-line']) show(id, layers.outline)
  }, [map, layers])

  const ghost = useMemo(() => (other ? localShape(other) : null), [other])
  useEffect(() => { setStampPos(place ? focusCenter(place) : null); setAngle(0) }, [place?.id, other?.id, stampOn])
  useEffect(() => {
    const at = stampPos
    if (!stampOn || !ghost || !at) return put('stamp', [])
    const conv = (r: [number, number][]) => r.map(p => fromLocal(at, p, angle))
    put('stamp', [...ghost.outline.map(p => poly(p.map(conv))), ...ghost.runways.map(r => poly([conv(r)]))])
  }, [map, stampOn, ghost, stampPos, angle])

  useEffect(() => { setRefPos(map && refObject ? map.getCenter().toArray() as LngLat : null) }, [map, refObject])
  useEffect(() => { if (place) setRefPos(p => p && focusCenter(place)) }, [place?.id])
  useEffect(() => {
    put('ref', refObject && refPos ? [poly(refObject.rings.map(r => r.map(p => fromLocal(refPos, p))))] : [])
  }, [map, refObject, refPos])

  useEffect(() => {
    put('measure', line ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } }] : [])
  }, [map, line])

  return (
    <section className={`pane ${side}${measuring ? ' measuring' : ''}`} aria-label={`Karte ${side.toUpperCase()}`}>
      <div className="map" ref={box} />
      {props.children}
      <div className="pane-foot">
        <ScaleBar map={map} />
        {other && ghost && (ghost.outline.length > 0 || ghost.runways.length > 0) && (
          <div className="stamp-ctl">
            <button className="chip" aria-pressed={stampOn} onClick={() => onStamp(!stampOn)} title={`Umriss von ${other.name} hier auflegen`}>
              <Icon name="stamp" /><span>{other.iata ?? other.name} auflegen</span>
            </button>
            {stampOn && (
              <label className="rotate">
                <span>{angle}°</span>
                <input type="range" min={-180} max={180} value={angle} aria-label="Umriss drehen" onChange={e => setAngle(+e.target.value)} />
              </label>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

/** Runde Streckenlänge, die höchstens maxPx breit ist */
export function niceScale(res: number, maxPx: number) {
  const raw = res * maxPx
  const pow = 10 ** Math.floor(Math.log10(raw))
  const meters = [5, 2, 1].map(f => f * pow).find(v => v <= raw) ?? pow
  return { meters, px: meters / res }
}

function ScaleBar({ map }: { map: GlMap | null }) {
  const [res, setRes] = useState<number | null>(null)
  useEffect(() => {
    if (!map) return
    const update = () => setRes(resolutionAt(map.getZoom(), map.getCenter().lat))
    update()
    map.on('move', update)
    return () => { map.off('move', update) }
  }, [map])
  if (!res) return <span />
  const { meters, px } = niceScale(res, 120)
  return <div className="scale" style={{ width: px }}>{fmtMeters(meters)}</div>
}
