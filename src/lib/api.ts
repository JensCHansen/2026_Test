import { distance, mainPart } from './geo'
import { country } from './format'
import type { Climate, Dated, Facts, Founding, Hit, Kind, LngLat, Place, Runway, Shape } from './types'

async function getJson(url: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(20000)
  const go = () => fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  // Ratenlimits kommen teils ohne CORS-Header und sehen dann wie Netzwerkfehler aus
  let res = await go().catch(e => {
    if (signal || timeout.aborted) throw e
    return new Response(null, { status: 503 })
  })
  if (!signal && (res.status === 429 || res.status >= 500)) {
    await new Promise(r => setTimeout(r, 2000))
    res = await go()
  }
  if (!res.ok) throw new Error(`${new URL(url).host} antwortet mit HTTP ${res.status}`)
  return res.json()
}

/* ───────── Nominatim: höchstens eine Anfrage pro Sekunde, mit Cache ───────── */

let queue: Promise<unknown> = Promise.resolve()
let lastCall = 0
const cache = new Map<string, any>()

function nominatim(path: string): Promise<any[]> {
  const run = async () => {
    if (cache.has(path)) return cache.get(path)
    const wait = lastCall + 1050 - Date.now()
    if (wait > 0) await new Promise(r => setTimeout(r, wait))
    lastCall = Date.now()
    const data = await getJson(
      `https://nominatim.openstreetmap.org/${path}&format=jsonv2&polygon_geojson=1&polygon_threshold=0.0002&extratags=1&addressdetails=1&accept-language=de`)
    cache.set(path, data)
    return data
  }
  const result = queue.then(run)
  queue = result.catch(() => {})
  return result
}

function toShape(geo: GeoJSON.Geometry | undefined): Shape | null {
  if (geo?.type === 'Polygon') return [geo.coordinates as Shape[number]]
  if (geo?.type === 'MultiPolygon') return geo.coordinates as Shape
  return null
}

/* ───────── Flughäfen (lokal gebündelt) ───────── */

interface RawAirport {
  id: string; iata: string; icao: string; name: string; city: string; cc: string
  lat: number; lon: number; elev: number | null; big: 0 | 1
  rw: [string, number | null, number | null, Runway['ends']][]
}
let airportsPromise: Promise<RawAirport[]> | undefined
export function loadAirports(): Promise<RawAirport[]> {
  return (airportsPromise ??= getJson(new URL('data/airports.json', document.baseURI).href).catch(e => {
    airportsPromise = undefined
    throw e
  }))
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').toLowerCase()
/** Der Datensatz ist englisch; die gängigsten deutschen Namen übersetzen */
const EXONYMS: Record<string, string> = {
  munchen: 'munich', koln: 'cologne', wien: 'vienna', zurich: 'zurich', genf: 'geneva', rom: 'rome',
  mailand: 'milan', venedig: 'venice', neapel: 'naples', florenz: 'florence', lissabon: 'lisbon',
  kopenhagen: 'copenhagen', prag: 'prague', warschau: 'warsaw', brussel: 'brussels', athen: 'athens',
  moskau: 'moscow', tokio: 'tokyo', peking: 'beijing', singapur: 'singapore', kairo: 'cairo',
  nurnberg: 'nuremberg', bukarest: 'bucharest', nizza: 'nice', mexiko: 'mexico', kapstadt: 'cape town',
}

const airportHit = (a: RawAirport): Hit => ({
  kind: 'airport', id: a.id, name: a.name, sub: [a.iata, a.city, country(a.cc)].filter(Boolean).join(' · '), cc: a.cc,
})

async function searchAirports(q: string): Promise<Hit[]> {
  const typed = plain(q.trim())
  const term = Object.entries(EXONYMS).find(([de]) => typed.length > 2 && de.startsWith(typed))?.[1]
  const terms = term && term !== typed ? [typed, term] : [typed]
  const score = (a: RawAirport) => {
    const city = plain(a.city), name = plain(a.name)
    let s = 0
    if (typed === a.iata.toLowerCase() || typed === a.icao.toLowerCase()) s = 100
    for (const t of terms) {
      if (city.startsWith(t)) s = Math.max(s, 60)
      else if (name.startsWith(t)) s = Math.max(s, 50)
      else if (` ${name} ${city}`.includes(` ${t}`)) s = Math.max(s, 40)
    }
    return s && s + a.big * 15
  }
  return (await loadAirports())
    .map(a => [score(a), a] as const).filter(([s]) => s > 0)
    .sort((x, y) => y[0] - x[0]).slice(0, 8).map(([, a]) => airportHit(a))
}

/* ───────── Suche ───────── */

async function searchCities(q: string, signal?: AbortSignal): Promise<Hit[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lang=de&limit=15&layer=city&layer=state`
  const data = await getJson(url, signal)
  const seen = new Set<string>()
  const hits: Hit[] = []
  for (const { properties: p } of data.features) {
    // Regionen nur, wenn sie selbst als Stadt geführt werden (Stadtstaaten, Tokio …)
    if (p.type === 'state' && !['city', 'town'].includes(p.osm_value) && plain(p.name) !== plain(q.trim())) continue
    const sub = [p.state !== p.name && p.state, p.country].filter(Boolean).join(' · ')
    const key = `${p.name}|${sub}`
    if (seen.has(key)) continue
    seen.add(key)
    hits.push({ kind: 'city', id: `${p.osm_type}${p.osm_id}`, name: p.name, sub, cc: p.countrycode ?? '' })
  }
  return hits.slice(0, 8)
}

/**
 * Gezielte Einzelsuche über Nominatim. Für Autovervollständigung ist der Dienst
 * nicht freigegeben, deshalb nur auf ausdrücklichen Wunsch (Enter, Zufallsduell).
 */
async function searchCitiesDirect(q: string): Promise<Hit[]> {
  const list = await nominatim(`search?q=${encodeURIComponent(q)}&featureType=settlement&limit=6`)
  return list.filter(r => r.osm_type).map(r => ({
    kind: 'city' as const, id: `${r.osm_type[0].toUpperCase()}${r.osm_id}`, name: r.name || q,
    sub: [r.address?.state !== r.name && r.address?.state, r.address?.country].filter(Boolean).join(' · '), cc: r.address?.country_code ?? '',
  }))
}
export const searchDirect = (kind: Kind, q: string) => (kind === 'city' ? searchCitiesDirect(q) : searchAirports(q))

export const search = (kind: Kind, q: string, signal?: AbortSignal) =>
  kind === 'city' ? searchCities(q, signal) : searchAirports(q)

/* ───────── Orte laden ───────── */

async function loadCity(id: string): Promise<Place> {
  let [r] = await nominatim(`lookup?osm_ids=${encodeURIComponent(id)}`)
  if (!r) throw new Error('Dieser Ort wurde nicht gefunden.')
  const own = r
  if (!toShape(r.geojson)) {
    // Reiner Ortspunkt: zugehörige Verwaltungsgrenze suchen
    const near = (await nominatim(`search?q=${encodeURIComponent(r.display_name)}&limit=5`).catch(() => []))
      .find(c => toShape(c.geojson) && ['boundary', 'place'].includes(c.category) && distance([+c.lon, +c.lat], [+r.lon, +r.lat]) < 30000)
    if (near) r = near
  }
  const addr = own.address ?? {}
  const name = own.name || own.display_name.split(',')[0]
  const tags = { ...own.extratags, ...r.extratags }
  const population = parseInt(String(tags.population ?? '').replace(/\D/g, ''), 10)
  const center: LngLat = [+own.lon, +own.lat]
  const full = toShape(r.geojson)
  const shape = full && mainPart(full, center)
  return {
    kind: 'city', id, name, cc: addr.country_code ?? '',
    sub: [addr.state !== name && addr.state, addr.country].filter(Boolean).join(' · '),
    center, shape, runways: [], trimmed: !!shape && shape.length < full!.length,
    wikidata: tags.wikidata, population: population || undefined,
  }
}

async function loadAirport(id: string): Promise<Place> {
  const a = (await loadAirports()).find(x => x.id === id)
  if (!a) throw new Error('Dieser Flughafen ist nicht im Datensatz.')
  return {
    kind: 'airport', id, name: a.name, sub: [a.city, country(a.cc)].filter(Boolean).join(' · '), cc: a.cc, center: [a.lon, a.lat], shape: null,
    runways: a.rw.map(([name, length, width, ends]) => ({ name, length, width, ends })),
    elevation: a.elev, iata: a.iata, icao: a.icao, city: a.city,
  }
}

export const loadPlace = (kind: Kind, id: string) => (kind === 'city' ? loadCity(id) : loadAirport(id))

/** Ergänzt Geländeumriss und Wikidata-Kennung, sofern OpenStreetMap den Flughafen kennt */
export async function enrichAirport(p: Place): Promise<Place> {
  const pick = (list: any[]) => {
    const r = list.find(c => c.category === 'aeroway' && c.type === 'aerodrome' && toShape(c.geojson) &&
      distance([+c.lon, +c.lat], p.center) < 8000)
    return r && { ...p, shape: toShape(r.geojson), wikidata: r.extratags?.wikidata as string | undefined }
  }
  for (const q of [p.icao, p.name]) {
    if (!q) continue
    const found = pick(await nominatim(`search?q=${encodeURIComponent(q)}&limit=5`))
    if (found) return found
  }
  return p
}

/* ───────── Wikidata ───────── */

const WD = 'https://www.wikidata.org/w/api.php?format=json&origin=*&'
const KM2: Record<string, number> = { Q712226: 1, Q35852: 0.01, Q25343: 1e-6, Q232291: 2.589988, Q81292: 0.00404686 }
const METER: Record<string, number> = { Q11573: 1, Q3710: 0.3048 }

const yearOf = (s: any): number | null => {
  const t = s.qualifiers?.P585?.[0]?.datavalue?.value?.time
  return t ? parseInt(t, 10) : null
}
const usable = (claims: any, prop: string): any[] =>
  (claims[prop] ?? []).filter((s: any) => s.rank !== 'deprecated' && s.mainsnak.datavalue)
const unitOf = (s: any) => String(s.mainsnak.datavalue.value.unit).split('/').pop()!

/** Neuester datierter Wert; ohne Datum der als bevorzugt markierte */
export function latest(claims: any, prop: string): Dated | undefined {
  const list = usable(claims, prop).map(s => ({
    value: Number(s.mainsnak.datavalue.value.amount), year: yearOf(s), pref: s.rank === 'preferred' ? 1 : 0,
  }))
  list.sort((x, y) => (y.year ?? -1) - (x.year ?? -1) || y.pref - x.pref)
  const best = list.find(x => x.pref) ?? list[0]
  return best && { value: best.value, year: best.year }
}

export function quantity(claims: any, prop: string, units: Record<string, number>): number | undefined {
  const list = usable(claims, prop).filter(s => units[unitOf(s)])
  list.sort((x, y) => Number(y.rank === 'preferred') - Number(x.rank === 'preferred') || (yearOf(y) ?? 0) - (yearOf(x) ?? 0))
  return list[0] && Number(list[0].mainsnak.datavalue.value.amount) * units[unitOf(list[0])]
}

export function founding(claims: any): Founding | undefined {
  // Flughäfen führen meist ein Eröffnungsdatum (P1619), Städte ein Gründungsdatum (P571)
  const opened = usable(claims, 'P1619')
  const list = opened.length ? opened : usable(claims, 'P571')
  const s = list.find(x => x.rank === 'preferred') ?? list[0]
  if (!s) return
  const { time, precision } = s.mainsnak.datavalue.value
  return { year: parseInt(time, 10), precision }
}

async function claimsOf(p: Place) {
  let id = p.wikidata
  if (!id && p.kind === 'airport' && p.icao) {
    const r = await getJson(`${WD}action=query&list=search&srlimit=1&srsearch=${encodeURIComponent(`haswbstatement:P239=${p.icao}`)}`)
    id = r.query?.search?.[0]?.title
  }
  if (!id) return {}
  // EntityData wird seltener gedrosselt als api.php
  const r = await getJson(`https://www.wikidata.org/wiki/Special:EntityData/${encodeURIComponent(id)}.json`)
  return (Object.values(r.entities)[0] as any)?.claims ?? {}
}

/* ───────── Klima ───────── */

async function climateOf([lon, lat]: LngLat) {
  const year = new Date().getFullYear() - 1
  const d = await getJson(
    `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${year}-01-01&end_date=${year}-12-31&daily=temperature_2m_mean,precipitation_sum&timezone=auto`)
  return { climate: summarize(year, d.daily), elevation: d.elevation as number, utcOffset: d.utc_offset_seconds as number }
}

export function summarize(year: number, daily: { time: string[]; temperature_2m_mean: (number | null)[]; precipitation_sum: (number | null)[] }): Climate {
  const t: number[][] = Array.from({ length: 12 }, () => [])
  const rain = new Array<number>(12).fill(0)
  daily.time.forEach((day, i) => {
    const m = Number(day.slice(5, 7)) - 1
    if (daily.temperature_2m_mean[i] != null) t[m].push(daily.temperature_2m_mean[i]!)
    rain[m] += daily.precipitation_sum[i] ?? 0
  })
  const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length
  return { year, temps: t.map(mean), rain, meanTemp: mean(t.flat()), totalRain: rain.reduce((s, v) => s + v, 0) }
}

async function cityDistance(p: Place) {
  if (!p.city) return undefined
  const name = p.city.split(/[(,/]/)[0].trim()
  const list = await nominatim(`search?q=${encodeURIComponent(name)}&countrycodes=${p.cc.toLowerCase()}&featureType=settlement&limit=5`)
  return list.map(r => distance([+r.lon, +r.lat], p.center) / 1000).find(km => km < 120)
}

/* ───────── Fakten zusammenführen ───────── */

export async function loadFacts(p: Place): Promise<Facts> {
  const failed: string[] = []
  const guard = <T,>(name: string, job: Promise<T>) => job.catch(() => { failed.push(name); return undefined })
  const [claims, weather, dist] = await Promise.all([
    guard('Wikidata', claimsOf(p)),
    guard('Open-Meteo', climateOf(p.center)),
    p.kind === 'airport' ? guard('OpenStreetMap', cityDistance(p)) : undefined,
  ])
  const c = claims ?? {}
  const population = p.kind === 'city'
    ? latest(c, 'P1082') ?? (p.population ? { value: p.population, year: null } : undefined) : undefined
  return {
    population,
    areaKm2: p.kind === 'city' ? quantity(c, 'P2046', KM2) : undefined,
    elevation: p.elevation ?? quantity(c, 'P2044', METER) ?? weather?.elevation,
    founding: founding(c),
    passengers: p.kind === 'airport' ? latest(c, 'P3872') : undefined,
    climate: weather?.climate, utcOffset: weather?.utcOffset, cityDistanceKm: dist, failed,
  }
}
