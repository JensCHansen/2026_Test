import type { Kind } from './types'

/** Suchbegriffe; die App nimmt jeweils den ersten Treffer */
export const DUELS: Record<Kind, [string, string][]> = {
  city: [
    ['Hamburg', 'Venedig'], ['Wien', 'Budapest'], ['München', 'Barcelona'], ['Köln', 'Amsterdam'],
    ['London', 'New York'], ['Zürich', 'Kopenhagen'], ['Rom', 'Athen'], ['Los Angeles', 'Berlin'],
    ['Reykjavík', 'Singapur'], ['Dresden', 'Florenz'], ['Istanbul', 'Kairo'], ['Lissabon', 'San Francisco'],
    ['Sydney', 'Kapstadt'], ['Seoul', 'Madrid'],
  ],
  airport: [
    ['BER', 'DEN'], ['MUC', 'AMS'], ['LHR', 'JFK'], ['DXB', 'SIN'], ['ATL', 'HND'], ['ZRH', 'VIE'],
    ['LCY', 'DFW'], ['CDG', 'PEK'], ['INN', 'LAX'], ['HAM', 'KEF'],
  ],
}
