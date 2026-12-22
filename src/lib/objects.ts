type XY = [number, number]
export interface RefObject { id: string; label: string; note: string; size: number; rings: XY[][] }

const rect = (w: number, h: number, deg = 0): XY[] => {
  const a = (deg * Math.PI) / 180
  return ([[-w, -h], [w, -h], [w, h], [-w, h], [-w, -h]] as XY[]).map(([x, y]) => {
    const [p, q] = [x / 2, y / 2]
    return [p * Math.cos(a) + q * Math.sin(a), q * Math.cos(a) - p * Math.sin(a)]
  })
}
const circle = (r: number): XY[] =>
  Array.from({ length: 121 }, (_, i) => [r * Math.sin((i * Math.PI) / 60), r * Math.cos((i * Math.PI) / 60)])
/** Halbprofil (x ≥ 0) an der Mittelachse spiegeln */
const mirror = (half: XY[]): XY[] => [...half, ...[...half].reverse().map(([x, y]): XY => [-x, y]), half[0]]

export const REF_OBJECTS: RefObject[] = [
  { id: 'pitch', label: 'Fußballfeld', note: '105 × 68 m', size: 105, rings: [rect(105, 68)] },
  {
    id: 'a380', label: 'Airbus A380', note: '80 m Spannweite', size: 80,
    rings: [mirror([[0, 36.4], [2.4, 34], [3.6, 29], [3.6, 13], [39.9, -13], [39.9, -17], [3.6, -4], [3, -24], [15.2, -32], [15.2, -35], [1.6, -31.5], [0, -36.3]])],
  },
  {
    id: 'eiffel', label: 'Eiffelturm, liegend', note: '330 m hoch', size: 330,
    rings: [mirror([[0, 165], [2, 135], [6, 111], [9, 40], [19, -50], [36, -108], [62.5, -165], [37, -165], [22, -126], [0, -114]])],
  },
  { id: 'park', label: 'Central Park', note: '4 × 0,8 km', size: 4000, rings: [rect(800, 4000, 29)] },
  { id: 'saarland', label: 'Saarland als Kreis', note: '2.570 km², flächengleich', size: 57200, rings: [circle(Math.sqrt(2570e6 / Math.PI))] },
]
