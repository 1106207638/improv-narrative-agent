import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['agent-lab/**/*.spec.ts', 'eval-demo/**/*.spec.ts'],
  },
})
