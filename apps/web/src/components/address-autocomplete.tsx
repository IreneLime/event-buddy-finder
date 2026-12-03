import { useEffect, useState, type KeyboardEvent } from 'react'
import { LoaderCircle, MapPin, Search } from 'lucide-react'
import { Input } from './ui/input'

export interface SelectedAddress {
  locationName: string
  address: string
  latitude: number
  longitude: number
}

interface PhotonProperties {
  name?: string
  housenumber?: string
  street?: string
  postcode?: string
  city?: string
  district?: string
  state?: string
  country?: string
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] }
  properties?: PhotonProperties
}

interface PhotonResponse { features?: PhotonFeature[] }
interface AddressOption extends SelectedAddress { key: string }

const cityCenters: Record<string, [number, number]> = {
  Toronto: [43.6532, -79.3832], Mississauga: [43.589, -79.6441], Brampton: [43.7315, -79.7624],
  Markham: [43.8561, -79.337], Vaughan: [43.8563, -79.5085], 'Richmond Hill': [43.8828, -79.4403], Oakville: [43.4675, -79.6877],
}

function formatOption(feature: PhotonFeature): AddressOption | null {
  const coordinates = feature.geometry?.coordinates
  const props = feature.properties
  if (!coordinates || !props || !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) return null
  const streetLine = [props.housenumber, props.street].filter(Boolean).join(' ')
  const addressParts = [streetLine, props.city ?? props.district, props.state, props.postcode, props.country]
    .filter((part, index, all): part is string => Boolean(part) && all.indexOf(part) === index)
  const address = addressParts.join(', ') || props.name || ''
  const locationName = props.name || streetLine || address
  if (!address || !locationName) return null
  return { key: `${coordinates[0]},${coordinates[1]}:${address}`, locationName, address, longitude: coordinates[0], latitude: coordinates[1] }
}

export function AddressAutocomplete({
  value, city, onChange, onSelect, disabled,
}: {
  value: string
  city: string
  onChange: (value: string) => void
  onSelect: (address: SelectedAddress) => void
  disabled?: boolean
}) {
  const [options, setOptions] = useState<AddressOption[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState('')
  const [active, setActive] = useState(-1)
  const [shouldSearch, setShouldSearch] = useState(false)
  const query = value.trim()

  useEffect(() => {
    if (!shouldSearch || query.length < 3) {
      setOptions([])
      setOpen(false)
      setLoading(false)
      setStatus('')
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setStatus('')
      const [lat, lon] = cityCenters[city] ?? cityCenters.Toronto
      const params = new URLSearchParams({
        q: query, countrycode: 'CA', limit: '6', lat: String(lat), lon: String(lon), lang: 'en',
      })
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
      try {
        const response = await fetch(`https://photon.komoot.io/api/?${params}`, { signal })
        if (!response.ok) throw new Error('Address search is temporarily unavailable.')
        const result = await response.json() as PhotonResponse
        if (controller.signal.aborted) return
        const nextOptions = (result.features ?? []).map(formatOption).filter((item): item is AddressOption => Boolean(item))
        if (!nextOptions.length) setStatus('No matching addresses. Try a street address or a more specific venue name.')
        setOptions(nextOptions)
        setOpen(true)
        setActive(-1)
      } catch {
        if (controller.signal.aborted) return
        setOptions([])
        setOpen(false)
        setStatus('Address search is temporarily unavailable. Check your connection or try again.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 650)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [city, query, shouldSearch])

  function choose({ locationName, address, latitude, longitude }: AddressOption) {
    onSelect({ locationName, address, latitude, longitude })
    setShouldSearch(false)
    setOpen(false)
    setOptions([])
    setStatus('')
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') { setOpen(false); return }
    if (event.key === 'ArrowDown' && options.length) { event.preventDefault(); setOpen(true); setActive((index) => (index + 1) % options.length) }
    if (event.key === 'ArrowUp' && options.length) { event.preventDefault(); setOpen(true); setActive((index) => (index <= 0 ? options.length - 1 : index - 1)) }
    if (event.key === 'Enter' && active >= 0 && options[active]) { event.preventDefault(); choose(options[active]) }
  }

  return <div className="space-y-1.5">
    <div className="relative">
      <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" aria-hidden="true" />
      <Input aria-label="Search for an event address" aria-autocomplete="list" aria-expanded={open && options.length > 0} aria-controls="event-address-options" role="combobox" autoComplete="off" className="pl-10 pr-10" placeholder="Type a venue or street address…" value={value} disabled={disabled} onKeyDown={onKeyDown} onChange={(event) => { onChange(event.target.value); setShouldSearch(true); setOpen(false); setOptions([]); setActive(-1); setStatus('') }} />
      {loading && <LoaderCircle size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 animate-spin text-brand-700" aria-label="Searching addresses" />}
      {!loading && open && options.length > 0 && <ul id="event-address-options" role="listbox" aria-label="Address suggestions" className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-stone-200 bg-white p-1 shadow-xl">
        {options.map((option, index) => <li key={option.key} role="presentation"><button type="button" role="option" aria-selected={active === index} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)} onMouseEnter={() => setActive(index)} className={`flex w-full items-start gap-2 rounded-lg px-3 py-2.5 text-left text-sm ${active === index ? 'bg-brand-50 text-brand-900' : 'text-stone-700 hover:bg-stone-50'}`}><MapPin size={15} className="mt-0.5 shrink-0 text-brand-700" /><span className="min-w-0"><span className="block font-semibold">{option.locationName}</span><span className="mt-0.5 block text-xs text-stone-500">{option.address}</span></span></button></li>)}
      </ul>}
    </div>
    {status && <p role="status" className="text-xs text-amber-700">{status}</p>}
    <p className="text-[11px] text-stone-400">Choose a suggestion to place an accurate map pin. Search results © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline underline-offset-2">OpenStreetMap contributors</a>.</p>
  </div>
}
