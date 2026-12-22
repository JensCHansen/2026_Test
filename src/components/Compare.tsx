import { useEffect, useMemo, useRef, useState } from 'react'
import { distance, localShape, overlap, shapeStats, type LocalShape } from '../lib/geo'
import { fmt, fmtBig, fmtFounding, fmtKm2, fmtMeters, fmtOffset, fmtRatio, withYear } from '../lib/format'
import type { Facts, Place, Side } from '../lib/types'
import { niceScale } from './MapPane'

type Pair<T> = Record<Side, T>
interface Cell { text: string; num?: number; note?: string }
interface Row { label: string; a: Cell | null; b: Cell | null; bars?: boolean }
const SIDES = ['a', 'b'] as const
const short = (p: Place) => p.iata ?? p.name
const long = (p: Place) => (p.iata ? `${p.iata} · ${p.city || p.name}` : p.name)

type Stats = Pair<ReturnType<typeof useStats>>
/** Amtliche Fläche; ohne Angabe die aus dem Umriss berechnete. In km² */
const areaOf = (s: Side, facts: Pair<Facts | null>, stats: Stats) =>
  facts[s]?.areaKm2 ?? (stats[s] ? stats[s].area / 1e6 : undefined)

function useStats(place: Place) {
  return useMemo(() => (place.shape ? shapeStats(place.shape) : null), [place.shape])
}

export function Compare({ places, facts }: { places: Pair<Place>; facts: Pair<Facts | null> }) {
  const stats = { a: useStats(places.a), b: useStats(places.b) }
  const city = places.a.kind === 'city'
  const failed = [...new Set(SIDES.flatMap(s => facts[s]?.failed ?? []))]

  return (
    <div className="compare">
      <Verdict places={places} area={{ a: areaOf('a', facts, stats), b: areaOf('b', facts, stats) }} />
      <div className="cards">
        <section className="card facts">
          <h2>{city ? 'Fakten' : 'Flughafendaten'}</h2>
          <div className="legend"><span><i className="dot a" />{long(places.a)}</span><span>{long(places.b)}<i className="dot b" /></span></div>
          <FactRows rows={city ? cityRows(facts, stats) : airportRows(places, facts, stats)} pending={{ a: !facts.a, b: !facts.b }} />
          {failed.length > 0 && <p className="hint">Nicht erreichbar: {failed.join(', ')}. Die betroffenen Werte fehlen deshalb.</p>}
        </section>
        <Silhouettes places={places} stats={stats} />
        <ClimateChart places={places} facts={facts} />
      </div>
    </div>
  )
}

/* ───────── Kernaussage ───────── */

function Verdict({ places, area }: { places: Pair<Place>; area: Pair<number | undefined> }) {
  const longest = (p: Place) => Math.max(0, ...p.runways.map(r => r.length ?? 0))
  let text: React.ReactNode
  if (area.a && area.b) {
    const [big, small]: Side[] = area.a >= area.b ? ['a', 'b'] : ['b', 'a']
    const r = area[big]! / area[small]!
    text = r < 1.05
      ? <>{short(places.a)} und {short(places.b)} sind praktisch <em>gleich groß</em>.</>
      : <>{short(places[small])} passt <em>{fmtRatio(r)}</em> in {short(places[big])}.</>
  } else if (longest(places.a) && longest(places.b)) {
    const [big, small]: Side[] = longest(places.a) >= longest(places.b) ? ['a', 'b'] : ['b', 'a']
    const d = longest(places[big]) - longest(places[small])
    text = d < 20 ? <>Die längsten Bahnen sind <em>gleich lang</em>.</>
      : <>Die längste Bahn von {short(places[big])} ist <em>{fmtMeters(d)}</em> länger als die von {short(places[small])}.</>
  } else text = <>{short(places.a)} gegen {short(places.b)}</>

  const km = distance(places.a.center, places.b.center) / 1000
  const min = Math.round((30 + (km / 850) * 60) / 5) * 5
  return (
    <header className="verdict">
      <h1>{text}</h1>
      <p>Luftlinie {fmt(km)} km{km > 150 && <> · grob geschätzt {Math.floor(min / 60)} h {min % 60} min Flug</>}</p>
    </header>
  )
}

/* ───────── Gegenüberstellung ───────── */

const cell = (v: number | undefined | null, f: (n: number) => string, note?: string): Cell | null =>
  v == null || !Number.isFinite(v) ? null : { text: f(v), num: v, note }
const row = (label: string, pick: (s: Side) => Cell | null, bars = true): Row => ({ label, a: pick('a'), b: pick('b'), bars })

function cityRows(facts: Pair<Facts | null>, stats: Stats): Row[] {
  const f = (s: Side) => facts[s]
  return [
    row('Einwohner', s => cell(f(s)?.population?.value, fmtBig, withYear(f(s)?.population))),
    row('Fläche', s => cell(areaOf(s, facts, stats), fmtKm2, facts[s] && !facts[s].areaKm2 ? 'aus Umriss' : undefined)),
    row('Dichte', s => {
      const [p, a] = [f(s)?.population?.value, areaOf(s, facts, stats)]
      return cell(p && a ? p / a : null, n => `${fmt(n)} / km²`)
    }),
    row('Höhe über Meer', s => cell(f(s)?.elevation, n => `${fmt(n)} m`)),
    row('Niederschlag', s => cell(f(s)?.climate?.totalRain, n => `${fmt(n)} mm`, f(s)?.climate && String(f(s)!.climate!.year))),
    row('Gegründet', s => { const x = f(s)?.founding; return x ? { text: fmtFounding(x) } : null }, false),
    row('Zeitzone', s => { const x = f(s)?.utcOffset; return x == null ? null : { text: fmtOffset(x) } }, false),
  ]
}

function airportRows(places: Pair<Place>, facts: Pair<Facts | null>, stats: Pair<ReturnType<typeof useStats>>): Row[] {
  const len = (s: Side) => places[s].runways.map(r => r.length ?? 0).filter(Boolean)
  return [
    row('Passagiere', s => cell(facts[s]?.passengers?.value, fmtBig, withYear(facts[s]?.passengers))),
    row('Gelände', s => cell(stats[s] ? stats[s]!.area / 1e6 : null, fmtKm2)),
    row('Landebahnen', s => cell(places[s].runways.length, n => fmt(n))),
    row('Längste Bahn', s => cell(len(s).length ? Math.max(...len(s)) : null, n => `${fmt(n)} m`)),
    row('Alle Bahnen', s => cell(len(s).length ? len(s).reduce((x, y) => x + y, 0) : null, n => `${fmt(n / 1000, 1)} km`)),
    row('Zur Stadt', s => cell(facts[s]?.cityDistanceKm, n => `${fmt(n)} km`, 'Luftlinie')),
    row('Höhe über Meer', s => cell(facts[s]?.elevation, n => `${fmt(n)} m`)),
    row('Eröffnet', s => { const x = facts[s]?.founding; return x ? { text: fmtFounding(x) } : null }, false),
    row('Codes', s => ({ text: [places[s].iata, places[s].icao].filter(Boolean).join(' / ') }), false),
  ]
}

function FactRows({ rows, pending }: { rows: Row[]; pending: Pair<boolean> }) {
  return (
    <table>
      <thead className="sr"><tr><th>Ort A</th><th>Eigenschaft</th><th>Ort B</th></tr></thead>
      <tbody>
        {rows.map(r => {
          const max = Math.max(Math.abs(r.a?.num ?? 0), Math.abs(r.b?.num ?? 0))
          const render = (s: Side) => {
            const c = r[s]
            return (
              <td className={s}>
                {c ? <span className="val">{c.text}{c.note && <small>{c.note}</small>}</span>
                  : <span className="val none">{pending[s] ? '…' : 'keine Angabe'}</span>}
                {r.bars && <span className="track"><i style={{ width: `${c?.num != null && max ? Math.max(0, (c.num / max) * 100) : 0}%` }} /></span>}
              </td>
            )
          }
          const [x, y] = [r.a?.num ?? 0, r.b?.num ?? 0]
          const ratio = r.bars && x > 0 && y > 0 ? Math.max(x, y) / Math.min(x, y) : 0
          return (
            <tr key={r.label}>
              {render('a')}
              <th scope="row">{r.label}{ratio >= 1.05 && <small>{fmtRatio(ratio)}</small>}</th>
              {render('b')}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/* ───────── Silhouetten ───────── */

const toPath = (s: LocalShape) => [...s.outline.flat(), ...s.runways]
  .map(r => 'M' + r.map(([x, y]) => `${x.toFixed(0)} ${(-y).toFixed(0)}`).join('L') + 'Z').join('')

function Silhouettes({ places, stats }: { places: Pair<Place>; stats: Pair<ReturnType<typeof useStats>> }) {
  const a = useMemo(() => localShape(places.a), [places.a])
  const b = useMemo(() => localShape(places.b), [places.b])
  const match = useMemo(() => overlap(a, b), [a, b])
  const paths = useMemo(() => ({ a: toPath(a), b: toPath(b) }), [a, b])
  const size = useMemo(() => {
    let m = 0
    for (const s of [a, b]) for (const r of [...s.outline.flat(), ...s.runways]) for (const p of r) m = Math.max(m, Math.abs(p[0]), Math.abs(p[1]))
    return m * 1.06
  }, [a, b])
  const front: Side = (stats.a?.area ?? 0) > (stats.b?.area ?? 0) ? 'b' : 'a'
  const bar = size ? niceScale((2 * size) / 320, 90) : null
  const cityNote = places.a.kind === 'city'

  return (
    <section className="card shape">
      <h2>Umrisse übereinander</h2>
      {size > 0 && bar ? (
        <figure>
          <svg viewBox={`${-size} ${-size} ${2 * size} ${2 * size}`} role="img" aria-label={`Umrisse von ${places.a.name} und ${places.b.name} im selben Maßstab`}>
            {(front === 'a' ? ['b', 'a'] as const : SIDES).map(s => (
              <path key={s} className={s} d={paths[s]} fillRule="evenodd"><title>{places[s].name}</title></path>
            ))}
          </svg>
          <figcaption className="scale" style={{ width: `${(bar.px / 320) * 100}%` }}>{fmtMeters(bar.meters)}</figcaption>
        </figure>
      ) : <p className="empty">Für diese Orte liegt kein Umriss vor.</p>}
      <dl>
        {SIDES.map(s => stats[s] && (
          <div key={s}>
            <dt><i className={`dot ${s}`} />{short(places[s])}</dt>
            <dd>{fmtMeters(stats[s]!.extent)}<small>größte Ausdehnung</small></dd>
            <dd>{fmt(stats[s]!.compactness * 100)} %<small>Kompaktheit</small></dd>
          </div>
        ))}
        {match !== null && <div><dt>Beide</dt><dd>{fmt(match * 100)} %<small>Deckung, mittig gelegt</small></dd></div>}
      </dl>
      <p className="hint">
        {(stats.a || stats.b) && 'Kompaktheit: 100 % wäre ein perfekter Kreis. '}
        {cityNote && 'Gezeigt sind Verwaltungsgrenzen. Die können Umland und Wasser einschließen oder, wie in Paris, nur den Stadtkern. '}
        {SIDES.filter(s => places[s].trimmed).map(s => `Entfernte Gebietsteile von ${places[s].name} sind weggelassen. `)}
      </p>
    </section>
  )
}

/* ───────── Klima ───────── */

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

function ClimateChart({ places, facts }: { places: Pair<Place>; facts: Pair<Facts | null> }) {
  const [hover, setHover] = useState<number | null>(null)
  const series = SIDES.flatMap(s => (facts[s]?.climate ? [{ s, c: facts[s]!.climate! }] : []))
  const box = useRef<HTMLElement>(null)
  const [width, setWidth] = useState(460)
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(Math.max(240, e.contentRect.width)))
    o.observe(box.current!)
    return () => o.disconnect()
  }, [series.length > 0])
  const [W, H, L, R, T, B] = [width, 230, 34, 12, 12, 26]
  if (!series.length) {
    return <section className="card climate" ref={box}><h2>Temperatur im Jahr</h2><p className="empty">{facts.a && facts.b ? 'Keine Klimadaten verfügbar.' : 'Klimadaten laden …'}</p></section>
  }
  const all = series.flatMap(x => x.c.temps)
  const lo = Math.floor(Math.min(...all, 0) / 10) * 10
  const hi = Math.ceil(Math.max(...all, 10) / 10) * 10
  const x = (m: number) => L + (m * (W - L - R)) / 11
  const y = (t: number) => T + ((hi - t) * (H - T - B)) / (hi - lo)
  const ticks = Array.from({ length: (hi - lo) / 10 + 1 }, (_, i) => lo + i * 10)

  return (
    <section className="card climate" ref={box}>
      <h2>Temperatur im Jahr {series[0].c.year}</h2>
      <div className="legend">{series.map(({ s, c }) => <span key={s}><i className={`dot ${s}`} />{short(places[s])} · Ø {fmt(c.meanTemp, 1)} °C</span>)}</div>
      <div className="plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Monatsmittel der Temperatur"
          onPointerLeave={() => setHover(null)}
          onPointerMove={e => {
            const r = e.currentTarget.getBoundingClientRect()
            const m = Math.round((((e.clientX - r.left) / r.width) * W - L) / ((W - L - R) / 11))
            setHover(Math.max(0, Math.min(11, m)))
          }}>
          {ticks.map(t => (
            <g key={t}><line className={t === 0 ? 'grid zero' : 'grid'} x1={L} x2={W - R} y1={y(t)} y2={y(t)} /><text x={L - 8} y={y(t) + 4} textAnchor="end">{t}°</text></g>
          ))}
          {MONTHS.map((m, i) => <text key={m} x={x(i)} y={H - 6} textAnchor="middle">{m[0]}</text>)}
          {hover !== null && <line className="cross" x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} />}
          {series.map(({ s, c }) => (
            <g key={s} className={s}>
              <polyline points={c.temps.map((t, i) => `${x(i)},${y(t)}`).join(' ')} />
              {hover !== null && <circle cx={x(hover)} cy={y(c.temps[hover])} r="5" />}
            </g>
          ))}
        </svg>
        {hover !== null && (
          <div className="tip" style={hover < 6 ? { left: `${(x(hover) / W) * 100 + 3}%` } : { right: `${100 - (x(hover) / W) * 100 + 3}%` }}>
            <b>{MONTHS[hover]}</b>
            {series.map(({ s, c }) => <span key={s}><i className={`dot ${s}`} />{fmt(c.temps[hover], 1)} °C · {fmt(c.rain[hover])} mm</span>)}
          </div>
        )}
      </div>
      <details>
        <summary>Als Tabelle</summary>
        <table>
          <thead><tr><th>Monat</th>{series.map(({ s }) => <th key={s}>{short(places[s])}</th>)}</tr></thead>
          <tbody>{MONTHS.map((m, i) => <tr key={m}><td>{m}</td>{series.map(({ s, c }) => <td key={s}>{fmt(c.temps[i], 1)} °C, {fmt(c.rain[i])} mm</td>)}</tr>)}</tbody>
        </table>
      </details>
    </section>
  )
}
