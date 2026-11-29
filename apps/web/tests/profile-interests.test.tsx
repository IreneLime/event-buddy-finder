import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CurrentUserProfile } from '@event-buddy/contracts'
import { ProfileEditor } from '../src/pages/live-profile-page'
import { EventStoreProvider } from '../src/state/event-store'

const supportedCategories = ['Arts', 'Community', 'Dance', 'Food', 'Games', 'Markets', 'Music', 'Outdoors', 'Social', 'Wellness']
const profileApi = vi.hoisted(() => ({ save: vi.fn() }))

vi.mock('../src/state/auth-store', () => ({
  useAuth: () => ({
    user: { id: 'profile-owner', displayName: 'Profile Owner', emailVerified: true },
    loading: false,
    live: true,
    getToken: async () => 'firebase-token',
  }),
}))

vi.mock('../src/lib/backend-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/lib/backend-api')>(),
  eventsApiUrl: 'http://localhost:4001',
  eventApi: {
    list: async () => [],
    hosted: async () => [],
    categories: async () => supportedCategories,
  },
  profileApi,
  imageApi: { get: async () => { throw new Error('Image not found') } },
}))

beforeEach(() => {
  profileApi.save.mockReset()
})
afterEach(cleanup)

function mount(profile: CurrentUserProfile | null) {
  profileApi.save.mockImplementation(async (_token, body) => ({
    id: profile?.id ?? 'profile-owner',
    email: profile?.email ?? 'owner@example.test',
    profileCompleted: true,
    displayName: body.displayName ?? profile?.displayName ?? 'Profile Owner',
    preferredCategories: body.preferredCategories ?? profile?.preferredCategories ?? [],
  }))
  return render(<EventStoreProvider><MemoryRouter>
    <ProfileEditor profile={profile} onSaved={() => undefined} onCancel={() => undefined} />
  </MemoryRouter></EventStoreProvider>)
}

it('shows every supported category and submits selected interests during profile creation', async () => {
  mount(null)
  for (const category of supportedCategories) expect(await screen.findByRole('checkbox', { name: category })).toBeTruthy()
  expect(screen.queryByRole('textbox', { name: 'Public interests' })).toBeNull()

  fireEvent.click(screen.getByRole('checkbox', { name: 'Music' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Outdoors' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Display name' }), { target: { value: 'New member' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create profile' }))

  await waitFor(() => expect(profileApi.save).toHaveBeenCalledWith('firebase-token', expect.objectContaining({
    preferredCategories: ['Music', 'Outdoors'],
  }), true))
})

it('preselects saved interests and submits profile edits without free-text matching', async () => {
  const profile: CurrentUserProfile = {
    id: 'profile-owner',
    email: 'owner@example.test',
    profileCompleted: true,
    displayName: 'Profile Owner',
    preferredCategories: ['Arts', 'Food'],
  }
  mount(profile)

  expect(await screen.findByRole('checkbox', { name: 'Arts' })).toHaveProperty('checked', true)
  expect(screen.getByRole('checkbox', { name: 'Food' })).toHaveProperty('checked', true)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Arts' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Community' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save profile' }))

  await waitFor(() => expect(profileApi.save).toHaveBeenCalledWith('firebase-token', expect.objectContaining({
    preferredCategories: ['Food', 'Community'],
  }), false))
})
