// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { AddressAutocomplete } from '../src/components/address-autocomplete'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderSearch(onChange = vi.fn(), onSelect = vi.fn()) {
  function Search() {
    const [value, setValue] = useState('')
    return <AddressAutocomplete value={value} city="Toronto" onSelect={onSelect} onChange={(nextValue) => {
      setValue(nextValue)
      onChange(nextValue)
    }} />
  }
  render(<Search />)
}

test('address search returns a selected venue and its map coordinates', async () => {
  const onChange = vi.fn()
  const onSelect = vi.fn()
  const lookup = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      features: [{
        geometry: { coordinates: [-79.3832, 43.6532] },
        properties: {
          name: 'Nathan Phillips Square', street: 'Queen Street West', city: 'Toronto',
          state: 'Ontario', postcode: 'M5H 2N2', country: 'Canada',
        },
      }],
    }),
  })
  vi.stubGlobal('fetch', lookup)

  renderSearch(onChange, onSelect)
  fireEvent.change(screen.getByRole('combobox', { name: 'Search for an event address' }), {
    target: { value: 'Nathan Phillips Square' },
  })

  const suggestion = await screen.findByRole('option', { name: /Nathan Phillips Square/ }, { timeout: 2500 })
  const [lookupUrl] = lookup.mock.calls[0]
  const params = new URL(lookupUrl).searchParams
  expect(params.get('q')).toBe('Nathan Phillips Square')
  expect(params.get('countrycode')).toBe('CA')
  expect(params.get('lat')).toBe('43.6532')
  fireEvent.click(suggestion)

  expect(onChange).toHaveBeenCalledWith('Nathan Phillips Square')
  expect(onSelect).toHaveBeenCalledWith({
    locationName: 'Nathan Phillips Square',
    address: 'Queen Street West, Toronto, Ontario, M5H 2N2, Canada',
    latitude: 43.6532,
    longitude: -79.3832,
  })
})

test('address search shows a message when the provider returns no matches', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ features: [] }),
  }))

  renderSearch()
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Unknown venue' } })

  expect(await screen.findByText(/No matching addresses/)).toBeTruthy()
})
