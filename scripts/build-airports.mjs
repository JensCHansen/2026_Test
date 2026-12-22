// Baut public/data/airports.json aus den gemeinfreien OurAirports-Daten.
import { writeFile } from 'node:fs/promises'

const BASE = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/'

function parseCsv(text) {
  const rows = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else if (c !== '\r') cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  const [head, ...body] = rows
  return body.filter(r => r.length === head.length).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])))
}

async function load(name) {
  const res = await fetch(BASE + name)
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  return parseCsv(await res.text())
}

const num = (v, digits) => (v === '' ? null : Number(Number(v).toFixed(digits)))
const [airports, runways] = await Promise.all([load('airports.csv'), load('runways.csv')])

const byAirport = new Map()
for (const r of runways) {
  if (r.closed === '1' || /^H/.test(r.le_ident)) continue
  const list = byAirport.get(r.airport_ident) ?? []
  const ends = [r.le_longitude_deg, r.le_latitude_deg, r.he_longitude_deg, r.he_latitude_deg]
  list.push([
    [r.le_ident, r.he_ident].filter(Boolean).join('/'),
    r.length_ft ? Math.round(r.length_ft * 0.3048) : null,
    r.width_ft ? Math.round(r.width_ft * 0.3048) : null,
    ends.every(e => e !== '') ? ends.map(e => num(e, 5)) : null,
  ])
  byAirport.set(r.airport_ident, list)
}

const out = airports
  .filter(a => a.iata_code && (a.type === 'large_airport' || (a.type === 'medium_airport' && a.scheduled_service === 'yes')))
  .filter(a => byAirport.has(a.ident))
  .sort((a, b) => (a.type === b.type ? 0 : a.type === 'large_airport' ? -1 : 1))
  .map(a => ({
    id: a.ident, iata: a.iata_code, icao: a.icao_code || a.ident, name: a.name, city: a.municipality,
    cc: a.iso_country, lat: num(a.latitude_deg, 5), lon: num(a.longitude_deg, 5),
    elev: a.elevation_ft ? Math.round(a.elevation_ft * 0.3048) : null,
    big: a.type === 'large_airport' ? 1 : 0, rw: byAirport.get(a.ident),
  }))

await writeFile(new URL('../public/data/airports.json', import.meta.url), JSON.stringify(out))
console.log(`${out.length} Flughäfen geschrieben`)
