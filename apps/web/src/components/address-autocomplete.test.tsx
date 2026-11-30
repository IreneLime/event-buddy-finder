// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { AddressAutocomplete } from './address-autocomplete'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('address search returns a selected venue and its map coordinates', async () => {
  const onChange = vi.fn()
  const onSelect = vi.fn()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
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
  }))

  render(<AddressAutocomplete value="" city="Toronto" onChange={onChange} onSelect={onSelect} />)
  fireEvent.change(screen.getByRole('combobox', { name: 'Search for an event address' }), {
    target: { value: 'Nathan Phillips Square' },
  })

  const suggestion = await screen.findByRole('option', { name: /Nathan Phillips Square/ }, { timeout: 2500 })
  fireEvent.click(suggestion)

  expect(onChange).toHaveBeenCalledWith('Nathan Phillips Square')
  expect(onSelect).toHaveBeenCalledWith({
    locationName: 'Nathan Phillips Square',
    address: 'Queen Street West, Toronto, Ontario, M5H 2N2, Canada',
    latitude: 43.6532,
    longitude: -79.3832,
  })
})
