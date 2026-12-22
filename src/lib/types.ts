export type LngLat = [number, number]
export type Ring = LngLat[]
/** Wie GeoJSON-MultiPolygon: Polygone → Ringe (außen, Löcher …) → Punkte */
export type Shape = Ring[][]
export type Kind = 'city' | 'airport'
export type Side = 'a' | 'b'

export interface Runway {
  name: string
  length: number | null
  width: number | null
  /** [lon1, lat1, lon2, lat2] */
  ends: [number, number, number, number] | null
}

export interface Place {
  kind: Kind
  /** Stadt: OSM-Kennung wie "R62422", Flughafen: Kennung aus OurAirports */
  id: string
  name: string
  sub: string
  cc: string
  center: LngLat
  shape: Shape | null
  runways: Runway[]
  /** Ferne Gebietsteile wurden weggelassen */
  trimmed?: boolean
  wikidata?: string
  population?: number
  elevation?: number | null
  icao?: string
  iata?: string
  city?: string
}

export interface Hit { kind: Kind; id: string; name: string; sub: string; cc: string }

export interface Dated { value: number; year: number | null }
export interface Founding { year: number; precision: number }
export interface Climate {
  year: number
  temps: number[]
  rain: number[]
  meanTemp: number
  totalRain: number
}
export interface Facts {
  population?: Dated
  areaKm2?: number
  elevation?: number
  founding?: Founding
  passengers?: Dated
  climate?: Climate
  utcOffset?: number
  cityDistanceKm?: number
  /** Namen der Quellen, die nicht geantwortet haben */
  failed: string[]
}
