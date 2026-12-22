import { useCallback, useEffect, useRef, useState } from 'react'
import type { Map as GlMap } from 'maplibre-gl'
import { Compare } from './components/Compare'
import { Icon, type IconName } from './components/Icon'
import { MapPane, type Layers } from './components/MapPane'
import { Search } from './components/Search'
import { enrichAirport, loadFacts, loadPlace, searchDirect } from './lib/api'
import { DUELS } from './lib/duels'
import { exportImage } from './lib/exportImage'
import { fmtMeters } from './lib/format'
import { bearing, destination, distance, fitResolution, focusCenter, matchZoom, resolutionAt, zoomForResolution } from './lib/geo'
import { REF_OBJECTS, type RefObject } from './lib/objects'
import { decodeState, encodeState, type View } from './lib/share'
import type { Facts, Kind, LngLat, Place, Side } from './lib/types'

type Pair<T> = Record<Side, T>
const flip = (s: Side): Side => (s === 'a' ? 'b' : 'a')
const SIDES = ['a', 'b'] as const
/** Kennzeichnet Kamerafahrten der App, damit der Maßstab-Lock nicht auf sie reagiert */
const AUTO = { auto: true }

const shared = decodeState(location.hash)
const DEFAULTS: Record<Kind, Pair<string>> = {
  city: { a: 'R62422', b: 'R7444' }, // Berlin, Paris
  airport: { a: 'EDDF', b: 'KATL' },
}
if (shared) DEFAULTS[shared.kind] = { a: shared.a, b: shared.b }

interface Measure { side: Side; from: LngLat; to: LngLat; done: boolean; otherCenter: LngLat }

export default function App() {
  const [kind, setKind] = useState<Kind>(shared?.kind ?? 'city')
  const [ids, setIds] = useState(DEFAULTS)
  const [places, setPlaces] = useState<Pair<Place | null>>({ a: null, b: null })
  const [facts, setFacts] = useState<Pair<Facts | null>>({ a: null, b: null })
  const [loading, setLoading] = useState<Pair<boolean>>({ a: true, b: true })
  const [errors, setErrors] = useState<Pair<string | null>>({ a: null, b: null })
  const [retry, setRetry] = useState(0)
  const [locked, setLocked] = useState(shared?.locked ?? true)
  const [layers, setLayers] = useState<Layers>({ labels: true, roads: false, outline: true, focus: true })
  const [stamp, setStamp] = useState<Pair<boolean>>({ a: false, b: false })
  const [refObject, setRefObject] = useState<RefObject | null>(null)
  const [measuring, setMeasuring] = useState(false)
  const [measure, setMeasure] = useState<Measure | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [maps, setMaps] = useState<Pair<GlMap | null>>({ a: null, b: null })
  const startViews = useRef<Pair<View> | undefined>(shared?.views)
  const pair = ids[kind]

  const onMap = useCallback((side: Side, map: GlMap | null) => setMaps(m => ({ ...m, [side]: map })), [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(t)
  }, [toast])

  /* ── Orte laden ── */
  const useSide = (side: Side) => {
    const id = pair[side]
    useEffect(() => {
      let alive = true
      const set = <T,>(fn: React.Dispatch<React.SetStateAction<Pair<T>>>, v: T) => { if (alive) fn(p => ({ ...p, [side]: v })) }
      set<Place | null>(setPlaces, null)
      set<Facts | null>(setFacts, null)
      set<string | null>(setErrors, null)
      set<boolean>(setLoading, true)
      ;(async () => {
        try {
          let place = await loadPlace(kind, id)
          set<Place | null>(setPlaces, place)
          if (kind === 'airport') {
            place = await enrichAirport(place).catch(() => place)
            set<Place | null>(setPlaces, place)
          }
          if (alive) loadFacts(place).then(f => set<Facts | null>(setFacts, f))
        } catch (e) {
          console.error(e)
          set<string | null>(setErrors, 'Der Ort konnte nicht geladen werden. Vielleicht ist OpenStreetMap gerade nicht erreichbar.')
        } finally { set<boolean>(setLoading, false) }
      })()
      return () => { alive = false }
    }, [side, kind, id, retry])
  }
  useSide('a')
  useSide('b')

  const choose = (side: Side, id: string) => setIds(s => ({ ...s, [kind]: { ...s[kind], [side]: id } }))

  /* ── Kamera ── */
  const { a: mapA, b: mapB } = maps
  const { a: placeA, b: placeB } = places
  const fit = useCallback(() => {
    const todo = ([[mapA, placeA], [mapB, placeB]] as const).flatMap(([map, place]) => {
      if (!map || !place) return []
      const { clientWidth: w, clientHeight: h } = map.getContainer()
      return [{ map, place, res: fitResolution(place, Math.max(80, w - 60), Math.max(80, h - 190)) }]
    })
    const max = Math.max(...todo.map(t => t.res))
    for (const { map, place, res } of todo) {
      const center = focusCenter(place)
      map.flyTo({ center, zoom: Math.min(19, zoomForResolution(locked ? max : res, center[1])), duration: 2200 }, AUTO)
    }
  }, [mapA, mapB, placeA, placeB, locked])

  // Flughafenumrisse kommen nach; dann neu einpassen, solange niemand die Karte bewegt hat
  const touched = useRef(false)
  useEffect(() => {
    const mark = (e: object) => { if (!('auto' in e)) touched.current = true }
    mapA?.on('move', mark)
    mapB?.on('move', mark)
    return () => { mapA?.off('move', mark); mapB?.off('move', mark) }
  }, [mapA, mapB])
  const pairKey = placeA && placeB && mapA && mapB ? `${placeA.id}|${placeB.id}` : null
  const fittedPair = useRef<string | null>(null)
  const fitKey = pairKey && `${pairKey}|${!!placeA?.shape}|${!!placeB?.shape}`
  useEffect(() => {
    if (!fitKey) return
    if (fittedPair.current === pairKey) {
      if (!touched.current) fit()
      return
    }
    fittedPair.current = pairKey
    const v = startViews.current
    startViews.current = undefined
    touched.current = !!v
    if (v) SIDES.forEach(s => maps[s]!.jumpTo(v[s], AUTO))
    else fit()
  }, [fitKey])

  const syncFrom = useCallback((side: Side) => {
    const [from, to] = side === 'a' ? [mapA, mapB] : [mapB, mapA]
    if (!from || !to) return
    to.jumpTo({ zoom: matchZoom(from.getZoom(), from.getCenter().lat, to.getCenter().lat) }, AUTO)
  }, [mapA, mapB])

  useEffect(() => {
    if (!locked || !mapA || !mapB) return
    const [a, b] = [(e: object) => { if (!('auto' in e)) syncFrom('a') }, (e: object) => { if (!('auto' in e)) syncFrom('b') }]
    mapA.on('move', a)
    mapB.on('move', b)
    return () => { mapA.off('move', a); mapB.off('move', b) }
  }, [locked, mapA, mapB, syncFrom])

  const toggleLock = () => {
    if (!locked) syncFrom('a')
    setLocked(!locked)
  }

  /* ── Teilbarer Link ── */
  const link = useCallback(() => {
    const view = (m: GlMap): View => ({ center: m.getCenter().toArray() as LngLat, zoom: m.getZoom() })
    return encodeState({ kind, ...pair, locked, views: mapA && mapB && placeA && placeB ? { a: view(mapA), b: view(mapB) } : undefined })
  }, [kind, pair, locked, mapA, mapB, placeA, placeB])
  useEffect(() => {
    if (!mapA || !mapB || !placeA || !placeB) return
    let t = 0
    const save = () => { clearTimeout(t); t = window.setTimeout(() => history.replaceState(null, '', link()), 300) }
    save()
    mapA.on('moveend', save)
    mapB.on('moveend', save)
    return () => { clearTimeout(t); mapA.off('moveend', save); mapB.off('moveend', save) }
  }, [mapA, mapB, placeA, placeB, link])
  useEffect(() => {
    const go = () => { if (decodeState(location.hash)) location.reload() }
    window.addEventListener('hashchange', go)
    return () => window.removeEventListener('hashchange', go)
  }, [])

  const share = async () => {
    history.replaceState(null, '', link())
    try {
      await navigator.clipboard.writeText(location.href)
      setToast('Link kopiert. Er öffnet genau diese Ansicht.')
    } catch { setToast('Kopieren ist hier nicht erlaubt. Der Link steht in der Adresszeile.') }
  }
  const saveImage = async () => {
    if (!mapA || !mapB || !placeA || !placeB) return
    try { await exportImage({ a: mapA, b: mapB }, { a: placeA, b: placeB }) } catch (e) { console.error(e); setToast('Das Bild konnte nicht erstellt werden.') }
  }

  /* ── Zufallsduell ── */
  const [rolling, setRolling] = useState(false)
  const lastDuel = useRef(-1)
  const duel = async () => {
    setRolling(true)
    try {
      const list = DUELS[kind]
      let i = lastDuel.current
      while (i === lastDuel.current) i = Math.floor(Math.random() * list.length)
      lastDuel.current = i
      const hits = await Promise.all(list[i].map(q => searchDirect(kind, q)))
      if (!hits[0][0] || !hits[1][0]) throw new Error('kein Treffer')
      setIds(s => ({ ...s, [kind]: { a: hits[0][0].id, b: hits[1][0].id } }))
    } catch { setToast('Die Suche ist gerade nicht erreichbar.') } finally { setRolling(false) }
  }

  /* ── Referenzobjekt und Messen ── */
  const chooseRef = (o: RefObject | null) => {
    setRefObject(o)
    touched.current = true
    if (!o) return
    for (const m of [mapA, mapB]) {
      if (!m) continue
      const width = m.getContainer().clientWidth
      const c = m.getCenter()
      const base = mapA!.getZoom()
      const px = o.size / resolutionAt(locked ? base : m.getZoom(), locked ? mapA!.getCenter().lat : c.lat)
      if (px < 60 || px > width * 0.8) m.easeTo({ zoom: Math.min(20, zoomForResolution(o.size / (width * 0.3), c.lat)), duration: 1400 }, AUTO)
    }
  }
  const onPoint = (side: Side, type: 'click' | 'move', p: LngLat) => {
    if (type === 'click' && (!measure || measure.done)) {
      const other = maps[flip(side)]
      if (other) setMeasure({ side, from: p, to: p, done: false, otherCenter: other.getCenter().toArray() as LngLat })
    } else if (measure && !measure.done && measure.side === side) setMeasure({ ...measure, to: p, done: type === 'click' })
  }
  const length = measure ? distance(measure.from, measure.to) : 0
  const lineFor = (side: Side): [LngLat, LngLat] | null => {
    if (!measure || !length) return null
    if (measure.side === side) return [measure.from, measure.to]
    const b = bearing(measure.from, measure.to)
    const start = destination(measure.otherCenter, b + Math.PI, length / 2)
    return [start, destination(measure.otherCenter, b, length / 2)]
  }
  const lines = { a: lineFor('a'), b: lineFor('b') }
  const stopMeasure = () => { setMeasuring(false); setMeasure(null) }
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') stopMeasure() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const switchKind = (k: Kind) => { if (k !== kind) { setKind(k); setMeasure(null); setStamp({ a: false, b: false }) } }
  const swap = () => setIds(s => ({ ...s, [kind]: { a: s[kind].b, b: s[kind].a } }))
  const ready = !!(placeA && placeB)

  return (
    <>
      <nav className="bar">
        <span className="brand"><i className="dot a" /><i className="dot b" />Side by Side</span>
        <div className="switch" role="group" aria-label="Was vergleichen?">
          <button aria-pressed={kind === 'city'} onClick={() => switchKind('city')}>Städte</button>
          <button aria-pressed={kind === 'airport'} onClick={() => switchKind('airport')}>Flughäfen</button>
        </div>
        <div className="tools">
          <Tool icon="dice" label="Zufallsduell" onClick={duel} disabled={rolling} />
          <Tool icon="swap" label="Seiten tauschen" onClick={swap} />
          <Tool icon="fit" label="Einpassen" onClick={fit} disabled={!ready} />
          <Tool icon="ruler" label="Messen" pressed={measuring} onClick={() => (measuring ? stopMeasure() : setMeasuring(true))} />
          <Menu icon="cube" label="Größenvergleich" active={!!refObject}>
            {REF_OBJECTS.map(o => (
              <button key={o.id} aria-pressed={refObject?.id === o.id} onClick={() => chooseRef(refObject?.id === o.id ? null : o)}>
                {o.label}<small>{o.note}</small>
              </button>
            ))}
          </Menu>
          <Menu icon="layers" label="Ebenen">
            {([['outline', 'Umriss und Bahnen'], ['focus', 'Umgebung abdunkeln'], ['labels', 'Beschriftung'], ['roads', 'Straßen']] as const).map(([k, l]) => (
              <button key={k} aria-pressed={layers[k]} onClick={() => setLayers({ ...layers, [k]: !layers[k] })}>{l}</button>
            ))}
          </Menu>
          <Tool icon="share" label="Link kopieren" onClick={share} disabled={!ready} />
          <Tool icon="image" label="Als Bild speichern" onClick={saveImage} disabled={!ready} />
        </div>
      </nav>

      <main>
        <div className="stage">
          {SIDES.map(s => (
            <MapPane key={s} side={s} place={places[s]} other={places[flip(s)]} layers={layers} stampOn={stamp[s]}
              onStamp={on => setStamp(v => ({ ...v, [s]: on }))} refObject={refObject} measuring={measuring}
              line={lines[s]} onPoint={onPoint} onMap={onMap}>
              <Search side={s} kind={kind} place={places[s]} loading={loading[s]} onPick={h => choose(s, h.id)} />
              {errors[s] && <div className="error" role="alert">{errors[s]}<button className="chip" onClick={() => setRetry(r => r + 1)}>Erneut versuchen</button></div>}
            </MapPane>
          ))}
          <button className="lock" aria-pressed={locked} onClick={toggleLock}
            title={locked ? 'Maßstab gekoppelt: beide Karten zeigen dieselbe Größe pro Pixel' : 'Maßstab frei: Karten zoomen unabhängig'}>
            <Icon name={locked ? 'lock' : 'unlock'} /><span>{locked ? 'Gleicher Maßstab' : 'Maßstab frei'}</span>
          </button>
          {measuring && (
            <div className="readout" role="status">
              {!measure ? 'Startpunkt anklicken' : <><b>{fmtMeters(length)}</b>{measure.done ? 'auf beiden Karten gleich lang' : 'Endpunkt anklicken'}</>}
              <button aria-label="Messen beenden" onClick={stopMeasure}><Icon name="close" /></button>
            </div>
          )}
        </div>
        {placeA && placeB && placeA.kind === placeB.kind
          ? <Compare places={{ a: placeA, b: placeB }} facts={facts} />
          : <div className="compare placeholder">{errors.a || errors.b ? 'Der Vergleich erscheint, sobald beide Orte geladen sind.' : 'Orte werden geladen …'}</div>}
      </main>
      <footer>
        Daten: <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://www.wikidata.org">Wikidata</a>, <a href="https://open-meteo.com">Open-Meteo</a>, <a href="https://ourairports.com">OurAirports</a>. Satellitenbilder: Esri, Maxar, Earthstar Geographics.
      </footer>
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  )
}

function Tool({ icon, label, onClick, disabled, pressed }: { icon: IconName; label: string; onClick: () => void; disabled?: boolean; pressed?: boolean }) {
  return <button className="tool" aria-label={label} data-tip={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}><Icon name={icon} /></button>
}

function Menu({ icon, label, active, children }: { icon: IconName; label: string; active?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close) }
  }, [open])
  return (
    <div className="menu" ref={box}>
      <button className={`tool${active ? ' on' : ''}`} aria-label={label} data-tip={open ? undefined : label} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={icon} /></button>
      {open && <div className="menu-list"><p>{label}</p>{children}</div>}
    </div>
  )
}
