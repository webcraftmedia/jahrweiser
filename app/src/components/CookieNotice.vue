<template>
  <div
    v-if="blocked"
    role="alert"
    data-testid="cookie-notice"
    class="w-full max-w-md mt-8 p-5 border-2 border-sienna/50 dark:border-sienna-dark/50 rounded bg-sienna/10 dark:bg-sienna/5 text-navy dark:text-ivory text-left"
  >
    <h3 class="text-lg font-display mb-2">{{ $t('components.CookieNotice.title') }}</h3>
    <p class="text-base font-body">{{ $t('components.CookieNotice.text') }}</p>
    <p class="mt-2 text-base font-body">{{ $t('components.CookieNotice.hint', { host }) }}</p>
  </div>
</template>

<script setup lang="ts">
  /**
   * Says so when the browser refuses cookies for the site. The login would
   * otherwise fail without a word: the server sets the session cookie, the
   * browser drops it, and the member lands on the login page again.
   *
   * Decided after mounting — the server cannot know, and rendering it there
   * would show the warning to everyone for a moment.
   */
  import { cookiesBlocked } from '~/utils/storage'

  const blocked = ref(false)
  const host = ref('')

  onMounted(() => {
    blocked.value = cookiesBlocked()
    host.value = window.location.hostname
  })
</script>
