// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  modules: [
    '@nuxt/ui',
    'nuxt-auth-utils', // adds authentication utilities for Nuxt
    '@nuxt/fonts', 
	'@nuxtjs/color-mode',
    'nuxt-charts',
  ],
  devtools: { enabled: true },
  // Hardening headers for every response. frame-ancestors blocks clickjacking; a script CSP is not set
  // because Nuxt's inline payload scripts and Nuxt UI would need a nonce setup first.
  routeRules: {
    '/**': {
      headers: {
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      },
    },
  },
  nitro: { 
    experimental: { websocket: true } },
  runtimeConfig: {
    // Server-only; overridden by NUXT_USER_SERVICE_URL, NUXT_TOKEN_SECRET and so on.
    userServiceUrl: '',
    gameServiceUrl: '',
    // Signs the WebSocket tickets, which only the web service itself checks.
    tokenSecret: '',
    // Each backend service only knows its own secret (TOKEN_SECRET inside that service), so one
    // compromised service cannot forge tokens for another.
    userTokenSecret: '',
    gameTokenSecret: '',
    redisUrl: '',
    oauthGithubClientId: '',
    oauthGithubClientSecret: '',
    oauthTokenKey: '',
    oauthRedirectUri: '',
  },
  vite: {
    server: {
      // Bind-mounted source (e.g. over NFS, or in some Docker setups) doesn't
      // emit inotify events, so fall back to polling for HMR to work.
      watch: { usePolling: true },
    },
  },
  css: ['~/assets/css/main.css'],
  icon: {
    customCollections: [{
      prefix: 'myOwn',
      dir: './app/assets/icons'
    }]
  },
  fonts: {
    families: [
      { name: 'DM Sans', provider: 'google' },
      { name: 'DM Mono', provider: 'google' },
      { name: 'Lilita One', provider: 'google' },
      { name: 'Palanquin Dark', provider: 'google' },
      { name: 'Parisienne', provider: 'google' }, /*TESTING purposes*/ 
    ],
  },
  colorMode: {
    preference: 'dark',
    fallback: 'dark',
    classSuffix: '',
  },
})