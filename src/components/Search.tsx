import { useEffect, useId, useRef, useState } from 'react'
import { search, searchDirect } from '../lib/api'
import { flag } from '../lib/format'
import type { Hit, Kind, Place, Side } from '../lib/types'
import { Icon } from './Icon'

interface Props { side: Side; kind: Kind; place: Place | null; loading: boolean; onPick: (hit: Hit) => void }

export function Search({ side, kind, place, loading, onPick }: Props) {
  const [query, setQuery] = useState<string | null>(null)
  const [hits, setHits] = useState<Hit[]>([])
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const open = query !== null && query.trim().length > 1

  useEffect(() => { setQuery(null) }, [kind])
  useEffect(() => {
    if (!open) { setHits([]); setState('idle'); return }
    const abort = new AbortController()
    setState('busy')
    const timer = setTimeout(() => {
      search(kind, query!, abort.signal)
        .then(list => { if (!abort.signal.aborted) { setHits(list); setActive(0); setState('done') } })
        .catch(() => { if (!abort.signal.aborted) { setHits([]); setState('error') } })
    }, kind === 'city' ? 250 : 60)
    return () => { clearTimeout(timer); abort.abort() }
  }, [query, kind, open])

  /** Ausweichweg, wenn die Vorschläge nicht erreichbar sind */
  const direct = () => {
    const asked = query!
    setState('busy')
    searchDirect(kind, asked)
      .then(list => { if (input.current?.value === asked) { setHits(list); setActive(0); setState('done') } })
      .catch(() => setState('error'))
  }
  const pick = (h: Hit) => { onPick(h); setQuery(null); input.current?.blur() }
  const noun = kind === 'city' ? 'Stadt' : 'Flughafen'
  const label = place ? `${place.iata ? place.iata + ' · ' : ''}${place.name}` : ''

  return (
    <div className={`search ${side}`}>
      <div className="search-box">
        <span className="dot" />
        <input
          ref={input} role="combobox" aria-expanded={open} aria-controls={id} aria-autocomplete="list"
          aria-activedescendant={open && hits[active] ? `${id}-${active}` : undefined}
          aria-label={`${noun} ${side.toUpperCase()}`}
          placeholder={kind === 'city' ? 'Stadt suchen' : 'Flughafen, Stadt oder Code'}
          value={query ?? label} spellCheck={false} autoComplete="off"
          onFocus={() => setQuery('')} onBlur={() => setQuery(null)}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') input.current?.blur()
            else if (e.key === 'Enter' && state === 'done' && hits[active]) pick(hits[active])
            else if (e.key === 'Enter' && state === 'error') direct()
            else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (hits.length) setActive((active + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length)
            }
          }}
        />
        {loading ? <span className="spinner" role="status" aria-label="Lädt" /> : <Icon name="search" />}
      </div>
      {query === null && place && <p className="search-sub">{flag(place.cc)} {place.sub}</p>}
      {open && (
        <ul className="hits" id={id} role="listbox">
          {hits.map((h, i) => (
            <li key={h.id} id={`${id}-${i}`} role="option" aria-selected={i === active}
              onMouseEnter={() => setActive(i)} onMouseDown={e => { e.preventDefault(); pick(h) }}>
              <span>{flag(h.cc)}</span><b>{h.name}</b><small>{h.sub}</small>
            </li>
          ))}
          {state === 'busy' && !hits.length && <li className="note">Suche läuft …</li>}
          {state === 'done' && !hits.length && <li className="note">Nichts gefunden. Andere Schreibweise probieren?</li>}
          {state === 'error' && <li onMouseDown={e => { e.preventDefault(); direct() }}><span>↵</span><b>Nach „{query!.trim()}“ suchen</b><small>Vorschläge beim Tippen sind gerade nicht verfügbar</small></li>}
        </ul>
      )}
    </div>
  )
}
