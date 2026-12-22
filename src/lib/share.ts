import type { Kind, LngLat } from './types'

export interface View { center: LngLat; zoom: number }
export interface SharedState { kind: Kind; a: string; b: string; locked: boolean; views?: { a: View; b: View } }

const packView = (v: View) => [v.center[1].toFixed(5), v.center[0].toFixed(5), v.zoom.toFixed(3)].join(',')
const parseView = (s: string | undefined): View | undefined => {
  const n = (s ?? '').split(',').map(Number)
  if (n.length !== 3 || n.some(x => !Number.isFinite(x)) || Math.abs(n[0]) > 85 || Math.abs(n[1]) > 540) return
  return { center: [n[1], n[0]], zoom: Math.min(20, Math.max(1, n[2])) }
}

export const encodeState = (s: SharedState) =>
  '#' + [s.kind, s.a, s.b, s.locked ? 'lock' : 'frei', ...(s.views ? [packView(s.views.a), packView(s.views.b)] : [])].join('/')

export function decodeState(hash: string): SharedState | null {
  const [kind, a, b, lock, va, vb] = hash.replace(/^#/, '').split('/')
  if (kind !== 'city' && kind !== 'airport') return null
  const ok = kind === 'city' ? /^[NWR]\d+$/ : /^[A-Z0-9-]{2,8}$/
  if (!ok.test(a ?? '') || !ok.test(b ?? '')) return null
  const [x, y] = [parseView(va), parseView(vb)]
  return { kind, a, b, locked: lock !== 'frei', views: x && y ? { a: x, b: y } : undefined }
}
