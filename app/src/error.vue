<template>
  <main
    class="error-shell flex flex-col items-center justify-center gap-6 px-4 py-8 bg-ivory dark:bg-poster-dark text-navy dark:text-ivory text-center"
  >
    <HeaderLogo />
    <h1 class="text-2xl font-display">{{ texts.title }}</h1>
    <div class="max-w-md text-base font-body space-y-2">
      <p>{{ texts.text }}</p>
      <p v-if="kind === 'cookies'">{{ $t('components.CookieNotice.hint', { host }) }}</p>
    </div>
    <div class="flex flex-wrap justify-center gap-3">
      <button
        v-if="kind !== 'not-found'"
        type="button"
        data-action="reload"
        class="px-5 py-2 text-base font-semibold font-body border-2 border-sienna text-sienna dark:text-sienna-light dark:border-sienna-dark rounded hover:bg-sienna hover:text-ivory dark:hover:bg-sienna-dark dark:hover:text-ivory transition-colors"
        @click="reload"
      >
        {{ $t('pages.error.reload') }}
      </button>
      <button
        type="button"
        data-action="home"
        class="px-5 py-2 text-base font-semibold font-body border-2 border-sienna bg-sienna text-ivory dark:border-sienna-dark dark:bg-sienna-dark rounded hover:bg-sienna-dark transition-colors"
        @click="goHome"
      >
        {{ $t('pages.error.home') }}
      </button>
    </div>
    <p class="text-sm font-body text-navy/60 dark:text-poster-darkMuted">
      {{ $t('pages.error.code', { code: error.status }) }}
    </p>
  </main>
</template>

<script setup lang="ts">
  /**
   * Replaces Nuxt's built-in error page, which printed the raw exception in
   * English and sat in the top left corner under the app's own styles.
   *
   * The exception text stays in the console — members get what happened and
   * what to do, in German. One cause is named outright because the member can
   * fix it: a browser that refuses cookies for the site.
   */
  import type { NuxtError } from '#app'

  import { cookiesBlocked } from '~/utils/storage'

  const props = defineProps<{ error: NuxtError }>()

  // Applies the stored or system dark mode: no layout runs on this page.
  useColorMode()

  const blocked = ref(false)
  const host = ref('')

  onMounted(() => {
    blocked.value = cookiesBlocked()
    host.value = window.location.hostname
  })

  const { t } = useI18n()

  const kind = computed(() => {
    if (props.error.status === 404) return 'not-found'
    return blocked.value ? 'cookies' : 'generic'
  })

  const texts = computed(() => {
    switch (kind.value) {
      case 'not-found':
        return { title: t('pages.error.not-found.title'), text: t('pages.error.not-found.text') }
      case 'cookies':
        return { title: t('pages.error.cookies.title'), text: t('pages.error.cookies.text') }
      default:
        return { title: t('pages.error.generic.title'), text: t('pages.error.generic.text') }
    }
  })

  function reload() {
    reloadNuxtApp()
  }

  function goHome() {
    void clearError({ redirect: '/' })
  }
</script>

<style scoped>
  /* See layouts/login.vue for why `dvh`. */
  .error-shell {
    min-height: 100vh;
    min-height: 100dvh;
  }
</style>
