import { defineConfig } from 'vitest/config'

// Integration tests: they call a running user service over HTTP and reset its database between tests,
// so they must run against the throwaway stack from `make test-user-service`, never the real one.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // All files share one database
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
})
