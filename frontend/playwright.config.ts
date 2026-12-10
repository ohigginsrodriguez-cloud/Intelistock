import { defineConfig, devices } from '@playwright/test'

/**
 * Pruebas de extremo a extremo contra una instancia en ejecución (API + web)
 * con datos de prueba. No se ejecutan contra bases de datos reales.
 * Ver docs/operations/DEVELOPMENT.md («Pruebas E2E»).
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5180',
    locale: 'es-MX',
    timezoneId: 'America/Mexico_City',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'escritorio', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } },
  ],
})
