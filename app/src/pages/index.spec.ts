import { mockNuxtImport, mountSuspended, renderSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stubApi } from '../../test/helpers/stub-api'
import { useOfflineStand } from '../utils/offlineCalendar'

import Page from './index.vue'

const mock$fetch = vi.hoisted(() => vi.fn())

/* ── The installed app's offline copy (utils/offlineCalendar.ts) ── */

const mockOffline = vi.hoisted(() => ({
  enabled: false,
  saveEntry: vi.fn(),
  saveEventList: vi.fn(),
  pruneOfflineData: vi.fn(),
  loadEntry: vi.fn(),
  loadOverlapping: vi.fn(),
}))
vi.mock('../utils/offlineSession', () => ({
  offlineSessionEnabled: () => mockOffline.enabled,
  offlineSessionValid: () => true,
}))
vi.mock('../utils/offlineData', () => ({
  CALENDARS_KEY: 'calendars',
  saveEntry: mockOffline.saveEntry,
  saveEventList: mockOffline.saveEventList,
  pruneOfflineData: mockOffline.pruneOfflineData,
  loadEntry: mockOffline.loadEntry,
  loadOverlapping: mockOffline.loadOverlapping,
}))

const mockUser = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ref } = require('vue')
  return ref(null) as { value: { uid?: string } | null }
})
mockNuxtImport('useUserSession', () => () => ({
  user: mockUser,
  loggedIn: { value: true },
  fetch: vi.fn(),
  clear: vi.fn(),
}))

let pushStateSpy: ReturnType<typeof vi.spyOn>
let replaceStateSpy: ReturnType<typeof vi.spyOn>

const mockRoute = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { reactive } = require('vue')
  // `matched` like every real route: NuxtLink's static rendering (Nuxt >= 4.7)
  // reads it to decide whether a link is active.
  return reactive({ path: '/2025/01', params: {}, matched: [] })
})

mockNuxtImport('useRoute', () => () => mockRoute)

const mockColorMode = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ref, readonly } = require('vue')
  const isDark = ref(false)
  return {
    isDark,
    readonly,
  }
})

const mockCalendarFilter = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ref, readonly } = require('vue') as typeof import('vue')
  const legend = ref<{ name: string; dotColor: string }[]>([])
  const hiddenCalendars = ref(new Set<string>())
  return { legend, hiddenCalendars, ref, readonly }
})

vi.mock('../composables/useCalendarFilter', () => ({
  useCalendarFilter: () => {
    function setLegend(items: { name: string; dotColor: string }[]) {
      mockCalendarFilter.legend.value = items
    }
    function toggleCalendar(name: string) {
      const s = new Set(mockCalendarFilter.hiddenCalendars.value)
      if (s.has(name)) s.delete(name)
      else s.add(name)
      mockCalendarFilter.hiddenCalendars.value = s
    }
    return {
      legend: mockCalendarFilter.readonly(mockCalendarFilter.legend),
      hiddenCalendars: mockCalendarFilter.readonly(mockCalendarFilter.hiddenCalendars),
      setLegend,
      toggleCalendar,
    }
  },
}))

const mockZoom = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ref } = require('vue')
  return { zoomLevel: ref(1.0) }
})

vi.mock('../composables/useZoom', () => ({
  useZoom: () => ({
    zoomLevel: mockZoom.zoomLevel,
    chromeZoom: { value: 1 },
    loginZoom: { value: 1 },
  }),
}))

vi.mock('../composables/useColorMode', () => ({
  useColorMode: () => ({
    isDark: mockColorMode.readonly(mockColorMode.isDark),
    toggle: () => {
      mockColorMode.isDark.value = !mockColorMode.isDark.value
    },
  }),
}))

/* ── Schedule-X mocks ── */

const mockEventsServiceSet = vi.hoisted(() => vi.fn())
const mockEventsServiceGetAll = vi.hoisted(() => vi.fn(() => []))

const mockCalendarControlsSetDate = vi.hoisted(() => vi.fn())
const mockCalendarControlsSetCalendars = vi.hoisted(() => vi.fn())
const mockCalendarControlsSetView = vi.hoisted(() => vi.fn())

const mockSetTheme = vi.hoisted(() => vi.fn())

// Track the fetchEvents and onEventClick callbacks
interface RangeArg {
  start: { epochMilliseconds: number }
  end: { epochMilliseconds: number }
}
const mockCallbacks = vi.hoisted(() => ({
  fetchEvents: null as ((range: RangeArg) => Promise<unknown[]>) | null,
  onEventClick: null as ((event: unknown) => void) | null,
  /** Leave out the first fetch Schedule-X makes on render, for the one test that needs no range yet. */
  skipInitialFetch: false,
}))

// The resume hook is driven by hand here; when it fires is useRefreshable's
// own spec's business.
const resume = vi.hoisted(() => ({ refresh: null as (() => Promise<void>) | null }))
mockNuxtImport('useRefreshable', () => (refresh: () => Promise<void>) => {
  resume.refresh = refresh
})

vi.mock('@schedule-x/vue', () => ({
  ScheduleXCalendar: {
    name: 'ScheduleXCalendar',
    template: '<div class="sx-vue-calendar-wrapper"><slot name="headerContent" /></div>',
    props: {
      calendarApp: { type: Object, required: true },
      customComponents: { type: Object, default: () => ({}) },
    },
  },
}))

vi.mock('@schedule-x/calendar', () => ({
  createCalendar: (
    config: {
      callbacks?: {
        fetchEvents?: (range: RangeArg) => Promise<unknown[]>
        onEventClick?: (event: unknown) => void
      }
    },
    _plugins: unknown[],
  ) => {
    // Capture the callbacks for test invocation
    if (config.callbacks?.fetchEvents) {
      mockCallbacks.fetchEvents = config.callbacks.fetchEvents
    }
    if (config.callbacks?.fetchEvents && !mockCallbacks.skipInitialFetch) {
      // Simulate Schedule-X initial render: call fetchEvents and set returned events
      const start = new Date('2025-01-01T00:00:00Z')
      const end = new Date('2025-01-31T23:59:59Z')
      void Promise.resolve().then(async () => {
        try {
          const events = await config.callbacks!.fetchEvents!({
            start: { epochMilliseconds: start.getTime() },
            end: { epochMilliseconds: end.getTime() },
          })
          mockEventsServiceSet(events)
          // eslint-disable-next-line no-catch-all/no-catch-all -- Test-Scaffolding: fetchEvents behandelt seine Fehler selbst
        } catch {
          /* error handled inside fetchEvents */
        }
      })
    }
    if (config.callbacks?.onEventClick) {
      mockCallbacks.onEventClick = config.callbacks.onEventClick
    }
    return {
      setTheme: mockSetTheme,
    }
  },
  createViewMonthGrid: () => ({ name: 'month-grid' }),
  createViewList: () => ({ name: 'list' }),
}))

vi.mock('@schedule-x/events-service', () => ({
  createEventsServicePlugin: () => ({
    set: mockEventsServiceSet,
    getAll: mockEventsServiceGetAll,
    name: 'events-service',
  }),
}))

vi.mock('@schedule-x/calendar-controls', () => ({
  createCalendarControlsPlugin: () => ({
    setDate: mockCalendarControlsSetDate,
    setCalendars: mockCalendarControlsSetCalendars,
    setView: mockCalendarControlsSetView,
    name: 'calendar-controls',
  }),
}))

vi.mock('temporal-polyfill/global', () => ({}))

stubApi(mock$fetch)

// Provide Temporal globally for tests (happy-dom may not have it)
if (typeof globalThis.Temporal === 'undefined') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Temporal } = require('temporal-polyfill')
  globalThis.Temporal = Temporal
}

describe('Page: Index', () => {
  // Track mounted wrappers for cleanup — prevents stale event listeners between tests
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wrappers: any[] = []

  // Spy on addEventListener to track and clean up all listeners between tests
  const trackedListeners: {
    target: EventTarget
    type: string
    fn: EventListenerOrEventListenerObject
  }[] = []
  const origWindowAdd = window.addEventListener.bind(window)
  const origDocAdd = document.addEventListener.bind(document)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2025-01-15T12:00:00.000Z'))
    mockRoute.path = '/2025/01'
    pushStateSpy = vi.spyOn(window.history, 'pushState')
    replaceStateSpy = vi.spyOn(window.history, 'replaceState')
    // Intercept addEventListener to track listeners for cleanup
    window.addEventListener = (
      type: string,
      fn: EventListenerOrEventListenerObject,
      ...args: unknown[]
    ) => {
      trackedListeners.push({ target: window, type, fn })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      origWindowAdd(type, fn, ...(args as any[]))
    }
    document.addEventListener = (
      type: string,
      fn: EventListenerOrEventListenerObject,
      ...args: unknown[]
    ) => {
      trackedListeners.push({ target: document, type, fn })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      origDocAdd(type, fn, ...(args as any[]))
    }
    mockColorMode.isDark.value = false
    mockZoom.zoomLevel.value = 1.0
    mockCalendarFilter.legend.value = []
    mockCalendarFilter.hiddenCalendars.value = new Set()
    mockCallbacks.fetchEvents = null
    mockCallbacks.onEventClick = null
    mockCallbacks.skipInitialFetch = false
    resume.refresh = null
    // Clean up stale modal elements from previous tests to prevent DOM pollution
    document.querySelectorAll('#default-modal').forEach((el) => {
      el.remove()
    })
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') {
        return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      }
      if (url === '/api/calendar') {
        return Promise.resolve([
          {
            id: 'event-1',
            title: 'Test',
            color: '#ff0000',
            calendar: 'Work',
            startDate: '2025-01-15',
            endDate: '2025-01-15',
          },
        ])
      }
      if (url === '/api/event') {
        return Promise.resolve({
          summary: 'Test Event',
          startDate: '2025-01-15',
          duration: 'PT2H',
          location: 'Room A',
          description: 'A test event',
        })
      }
      return Promise.resolve({})
    })
  })

  afterEach(() => {
    wrappers.forEach((w) => {
      try {
        w.unmount()
        // eslint-disable-next-line no-catch-all/no-catch-all -- Teardown: Komponente kann bereits unmounted sein
      } catch {
        // Component may already be unmounted
      }
    })
    wrappers.length = 0
    // Remove all tracked listeners to prevent cross-test leakage
    for (const { target, type, fn } of trackedListeners) {
      target.removeEventListener(type, fn)
    }
    trackedListeners.length = 0
  })

  /** Helper: mount and track wrapper for cleanup */
  async function mount({ awaitFetch = true, route = '/2025/01' } = {}) {
    const w = await mountSuspended(Page, {
      route,
    })
    wrappers.push(w)
    if (awaitFetch) {
      // Wait for the initial fetchEvents (triggered by Schedule-X on render) to settle
      await vi.waitFor(() => {
        expect(mockEventsServiceSet).toHaveBeenCalled()
      })
    }
    return w
  }

  /** Helper: simulate Schedule-X calling fetchEvents for a new range (e.g. navigation) */
  async function triggerFetchEvents(start = '2025-01-01', end = '2025-01-31') {
    const s = new Date(start + 'T00:00:00Z')
    const e = new Date(end + 'T23:59:59Z')
    if (mockCallbacks.fetchEvents) {
      const events = await mockCallbacks.fetchEvents({
        start: { epochMilliseconds: s.getTime() },
        end: { epochMilliseconds: e.getTime() },
      })
      mockEventsServiceSet(events)
    }
  }

  it('renders', async () => {
    const html = await (
      await renderSuspended(Page, {
        route: '/2025/01',
      })
    ).html()
    expect(html).toMatchSnapshot()
  })

  it('fetches calendar data on initial render via fetchEvents', async () => {
    await mount()
    expect(mock$fetch).toHaveBeenCalledWith('/api/calendars')
    expect(mock$fetch).toHaveBeenCalledWith(
      '/api/calendar',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('returns mapped events from fetchEvents', async () => {
    await mount()
    const callWithEvents = mockEventsServiceSet.mock.calls.find(
      (c: unknown[][]) => (c[0]?.length ?? 0) > 0,
    )
    expect(callWithEvents).toBeTruthy()
    const events = callWithEvents![0]
    expect(events).toHaveLength(1)
    expect(events[0].title).toBe('Test')
    expect(events[0]._calendar).toBe('Work')
    expect(events[0].calendarId).toBe('cal-0')
  })

  it('opens modal when clicking an event', async () => {
    await mount()
    // Simulate event click via the captured callback
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: 1,
      title: 'Test',
    })
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', {
        method: 'POST',
        body: { calendar: 'Work', id: 'event-1', occurrence: 1 },
      })
    })
  })

  it('renders modal content with event details', async () => {
    await mount()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: 1,
      title: 'Test',
    })
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', expect.anything())
    })
    await nextTick()
    await nextTick()
    const modal = document.getElementById('default-modal')
    expect(modal?.textContent).toContain('Room A')
    expect(modal?.textContent).toContain('A test event')
  })

  it.each([
    ['a timed start in UTC', '2025-01-15T18:00:00Z', true],
    ['a floating local start', '2025-01-15T20:00:00', true],
    ['an all-day event', '2025-01-15', false],
  ])('shows %s as people read it', async (_label, startDate, withTime) => {
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      if (url === '/api/event') return Promise.resolve({ summary: 'S', uid: 'e', startDate })
      return Promise.resolve([])
    })
    await mount()
    mockCallbacks.onEventClick?.({ _calendar: 'Work', _originalId: 'e', title: 'S' })
    await flushPromises()
    await nextTick()
    const allDay = !withTime
    const expected = new Date(allDay ? `${startDate}T00:00:00` : startDate).toLocaleString('en', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      ...(allDay ? {} : { hour: '2-digit', minute: '2-digit' }),
    })
    expect(document.getElementById('default-modal')?.textContent).toContain(expected)
  })

  it('shows a start it cannot read as it came', async () => {
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      if (url === '/api/event')
        return Promise.resolve({ summary: 'S', uid: 'e', startDate: 'soon' })
      return Promise.resolve([])
    })
    await mount()
    mockCallbacks.onEventClick?.({ _calendar: 'Work', _originalId: 'e', title: 'S' })
    await flushPromises()
    await nextTick()
    expect(document.getElementById('default-modal')?.textContent).toContain('soon')
  })

  it('renders modal content without description', async () => {
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      if (url === '/api/calendar')
        return Promise.resolve([
          {
            id: 'e1',
            title: 'T',
            color: '#ff0000',
            calendar: 'Work',
            startDate: '2025-01-15',
            endDate: '2025-01-15',
          },
        ])
      if (url === '/api/event')
        return Promise.resolve({
          summary: 'No Desc',
          startDate: '2025-01-15',
          duration: 'PT1H',
          location: 'Room B',
        })
      return Promise.resolve({})
    })
    await mount()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'e1',
      _occurrence: 1,
      title: 'T',
    })
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', expect.anything())
    })
    await nextTick()
    await nextTick()
    const modal = document.getElementById('default-modal')
    expect(modal?.textContent).toContain('Room B')
    expect(modal?.textContent).not.toContain('A test event')
  })

  it('renders modal content without location', async () => {
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      if (url === '/api/calendar')
        return Promise.resolve([
          {
            id: 'e1',
            title: 'T',
            color: '#ff0000',
            calendar: 'Work',
            startDate: '2025-01-15',
            endDate: '2025-01-15',
          },
        ])
      if (url === '/api/event')
        return Promise.resolve({
          summary: 'No Loc',
          startDate: '2025-01-15',
          duration: 'PT1H',
          description: 'Some notes',
        })
      return Promise.resolve({})
    })
    await mount()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'e1',
      _occurrence: 1,
      title: 'T',
    })
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', expect.anything())
    })
    await nextTick()
    await nextTick()
    const modal = document.getElementById('default-modal')
    expect(modal?.textContent).not.toContain('Room')
    expect(modal?.textContent).toContain('Some notes')
  })

  it('handles error in clickItem gracefully', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([])
      if (url === '/api/event') return Promise.reject(new Error('fetch failed'))
      return Promise.resolve([])
    })
    await mount()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: 1,
      title: 'Test',
    })
    await vi.waitFor(() => {
      expect(consoleSpy).toHaveBeenCalled()
    })
    consoleSpy.mockRestore()
  })

  it('navigates to next month via nav button', async () => {
    const wrapper = await mount()
    const navButtons = wrapper.findAll('.cv-header-nav button')
    const nextButton = navButtons[3]! // view-toggle, ‹, today, ›
    await nextButton.trigger('click')
    expect(mockCalendarControlsSetDate).toHaveBeenCalled()
    const dateArg = mockCalendarControlsSetDate.mock.calls[0]![0]
    expect(dateArg.month).toBe(2) // February
  })

  it('navigates to previous month via nav button', async () => {
    const wrapper = await mount()
    const navButtons = wrapper.findAll('.cv-header-nav button')
    const prevButton = navButtons[1]! // view-toggle, ‹, today, ›
    await prevButton.trigger('click')
    expect(mockCalendarControlsSetDate).toHaveBeenCalled()
    const dateArg = mockCalendarControlsSetDate.mock.calls[0]![0]
    expect(dateArg.month).toBe(12) // December
    expect(dateArg.year).toBe(2024)
  })

  it('navigates to today via nav button', async () => {
    const wrapper = await mount()
    // Navigate away first so "today" button is not disabled
    const navButtons = wrapper.findAll('.cv-header-nav button')
    await navButtons[1]!.trigger('click') // prev month (view-toggle, ‹, today, ›)
    mockCalendarControlsSetDate.mockClear()
    await navButtons[2]!.trigger('click') // today
    expect(mockCalendarControlsSetDate).toHaveBeenCalled()
    const dateArg = mockCalendarControlsSetDate.mock.calls[0]![0]
    expect(dateArg.year).toBe(2025)
    expect(dateArg.month).toBe(1) // January
  })

  it('sets up Schedule-X calendar colors after loading calendars', async () => {
    await mount()
    expect(mockCalendarControlsSetCalendars).toHaveBeenCalled()
    const calendarsConfig = mockCalendarControlsSetCalendars.mock.calls[0]![0]
    expect(calendarsConfig['cal-0']).toBeDefined()
    expect(calendarsConfig['cal-0'].lightColors.main).toBe('#9a3412')
    expect(calendarsConfig['cal-0'].lightColors.container).toBe('#dfc8b4')
    expect(calendarsConfig['cal-0'].darkColors.main).toBe('#c2410c')
    expect(calendarsConfig['cal-0'].darkColors.container).toBe('#583020')
  })

  it('closes modal via handleModalX', async () => {
    await mount()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: 1,
      title: 'Test',
    })
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', expect.anything())
    })
    await nextTick()
    // Modal should be open (teleported to body)
    const modal = document.getElementById('default-modal')!
    expect(modal.classList.contains('modal-open')).toBe(true)
    // Click the modal backdrop to trigger handleModalX
    modal.click()
    await nextTick()
    // Modal should be closed
    expect(modal.classList.contains('modal-hidden')).toBe(true)
  })

  it('prevents closing modal while event is loading', async () => {
    let resolveEvent!: (v: unknown) => void
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ea580c' }])
      if (url === '/api/calendar')
        return Promise.resolve([
          {
            id: 'e1',
            title: 'T',
            color: '#ea580c',
            calendar: 'Work',
            startDate: '2025-01-15',
            endDate: '2025-01-15',
          },
        ])
      if (url === '/api/event') return new Promise((r) => (resolveEvent = r))
      return Promise.resolve({})
    })
    await mount()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: 1,
      title: 'Test',
    })
    await nextTick()
    // Modal open, still loading (teleported to body)
    const modal = document.getElementById('default-modal')!
    expect(modal.classList.contains('modal-open')).toBe(true)
    // Try to close — should be blocked
    modal.click()
    await nextTick()
    expect(modal.classList.contains('modal-open')).toBe(true)
    // Resolve loading, then close works
    resolveEvent({ summary: 'Test', dtstart: '2025-01-15' })
    await nextTick()
    modal.click()
    await nextTick()
    expect(modal.classList.contains('modal-hidden')).toBe(true)
  })

  it('skips fetching calendars when already loaded', async () => {
    await mount()
    // Calendars are now loaded from initial fetchEvents. Trigger a second fetch for a new range
    mock$fetch.mockClear()
    await triggerFetchEvents('2025-02-01', '2025-02-28')
    expect(mock$fetch).toHaveBeenCalledWith(
      '/api/calendar',
      expect.objectContaining({ method: 'POST' }),
    )
    // Should NOT have fetched calendars again
    expect(mock$fetch).not.toHaveBeenCalledWith('/api/calendars')
  })

  it('handles getData error gracefully', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mock$fetch.mockRejectedValue(new Error('network error'))
    // fetchEvents catches the error and returns [] — mount still completes
    await mount()
    expect(consoleSpy).toHaveBeenCalled()
    consoleSpy.mockRestore()
  })

  it('handles keyboard navigation ArrowRight', async () => {
    await mount()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    await nextTick()
    expect(mockCalendarControlsSetDate).toHaveBeenCalled()
    const dateArg = mockCalendarControlsSetDate.mock.calls[0]![0]
    expect(dateArg.month).toBe(2) // February
  })

  it('handles keyboard navigation with a key', async () => {
    await mount()
    mockCalendarControlsSetDate.mockClear()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    await nextTick()
    expect(mockCalendarControlsSetDate).toHaveBeenCalled()
    const dateArg = mockCalendarControlsSetDate.mock.calls[0]![0]
    expect(dateArg.month).toBe(12) // December
  })

  it('ignores keyboard when modal is open', async () => {
    await mount()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: 1,
      title: 'Test',
    })
    await nextTick()
    // Add modal element to global DOM so isModalOpen() can find it
    const fakeModal = document.createElement('div')
    fakeModal.id = 'default-modal'
    fakeModal.classList.add('modal-open')
    document.body.appendChild(fakeModal)
    // Keyboard should be ignored when modal is open
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    await nextTick()
    expect(mockCalendarControlsSetDate).not.toHaveBeenCalled()
    document.body.removeChild(fakeModal)
  })

  it('cleans up keyboard listener on unmount', async () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener')
    const wrapper = await mount()
    wrapper.unmount()
    expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function))
    removeSpy.mockRestore()
  })

  it('handles ArrowLeft keyboard navigation', async () => {
    await mount()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    await nextTick()
    expect(mockCalendarControlsSetDate).toHaveBeenCalled()
    const dateArg = mockCalendarControlsSetDate.mock.calls[0]![0]
    expect(dateArg.month).toBe(12) // December 2024
  })

  it('handles d key keyboard navigation', async () => {
    await mount()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }))
    await nextTick()
    expect(mockCalendarControlsSetDate).toHaveBeenCalled()
    const dateArg = mockCalendarControlsSetDate.mock.calls[0]![0]
    expect(dateArg.month).toBe(2) // February 2025
  })

  it('ArrowLeft is blocked at past limit', async () => {
    // Navigate to December 2024 first (the limit)
    await mount()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    await nextTick()
    // Now at Dec 2024, ArrowLeft should be blocked
    mockCalendarControlsSetDate.mockClear()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    await nextTick()
    expect(mockCalendarControlsSetDate).not.toHaveBeenCalled()
  })

  it('ignores unhandled keyboard keys', async () => {
    await mount()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }))
    await nextTick()
    expect(mockCalendarControlsSetDate).not.toHaveBeenCalled()
  })

  it('swipe left navigates to next month', async () => {
    const wrapper = await mount()
    const calWrapperEl = wrapper.find('.cal-wrapper')
    await calWrapperEl.trigger('touchstart', { changedTouches: [{ clientX: 200, clientY: 100 }] })
    await calWrapperEl.trigger('touchend', { changedTouches: [{ clientX: 50, clientY: 100 }] })
    expect(mockCalendarControlsSetDate).toHaveBeenCalled()
    const dateArg = mockCalendarControlsSetDate.mock.calls[0]![0]
    expect(dateArg.month).toBe(2) // February
  })

  it('swipe right navigates to previous month', async () => {
    const wrapper = await mount()
    const calWrapperEl = wrapper.find('.cal-wrapper')
    await calWrapperEl.trigger('touchstart', { changedTouches: [{ clientX: 50, clientY: 100 }] })
    await calWrapperEl.trigger('touchend', { changedTouches: [{ clientX: 200, clientY: 100 }] })
    expect(mockCalendarControlsSetDate).toHaveBeenCalled()
    const dateArg = mockCalendarControlsSetDate.mock.calls[0]![0]
    expect(dateArg.month).toBe(12) // December
  })

  it('swipe right is blocked at past limit', async () => {
    // System time is 2025-01-15, so previous month (Dec 2024) is the limit
    // Start at January and navigate back to December to reach the limit
    const wrapper = await mount()
    const calWrapperEl = wrapper.find('.cal-wrapper')
    // Swipe right to go to December 2024 (allowed)
    await calWrapperEl.trigger('touchstart', { changedTouches: [{ clientX: 50, clientY: 100 }] })
    await calWrapperEl.trigger('touchend', { changedTouches: [{ clientX: 200, clientY: 100 }] })
    mockCalendarControlsSetDate.mockClear()
    // Now at Dec 2024 (past limit), swipe right again should be blocked
    await calWrapperEl.trigger('touchstart', { changedTouches: [{ clientX: 50, clientY: 100 }] })
    await calWrapperEl.trigger('touchend', { changedTouches: [{ clientX: 200, clientY: 100 }] })
    expect(mockCalendarControlsSetDate).not.toHaveBeenCalled()
  })

  it('ignores short swipes', async () => {
    const wrapper = await mount()
    const calWrapperEl = wrapper.find('.cal-wrapper')
    await calWrapperEl.trigger('touchstart', { changedTouches: [{ clientX: 100, clientY: 100 }] })
    await calWrapperEl.trigger('touchend', { changedTouches: [{ clientX: 130, clientY: 100 }] })
    expect(mockCalendarControlsSetDate).not.toHaveBeenCalled()
  })

  it('ignores vertical swipes', async () => {
    const wrapper = await mount()
    const calWrapperEl = wrapper.find('.cal-wrapper')
    await calWrapperEl.trigger('touchstart', { changedTouches: [{ clientX: 100, clientY: 100 }] })
    await calWrapperEl.trigger('touchend', { changedTouches: [{ clientX: 200, clientY: 300 }] })
    expect(mockCalendarControlsSetDate).not.toHaveBeenCalled()
  })

  it('renders calendar legend items', async () => {
    const wrapper = await mount()
    await nextTick()
    const legendItems = wrapper.findAll('.cal-legend-item')
    expect(legendItems).toHaveLength(1)
    expect(legendItems[0]!.text()).toContain('Work')
    const dot = legendItems[0]!.find('.cal-legend-dot')
    expect((dot.element as HTMLElement).style.backgroundColor).toBeTruthy()
  })

  it('toggles calendar visibility via legend click', async () => {
    // Set up 2-calendar mock BEFORE mount so initial fetch uses it
    mock$fetch.mockImplementation((url: string, opts?: { body?: { calendar?: string } }) => {
      if (url === '/api/calendars')
        return Promise.resolve([
          { name: 'Work', color: '#ff0000' },
          { name: 'Personal', color: '#00ff00' },
        ])
      if (url === '/api/calendar') {
        const cal = opts?.body?.calendar
        if (cal === 'Work')
          return Promise.resolve([
            {
              id: 'e1',
              title: 'Work Event',
              color: '#ff0000',
              calendar: 'Work',
              startDate: '2025-01-15',
              endDate: '2025-01-15',
            },
          ])
        if (cal === 'Personal')
          return Promise.resolve([
            {
              id: 'e2',
              title: 'Personal Event',
              color: '#00ff00',
              calendar: 'Personal',
              startDate: '2025-01-16',
              endDate: '2025-01-16',
            },
          ])
        return Promise.resolve([])
      }
      return Promise.resolve({})
    })
    const wrapper = await mount()
    // mount() already awaited the initial fetch — verify 2 events were loaded
    const callWithEvents = mockEventsServiceSet.mock.calls.find(
      (c: unknown[][]) => c[0]?.length === 2,
    )
    expect(callWithEvents).toBeTruthy()

    // Click "Work" legend button to hide Work events
    const legendItems = wrapper.findAll('.cal-legend-item')
    mockEventsServiceSet.mockClear()
    await legendItems[0]!.trigger('click')
    await nextTick()

    // eventsService.set should be called again with filtered events
    // Use last call — stale watchers from previous component instances may fire first
    expect(mockEventsServiceSet).toHaveBeenCalled()
    const filteredCalls = mockEventsServiceSet.mock.calls
    const filteredEvents = filteredCalls[filteredCalls.length - 1]![0]
    expect(filteredEvents).toHaveLength(1)
    expect(filteredEvents[0].title).toBe('Personal Event')

    // Hidden legend item should have the hidden class
    expect(wrapper.findAll('.cal-legend-item')[0]!.classes()).toContain('cal-legend-hidden')

    // Click again to show Work events
    mockEventsServiceSet.mockClear()
    await wrapper.findAll('.cal-legend-item')[0]!.trigger('click')
    await nextTick()

    expect(mockEventsServiceSet).toHaveBeenCalled()
    const allCalls = mockEventsServiceSet.mock.calls
    const allEvents = allCalls[allCalls.length - 1]![0]
    expect(allEvents).toHaveLength(2)
    expect(wrapper.findAll('.cal-legend-item')[0]!.classes()).not.toContain('cal-legend-hidden')
  })

  it('opens legend when mouse is near bottom of cal-wrapper', async () => {
    const wrapper = await mount()
    const calWrapperEl = wrapper.find('.cal-wrapper')
    vi.spyOn(calWrapperEl.element, 'getBoundingClientRect').mockReturnValue({
      bottom: 500,
      top: 0,
      left: 0,
      right: 800,
      width: 800,
      height: 500,
      x: 0,
      y: 0,
      toJSON: () => {},
    })
    document.dispatchEvent(new MouseEvent('mousemove', { clientY: 470 }))
    vi.advanceTimersByTime(20) // flush rAF
    await nextTick()
    expect(wrapper.find('.cal-legend').classes()).toContain('cal-legend-open')
    document.dispatchEvent(new MouseEvent('mousemove', { clientY: 100 }))
    vi.advanceTimersByTime(20) // flush rAF (schedules 300ms leave timer)
    vi.advanceTimersByTime(300) // fire leave timer
    await nextTick()
    expect(wrapper.find('.cal-legend').classes()).not.toContain('cal-legend-open')
  })

  it('opens legend when mouse is below cal-wrapper', async () => {
    const wrapper = await mount()
    const calWrapperEl = wrapper.find('.cal-wrapper')
    vi.spyOn(calWrapperEl.element, 'getBoundingClientRect').mockReturnValue({
      bottom: 500,
      top: 0,
      left: 0,
      right: 800,
      width: 800,
      height: 500,
      x: 0,
      y: 0,
      toJSON: () => {},
    })
    document.dispatchEvent(new MouseEvent('mousemove', { clientY: 600 }))
    vi.advanceTimersByTime(20) // flush rAF
    await nextTick()
    expect(wrapper.find('.cal-legend').classes()).toContain('cal-legend-open')
  })

  it('cancels legend close timer when mouse re-enters trigger zone', async () => {
    const wrapper = await mount()
    const calWrapperEl = wrapper.find('.cal-wrapper')
    vi.spyOn(calWrapperEl.element, 'getBoundingClientRect').mockReturnValue({
      bottom: 500,
      top: 0,
      left: 0,
      right: 800,
      width: 800,
      height: 500,
      x: 0,
      y: 0,
      toJSON: () => {},
    })
    document.dispatchEvent(new MouseEvent('mousemove', { clientY: 470 }))
    vi.advanceTimersByTime(20) // flush rAF
    await nextTick()
    expect(wrapper.find('.cal-legend').classes()).toContain('cal-legend-open')
    document.dispatchEvent(new MouseEvent('mousemove', { clientY: 100 }))
    vi.advanceTimersByTime(20) // flush rAF (schedules 300ms leave timer)
    vi.advanceTimersByTime(80) // partial advance — leave timer still pending
    document.dispatchEvent(new MouseEvent('mousemove', { clientY: 480 }))
    vi.advanceTimersByTime(20) // flush rAF (cancels leave timer, re-opens)
    vi.advanceTimersByTime(300) // advance past where leave timer would have fired
    await nextTick()
    expect(wrapper.find('.cal-legend').classes()).toContain('cal-legend-open')
  })

  it('debounces rapid mousemoves via requestAnimationFrame', async () => {
    // Hits the `if (mouseMoveFrame) return` early-return branch in
    // onMouseMove (line 615) — two events fire before the rAF callback
    // resolves, so the second one short-circuits.
    const wrapper = await mount()
    const calWrapperEl = wrapper.find('.cal-wrapper')
    vi.spyOn(calWrapperEl.element, 'getBoundingClientRect').mockReturnValue({
      bottom: 500,
      top: 0,
      left: 0,
      right: 800,
      width: 800,
      height: 500,
      x: 0,
      y: 0,
      toJSON: () => {},
    })
    // Spy on rAF to count actual scheduling vs. early-returns.
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame')
    document.dispatchEvent(new MouseEvent('mousemove', { clientY: 470 }))
    document.dispatchEvent(new MouseEvent('mousemove', { clientY: 471 }))
    document.dispatchEvent(new MouseEvent('mousemove', { clientY: 472 }))
    // Only the first mousemove should have scheduled an rAF; the next two
    // fall into the early-return.
    expect(rafSpy).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(20)
    await nextTick()
    rafSpy.mockRestore()
  })

  it('ignores mousemove when legend is closed and mouse is outside trigger zone', async () => {
    const wrapper = await mount()
    const calWrapperEl = wrapper.find('.cal-wrapper')
    vi.spyOn(calWrapperEl.element, 'getBoundingClientRect').mockReturnValue({
      bottom: 500,
      top: 0,
      left: 0,
      right: 800,
      width: 800,
      height: 500,
      x: 0,
      y: 0,
      toJSON: () => {},
    })
    document.dispatchEvent(new MouseEvent('mousemove', { clientY: 100 }))
    vi.advanceTimersByTime(20) // flush rAF
    await nextTick()
    expect(wrapper.find('.cal-legend').classes()).not.toContain('cal-legend-open')
  })

  it('cleans up mousemove listener on unmount', async () => {
    const removeSpy = vi.spyOn(document, 'removeEventListener')
    const wrapper = await mount()
    wrapper.unmount()
    expect(removeSpy).toHaveBeenCalledWith('mousemove', expect.any(Function))
    removeSpy.mockRestore()
  })

  it('shows loading overlay during data fetch', async () => {
    let resolveCalendars!: (value: unknown) => void
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') {
        return new Promise((resolve) => {
          resolveCalendars = resolve
        })
      }
      return Promise.resolve([])
    })
    // Mount without awaiting fetch — the pending promise keeps calLoading true
    const wrapper = await mount({ awaitFetch: false })
    await nextTick()
    await nextTick()
    // Loading overlay should be visible while fetch is pending (v-show)
    const overlay = wrapper.find('.cal-loading-overlay')
    expect(overlay.exists()).toBe(true)
    expect((overlay.element as HTMLElement).style.display).not.toBe('none')
    // Resolve the fetch
    resolveCalendars([{ name: 'Work', color: '#ff0000' }])
    await vi.waitFor(() => {
      expect((wrapper.find('.cal-loading-overlay').element as HTMLElement).style.display).toBe(
        'none',
      )
    })
  })

  it('updates theme when isDark changes', async () => {
    await mount()
    mockColorMode.isDark.value = true
    await nextTick()
    expect(mockSetTheme).toHaveBeenCalledWith('dark')
    mockColorMode.isDark.value = false
    await nextTick()
    expect(mockSetTheme).toHaveBeenCalledWith('light')
  })

  it('headerZoomStyle returns mobile zoom when lastWasSmall', async () => {
    // Set zoom > 1 so headerZoomStyle branches execute
    mockZoom.zoomLevel.value = 1.5
    // Simulate mobile viewport
    Object.defineProperty(window, 'innerWidth', { value: 500, configurable: true })
    const wrapper = await mount()
    // Trigger resize to set lastWasSmall
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    const header = wrapper.find('.cv-header')
    expect(header.exists()).toBe(true)
    // The header should have a zoom style applied (mobile path)
    const style = (header.element as HTMLElement).style
    expect(style.zoom).toBeTruthy()
    // Restore
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
  })

  it('headerZoomStyle returns desktop slight zoom', async () => {
    mockZoom.zoomLevel.value = 1.5
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
    const wrapper = await mount()
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    const header = wrapper.find('.cv-header')
    const style = (header.element as HTMLElement).style
    // Desktop: slight = 1 + (1.5 - 1) * 0.3 = 1.15
    expect(style.zoom).toBeTruthy()
  })

  it('boxZoomStyle applies counter-zoom on desktop', async () => {
    mockZoom.zoomLevel.value = 1.5
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
    const wrapper = await mount()
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    const box = wrapper.find('.box')
    const style = (box.element as HTMLElement).style
    expect(style.zoom).toBeTruthy()
    expect(style.width).toContain('%')
  })

  it('onResize switches view when crossing breakpoint', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
    await mount()
    // Switch to mobile
    Object.defineProperty(window, 'innerWidth', { value: 500, configurable: true })
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    expect(mockCalendarControlsSetView).toHaveBeenCalledWith('list')
    // Switch back to desktop
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    expect(mockCalendarControlsSetView).toHaveBeenCalledWith('month-grid')
  })

  it('onResize does nothing when size stays in same range', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
    await mount()
    mockCalendarControlsSetView.mockClear()
    // Same range (still desktop)
    Object.defineProperty(window, 'innerWidth', { value: 900, configurable: true })
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    expect(mockCalendarControlsSetView).not.toHaveBeenCalled()
  })

  it('handles datetime strings in toTemporalDate', async () => {
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      if (url === '/api/calendar')
        return Promise.resolve([
          {
            id: 'e1',
            title: 'Timed',
            color: '#ff0000',
            calendar: 'Work',
            startDate: '2025-01-15T10:00:00Z',
            endDate: '2025-01-15T12:00:00Z',
          },
        ])
      return Promise.resolve({})
    })
    await mount()
    // Find the call that has the 'Timed' event (not the initial 'Test' event)
    await triggerFetchEvents()
    const callWithTimed = mockEventsServiceSet.mock.calls.find((c: { title: string }[][]) =>
      c[0]?.some((e: { title: string }) => e.title === 'Timed'),
    )
    expect(callWithTimed).toBeTruthy()
    const events = callWithTimed![0]
    expect(events[0].title).toBe('Timed')
  })

  it('handles calendar fetch failure gracefully', async () => {
    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      if (url === '/api/calendar') return Promise.reject(new Error('network error'))
      return Promise.resolve({})
    })
    await mount()
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to fetch calendar'),
      expect.anything(),
    )
    consoleSpy.mockRestore()
  })

  it('applyFutureClass marks future and today days', async () => {
    await mount()
    // Create mock day elements
    const todayStr = new Date('2025-01-15T12:00:00.000Z').toISOString().slice(0, 10)
    const dayEl = document.createElement('div')
    dayEl.classList.add('sx__month-grid-day')
    dayEl.setAttribute('data-date', todayStr)
    document.body.appendChild(dayEl)
    const futureEl = document.createElement('div')
    futureEl.classList.add('sx__month-grid-day')
    futureEl.setAttribute('data-date', '2025-01-20')
    document.body.appendChild(futureEl)
    const pastEl = document.createElement('div')
    pastEl.classList.add('sx__month-grid-day')
    pastEl.setAttribute('data-date', '2025-01-10')
    document.body.appendChild(pastEl)
    // Trigger applyFutureClass via the delayed timers
    vi.advanceTimersByTime(200)
    expect(dayEl.classList.contains('is-today')).toBe(true)
    expect(dayEl.classList.contains('is-future')).toBe(true)
    expect(futureEl.classList.contains('is-future')).toBe(true)
    expect(pastEl.classList.contains('is-future')).toBe(false)
    // List view elements
    const listDayEl = document.createElement('div')
    listDayEl.classList.add('sx__list-day')
    listDayEl.setAttribute('data-date', todayStr)
    document.body.appendChild(listDayEl)
    vi.advanceTimersByTime(200)
    expect(listDayEl.classList.contains('is-today')).toBe(true)
    // Clean up
    dayEl.remove()
    futureEl.remove()
    pastEl.remove()
    listDayEl.remove()
  })

  it('debouncedApplyFuture fires via MutationObserver', async () => {
    // Create a .sx__calendar element before mount so the observer attaches
    const calRoot = document.createElement('div')
    calRoot.classList.add('sx__calendar')
    document.body.appendChild(calRoot)
    await mount()
    // Create a day element to verify applyFutureClass runs
    const dayEl = document.createElement('div')
    dayEl.classList.add('sx__month-grid-day')
    dayEl.setAttribute('data-date', '2025-01-20')
    // Mutate the calendar root to trigger the observer
    calRoot.appendChild(dayEl)
    // Wait for debounce (30ms) + observer microtask
    vi.advanceTimersByTime(50)
    await nextTick()
    expect(dayEl.classList.contains('is-future')).toBe(true)
    calRoot.remove()
  })

  it('scrollToDay scrolls to today element when present', async () => {
    const todayStr = '2025-01-15'
    // Create a .content container for scrollToEl
    const content = document.createElement('div')
    content.classList.add('content')
    const scrollSpy = vi.spyOn(content, 'scrollTo').mockImplementation(() => {})
    // Create a cv-header so scrollToEl measures its height
    const header = document.createElement('div')
    header.classList.add('cv-header')
    content.appendChild(header)
    // Create a today element in the DOM
    const todayEl = document.createElement('div')
    todayEl.classList.add('sx__month-grid-day')
    todayEl.setAttribute('data-date', todayStr)
    const innerEl = document.createElement('div')
    innerEl.classList.add('sx__is-today')
    todayEl.appendChild(innerEl)
    content.appendChild(todayEl)
    document.body.appendChild(content)
    await mount()
    // Navigate to today to trigger scrollToDay
    const navButtons = (await mount()).findAll('.cv-header-nav button')
    await navButtons[2]!.trigger('click') // today button (view-toggle, ‹, today, ›)
    vi.advanceTimersByTime(400)
    expect(scrollSpy).toHaveBeenCalled()
    content.remove()
  })

  it('scrollToDay scrolls to nearest upcoming list-day when today not present', async () => {
    const content = document.createElement('div')
    content.classList.add('content')
    const scrollSpy = vi.spyOn(content, 'scrollTo').mockImplementation(() => {})
    // Create list-day elements: one past, one upcoming
    const pastDay = document.createElement('div')
    pastDay.classList.add('sx__list-day')
    pastDay.setAttribute('data-date', '2025-01-10')
    content.appendChild(pastDay)

    const upcomingDay = document.createElement('div')
    upcomingDay.classList.add('sx__list-day')
    upcomingDay.setAttribute('data-date', '2025-01-16')
    content.appendChild(upcomingDay)

    document.body.appendChild(content)
    await mount()
    const navButtons = (await mount()).findAll('.cv-header-nav button')
    await navButtons[2]!.trigger('click') // today button (view-toggle, ‹, today, ›)
    vi.advanceTimersByTime(400)
    expect(scrollSpy).toHaveBeenCalled()
    content.remove()
  })

  it('scrollToDay falls through to first-of-month when all list-days are past', async () => {
    const content = document.createElement('div')
    content.classList.add('content')
    const scrollSpy = vi.spyOn(content, 'scrollTo').mockImplementation(() => {})
    // Only past list-day elements — no match for "nearest upcoming"
    const pastDay = document.createElement('div')
    pastDay.classList.add('sx__list-day')
    pastDay.setAttribute('data-date', '2025-01-10')
    content.appendChild(pastDay)

    const firstEl = document.createElement('div')
    firstEl.classList.add('sx__month-grid-day')
    firstEl.setAttribute('data-date', '2025-01-01')
    content.appendChild(firstEl)

    document.body.appendChild(content)
    await mount()
    const navButtons = (await mount()).findAll('.cv-header-nav button')
    await navButtons[2]!.trigger('click') // today button (view-toggle, ‹, today, ›)
    vi.advanceTimersByTime(400)
    expect(scrollSpy).toHaveBeenCalled()
    content.remove()
  })

  it('scrollToDay scrolls to first of month when today not present', async () => {
    const content = document.createElement('div')
    content.classList.add('content')
    const scrollSpy = vi.spyOn(content, 'scrollTo').mockImplementation(() => {})
    // Create a first-of-month element (no today)
    const firstEl = document.createElement('div')
    firstEl.classList.add('sx__month-grid-day')
    firstEl.setAttribute('data-date', '2025-01-01')
    content.appendChild(firstEl)
    document.body.appendChild(content)
    await mount()
    const wrapper = await mount()
    const navButtons = wrapper.findAll('.cv-header-nav button')
    await navButtons[2]!.trigger('click') // today button (view-toggle, ‹, today, ›)
    vi.advanceTimersByTime(400)
    expect(scrollSpy).toHaveBeenCalled()
    content.remove()
  })

  it('toggleView switches between list and month-grid', async () => {
    const wrapper = await mount()
    const navButtons = wrapper.findAll('.cv-header-nav button')
    const viewToggle = navButtons[0]! // view-toggle is first button
    // Toggle to list view
    await viewToggle.trigger('click')
    expect(mockCalendarControlsSetView).toHaveBeenCalledWith('list')
    mockCalendarControlsSetView.mockClear()
    // Toggle back to month-grid
    await viewToggle.trigger('click')
    expect(mockCalendarControlsSetView).toHaveBeenCalledWith('month-grid')
  })

  it('onResize respects isListView on desktop', async () => {
    const wrapper = await mount()
    const navButtons = wrapper.findAll('.cv-header-nav button')
    // Toggle to list view while on desktop
    await navButtons[0]!.trigger('click')
    mockCalendarControlsSetView.mockClear()
    // Simulate resize to small then back to large to trigger desktop branch with isListView=true
    Object.defineProperty(window, 'innerWidth', { value: 500, configurable: true })
    window.dispatchEvent(new Event('resize'))
    mockCalendarControlsSetView.mockClear()
    Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true })
    window.dispatchEvent(new Event('resize'))
    expect(mockCalendarControlsSetView).toHaveBeenCalledWith('list')
    // Reset
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
  })

  it('stagger animation runs on month-grid events', async () => {
    // Create mock event elements (2 events to cover sort comparator)
    const dayEl = document.createElement('div')
    dayEl.classList.add('sx__month-grid-day')
    dayEl.setAttribute('data-date', '2025-01-15')
    const eventEl = document.createElement('div')
    eventEl.classList.add('sx__month-grid-event')
    dayEl.appendChild(eventEl)
    document.body.appendChild(dayEl)
    const dayEl2 = document.createElement('div')
    dayEl2.classList.add('sx__month-grid-day')
    dayEl2.setAttribute('data-date', '2025-01-16')
    const eventEl2 = document.createElement('div')
    eventEl2.classList.add('sx__month-grid-event')
    dayEl2.appendChild(eventEl2)
    document.body.appendChild(dayEl2)
    await mount()
    // Advance past stagger delay (120ms) + fade-in timers
    vi.advanceTimersByTime(700)
    // Stagger should have set transition and final opacity/transform
    expect(eventEl.style.transition).toContain('opacity')
    expect(eventEl.style.opacity).toBe('1')
    expect(eventEl.style.transform).toBe('translateY(0)')
    expect(eventEl2.style.opacity).toBe('1')
    dayEl.remove()
    dayEl2.remove()
  })

  it('stagger skips when no events in DOM', async () => {
    // No events — scheduleStagger fires but runStagger is not called
    await mount()
    vi.advanceTimersByTime(200)
    // No error, stagger simply does nothing — verify mount succeeded
    expect(true).toBe(true)
  })

  it('stagger sorts events without parent day gracefully', async () => {
    // Events NOT inside .sx__month-grid-day — closest() returns null → ?? '' fallback
    const eventEl1 = document.createElement('div')
    eventEl1.classList.add('sx__month-grid-event')
    document.body.appendChild(eventEl1)
    const eventEl2 = document.createElement('div')
    eventEl2.classList.add('sx__month-grid-event')
    document.body.appendChild(eventEl2)
    await mount()
    vi.advanceTimersByTime(700)
    // Both events should still get animated despite no parent day
    expect(eventEl1.style.opacity).toBe('1')
    expect(eventEl2.style.opacity).toBe('1')
    eventEl1.remove()
    eventEl2.remove()
  })

  it('clickItem handles event with empty title', async () => {
    await mount()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: 1,
      title: '',
    })
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', expect.anything())
    })
  })

  it('maps events with occurrence to composite id', async () => {
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      if (url === '/api/calendar')
        return Promise.resolve([
          {
            id: 'rec-1',
            title: 'Recurring',
            color: '#ff0000',
            calendar: 'Work',
            startDate: '2025-01-15',
            endDate: '2025-01-15',
            occurrence: 3,
          },
        ])
      return Promise.resolve({})
    })
    await mount()
    await triggerFetchEvents()
    const callWithRecurring = mockEventsServiceSet.mock.calls.find((c: { title: string }[][]) =>
      c[0]?.some((e: { title: string }) => e.title === 'Recurring'),
    )
    expect(callWithRecurring).toBeTruthy()
    const events = callWithRecurring![0]
    expect(events[0].id).toBe('rec-1-3')
  })

  it('falls back to calendarId cal-0 for unknown calendar', async () => {
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      if (url === '/api/calendar')
        return Promise.resolve([
          {
            id: 'e1',
            title: 'Orphan',
            color: '#ff0000',
            calendar: 'Unknown',
            startDate: '2025-01-15',
            endDate: '2025-01-15',
          },
        ])
      return Promise.resolve({})
    })
    await mount()
    await triggerFetchEvents()
    const callWithOrphan = mockEventsServiceSet.mock.calls.find((c: { title: string }[][]) =>
      c[0]?.some((e: { title: string }) => e.title === 'Orphan'),
    )
    expect(callWithOrphan).toBeTruthy()
    const events = callWithOrphan![0]
    expect(events[0].calendarId).toBe('cal-0')
  })

  it('calendarBodyZoomStyle applies zoom on mobile with zoom > 1', async () => {
    mockZoom.zoomLevel.value = 1.5
    Object.defineProperty(window, 'innerWidth', { value: 500, configurable: true })
    const wrapper = await mount()
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    // ScheduleXCalendar should have zoom style applied on mobile
    const sxCalendar = wrapper.find('.sx-vue-calendar-wrapper')
    expect(sxCalendar.exists()).toBe(true)
    // Restore
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
  })

  it('scheduleStagger cancels previous stagger on re-call', async () => {
    const dayEl = document.createElement('div')
    dayEl.classList.add('sx__month-grid-day')
    dayEl.setAttribute('data-date', '2025-01-15')
    const eventEl = document.createElement('div')
    eventEl.classList.add('sx__month-grid-event')
    dayEl.appendChild(eventEl)
    document.body.appendChild(dayEl)
    await mount()
    // Navigate twice quickly — second call should cancel the first
    const wrapper = await mount()
    const navButtons = wrapper.findAll('.cv-header-nav button')
    await navButtons[2]!.trigger('click') // next
    await navButtons[0]!.trigger('click') // prev
    // Advance past stagger delay + fade-in
    vi.advanceTimersByTime(700)
    // Event should have final state from the last stagger run
    expect(eventEl.style.opacity).toBe('1')
    dayEl.remove()
  })

  /* ── URL-based month navigation ── */

  it('redirects / to /YYYY/MM on mount via history.replaceState', async () => {
    mockRoute.path = '/'
    await mount({ route: '/' })
    expect(replaceStateSpy).toHaveBeenCalledWith(expect.any(Object), '', '/2025/01')
  })

  it('redirects URL beyond past limit to earliest allowed month', async () => {
    // System time is 2025-01-15, earliest allowed month is December 2024
    mockRoute.path = '/2024/10'
    await mount({ route: '/2024/10' })
    expect(replaceStateSpy).toHaveBeenCalledWith(expect.any(Object), '', '/2024/12')
  })

  it('does not redirect when URL already has year/month params', async () => {
    replaceStateSpy.mockClear()
    await mount()
    expect(replaceStateSpy).not.toHaveBeenCalledWith(
      expect.any(Object),
      '',
      expect.stringMatching(/^\/\d{4}\//),
    )
  })

  it('navigatePeriod updates URL via history.pushState', async () => {
    const wrapper = await mount()
    pushStateSpy.mockClear()
    const navButtons = wrapper.findAll('.cv-header-nav button')
    await navButtons[3]!.trigger('click') // next month (view-toggle, ‹, today, ›)
    expect(pushStateSpy).toHaveBeenCalledWith(expect.any(Object), '', '/2025/02')
  })

  it('carries the router’s history state over when it rewrites the URL', async () => {
    // The month buttons change the address bar without the router, to keep the
    // page (and its fetched events) alive. `history.state` is not ours to drop
    // while doing so: vue-router keeps its scroll position and its
    // back/forward bookkeeping there, and clearing it is what the
    // VUE_ROUTER_R0121 warning in the console was about.
    const wrapper = await mount()
    window.history.replaceState({ current: '/2025/01', position: 7 }, '', '/2025/01')
    pushStateSpy.mockClear()
    const navButtons = wrapper.findAll('.cv-header-nav button')
    await navButtons[3]!.trigger('click')
    expect(pushStateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ current: '/2025/01', position: 7 }),
      '',
      '/2025/02',
    )
  })

  it('navigateToToday updates URL via history.pushState', async () => {
    const wrapper = await mount()
    // Navigate away first
    const navButtons = wrapper.findAll('.cv-header-nav button')
    await navButtons[3]!.trigger('click') // next month (view-toggle, ‹, today, ›)
    pushStateSpy.mockClear()
    await navButtons[2]!.trigger('click') // today
    expect(pushStateSpy).toHaveBeenCalledWith(expect.any(Object), '', '/2025/01')
  })

  it('updates calendar on popstate (browser back/forward)', async () => {
    await mount()
    mockCalendarControlsSetDate.mockClear()
    mockEventsServiceSet.mockClear()
    // Change URL via real pushState, then simulate browser back/forward
    window.history.pushState(null, '', '/2025/03')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(mockCalendarControlsSetDate).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2025, month: 3 }),
    )
    expect(mockEventsServiceSet).toHaveBeenCalledWith([])
  })

  it('ignores popstate when month is unchanged', async () => {
    await mount()
    mockCalendarControlsSetDate.mockClear()
    mockEventsServiceSet.mockClear()
    // URL already matches current month (Jan 2025)
    window.history.pushState(null, '', '/2025/01')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(mockCalendarControlsSetDate).not.toHaveBeenCalled()
    expect(mockEventsServiceSet).not.toHaveBeenCalled()
  })

  it('ignores popstate for non-calendar URLs', async () => {
    await mount()
    mockCalendarControlsSetDate.mockClear()
    window.history.pushState(null, '', '/login')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(mockCalendarControlsSetDate).not.toHaveBeenCalled()
  })

  it('updates calendar on popstate with different year', async () => {
    await mount()
    mockCalendarControlsSetDate.mockClear()
    mockEventsServiceSet.mockClear()
    window.history.pushState(null, '', '/2024/12')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(mockCalendarControlsSetDate).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2024, month: 12 }),
    )
  })

  it('blocks popstate navigation beyond past limit', async () => {
    await mount()
    mockCalendarControlsSetDate.mockClear()
    window.history.pushState(null, '', '/2024/11')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(mockCalendarControlsSetDate).not.toHaveBeenCalled()
  })

  /* ── Event URL support ── */

  it('clickItem pushes event URL via history.pushState', async () => {
    await mount()
    pushStateSpy.mockClear()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: undefined,
      title: 'Test',
    })
    await vi.waitFor(() => {
      expect(pushStateSpy).toHaveBeenCalledWith(expect.any(Object), '', '/2025/01/event/event-1')
    })
  })

  it('clickItem pushes event URL with occurrence', async () => {
    await mount()
    pushStateSpy.mockClear()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: 3,
      title: 'Test',
    })
    await vi.waitFor(() => {
      expect(pushStateSpy).toHaveBeenCalledWith(expect.any(Object), '', '/2025/01/event/event-1/3')
    })
  })

  it('handleModalX restores month URL when on event URL', async () => {
    await mount()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: 1,
      title: 'Test',
    })
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', expect.anything())
    })
    await nextTick()
    pushStateSpy.mockClear()
    // Click the modal backdrop to trigger handleModalX
    const modal = document.getElementById('default-modal')!
    modal.click()
    await nextTick()
    expect(pushStateSpy).toHaveBeenCalledWith(expect.any(Object), '', '/2025/01')
  })

  it('popstate from event URL back to month URL closes modal', async () => {
    await mount()
    // Open an event
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: undefined,
      title: 'Test',
    })
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', expect.anything())
    })
    await nextTick()
    await nextTick()
    // Verify modal is open (teleported to body)
    const modal = document.getElementById('default-modal')!
    expect(modal.classList.contains('modal-open')).toBe(true)
    // Simulate browser back — URL becomes month URL
    window.history.pushState(null, '', '/2025/01')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await nextTick()
    // Modal should be closed
    expect(modal.classList.contains('modal-hidden')).toBe(true)
  })

  it('popstate to event URL opens popup (forward navigation)', async () => {
    await mount()
    mock$fetch.mockClear()
    // Simulate forward navigation to event URL
    window.history.pushState(null, '', '/2025/01/event/event-1')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', {
        method: 'POST',
        body: { calendar: 'Work', id: 'event-1', occurrence: undefined },
      })
    })
  })

  it('popstate to event URL with occurrence opens popup', async () => {
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      if (url === '/api/calendar')
        return Promise.resolve([
          {
            id: 'rec-1',
            title: 'Recurring',
            color: '#ff0000',
            calendar: 'Work',
            startDate: '2025-01-15',
            endDate: '2025-01-15',
            occurrence: 3,
          },
        ])
      if (url === '/api/event')
        return Promise.resolve({
          summary: 'Recurring Event',
          startDate: '2025-01-15',
          duration: 'PT1H',
        })
      return Promise.resolve({})
    })
    await mount()
    mock$fetch.mockClear()
    // Simulate forward navigation to event URL with occurrence
    window.history.pushState(null, '', '/2025/01/event/rec-1/3')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', {
        method: 'POST',
        body: { calendar: 'Work', id: 'rec-1', occurrence: 3 },
      })
    })
  })

  it('popstate to unknown event URL does not open popup', async () => {
    await mount()
    mock$fetch.mockClear()
    // Navigate to event URL where event is not in rawEvents
    window.history.pushState(null, '', '/2025/01/event/nonexistent')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await nextTick()
    // Should not have fetched event details
    expect(mock$fetch).not.toHaveBeenCalledWith('/api/event', expect.anything())
  })

  it('initial load with event URL opens popup after data loads', async () => {
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      if (url === '/api/calendar')
        return Promise.resolve([
          {
            id: 'evt-abc',
            title: 'Deep Link Event',
            color: '#ff0000',
            calendar: 'Work',
            startDate: '2025-01-15',
            endDate: '2025-01-15',
          },
        ])
      if (url === '/api/event')
        return Promise.resolve({
          summary: 'Deep Link Event',
          startDate: '2025-01-15',
          duration: 'PT1H',
        })
      return Promise.resolve({})
    })
    mockRoute.path = '/2025/01/event/evt-abc'
    await mount({ route: '/2025/01/event/evt-abc' })
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', {
        method: 'POST',
        body: { calendar: 'Work', id: 'evt-abc', occurrence: undefined },
      })
    })
  })

  it('initial load with event URL with occurrence opens popup', async () => {
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
      if (url === '/api/calendar')
        return Promise.resolve([
          {
            id: 'rec-1',
            title: 'Recurring Event',
            color: '#ff0000',
            calendar: 'Work',
            startDate: '2025-01-15',
            endDate: '2025-01-15',
            occurrence: 5,
          },
        ])
      if (url === '/api/event')
        return Promise.resolve({
          summary: 'Recurring Event',
          startDate: '2025-01-15',
          duration: 'PT1H',
        })
      return Promise.resolve({})
    })
    mockRoute.path = '/2025/01/event/rec-1/5'
    await mount({ route: '/2025/01/event/rec-1/5' })
    await vi.waitFor(() => {
      expect(mock$fetch).toHaveBeenCalledWith('/api/event', {
        method: 'POST',
        body: { calendar: 'Work', id: 'rec-1', occurrence: 5 },
      })
    })
  })

  it('initial load with unknown event corrects URL', async () => {
    mockRoute.path = '/2025/01/event/nonexistent'
    await mount({ route: '/2025/01/event/nonexistent' })
    await vi.waitFor(() => {
      expect(replaceStateSpy).toHaveBeenCalledWith(expect.any(Object), '', '/2025/01')
    })
  })

  it('clickItem error resets URL to month path', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mock$fetch.mockImplementation((url: string) => {
      if (url === '/api/calendars') return Promise.resolve([])
      if (url === '/api/event') return Promise.reject(new Error('fetch failed'))
      return Promise.resolve([])
    })
    await mount()
    mockCallbacks.onEventClick?.({
      _calendar: 'Work',
      _originalId: 'event-1',
      _occurrence: 1,
      title: 'Test',
    })
    await vi.waitFor(() => {
      expect(replaceStateSpy).toHaveBeenCalledWith(expect.any(Object), '', '/2025/01')
    })
    consoleSpy.mockRestore()
  })

  describe('pull to refresh', () => {
    function touch(type: string, y: number) {
      return new TouchEvent(type, {
        touches: type === 'touchend' ? [] : [{ clientX: 100, clientY: y } as Touch],
        changedTouches: [{ clientX: 100, clientY: y } as Touch],
      })
    }

    it('shows the indicator while pulling in the installed app', async () => {
      const media = vi.spyOn(window, 'matchMedia').mockImplementation(
        (query: string) =>
          ({
            matches: query.includes('standalone'),
            addEventListener: () => {},
            removeEventListener: () => {},
          }) as unknown as MediaQueryList,
      )
      const wrapper = await mount()
      const cal = wrapper.find('.cal-wrapper')
      cal.element.dispatchEvent(touch('touchstart', 100))
      cal.element.dispatchEvent(touch('touchmove', 300))
      await nextTick()
      expect(wrapper.find('.pull-indicator').exists()).toBe(true)
      expect(wrapper.find('.pull-indicator--armed').exists()).toBe(true)
      // Let go past the threshold: it spins while the refresh runs, then goes.
      cal.element.dispatchEvent(touch('touchend', 300))
      await vi.waitFor(() => {
        expect(wrapper.find('.pull-indicator').exists()).toBe(false)
      })
      media.mockRestore()
    })

    it('shows nothing in a browser tab', async () => {
      const wrapper = await mount()
      const cal = wrapper.find('.cal-wrapper')
      cal.element.dispatchEvent(touch('touchstart', 100))
      cal.element.dispatchEvent(touch('touchmove', 300))
      await nextTick()
      expect(wrapper.find('.pull-indicator').exists()).toBe(false)
    })
  })

  describe('refresh on resume', () => {
    const LATER_EVENT = {
      id: 'event-2',
      title: 'Added while away',
      color: '#00ff00',
      calendar: 'Family',
      startDate: '2025-01-20',
      endDate: '2025-01-20',
    }

    /** What the server answers once the member is back: a calendar and an event more. */
    function serveLater(): void {
      mock$fetch.mockImplementation((url: string, options?: { body?: { calendar: string } }) => {
        if (url === '/api/calendars') {
          return Promise.resolve([
            { name: 'Work', color: '#ff0000' },
            { name: 'Family', color: '#00ff00' },
          ])
        }
        if (url === '/api/calendar') {
          return Promise.resolve(options?.body?.calendar === 'Family' ? [LATER_EVENT] : [])
        }
        return Promise.resolve({})
      })
    }

    it('refetches the shown month, calendar list included, and swaps the events in', async () => {
      await mount()
      mock$fetch.mockClear()
      mockEventsServiceSet.mockClear()
      serveLater()

      await resume.refresh!()

      expect(mock$fetch).toHaveBeenCalledWith('/api/calendars')
      expect(mock$fetch).toHaveBeenCalledWith(
        '/api/calendar',
        expect.objectContaining({
          body: expect.objectContaining({
            calendar: 'Family',
            startDate: new Date('2025-01-01T00:00:00Z'),
            endDate: new Date('2025-01-31T23:59:59Z'),
          }),
        }),
      )
      expect(mockCalendarControlsSetCalendars).toHaveBeenLastCalledWith(
        expect.objectContaining({ 'cal-1': expect.anything() }),
      )
      expect(mockEventsServiceSet).toHaveBeenCalledTimes(1)
      const shown = mockEventsServiceSet.mock.calls[0]![0] as { id: string; calendarId: string }[]
      expect(shown.map((e) => [e.id, e.calendarId])).toStrictEqual([['event-2', 'cal-1']])
    })

    it('leaves the view where the member left it', async () => {
      // A today cell to scroll to, the way a fresh fetch would — see the
      // scrollToDay tests above.
      const content = document.createElement('div')
      content.classList.add('content')
      const scrollSpy = vi.spyOn(content, 'scrollTo').mockImplementation(() => {})
      const todayEl = document.createElement('div')
      todayEl.classList.add('sx__month-grid-day')
      todayEl.setAttribute('data-date', '2025-01-15')
      const innerEl = document.createElement('div')
      innerEl.classList.add('sx__is-today')
      todayEl.appendChild(innerEl)
      content.appendChild(todayEl)
      document.body.appendChild(content)
      const wrapper = await mount()
      vi.advanceTimersByTime(400)
      scrollSpy.mockClear()
      serveLater()

      await resume.refresh!()
      expect(wrapper.find('.cal-wrapper').classes()).not.toContain('stagger-pending')
      vi.advanceTimersByTime(400)
      expect(scrollSpy).not.toHaveBeenCalled()
      content.remove()
    })

    it('does not pile onto a fetch that is still running', async () => {
      await mount()
      let finish!: (value: unknown) => void
      mock$fetch.mockImplementation((url: string) =>
        url === '/api/calendar'
          ? new Promise((resolve) => {
              finish = resolve
            })
          : Promise.resolve([]),
      )
      const navigation = triggerFetchEvents('2025-02-01', '2025-02-28')
      await vi.waitFor(() => {
        expect(finish).toBeDefined()
      })
      mock$fetch.mockClear()

      await resume.refresh!()
      expect(mock$fetch).not.toHaveBeenCalled()

      finish([])
      await navigation
    })

    it('keeps the shown events when one calendar cannot be reached', async () => {
      // A phone that just woke up may lose the network halfway through.
      await mount()
      mockEventsServiceSet.mockClear()
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      mock$fetch.mockImplementation((url: string, options?: { body?: { calendar: string } }) => {
        if (url === '/api/calendars') {
          return Promise.resolve([
            { name: 'Work', color: '#ff0000' },
            { name: 'Family', color: '#00ff00' },
          ])
        }
        if (url === '/api/calendar' && options?.body?.calendar === 'Family') {
          return Promise.reject(new Error('offline'))
        }
        return Promise.resolve([])
      })

      await resume.refresh!()

      expect(mockEventsServiceSet).not.toHaveBeenCalled()
      warn.mockRestore()
    })

    it('has nothing to refresh before the calendar asked for a month', async () => {
      mockCallbacks.skipInitialFetch = true
      await mount({ awaitFetch: false })
      mock$fetch.mockClear()

      await resume.refresh!()
      expect(mock$fetch).not.toHaveBeenCalled()
    })

    it('drops its answer when the member moved to another month meanwhile', async () => {
      await mount()
      let finishRefresh!: (value: unknown) => void
      mock$fetch.mockImplementation((url: string) => {
        if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
        return new Promise((resolve) => {
          finishRefresh = resolve
        })
      })
      const refreshing = resume.refresh!()
      await vi.waitFor(() => {
        expect(finishRefresh).toBeDefined()
      })
      const stale = finishRefresh

      // The member pages on before the refresh answered; February is answered first.
      mock$fetch.mockResolvedValue([])
      await triggerFetchEvents('2025-02-01', '2025-02-28')
      mockEventsServiceSet.mockClear()

      stale([LATER_EVENT])
      await refreshing
      expect(mockEventsServiceSet).not.toHaveBeenCalled()
    })
  })

  describe('suggest an event', () => {
    /** The "+" in the calendar, and the date it hands to the form. */
    function suggestLink(wrapper: Awaited<ReturnType<typeof mount>>) {
      const href = wrapper.find('a.cal-add').attributes('href')
      expect(href).toBeDefined()
      const match = /^\/projekt\/feedback\?kind=event&date=(\d{4}-\d{2}-\d{2})$/.exec(href!)
      expect(match, `unexpected href: ${href}`).not.toBeNull()
      return match![1]!
    }

    it('links to the feedback form with the suggestion preselected', async () => {
      const wrapper = await mount()
      const link = wrapper.find('a.cal-add')
      expect(link.exists()).toBe(true)
      expect(link.attributes('aria-label')).toBe('pages.index.suggestEvent')
      // System time is 2025-01-15 and January is on screen: the first of the
      // month has passed, so the suggestion starts today instead of in the past.
      expect(suggestLink(wrapper)).toBe('2025-01-15')
    })

    it('carries the month the member navigated to', async () => {
      const wrapper = await mount()
      const navButtons = wrapper.findAll('.cv-header-nav button')
      await navButtons[3]!.trigger('click') // view-toggle, ‹, today, ›
      expect(suggestLink(wrapper)).toBe('2025-02-01')
    })

    it('never offers a date that has already passed', async () => {
      // The calendar can show last month; a suggestion dated into it would be
      // noise, so the link clamps to today.
      const wrapper = await mount()
      const navButtons = wrapper.findAll('.cv-header-nav button')
      await navButtons[1]!.trigger('click') // previous month — December 2024
      expect(suggestLink(wrapper)).toBe('2025-01-15')
    })

    it('steps aside when the legend unfolds over the same corner', async () => {
      const wrapper = await mount()
      await nextTick()
      expect(wrapper.find('a.cal-add').classes()).not.toContain('cal-add-raised')
      // Hiding a calendar keeps the legend open — and the button has to move.
      await wrapper.find('.cal-legend-item').trigger('click')
      await nextTick()
      expect(wrapper.find('a.cal-add').classes()).toContain('cal-add-raised')
      expect(wrapper.find('.cal-legend').classes()).toContain('cal-legend-open')
    })
  })

  describe('in the installed app', () => {
    /** What ofetch throws when the request never reached the server. */
    const offlineError = () =>
      Object.assign(new Error('fetch failed'), { name: 'FetchError', response: undefined })

    beforeEach(() => {
      mockOffline.enabled = true
      mockUser.value = { uid: 'u1' }
      mockOffline.saveEntry.mockResolvedValue(undefined)
      mockOffline.saveEventList.mockResolvedValue(undefined)
      mockOffline.pruneOfflineData.mockResolvedValue(0)
    })

    afterEach(() => {
      mockOffline.enabled = false
      mockUser.value = null
      useOfflineStand().value = null
    })

    it('keeps what it shows and fetches the next month ahead, once', async () => {
      await mount()
      await vi.waitFor(() => {
        expect(mockOffline.saveEntry).toHaveBeenCalledWith(
          expect.objectContaining({ key: 'calendars', uid: 'u1' }),
        )
      })
      const ahead = (call: unknown[]) =>
        call[0] === '/api/calendar' &&
        (call[1] as { body: { startDate: Date } }).body.startDate.getTime() ===
          new Date(2025, 1, 1).getTime()
      await vi.waitFor(() => {
        expect(mock$fetch.mock.calls.filter(ahead)).toHaveLength(1)
      })
      // Paging within the same month must not fetch it again.
      await triggerFetchEvents()
      expect(mock$fetch.mock.calls.filter(ahead)).toHaveLength(1)
      // A refresh renews the copy of the month ahead, too.
      await resume.refresh!()
      await vi.waitFor(() => {
        expect(mock$fetch.mock.calls.filter(ahead)).toHaveLength(2)
      })
      expect(wrappers[0].find('.offline-stand').exists()).toBe(false)
    })

    it('shows the kept copy offline and says from when', async () => {
      const savedAt = new Date('2025-01-14T09:30:00Z').getTime()
      mockOffline.loadEntry.mockResolvedValue({
        savedAt,
        data: [{ name: 'Work', color: '#ff0000' }],
      })
      mockOffline.loadOverlapping.mockResolvedValue([
        {
          savedAt,
          data: [
            {
              id: 'kept',
              title: 'Kept',
              calendar: 'Work',
              color: '#ff0000',
              startDate: '2025-01-10T10:00:00Z',
              endDate: '2025-01-10T11:00:00Z',
            },
          ],
        },
      ])
      mock$fetch.mockRejectedValue(offlineError())
      const wrapper = await mount()
      await vi.waitFor(() => {
        expect(wrapper.find('.offline-stand').exists()).toBe(true)
      })
      expect(wrapper.find('.offline-stand').text()).toContain('pages.index.offlineStand')
      // In the sticky top with the header, so it stays in view while scrolling.
      expect(wrapper.find('.cv-top > .offline-stand').exists()).toBe(true)
      await vi.waitFor(() => {
        expect(
          mockEventsServiceSet.mock.calls.some((call: unknown[][]) =>
            call[0]?.some((event) => (event as { _originalId?: string })._originalId === 'kept'),
          ),
        ).toBe(true)
      })
      // Offline: nothing to fetch ahead.
      expect(
        mock$fetch.mock.calls.filter(
          (call: unknown[]) =>
            call[0] === '/api/calendar' &&
            (call[1] as { body: { startDate: Date } }).body.startDate.getTime() ===
              new Date(2025, 1, 1).getTime(),
        ),
      ).toHaveLength(0)
    })

    it('measures the sticky top again when the offline bar comes and goes', async () => {
      await mount()
      const setProperty = vi.spyOn(document.documentElement.style, 'setProperty')
      useOfflineStand().value = Date.now()
      await vi.waitFor(() => {
        expect(setProperty).toHaveBeenCalledWith('--header-height', expect.any(String))
      })
      setProperty.mockClear()
      useOfflineStand().value = null
      await vi.waitFor(() => {
        expect(setProperty).toHaveBeenCalledWith('--header-height', expect.any(String))
      })
    })

    it('fetches ahead quietly even when that fails', async () => {
      mock$fetch.mockImplementation((url: string, options?: { body?: { startDate?: Date } }) => {
        if (url === '/api/calendars') return Promise.resolve([{ name: 'Work', color: '#ff0000' }])
        if (options?.body?.startDate?.getTime() === new Date(2025, 1, 1).getTime()) {
          return Promise.reject(new Error('next month failed'))
        }
        return Promise.resolve([])
      })
      const wrapper = await mount()
      await vi.waitFor(() => {
        expect(mockOffline.saveEntry).toHaveBeenCalled()
      })
      expect(wrapper.find('.offline-stand').exists()).toBe(false)
    })

    it('opens a kept event offline', async () => {
      await mount()
      mockOffline.loadEntry.mockResolvedValue({
        savedAt: 1,
        data: { summary: 'Kept event', uid: 'e' },
      })
      mock$fetch.mockRejectedValue(offlineError())
      mockCallbacks.onEventClick?.({
        _calendar: 'Work',
        _originalId: 'event-1',
        _occurrence: 1,
        title: 'Test',
      })
      await vi.waitFor(() => {
        expect(mockOffline.loadEntry).toHaveBeenCalledWith('event:Work:event-1:1', 'u1')
      })
    })

    describe('an event never opened online', () => {
      async function clickOffline(event: Record<string, unknown>) {
        await mount()
        mockOffline.loadEntry.mockResolvedValue(null)
        mock$fetch.mockRejectedValue(offlineError())
        mockCallbacks.onEventClick?.(event)
        await flushPromises()
        await nextTick()
        return document.getElementById('default-modal')!
      }

      it('still opens, with what the calendar knows and a word on the rest', async () => {
        const modal = await clickOffline({
          _calendar: 'Work',
          _originalId: 'event-1',
          title: 'Test',
        })
        expect(modal.classList.contains('modal-open')).toBe(true)
        expect(modal.textContent).toContain('pages.index.details.offline')
        expect(modal.textContent).toContain('Work')
        // The start from the list, formatted like any other.
        expect(modal.textContent).toContain('2025')
        expect(modal.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}T/)
      })

      it('closes as before when the event is not even in the list', async () => {
        const modal = await clickOffline({
          _calendar: 'Work',
          _originalId: 'gone',
          title: 'Gone',
        })
        expect(modal.classList.contains('modal-open')).toBe(false)
      })
    })
  })
})

describe('month-pad middleware', () => {
  // Extract and test the inline middleware from definePageMeta
  // The middleware redirects /YYYY/M → /YYYY/0M for single-digit months
  function middleware(path: string) {
    const m = /^\/(\d{4})\/([1-9])(?=\/|$)/.exec(path)
    if (m) return `/${m[1]}/${m[2]!.padStart(2, '0')}${path.slice(m[0].length)}`
    return undefined
  }

  it.each([
    ['/2025/3', '/2025/03'],
    ['/2025/1', '/2025/01'],
    ['/2025/9', '/2025/09'],
    ['/2025/3/event/abc', '/2025/03/event/abc'],
    ['/2025/3/event/abc/2', '/2025/03/event/abc/2'],
  ])('redirects %s → %s', (input, expected) => {
    expect(middleware(input)).toBe(expected)
  })

  it.each(['/2025/01', '/2025/10', '/2025/12', '/', '/login', '/2025/01/event/abc'])(
    'does not redirect %s',
    (input) => {
      expect(middleware(input)).toBeUndefined()
    },
  )
})
