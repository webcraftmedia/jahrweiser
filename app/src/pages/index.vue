<template>
  <div class="box" :style="boxZoomStyle">
    <div class="calendar row">
      <client-only>
        <div
          ref="calWrapper"
          class="cal-wrapper"
          @touchstart.passive="onTouchStart"
          @touchmove.passive="pullToRefresh.onTouchMove"
          @touchend.passive="onTouchEnd"
        >
          <!-- Pull-to-refresh, installed app only (usePullToRefresh). Follows
               the finger, then spins while the refresh runs. -->
          <div
            v-if="pullToRefresh.pull.value > 0 || (standalone && refreshing)"
            class="pull-indicator"
            :class="{ 'pull-indicator--armed': pullToRefresh.armed.value }"
            :style="{ height: `${refreshing ? PULL_BUSY_HEIGHT_PX : pullToRefresh.pull.value}px` }"
            aria-hidden="true"
          >
            <svg
              class="w-5 h-5"
              :class="{ 'animate-spin': refreshing }"
              :style="
                refreshing ? undefined : { transform: `rotate(${pullToRefresh.pull.value * 4}deg)` }
              "
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </div>
          <!-- Header and offline bar stick together at the top of the scroll
               area: the bar says where what is shown comes from, so it has to
               stay in view while scrolling through the month. -->
          <div class="cv-top">
            <div class="cv-header" :style="headerZoomStyle">
              <span class="periodLabel">{{ currentPeriodLabel }}</span>
              <div class="cv-header-nav">
                <button
                  class="view-toggle"
                  :aria-label="
                    isListView ? $t('pages.index.monthView') : $t('pages.index.listView')
                  "
                  @click="toggleView"
                >
                  <IconGrid v-if="isListView" class="view-toggle-icon" />
                  <IconList v-else class="view-toggle-icon" />
                  <span class="view-toggle-label">{{
                    isListView ? $t('pages.index.monthView') : $t('pages.index.listView')
                  }}</span>
                </button>
                <!-- eslint-disable @intlify/vue-i18n/no-raw-text -->
                <button
                  v-show="!isPastLimit"
                  :aria-label="prevMonthLabel"
                  @click="navigatePeriod(-1)"
                >
                  <span class="nav-arrow">‹</span
                  ><span class="nav-label"> {{ prevMonthLabel }}</span>
                </button>
                <!-- eslint-enable @intlify/vue-i18n/no-raw-text -->
                <button :disabled="isCurrentMonth" @click="navigateToToday()">
                  {{ $t('pages.index.today') }}
                </button>
                <!-- eslint-disable @intlify/vue-i18n/no-raw-text -->
                <button :aria-label="nextMonthLabel" @click="navigatePeriod(1)">
                  <span class="nav-label">{{ nextMonthLabel }} </span><span class="nav-arrow"
                    >›</span
                  >
                </button>
                <!-- eslint-enable @intlify/vue-i18n/no-raw-text -->
              </div>
            </div>
            <!-- Only in the installed app, with the network gone: what is shown
               is the copy kept on the device, and this says from when. -->
            <p v-if="offlineStand !== null" role="status" class="offline-stand">
              {{ $t('pages.index.offlineStand', { stand: formatStand(offlineStand) }) }}
            </p>
          </div>
          <ScheduleXCalendar :calendar-app="calendarApp!" :style="calendarBodyZoomStyle" />
          <!-- Loading overlay -->
          <div v-show="calLoading" class="cal-loading-overlay">
            <div class="flex items-center gap-2">
              <LoadingDots />
            </div>
          </div>
          <!-- Suggest an event. Writes nothing to the calendar — it hands the
               member the feedback form with the displayed month prefilled, and
               the team enters what they decide to keep. Rises out of the way
               when the legend below unfolds.

               The dock around it is a zero-height sticky strip, so the button
               rides along the bottom edge of the *scrollport* instead of the
               bottom of the calendar: in the list view on a phone that edge is
               several screens down, and a button nobody scrolls to is a button
               nobody has. Sticky rather than fixed because it stays inside the
               zoomed content box (see useZoom) and above the footer and the
               mobile icon bar, which are chrome and must not be covered. -->
          <div class="cal-add-dock">
            <NuxtLink
              :to="suggestEventPath"
              class="cal-add"
              :class="{ 'cal-add-raised': legendOpen }"
              :aria-label="$t('pages.index.suggestEvent')"
              :title="$t('pages.index.suggestEvent')"
            >
              <IconPlus class="cal-add-icon" />
            </NuxtLink>
          </div>
          <!-- Calendar legend / filter -->
          <div class="cal-legend" :class="{ 'cal-legend-open': legendOpen }">
            <div class="cal-legend-inner">
              <button
                v-for="cal in calendarLegend"
                :key="cal.name"
                class="cal-legend-item"
                :class="{ 'cal-legend-hidden': hiddenCalendars.has(cal.name) }"
                @click="
                  toggleCalendar(cal.name)
                  if (hiddenCalendars.size === 0 && !legendHover) dismissLegend()
                  ;($event.currentTarget as HTMLElement).blur()
                "
              >
                <span class="cal-legend-dot" :style="{ backgroundColor: cal.dotColor }" />
                <span class="cal-legend-name">{{ cal.name }}</span>
              </button>
            </div>
          </div>
        </div>
      </client-only>
      <Teleport to="body">
        <Modal ref="modal" @x="handleModalX">
          <template #title>
            {{ eventTitle }}
          </template>

          <template #content>
            <!-- Loading dots -->
            <div v-if="eventLoading" class="flex justify-center items-center gap-2 py-4">
              <LoadingDots />
            </div>
            <!-- Event content — rolls down when loaded -->
            <div v-else class="modal-content-reveal">
              <div class="modal-content-inner">
                <!-- Offline, and this event was never opened online: what the
                     calendar itself knows, and a word that the rest is missing. -->
                <p v-if="eventOffline" role="status" class="offline-stand mb-3">
                  {{ $t('pages.index.details.offline') }}
                </p>
                <table class="text-left align-top text-navy dark:text-ivory font-body w-full">
                  <tbody>
                    <tr class="border-b border-navy/8 dark:border-poster-darkBorder/50">
                      <th
                        class="pr-4 py-1.5 font-semibold text-navy/60 dark:text-ivory/60 whitespace-nowrap"
                      >
                        {{ $t('pages.index.details.calendar') }}
                      </th>
                      <td class="py-1.5">{{ eventCalendarName }}</td>
                    </tr>
                    <tr class="border-b border-navy/8 dark:border-poster-darkBorder/50">
                      <th
                        class="pr-4 py-1.5 font-semibold text-navy/60 dark:text-ivory/60 whitespace-nowrap"
                      >
                        {{ $t('pages.index.details.start') }}
                      </th>
                      <td class="py-1.5">{{ eventStartDate }}</td>
                    </tr>
                    <tr
                      v-show="eventDuration"
                      class="border-b border-navy/8 dark:border-poster-darkBorder/50"
                    >
                      <th
                        class="pr-4 py-1.5 font-semibold text-navy/60 dark:text-ivory/60 whitespace-nowrap"
                      >
                        {{ $t('pages.index.details.duration') }}
                      </th>
                      <td class="py-1.5">{{ eventDuration }}</td>
                    </tr>
                    <tr v-show="eventLocation">
                      <th
                        class="pr-4 py-1.5 font-semibold text-navy/60 dark:text-ivory/60 whitespace-nowrap"
                      >
                        {{ $t('pages.index.details.location') }}
                      </th>
                      <td class="py-1.5">{{ eventLocation }}</td>
                    </tr>
                    <tr v-show="eventUrl">
                      <th
                        class="pr-4 py-1.5 font-semibold text-navy/60 dark:text-ivory/60 whitespace-nowrap"
                      >
                        {{ $t('pages.index.details.url') }}
                      </th>
                      <td class="py-1.5">
                        <a
                          :href="eventUrl"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="text-orange-700 dark:text-orange-400 underline break-all"
                          >{{ eventUrl }}</a
                        >
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div
                  v-show="eventDescription"
                  class="mt-3 pt-3 border-t border-navy/10 dark:border-poster-darkBorder"
                >
                  <pre
                    class="text-left whitespace-pre-wrap text-navy/80 dark:text-ivory/80 font-body leading-relaxed"
                    >{{ eventDescription }}</pre>
                </div>
              </div>
            </div>
          </template>
        </Modal>
      </Teleport>
    </div>
  </div>
</template>

<script setup lang="ts">
  // First, before schedule-x: it expects `Temporal` on the global object. Here
  // and not in a plugin, so the ~55 KB reach only the calendar and not every
  // page — above all not the login page, which a slow phone has to parse
  // before anyone can type. The server polyfills on its own
  // (server/plugins/temporal.ts).
  // eslint-disable-next-line import/no-unassigned-import -- side-effect: polyfills Temporal API globally
  import 'temporal-polyfill/global'
  import { createCalendar, createViewMonthGrid, createViewList } from '@schedule-x/calendar'
  import { createCalendarControlsPlugin } from '@schedule-x/calendar-controls'
  import { createEventsServicePlugin } from '@schedule-x/events-service'
  import { ScheduleXCalendar } from '@schedule-x/vue'

  import '@schedule-x/theme-default/dist/index.css'

  import Modal from '../components/Modal.vue'
  import { useCalendarFilter } from '../composables/useCalendarFilter'
  import { useColorMode } from '../composables/useColorMode'
  import { useZoom } from '../composables/useZoom'
  import {
    isNetworkError,
    nextMonthRange,
    readCalendarEvents,
    readCalendars,
    readEvent,
    useOfflineStand,
  } from '../utils/offlineCalendar'
  import { offlineSessionEnabled } from '../utils/offlineSession'

  import type { CalendarEventExternal } from '@schedule-x/calendar'

  import IconGrid from '~/assets/icon-grid.svg'
  import IconList from '~/assets/icon-list.svg'
  import IconPlus from '~/assets/icon-plus.svg'
  import { paletteEntryForIndex } from '~~/shared/calendar-palette'
  import { earliestVisibleMonth } from '~~/shared/calendarWindow'

  interface RawCalendarEvent {
    calendar: string
    color: string
    id: string
    occurrence?: number
    startDate: string
    endDate: string
    title: string
    isRecurring?: boolean
  }

  interface JahrweiserEvent extends CalendarEventExternal {
    _calendar: string
    _originalId: string
    _occurrence?: number
  }

  const { locale, localeProperties } = useI18n()
  const { user } = useUserSession()
  /** Whose copy the installed app keeps and shows offline (utils/offlineCalendar.ts). */
  const uid = computed(() => (user.value as { uid?: string } | null)?.uid)
  const offlineStand = useOfflineStand()

  function formatStand(savedAt: number) {
    return new Date(savedAt).toLocaleString(locale.value, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  }

  /* v8 ignore start -- definePageMeta is a compile-time macro extracted by Nuxt */
  definePageMeta({
    middleware: [
      function (to) {
        const m = to.path.match(/^\/(\d{4})\/([1-9])(?=\/|$)/)
        if (m) {
          return navigateTo(`/${m[1]}/${m[2]!.padStart(2, '0')}${to.path.slice(m[0].length)}`, {
            replace: true,
          })
        }
      },
      'authenticated',
    ],
    path: '/:year(\\d{4})?/:month(0[1-9]|[1-9]|1[0-2])?/:_event(event)?/:eventId?/:occurrence(\\d+)?',
  })

  // The client with the 401 handling — see useApi().
  const api = useApi()
  /* v8 ignore stop */

  const route = useRoute()

  const modal = ref<InstanceType<typeof Modal>>()

  interface EventDetail {
    description?: string
    duration?: string
    endDate?: string
    location?: string
    startDate?: string
    summary: string
    uid: string
    url?: string
  }
  const selectedEvent = ref<EventDetail | null>(null)
  const eventLoading = ref(false)
  /** Offline, without stored details: the popup shows the calendar's own data. */
  const eventOffline = ref(false)
  const eventTitle = ref('')
  const eventCalendar = ref('')
  const eventCalendarName = computed(() => eventCalendar.value)
  /**
   * The start as people read it — the details carry it as iCal hands it over
   * (`2026-10-05T18:00:00Z`, `2026-10-05T20:00:00`, or a bare date for an
   * all-day event). Anything unparseable is shown as it came.
   */
  const eventStartDate = computed(() => {
    const value = selectedEvent.value?.startDate ?? ''
    const allDay = /^\d{4}-\d{2}-\d{2}$/.test(value)
    const date = new Date(allDay ? `${value}T00:00:00` : value)
    if (!value || Number.isNaN(date.getTime())) return value
    return date.toLocaleString(locale.value, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      ...(allDay ? {} : { hour: '2-digit', minute: '2-digit' }),
    })
  })
  const eventDuration = computed(() => selectedEvent.value?.duration?.replace(/^PT?/, '') ?? '')
  const eventLocation = computed(() => selectedEvent.value?.location ?? '')
  const eventUrl = computed(() => selectedEvent.value?.url ?? '')
  const eventDescription = computed(() => {
    const desc = selectedEvent.value?.description
    if (!desc) return ''
    return desc
      .split('\n')
      .map((line: string) => line.trimStart())
      .join('\n')
  })
  const calendars = ref<{ name: string; color: string }[]>([])
  const { hiddenCalendars, setLegend, toggleCalendar } = useCalendarFilter()
  const { isDark } = useColorMode()
  const { zoomLevel } = useZoom()

  // Header zooms only 30% as much as the content (similar to chromeZoom)
  const headerZoom = computed(() => (1 / zoomLevel.value) * (1 + (zoomLevel.value - 1) * 0.3))

  // Desktop: box already counter-zoomed → only slight enlargement needed (chromeZoom)
  // Mobile: no box counter-zoom → use headerZoom (partially counters parent zoom)
  const headerZoomStyle = computed(() => {
    if (zoomLevel.value === 1) return undefined
    if (lastWasSmall.value) {
      return { zoom: headerZoom.value }
    }
    return { zoom: 1 + (zoomLevel.value - 1) * 0.3 }
  })

  // Mobile: zoom the calendar body when zoom > 1
  const calendarBodyZoomStyle = computed(() => {
    if (!lastWasSmall.value || headerZoom.value === 1) return undefined
    return { zoom: headerZoom.value }
  })

  // Desktop: counter-zoom so the calendar always fills the container exactly
  const boxZoomStyle = computed(() => {
    if (lastWasSmall.value || zoomLevel.value === 1) return undefined
    return {
      zoom: 1 / zoomLevel.value,
      width: `${zoomLevel.value * 100}%`,
    }
  })

  // The palette comes from shared/calendar-palette so the weekly newsletter
  // (server/helpers/newsletter.ts) renders the same color per calendar as the
  // calendar view here — including how it wraps around when there are more
  // calendars than colors.

  const calendarLegend = computed(() =>
    calendars.value.map((cal, i) => {
      const palette = paletteEntryForIndex(i)
      const colors = isDark.value ? palette.dark : palette.light
      return { name: cal.name, dotColor: colors.bg }
    }),
  )

  watch(
    calendarLegend,
    (v) => {
      setLegend(v)
    },
    { immediate: true },
  )

  function capitalize(s: string) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
  }

  /** Local-timezone date string YYYY-MM-DD (avoids UTC shift from toISOString) */
  function localDateStr(d: Date = new Date()): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  /* ── Schedule-X setup (client-only — createCalendar accesses document) ── */

  let eventsService: ReturnType<typeof createEventsServicePlugin>
  let calendarControls: ReturnType<typeof createCalendarControlsPlugin>

  // shallowRef — Schedule-X uses Preact Signals internally, no deep reactivity needed
  const calendarApp =
    shallowRef<
      ReturnType<typeof createCalendar<(typeof eventsService | typeof calendarControls)[]>>
    >()

  const today = Temporal.PlainDate.from(localDateStr())

  function monthPath(year: number, month: number) {
    return `/${year}/${String(month).padStart(2, '0')}`
  }

  function parseDateFromPath(path: string): Temporal.PlainDate | null {
    const m = path.match(/^\/(\d{4})\/(0[1-9]|[1-9]|1[0-2])(?:\/|$)/)
    if (!m) return null
    return Temporal.PlainDate.from({ year: Number(m[1]), month: Number(m[2]), day: 1 })
  }

  /**
   * Rewrite the address bar without going through the router.
   *
   * Month navigation and the event modal change the URL for what is still the
   * same view — a `router.push` would tear the page down and rebuild it, and
   * the calendar would lose the events it just fetched. So the History API it
   * is, with one condition: `history.state` is where vue-router keeps its own
   * bookkeeping (`back`, `forward`, `current`, `position`, scroll), and
   * passing `null` there wipes it. That is what the VUE_ROUTER_R0121 warning
   * in the console was about, and with it goes the router's scroll
   * restoration and its idea of which way a back/forward step went. Carrying
   * the existing state over costs nothing and keeps both intact.
   */
  function rewriteUrl(url: string, mode: 'push' | 'replace' = 'push'): void {
    const state = { ...window.history.state }
    if (mode === 'replace') {
      window.history.replaceState(state, '', url)
      return
    }
    window.history.pushState(state, '', url)
  }

  function eventPath(year: number, month: number, eventId: string, occurrence?: number) {
    const base = `${monthPath(year, month)}/event/${eventId}`
    return occurrence != null ? `${base}/${occurrence}` : base
  }

  function parseEventFromPath(path: string): { eventId: string; occurrence?: number } | null {
    const m =
      path.match(/^\/\d{4}\/\d{1,2}\/event\/([^/]+)$/) ??
      path.match(/^\/\d{4}\/\d{1,2}\/event\/([^/]+)\/(\d+)$/)
    if (!m) return null
    return { eventId: m[1]!, occurrence: m[2] != null ? Number(m[2]) : undefined }
  }

  function findRawEvent(eventId: string, occurrence?: number): RawCalendarEvent | undefined {
    return rawEvents.value.find(
      (e) => e.id === eventId && (occurrence == null || e.occurrence === occurrence),
    )
  }

  const parsedDate = parseDateFromPath(route.path)
  const earliestMonth = Temporal.PlainDate.from(localDateStr()).subtract({ months: 1 })
  const initialDate =
    parsedDate && isBeforePastLimit(parsedDate) ? earliestMonth : (parsedDate ?? today)

  /* v8 ignore start -- always true in client-side tests */
  if (import.meta.client) {
    eventsService = createEventsServicePlugin()
    calendarControls = createCalendarControlsPlugin()

    calendarApp.value = createCalendar(
      {
        locale: localeProperties.value.language ?? 'de-DE',
        selectedDate: initialDate,
        views: [createViewMonthGrid(), createViewList()],
        defaultView: 'month-grid',
        isDark: isDark.value,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-assignment -- schedule-x does not export its WeekDay enum; 1 = MONDAY
        firstDayOfWeek: 1,
        isResponsive: true,
        timezone: Temporal.Now.timeZoneId(),
        calendars: {},
        callbacks: {
          onEventClick(calendarEvent) {
            void clickItem(calendarEvent as JahrweiserEvent)
          },
          onClickPlusEvents(date) {
            isListView.value = true
            calendarControls.setView('list')
            applyFutureClassRepeatedly()
            setTimeout(() => {
              const el = document.querySelector(`.sx__list-day[data-date="${date.toString()}"]`)
              if (el) {
                scrollToEl(el)
                el.classList.add('highlight-day')
                setTimeout(() => {
                  el.classList.remove('highlight-day')
                }, 2000)
              }
            }, 350)
          },
          async fetchEvents(range) {
            await fetchDataForRange(range.start, range.end)
            return mapToScheduleXEvents()
          },
        },
      },
      [eventsService, calendarControls],
    )
  }
  /* v8 ignore stop */

  /* ── Navigation state ── */

  const currentDate = ref(initialDate)

  const currentPeriodLabel = computed(() => {
    const d = currentDate.value
    const jsDate = new Date(d.year, d.month - 1, d.day)
    return jsDate.toLocaleDateString(locale.value, { year: 'numeric', month: 'long' })
  })

  const prevMonthLabel = computed(() => {
    const d = currentDate.value.subtract({ months: 1 })
    const jsDate = new Date(d.year, d.month - 1, d.day)
    return jsDate.toLocaleDateString(locale.value, { month: 'long' })
  })

  const nextMonthLabel = computed(() => {
    const d = currentDate.value.add({ months: 1 })
    const jsDate = new Date(d.year, d.month - 1, d.day)
    return jsDate.toLocaleDateString(locale.value, { month: 'long' })
  })

  const isCurrentMonth = computed(() => {
    const now = Temporal.PlainDate.from(localDateStr())
    return currentDate.value.year === now.year && currentDate.value.month === now.month
  })

  /** Check if a given month is before the earliest allowed month (previous month from today) */
  function isBeforePastLimit(date: Temporal.PlainDate) {
    const earliest = earliestVisibleMonth(new Date())
    return date.year < earliest.year || (date.year === earliest.year && date.month < earliest.month)
  }

  const isPastLimit = computed(() => isBeforePastLimit(currentDate.value.subtract({ months: 1 })))

  /**
   * Where the "+" leads: the feedback form, set to a suggestion and carrying the
   * month on screen. Somebody browsing November and pressing it means November,
   * not today — but the calendar also shows last month, and a suggestion dated
   * into the past is noise, so the date never falls before today.
   */
  const suggestEventPath = computed(() => {
    const now = Temporal.PlainDate.from(localDateStr())
    const firstOfShownMonth = currentDate.value.toPlainYearMonth().toPlainDate({ day: 1 })
    const date = Temporal.PlainDate.compare(firstOfShownMonth, now) < 0 ? now : firstOfShownMonth
    return `/projekt/feedback?kind=event&date=${date.toString()}`
  })

  function applyFutureClassRepeatedly() {
    setTimeout(applyFutureClass, 100)
    setTimeout(applyFutureClass, 350)
    setTimeout(applyFutureClass, 700)
  }

  function navigatePeriod(direction: 1 | -1) {
    const next =
      direction === 1
        ? currentDate.value.add({ months: 1 })
        : currentDate.value.subtract({ months: 1 })
    currentDate.value = next
    // Clear events BEFORE navigation so Schedule-X has nothing cached to render
    eventsService.set([])
    calendarControls.setDate(next)
    rewriteUrl(monthPath(next.year, next.month))
    applyFutureClassRepeatedly()
  }

  function navigateToToday() {
    const now = Temporal.PlainDate.from(localDateStr())
    currentDate.value = now
    eventsService.set([])
    calendarControls.setDate(now)
    rewriteUrl(monthPath(now.year, now.month))
    scrollToDay()
    applyFutureClassRepeatedly()
  }

  /* v8 ignore start -- DOM scroll helper, tested via integration */
  function scrollToEl(el: Element) {
    const container = el.closest('.content')
    if (!container) return
    // The whole sticky top — header and, offline, the bar below it.
    const headerHeight = document.querySelector('.cv-top')?.getBoundingClientRect().height ?? 0
    const top =
      el.getBoundingClientRect().top -
      container.getBoundingClientRect().top +
      container.scrollTop -
      headerHeight
    container.scrollTo({ top, behavior: 'smooth' })
  }
  /* v8 ignore stop */

  /* v8 ignore start -- DOM scroll helper, tested via integration */
  function scrollToDay() {
    setTimeout(() => {
      // Re-apply future classes after Schedule-X re-render
      applyFutureClass()

      const todayStr = localDateStr()
      const firstOfMonth = currentDate.value.toPlainYearMonth().toPlainDate({ day: 1 }).toString()

      // Try today: month-grid (.sx__is-today) or list view (data-date)
      const todayEl =
        document.querySelector('.sx__is-today')?.closest('.sx__month-grid-day') ??
        document.querySelector(`.sx__list-day[data-date="${todayStr}"]`)
      if (todayEl) {
        scrollToEl(todayEl)
        return
      }

      // Nearest upcoming day with events in current month (list view)
      const nearestDay =
        isCurrentMonth.value &&
        Array.from(document.querySelectorAll<HTMLElement>('.sx__list-day[data-date]')).find(
          (el) => el.dataset.date! >= todayStr,
        )
      if (nearestDay) {
        scrollToEl(nearestDay)
        return
      }

      // Fallback: first day of month or nearest day after it (list view may skip days without events)
      const firstDayEl =
        document.querySelector(`.sx__month-grid-day[data-date="${firstOfMonth}"]`) ??
        document.querySelector(`.sx__list-day[data-date="${firstOfMonth}"]`) ??
        Array.from(document.querySelectorAll<HTMLElement>('.sx__list-day[data-date]')).find(
          (el) => el.dataset.date! >= firstOfMonth,
        )
      if (firstDayEl) {
        scrollToEl(firstDayEl)
        return
      }

      // Last fallback: scroll to top
      calWrapper.value?.closest('.content')?.scrollTo({ top: 0, behavior: 'smooth' })
    }, 350)
  }
  /* v8 ignore stop */

  /* ── Touch swipe ── */

  let touchStartX = 0
  let touchStartY = 0

  function onTouchStart(e: TouchEvent) {
    touchStartX = e.changedTouches[0]!.clientX
    touchStartY = e.changedTouches[0]!.clientY
    pullToRefresh.onTouchStart(e)
  }

  function onTouchEnd(e: TouchEvent) {
    pullToRefresh.onTouchEnd()
    const dx = e.changedTouches[0]!.clientX - touchStartX
    const dy = e.changedTouches[0]!.clientY - touchStartY
    if (Math.abs(dx) < 50 || Math.abs(dy) > Math.abs(dx)) return
    const direction = dx < 0 ? 1 : -1
    if (direction === -1 && isPastLimit.value) return
    navigatePeriod(direction)
  }

  /* ── Keyboard navigation ── */

  function handleKeyboard(e: KeyboardEvent) {
    if (modal.value?.isOpen) return
    if (e.key === 'ArrowLeft' || e.key === 'a') {
      if (!isPastLimit.value) navigatePeriod(-1)
    } else if (e.key === 'ArrowRight' || e.key === 'd') navigatePeriod(1)
  }

  /* ── Legend hover — open when cursor is near/below cal-wrapper bottom ── */

  const calWrapper = ref<HTMLElement>()
  const legendHover = ref(false)
  const LEGEND_TRIGGER_PX = 40
  let legendLeaveTimer: ReturnType<typeof setTimeout> | undefined
  const legendDismissed = ref(false)

  function dismissLegend() {
    legendHover.value = false
    legendDismissed.value = true
  }

  /**
   * Whether the legend strip is unfolded — either because the cursor is down
   * there, or because a filter is active and the member has not waved it away.
   * One computed rather than the same expression twice, because the suggest
   * button has to dodge exactly when the legend appears.
   */
  const legendOpen = computed(
    () => legendHover.value || (hiddenCalendars.value.size > 0 && !legendDismissed.value),
  )

  let mouseMoveFrame: number | undefined
  function onMouseMove(e: MouseEvent) {
    if (mouseMoveFrame) return
    /* v8 ignore start -- RAF callback internals not tracked by v8 with fake timers */
    mouseMoveFrame = requestAnimationFrame(() => {
      mouseMoveFrame = undefined
      if (!calWrapper.value) return
      const bottom = calWrapper.value.getBoundingClientRect().bottom
      if (e.clientY >= bottom - LEGEND_TRIGGER_PX) {
        if (!legendDismissed.value) {
          clearTimeout(legendLeaveTimer)
          legendHover.value = true
        }
      } else {
        legendDismissed.value = false
        if (legendHover.value) {
          clearTimeout(legendLeaveTimer)
          legendLeaveTimer = setTimeout(() => {
            legendHover.value = false
          }, 300)
        }
      }
    })
    /* v8 ignore stop */
  }

  /* ── Responsive view switching (month-grid ↔ list at 700px) ── */

  const SX_BREAKPOINT = 700
  const lastWasSmall = ref(false)
  const isListView = ref(false)

  function toggleView() {
    isListView.value = !isListView.value
    calendarControls.setView(isListView.value ? 'list' : 'month-grid')
    applyFutureClassRepeatedly()
    scrollToDay()
  }

  function updateHeaderHeight() {
    const header = document.querySelector('.cv-top')
    if (header) {
      document.documentElement.style.setProperty(
        '--header-height',
        `${header.getBoundingClientRect().height}px`,
      )
    }
  }

  // The offline bar makes the sticky top taller (or shorter, once gone):
  // measure again, so a day scrolled to does not end up under it.
  watch(offlineStand, () => {
    void nextTick(updateHeaderHeight)
  })

  function onResize() {
    updateHeaderHeight()
    const isSmall = window.innerWidth < SX_BREAKPOINT
    if (isSmall === lastWasSmall.value) return
    lastWasSmall.value = isSmall
    if (isSmall) {
      calendarControls.setView('list')
    } else {
      calendarControls.setView(isListView.value ? 'list' : 'month-grid')
    }
    applyFutureClassRepeatedly()
  }

  onMounted(() => {
    const isSmall = window.innerWidth < SX_BREAKPOINT
    lastWasSmall.value = isSmall
    if (isSmall) isListView.value = true
    updateHeaderHeight()
    window.addEventListener('keydown', handleKeyboard)
    window.addEventListener('resize', onResize)
    window.addEventListener('popstate', onPopState)
    document.addEventListener('mousemove', onMouseMove)
    if (!parsedDate || initialDate !== parsedDate) {
      rewriteUrl(monthPath(initialDate.year, initialDate.month), 'replace')
    }
  })
  onUnmounted(() => {
    window.removeEventListener('keydown', handleKeyboard)
    window.removeEventListener('resize', onResize)
    window.removeEventListener('popstate', onPopState)
    document.removeEventListener('mousemove', onMouseMove)
    clearTimeout(legendLeaveTimer)
    if (mouseMoveFrame) cancelAnimationFrame(mouseMoveFrame)
  })

  /* ── Dark mode reactivity ── */

  watch(isDark, (dark) => {
    calendarApp.value?.setTheme(dark ? 'dark' : 'light')
  })

  /* ── Browser back/forward ── */

  function onPopState() {
    const path = window.location.pathname

    // Event URL → open event popup (forward navigation)
    const ev = parseEventFromPath(path)
    if (ev) {
      const raw = findRawEvent(ev.eventId, ev.occurrence)
      if (raw) {
        void clickItem({
          id: raw.occurrence ? `${raw.id}-${raw.occurrence}` : raw.id,
          title: capitalize(raw.title),
          start: toTemporalDate(raw.startDate),
          end: toTemporalDate(raw.endDate),
          calendarId: '',
          _calendar: raw.calendar,
          _originalId: raw.id,
          _occurrence: raw.occurrence,
        })
      }
      return
    }

    // Month URL while modal is open → close modal (back navigation)
    const modalEl = document.getElementById('default-modal')
    if (modalEl?.classList.contains('modal-open')) {
      modal.value?.close()
      eventLoading.value = false
    }

    const target = parseDateFromPath(path)
    if (!target) return
    if (target.year === currentDate.value.year && target.month === currentDate.value.month) return
    if (isBeforePastLimit(target)) return
    currentDate.value = target
    eventsService.set([])
    calendarControls.setDate(target)
    applyFutureClassRepeatedly()
  }

  /* ── Data loading ── */

  const rawEvents = ref<RawCalendarEvent[]>([])
  const calLoading = ref(false)

  function buildScheduleXCalendars() {
    const config: Record<
      string,
      {
        colorName: string
        lightColors: { main: string; container: string; onContainer: string }
        darkColors: { main: string; container: string; onContainer: string }
      }
      /* v8 ignore next */
    > = {}
    calendars.value.forEach((cal, i) => {
      const palette = paletteEntryForIndex(i)
      config[`cal-${i}`] = {
        colorName: `cal-${i}`,
        lightColors: {
          main: palette.light.border,
          container: palette.light.bg,
          onContainer: palette.light.text,
        },
        darkColors: {
          main: palette.dark.border,
          container: palette.dark.bg,
          onContainer: palette.dark.text,
        },
      }
    })
    calendarControls.setCalendars(config)
  }

  function toTemporalDate(dateStr: string): Temporal.PlainDate | Temporal.ZonedDateTime {
    // Input: 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm:ss...'
    if (dateStr.length === 10) {
      return Temporal.PlainDate.from(dateStr)
    }
    // Store as UTC — Schedule-X converts to configured timezone via withTimeZone()
    const d = new Date(dateStr)
    return Temporal.ZonedDateTime.from({
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
      timeZone: 'UTC',
    })
  }

  function mapToScheduleXEvents(): JahrweiserEvent[] {
    const calIndexMap = new Map<string, number>()
    calendars.value.forEach((cal, i) => {
      calIndexMap.set(cal.name, i)
    })

    return rawEvents.value
      .filter((item) => !hiddenCalendars.value.has(item.calendar))
      .map((item) => ({
        id: item.occurrence ? `${item.id}-${item.occurrence}` : item.id,
        title: capitalize(item.title),
        start: toTemporalDate(item.startDate),
        end: toTemporalDate(item.endDate),
        calendarId: `cal-${calIndexMap.get(item.calendar) ?? 0}`,
        _calendar: item.calendar,
        _originalId: item.id,
        _occurrence: item.occurrence,
      }))
  }

  function fetchCalendarEvents(calendar: string, startDate: Date, endDate: Date) {
    return readCalendarEvents(uid.value, calendar, startDate, endDate, () =>
      api<RawCalendarEvent[]>('/api/calendar', {
        method: 'POST',
        body: { calendar, startDate, endDate },
      }),
    )
  }

  /**
   * The installed app also stores the month after the one shown, so it is
   * there offline without having been looked at. Only while online, and in the
   * background: nothing here may slow the calendar down or show an error.
   */
  const prefetched = new Set<string>()
  function prefetchNextMonth({ again = false }: { again?: boolean } = {}) {
    if (!offlineSessionEnabled() || offlineStand.value !== null) return
    const { start, end } = nextMonthRange(currentDate.value.year, currentDate.value.month)
    // Once per month and page load: paging back and forth must not refetch it.
    // A refresh asks again on purpose.
    const month = start.toISOString()
    if (prefetched.has(month) && !again) return
    prefetched.add(month)
    for (const cal of calendars.value) {
      fetchCalendarEvents(cal.name, start, end).catch(() => {})
    }
  }

  /** The range Schedule-X last asked for — what a refresh on resume asks again. */
  let shownRange: { start: Temporal.ZonedDateTime; end: Temporal.ZonedDateTime } | undefined

  /**
   * Load the events for a range. `refresh` is the variant for a member coming
   * back to a calendar that has been on screen all along (see
   * refreshShownRange): it asks for the calendar list again too, and leaves the
   * view where the member left it instead of scrolling to today and replaying
   * the pop-in.
   */
  async function fetchDataForRange(
    start: Temporal.ZonedDateTime,
    end: Temporal.ZonedDateTime,
    { refresh = false }: { refresh?: boolean } = {},
  ): Promise<void> {
    const range = { start, end }
    shownRange = range
    calLoading.value = true
    try {
      // Update currentDate from range midpoint for header labels
      const startDate = new Date(start.epochMilliseconds)
      const endDate = new Date(end.epochMilliseconds)
      const mid = new Date((startDate.getTime() + endDate.getTime()) / 2)
      currentDate.value = Temporal.PlainDate.from(mid.toISOString().slice(0, 10))

      // Fetch all calendars if not already loaded — or again on a refresh: a
      // calendar may have been shared with the member in the meantime.
      if (calendars.value.length === 0 || refresh) {
        calendars.value = await readCalendars(uid.value, () => api('/api/calendars'))
        buildScheduleXCalendars()
      }

      // Fetch events from all calendars in parallel
      const failed: string[] = []
      const results = await Promise.all(
        calendars.value.map((cal) =>
          fetchCalendarEvents(cal.name, startDate, endDate).catch((err: unknown) => {
            console.warn(`Failed to fetch calendar "${cal.name}":`, err)
            failed.push(cal.name)
            return []
          }),
        ),
      )

      // The member moved on to another month while this was in flight; that
      // month's own fetch decides what is shown.
      if (shownRange !== range) return
      // A refresh keeps what is shown unless it got everything: a phone that
      // just woke up may lose the network halfway, and a calendar missing its
      // events over that is worse than one an hour old.
      if (refresh && failed.length > 0) return
      rawEvents.value = results.flat()
      if (refresh) {
        eventsService.set(mapToScheduleXEvents())
        // The copy of the month ahead is as old as the page; a refresh renews it.
        prefetchNextMonth({ again: true })
        return
      }
      scheduleStagger()
      scrollToDay()
      prefetchNextMonth()
      // eslint-disable-next-line no-catch-all/no-catch-all -- Kalender-Abruf: Fehler wird geloggt, die Ansicht bleibt leer statt zu brechen
    } catch (error) {
      console.error(error)
    } finally {
      calLoading.value = false
    }
  }

  /**
   * Refetch the shown month for a member returning after the app sat in the
   * background — a phone tab or the installed PWA left open for days would
   * otherwise keep showing the calendar as it was then. Skipped while a fetch is
   * already running: that one is fresh anyway.
   */
  async function refreshShownRange(): Promise<void> {
    if (!shownRange || calLoading.value) return
    await fetchDataForRange(shownRange.start, shownRange.end, { refresh: true })
  }

  useRefreshable(refreshShownRange)

  const standalone = useStandalone()
  const refreshing = useRefreshing()
  const pullToRefresh = usePullToRefresh(standalone)
  /** The indicator's height while the refresh runs — half the pull it took. */
  const PULL_BUSY_HEIGHT_PX = PULL_THRESHOLD_PX / 2

  /* ── Mark future days ── */

  let futureStyleEl: HTMLStyleElement | undefined

  function applyFutureClass() {
    const todayStr = localDateStr()

    // Inject dynamic CSS targeting past dates via [data-date] attribute selectors.
    // Uses range of all dates before today — survives Schedule-X re-renders.
    if (!futureStyleEl) {
      futureStyleEl = document.createElement('style')
      futureStyleEl.id = 'jahrweiser-future-styles'
      document.head.appendChild(futureStyleEl)
    }

    // Toggle classes for month-grid and today marker
    document
      .querySelectorAll('.sx__month-grid-day[data-date], .sx__list-day[data-date]')
      .forEach((el) => {
        const date = el.getAttribute('data-date')!
        el.classList.toggle('is-future', date >= todayStr)
        el.classList.toggle('is-today', date === todayStr)
      })

    /* v8 ignore start -- dynamic style injection for list-view past/future contrast */
    // Generate selectors for dates that should appear muted in list view:
    // 1) Past dates (before today)
    // 2) Dates outside the currently displayed month (leading/trailing)
    const today = Temporal.PlainDate.from(todayStr)
    const curMonth = currentDate.value.toPlainYearMonth()
    const rangeStart = currentDate.value.subtract({ months: 1 }).with({ day: 1 })
    const rangeEnd = currentDate.value.add({ months: 2 }).with({ day: 1 })
    const mutedSelectors: string[] = []
    let d = rangeStart
    while (Temporal.PlainDate.compare(d, rangeEnd) < 0) {
      const isOutsideMonth = !d.toPlainYearMonth().equals(curMonth)
      const isPast = Temporal.PlainDate.compare(d, today) < 0
      if (isPast || isOutsideMonth) {
        mutedSelectors.push(d.toString())
      }
      d = d.add({ days: 1 })
    }

    if (mutedSelectors.length > 0) {
      const evSel = mutedSelectors
        .map((dt) => `.sx__list-day[data-date="${dt}"] .sx__list-day-events`)
        .join(',')
      const hdSel = mutedSelectors
        .map((dt) => `.sx__list-day[data-date="${dt}"] .sx__list-day-header`)
        .join(',')
      futureStyleEl.textContent =
        `${evSel}{background-color:#efe6d0!important}` +
        `${hdSel}{background-color:#e8ddc8!important}` +
        `.dark :is(${evSel}){background-color:#14120f!important}` +
        `.dark :is(${hdSel}){background-color:#1a1714!important}`
    } else {
      futureStyleEl.textContent = ''
    }
  }
  /* v8 ignore stop */

  let futureDebounce: ReturnType<typeof setTimeout> | undefined
  function debouncedApplyFuture() {
    clearTimeout(futureDebounce)
    futureDebounce = setTimeout(applyFutureClass, 30)
  }

  /* ── Stagger event animations — events pop in chronologically ── */

  let staggerTimers: ReturnType<typeof setTimeout>[] = []
  let staggerDelay: ReturnType<typeof setTimeout> | undefined

  function runStagger(events: HTMLElement[]) {
    staggerTimers.forEach(clearTimeout)
    staggerTimers = []

    // Sort chronologically by parent day date
    events.sort((a, b) => {
      const dateA = a.closest('.sx__month-grid-day')?.getAttribute('data-date') ?? ''
      const dateB = b.closest('.sx__month-grid-day')?.getAttribute('data-date') ?? ''
      return dateA.localeCompare(dateB)
    })

    // Hide all immediately (clear transition first so the hide is instant)
    events.forEach((el) => {
      el.style.transition = 'none'
      el.style.opacity = '0'
      el.style.transform = 'translateY(4px)'
    })

    // Force browser to commit opacity:0 before starting fade-in
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    events[0]?.offsetHeight

    // Stagger fade-in chronologically
    events.forEach((el, i) => {
      staggerTimers.push(
        setTimeout(() => {
          el.style.transition = 'opacity 0.4s ease, transform 0.4s ease'
          el.style.opacity = '1'
          el.style.transform = 'translateY(0)'
        }, i * 50),
      )
    })
  }

  /** Schedule stagger — hides events immediately via synchronous DOM ops, then animates after re-render */
  function scheduleStagger() {
    clearTimeout(staggerDelay)
    staggerTimers.forEach(clearTimeout)
    staggerTimers = []

    // 1) Synchronously hide ALL existing event elements (immediate, no Vue reactivity delay)
    document
      .querySelectorAll<HTMLElement>('.sx__month-grid-event, .sx__list-event')
      .forEach((el) => {
        el.style.transition = 'none'
        el.style.opacity = '0'
      })

    // 2) Add class to wrapper so NEW elements created by Schedule-X during re-render are also hidden
    calWrapper.value?.classList.add('stagger-pending')

    staggerDelay = setTimeout(() => {
      calWrapper.value?.classList.remove('stagger-pending')
      const events = document.querySelectorAll<HTMLElement>('.sx__month-grid-event')
      if (events.length > 0) {
        runStagger(Array.from(events))
      }
    }, 120)
  }

  // Observe the calendar root for applyFutureClass
  let calendarObserver: MutationObserver | undefined
  const pendingEventOpen = ref<{ eventId: string; occurrence?: number } | null>(null)
  onMounted(() => {
    setTimeout(applyFutureClass, 100)
    setTimeout(applyFutureClass, 500)

    const root = document.querySelector('.sx__calendar')
    if (root) {
      calendarObserver = new MutationObserver(debouncedApplyFuture)
      calendarObserver.observe(root, { childList: true, subtree: true })
    }

    pendingEventOpen.value = parseEventFromPath(route.path)
  })

  watch(calLoading, (loading) => {
    if (loading || !pendingEventOpen.value) return
    const { eventId, occurrence } = pendingEventOpen.value
    pendingEventOpen.value = null
    const raw = findRawEvent(eventId, occurrence)
    if (raw) {
      void clickItem({
        id: raw.occurrence ? `${raw.id}-${raw.occurrence}` : raw.id,
        title: capitalize(raw.title),
        start: toTemporalDate(raw.startDate),
        end: toTemporalDate(raw.endDate),
        calendarId: '',
        _calendar: raw.calendar,
        _originalId: raw.id,
        _occurrence: raw.occurrence,
      })
    } else {
      const d = currentDate.value
      rewriteUrl(monthPath(d.year, d.month), 'replace')
    }
  })
  onUnmounted(() => {
    calendarObserver?.disconnect()
    clearTimeout(futureDebounce)
    clearTimeout(staggerDelay)
    staggerTimers.forEach(clearTimeout)
  })

  /* ── Filter reactivity — re-filter events without re-fetching ── */

  watch(hiddenCalendars, () => {
    eventsService.set(mapToScheduleXEvents())
  })

  /* ── Event click ── */

  function handleModalX() {
    if (eventLoading.value) return
    modal.value?.close()
    if (parseEventFromPath(window.location.pathname)) {
      const d = currentDate.value
      rewriteUrl(monthPath(d.year, d.month))
    }
  }

  async function clickItem(data: JahrweiserEvent) {
    const { _calendar: calendar, _originalId: id, _occurrence: occurrence } = data
    try {
      selectedEvent.value = null
      eventOffline.value = false
      eventLoading.value = true
      eventTitle.value = capitalize(data.title || '')
      eventCalendar.value = calendar
      modal.value?.open()
      const d = currentDate.value
      const url = eventPath(d.year, d.month, id, occurrence)
      if (window.location.pathname !== url) {
        rewriteUrl(url)
      }
      const eventData = await readEvent(uid.value, calendar, id, occurrence, () =>
        api<EventDetail>('/api/event', {
          method: 'POST',
          body: {
            calendar,
            id,
            occurrence,
          },
        }),
      )
      selectedEvent.value = eventData
      // eslint-disable-next-line no-catch-all/no-catch-all -- einzelner api()-Aufruf: Fehler wird geloggt, Modal schliesst und die URL wird zurueckgesetzt
    } catch (error) {
      // No network and no stored details: the popup stays, with what the
      // calendar knows (title, calendar, start) and a word on the rest.
      const listed = isNetworkError(error) ? findRawEvent(id, occurrence) : undefined
      if (listed) {
        selectedEvent.value = {
          summary: listed.title,
          uid: listed.id,
          // Formatted by eventStartDate like the details' own start.
          startDate: listed.startDate,
        }
        eventOffline.value = true
        return
      }
      console.error(error)
      modal.value?.close()
      const d = currentDate.value
      rewriteUrl(monthPath(d.year, d.month), 'replace')
    } finally {
      eventLoading.value = false
    }
  }
</script>

<style>
  /* ===== Schedule-X Calendar — Jahrweiser Vintage-Plakat Theme ===== */

  .box {
    display: flex;
    flex-flow: column;
    height: 100%;
    width: 100%;
  }

  .calendar {
    font-family: 'Source Sans 3', system-ui, sans-serif;
    color: #1e293b;
    width: 100%;
    margin-left: auto;
    margin-right: auto;
    flex: 1 1 auto;
  }

  /* `isolation` keeps the calendar's z-indices local: a hovered event is raised
     to 100 to spill over its neighbours, and without a stacking context of its
     own it would also rise above the teleported modal (60) and the header (50). */
  .cal-wrapper {
    position: relative;
    isolation: isolate;
    display: flex;
    flex-flow: column;
    flex: 1 1 auto;
    height: 100%;
  }

  /* --- Schedule-X wrapper sizing --- */

  .sx-vue-calendar-wrapper {
    width: 100%;
    height: 100%;
    min-height: 600px;
  }

  /* --- Prevent horizontal scrollbar during slide animation --- */

  .sx__view-container {
    overflow-x: hidden;
  }

  /* --- Hide view selector (auto-responsive handles view switching) --- */

  .sx__view-selection {
    display: none !important;
  }

  /* --- Override Schedule-X slide: translateX only (no blur/opacity — stagger handles events) --- */

  .sx__slide-left {
    animation: sx-slide-left-clean 0.3s ease-out !important;
  }

  .sx__slide-right {
    animation: sx-slide-right-clean 0.3s ease-out !important;
  }

  @keyframes sx-slide-left-clean {
    from {
      transform: translateX(8%);
    }
    to {
      transform: translateX(0);
    }
  }

  @keyframes sx-slide-right-clean {
    from {
      transform: translateX(-8%);
    }
    to {
      transform: translateX(0);
    }
  }

  /* Counter-animate weekday header row so it stays in place */
  .sx__slide-left .sx__month-grid-week:first-child {
    animation: sx-counter-slide-left 0.3s ease-out;
  }

  .sx__slide-right .sx__month-grid-week:first-child {
    animation: sx-counter-slide-right 0.3s ease-out;
  }

  @keyframes sx-counter-slide-left {
    from {
      transform: translateX(-8%);
    }
    to {
      transform: translateX(0);
    }
  }

  @keyframes sx-counter-slide-right {
    from {
      transform: translateX(8%);
    }
    to {
      transform: translateX(0);
    }
  }

  /* --- Hide Schedule-X default header — our .cv-header is outside the component --- */

  .sx__calendar-header {
    display: none;
  }

  /* --- Custom header (month navigation bar) --- */

  .cv-top {
    position: sticky;
    top: 0;
    z-index: 10;
    background-color: #faf5eb;
  }

  .cv-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.25em 0;
    background-color: #faf5eb;
    border-bottom: 1px solid rgba(194, 65, 12, 0.2);
  }

  @media (max-width: 1536px) {
    .cv-header {
      padding-left: 8px;
      padding-right: 8px;
    }
  }

  .sx__list-day {
    scroll-margin-top: var(--header-height, 50px);
  }

  .cv-header .periodLabel {
    font-family: 'Abril Fatface', Georgia, serif;
    font-size: 1.8em;
    color: #1e293b;
    letter-spacing: 0.02em;
    flex: 0 1 auto;
    padding-left: 0.1em;
  }

  .cv-header .cv-header-nav {
    display: flex;
    align-items: center;
    gap: 0.5em;
  }

  .cv-header button .nav-arrow {
    font-size: 1.4em;
    line-height: 1;
  }

  .cv-header button {
    color: #1e293b;
    background-color: rgba(194, 65, 12, 0.1);
    border: 1.5px solid rgba(194, 65, 12, 0.3);
    border-radius: 4px;
    font-weight: 600;
    font-size: 0.85em;
    padding: 0.3em 0.7em;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.2em;
    min-height: 2.2em;
    cursor: pointer;
    transition:
      background-color 0.15s,
      border-color 0.15s;
  }

  .cv-header button:hover {
    background-color: rgba(194, 65, 12, 0.2);
    border-color: #c2410c;
  }

  .cv-header button:active:not(:disabled) {
    transform: scale(0.93);
    transition: transform 0.1s ease;
  }

  .cv-header button:disabled {
    color: rgba(30, 41, 59, 0.3);
    background-color: transparent;
    border-color: rgba(30, 41, 59, 0.1);
    cursor: default;
  }

  .cv-header button.view-toggle {
    display: inline-flex;
  }

  .view-toggle-label {
    display: none;
  }

  @media (min-width: 700px) {
    .cv-header button.view-toggle {
      margin-right: 1em;
    }

    .view-toggle-label {
      display: inline;
    }
  }

  .view-toggle-icon {
    width: 1em;
    height: 1em;
  }

  /* --- Schedule-X: Weekday name strip (banner) --- */

  .sx__month-grid-day__header-day-name {
    background-color: #c2410c !important;
    color: #faf5eb !important;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 1.36px;
    font-size: 17px;
    width: 100%;
    text-align: center;
    padding: 0;
    border-right: 0.5px solid rgba(154, 52, 18, 0.3);
  }

  /* --- Schedule-X: Day cells --- */

  .sx__month-grid-week:first-child {
    border-top: none !important;
    flex: 1.15 !important;
  }

  .sx__month-grid-week:first-child .sx__month-grid-day {
    padding-top: 0 !important;
    border-inline-end: none !important;
    gap: 0 !important;
  }

  .sx__month-grid-week:first-child .sx__month-grid-day__header {
    padding-left: 0 !important;
  }

  .sx__month-grid-wrapper {
    background-color: rgb(245, 237, 217);
  }

  .sx__month-grid-week {
    border-top: 0.5px solid rgba(194, 65, 12, 0.12) !important;
  }

  .sx__month-grid-day:not(:last-child) {
    border-inline-end: 0.5px solid rgba(194, 65, 12, 0.12) !important;
  }

  .sx__month-grid-cell {
    height: 26px !important;
  }

  .sx__month-grid-day__header {
    align-items: flex-start !important;
    overflow: visible;
    padding-left: 2px;
  }

  .sx__month-grid-day {
    padding-top: 2px !important;
  }

  .sx__month-grid-day__header-date {
    font-size: 20px !important;
    padding: 0;
    line-height: 20px;
    margin-bottom: 0 !important;
    color: rgb(30, 41, 59) !important;
  }

  .sx__month-grid-day.is-leading-or-trailing .sx__month-grid-day__header-date:not(.sx__is-today) {
    color: #9ca3af !important;
  }

  .sx__month-grid-day.is-future:not(.is-leading-or-trailing) {
    background-color: #faf5eb !important;
  }

  /* --- Schedule-X: Today highlight (red triangle top-right) --- */

  .sx__month-grid-day__header-date.sx__is-today,
  .sx__is-today .sx__month-grid-day__header-date {
    color: #faf5eb !important;
    font-weight: 700;
    width: 30px !important;
    height: 30px !important;
    margin-bottom: -6px !important;
    position: relative;
    background-color: transparent !important;
    z-index: 0;
  }

  .sx__month-grid-day__header-date.sx__is-today::before,
  .sx__is-today .sx__month-grid-day__header-date::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background-color: #c2410c;
    z-index: -1;
    animation: todayCirclePulse 2s ease-in-out infinite;
  }

  @keyframes todayCirclePulse {
    0%,
    100% {
      transform: scale(0.95);
    }
    50% {
      transform: scale(1.08);
    }
  }

  .sx__month-grid-day:has(.sx__is-today)::after {
    content: '';
    position: absolute;
    top: 0;
    right: 0;
    width: 0;
    height: 0;
    border-style: solid;
    border-width: 0 12px 12px 0;
    border-color: transparent #c2410c transparent transparent;
    pointer-events: none;
  }

  /* --- Schedule-X: Events --- */

  .sx__month-grid-day__events-more {
    width: 100% !important;
  }

  .sx__month-grid-day__events {
    grid-gap: 2px !important;
  }

  @media (min-width: 768px) {
    .sx__month-grid-day__events {
      grid-gap: 1px !important;
    }
  }

  .stagger-pending .sx__month-grid-event,
  .stagger-pending .sx__list-event {
    opacity: 0 !important;
    transition: none !important;
  }

  .sx__month-grid-event {
    cursor: pointer;
    border-radius: 3px;
    font-size: 0.9em;
    line-height: 1.05;
    transition: box-shadow 0.2s ease;
    min-width: calc(100% - 1px);
    margin-left: 0.5px;
    padding: 4px 6px !important;
    border-inline-start-width: 3px !important;
    overflow: hidden !important;
    white-space: nowrap !important;
    position: relative;
    z-index: 1;
  }

  .sx__month-grid-event-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .sx__month-grid-event-time {
    display: none;
  }

  .sx__month-grid-event:hover {
    box-shadow: none !important;
    white-space: normal !important;
    overflow: visible !important;
    z-index: 100;
  }

  .sx__month-grid-event:hover .sx__month-grid-event-title {
    position: absolute;
    top: 0;
    left: -3px;
    right: 0;
    padding: 4px 6px;
    background: inherit;
    white-space: normal;
    border-radius: 3px;
    border-inline-start: 3px solid;
    border-inline-start-color: inherit;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
    animation: expandDown 0.4s ease-out;
  }

  @keyframes expandDown {
    from {
      max-height: 26px;
    }
    to {
      max-height: 200px;
    }
  }

  /* --- Schedule-X: List view events --- */

  .sx__list-event {
    cursor: pointer;
  }

  .sx__list-day-events {
    padding: 0 !important;
  }

  .sx__list-event {
    padding: 0.75rem 8px 0.75rem 0 !important;
  }

  @media (max-width: 767px) {
    .sx__list-event:hover,
    .sx__list-event:active {
      box-shadow: none !important;
      background: inherit !important;
    }
  }

  @media (min-width: 768px) {
    .sx__list-event:hover {
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
    }
  }

  .sx__list-day-margin {
    height: 0 !important;
  }

  /* --- Schedule-X: List view — highlight day (from +x click) --- */

  .sx__list-day.highlight-day {
    animation: highlightPulse 2s ease-out;
  }

  @keyframes highlightPulse {
    0% {
      background-color: rgba(194, 65, 12, 0.2);
    }
    100% {
      background-color: transparent;
    }
  }

  .dark .sx__list-day.highlight-day {
    animation: highlightPulseDark 2s ease-out;
  }

  @keyframes highlightPulseDark {
    0% {
      background-color: rgba(194, 65, 12, 0.3);
    }
    100% {
      background-color: transparent;
    }
  }

  /* --- Schedule-X: List view — today triangle --- */

  .sx__list-day.is-today .sx__list-day-header {
    position: relative;
  }

  .sx__list-day.is-today .sx__list-day-date {
    font-weight: 800 !important;
    color: #1e293b !important;
  }

  .dark .sx__list-day.is-today .sx__list-day-date {
    color: #e8ddd0 !important;
  }

  .sx__list-day.is-today .sx__list-day-header::after {
    content: '';
    position: absolute;
    top: 0;
    right: 0;
    width: 0;
    height: 0;
    border-style: solid;
    border-width: 0 12px 12px 0;
    border-color: transparent #c2410c transparent transparent;
    pointer-events: none;
  }

  /* --- Schedule-X: List view — past vs future contrast --- */

  /* List-view past/future styling is handled dynamically via #jahrweiser-future-styles */

  /* --- Schedule-X: Theme overrides (light) --- */

  .sx__calendar {
    --sx-rounding-extra-small: 0;
    --sx-rounding-small: 0;
    --sx-rounding-extra-large: 0;
    border: none;
    --sx-color-surface: #faf5eb;
    --sx-color-on-surface: #1e293b;
    --sx-color-surface-dim: #f5edd9;
    --sx-color-on-surface-variant: rgba(30, 41, 59, 0.6);
    --sx-color-surface-container: #efe6d0;
    --sx-color-surface-container-high: #e8ddd0;
    --sx-color-surface-container-low: #f5edd9;
    --sx-color-background: #faf5eb;
    --sx-color-on-background: #1e293b;
    --sx-color-neutral: rgba(30, 41, 59, 0.6);
    --sx-color-outline: rgba(194, 65, 12, 0.15);
    --sx-color-outline-variant: rgba(194, 65, 12, 0.12);
    --sx-color-primary: #c2410c;
    --sx-color-on-primary: #faf5eb;
    font-family: 'Source Sans 3', system-ui, sans-serif;
  }

  /* ===================================================
     DARK MODE
     =================================================== */

  .dark .calendar {
    color: #e8ddd0;
  }

  /* --- Header (dark) --- */

  .dark .cv-top {
    background-color: #1a1714;
  }

  .dark .cv-header {
    background-color: #1a1714;
    border-color: #3d3630;
  }

  .dark .cv-header .periodLabel {
    color: #faf5eb;
  }

  .dark .cv-header button {
    color: #ea580c;
    border-color: #3d3630;
  }

  .dark .cv-header button:hover {
    background-color: rgba(234, 88, 12, 0.15);
    color: #f59e0b;
  }

  .dark .cv-header button:disabled {
    color: #3d3630;
    background-color: transparent;
  }

  /* --- Schedule-X: Weekday strip (dark) --- */

  .dark .sx__month-grid-day__header-day-name {
    background-color: #9a3412 !important;
    color: #faf5eb !important;
  }

  /* --- Schedule-X: Day cells (dark) --- */

  .dark .sx__month-grid-wrapper {
    background-color: #1a1714;
  }

  .dark .sx__month-grid-day {
    background-color: #1a1714 !important;
  }

  .dark .sx__month-grid-day.is-future:not(.is-leading-or-trailing) {
    background-color: #24201b !important;
  }

  .dark .sx__month-grid-week {
    border-color: #3d3630 !important;
  }

  .dark .sx__month-grid-day:not(:last-child) {
    border-inline-end-color: #3d3630 !important;
  }

  .dark .sx__month-grid-day__header-date {
    color: #e8ddd0 !important;
  }

  .dark
    .sx__month-grid-day.is-leading-or-trailing
    .sx__month-grid-day__header-date:not(.sx__is-today) {
    color: #5c524a !important;
  }

  /* --- Schedule-X: Today (dark) --- */

  .dark .sx__month-grid-day__header-date.sx__is-today,
  .dark .sx__is-today .sx__month-grid-day__header-date {
    color: #faf5eb !important;
    background-color: #9a3412 !important;
  }

  /* --- Schedule-X: Events (dark) --- */

  .dark .sx__month-grid-event:hover {
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
  }

  @media (min-width: 768px) {
    .dark .sx__list-event:hover {
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
    }
  }

  /* --- Schedule-X: Theme overrides (dark) --- */

  .dark .sx__calendar {
    --sx-color-surface: #1a1714;
    --sx-color-on-surface: #e8ddd0;
    --sx-color-surface-dim: #15120f;
    --sx-color-on-surface-variant: #a8937e;
    --sx-color-surface-container: #100e0c;
    --sx-color-surface-container-high: #2e2822;
    --sx-color-surface-container-low: #2a2420;
    --sx-color-background: #1a1714;
    --sx-color-on-background: #e8ddd0;
    --sx-color-neutral: #a8937e;
    --sx-color-outline: #3d3630;
    --sx-color-outline-variant: #3d3630;
    --sx-color-primary: #ea580c;
    --sx-color-on-primary: #faf5eb;
  }

  /* Pull-to-refresh indicator (installed app only) */
  .pull-indicator {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding-bottom: 0.25rem;
    overflow: hidden;
    color: rgba(30, 41, 59, 0.5);
    transition: color 0.15s ease;
  }

  .pull-indicator--armed {
    color: #c2410c;
  }

  .dark .pull-indicator {
    color: rgba(250, 245, 235, 0.5);
  }

  .dark .pull-indicator--armed {
    color: #ea580c;
  }

  /* Loading overlay */
  .cal-loading-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(250, 245, 235, 0.6);
    z-index: 5;
  }

  .dark .cal-loading-overlay {
    background: rgba(26, 23, 20, 0.6);
  }

  /* Offline: the copy kept on the device is shown */
  .offline-stand {
    margin: 0 0 0.5rem;
    padding: 0.35rem 0.75rem;
    font-size: 0.875rem;
    border: 2px solid rgba(217, 119, 6, 0.5);
    border-radius: 0.25rem;
    background: rgba(217, 119, 6, 0.1);
  }

  /* ===== Modal content reveal ===== */

  .modal-content-reveal {
    display: grid;
    grid-template-rows: 1fr;
    animation: revealDown 0.6s ease-out;
  }

  .modal-content-inner {
    overflow: hidden;
  }

  @keyframes revealDown {
    from {
      grid-template-rows: 0fr;
      opacity: 0;
    }
    to {
      grid-template-rows: 1fr;
      opacity: 1;
    }
  }

  /* ===== Suggest-event button (floating, bottom right) ===== */

  /* Zero height and no pointer target of its own: the strip must neither take
     space in the column nor swallow clicks meant for the day underneath it. */
  .cal-add-dock {
    position: sticky;
    bottom: 0;
    z-index: 5;
    display: flex;
    justify-content: flex-end;
    height: 0;
    pointer-events: none;
  }

  .cal-add {
    pointer-events: auto;
    margin-right: 0.6em;
    /* Lifts the button off the bottom edge it is docked to — `bottom` on the
       dock is what makes it stick, so the offset has to happen here. */
    transform: translateY(-3em);
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2.4em;
    height: 2.4em;
    border-radius: 50%;
    background-color: #c2410c;
    color: #faf5eb;
    box-shadow: 0 2px 8px rgba(30, 41, 59, 0.35);
    transition:
      transform 0.3s cubic-bezier(0.4, 0, 0.2, 1),
      filter 0.2s;
  }

  .cal-add:hover {
    filter: brightness(1.12);
  }

  .cal-add-icon {
    width: 1.1em;
    height: 1.1em;
  }

  /* The legend unfolds along the whole bottom edge, so the button steps aside
     for it — same duration and easing, so the two move as one. The extra lift
     clears one or two rows of calendar chips, which is what the list wraps to
     in practice; it is capped at `max-height: 6em` below. Desktop only: under
     768px the legend is not rendered at all. */
  @media (min-width: 768px) {
    .cal-add-raised {
      transform: translateY(-5.6em);
    }
  }

  .dark .cal-add {
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
  }

  /* ===== Calendar legend (desktop overlay) ===== */

  .cal-legend {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    display: none;
    z-index: 4;
  }

  @media (min-width: 768px) {
    .cal-legend {
      display: block;
    }
  }

  .cal-legend-inner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5em;
    padding: 0;
    max-height: 0;
    overflow: hidden;
    background: transparent;
    transition:
      max-height 0.3s cubic-bezier(0.4, 0, 0.2, 1),
      padding 0.3s,
      background-color 0.3s;
  }

  .cal-legend.cal-legend-open .cal-legend-inner {
    max-height: 6em;
    padding: 0.35em 0;
    background: rgba(250, 245, 235, 0.92);
    backdrop-filter: blur(4px);
  }

  .cal-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.35em;
    padding: 0.2em 0.6em;
    border-radius: 3px;
    font-size: 0.85em;
    cursor: pointer;
    transition: opacity 0.2s;
    border: 1.5px solid rgba(194, 65, 12, 0.2);
    background: transparent;
    color: #1e293b;
  }

  .cal-legend-item:hover {
    border-color: rgba(194, 65, 12, 0.4);
  }

  .cal-legend-hidden {
    opacity: 0.4;
    text-decoration: line-through;
  }

  .cal-legend-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .cal-legend-name {
    line-height: 1;
  }

  /* Dark mode */
  .dark .cal-legend.cal-legend-open .cal-legend-inner {
    background: rgba(26, 23, 20, 0.92);
  }

  .dark .cal-legend-item {
    color: #e8ddd0;
    border-color: #3d3630;
  }

  .dark .cal-legend-item:hover {
    border-color: rgba(234, 88, 12, 0.4);
  }

  /* ===== Utility ===== */

  @media (width <= 480px) {
    .periodLabel {
      font-size: 1.2em !important;
    }

    .nav-label {
      display: none;
    }
  }
</style>
