import type { Dated, Founding } from './types'

const nf = (digits: number) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits })
export const fmt = (n: number, digits = 0) => nf(digits).format(n)

export function fmtBig(n: number) {
  if (n >= 1e6) return `${fmt(n / 1e6, n >= 1e8 ? 0 : n >= 1e7 ? 1 : 2)} Mio.`
  return fmt(n)
}
export const fmtMeters = (m: number) =>
  m < 1000 ? `${fmt(m, m < 10 ? 1 : 0)} m` : `${fmt(m / 1000, m < 1e5 ? (m < 1e4 ? 2 : 1) : 0)} km`
export const fmtKm2 = (km2: number) => `${fmt(km2, km2 < 10 ? 2 : km2 < 100 ? 1 : 0)} km²`
export const fmtRatio = (r: number) => `${fmt(r, r < 10 ? 1 : 0)}×`
export const withYear = (d: Dated | undefined) => (d?.year ? `Stand ${d.year}` : undefined)

export function fmtFounding({ year, precision }: Founding) {
  const bc = year < 0 ? ' v. Chr.' : ''
  const y = Math.abs(year)
  if (precision >= 9) return `${y}${bc}`
  if (precision === 8) return `ca. ${y}${bc}`
  if (precision === 7) return `${Math.ceil(y / 100)}. Jh.${bc}`
  return `${Math.ceil(y / 1000)}. Jt.${bc}`
}
export function fmtOffset(sec: number) {
  const h = Math.floor(Math.abs(sec) / 3600)
  const m = Math.round((Math.abs(sec) % 3600) / 60)
  return `UTC${sec < 0 ? '−' : '+'}${h}${m ? ':' + String(m).padStart(2, '0') : ''}`
}
export const flag = (cc: string) =>
  /^[a-z]{2}$/i.test(cc) ? String.fromCodePoint(...[...cc.toUpperCase()].map(c => 127397 + c.charCodeAt(0))) : ''

const regions = new Intl.DisplayNames(['de'], { type: 'region' })
export const country = (cc: string) => {
  try { return cc ? regions.of(cc.toUpperCase()) ?? cc : '' } catch { return cc }
}
