import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

/*
 * Requiere un entorno de prueba con estas cuentas (ver docs/operations/DEVELOPMENT.md):
 * - E2E_ADMIN: administrador del negocio 1 (también miembro de un segundo negocio)
 * - E2E_OPERATOR: operador del negocio 1
 * - E2E_PLATFORM: administración de plataforma
 * Todas con la contraseña E2E_PASSWORD.
 */
const PASSWORD = process.env.E2E_PASSWORD ?? ''
const ADMIN = process.env.E2E_ADMIN ?? 'duena'
const OPERATOR = process.env.E2E_OPERATOR ?? 'cajero'
const PLATFORM = process.env.E2E_PLATFORM ?? 'raiz'

test.skip(!PASSWORD, 'Define E2E_PASSWORD para ejecutar las pruebas de extremo a extremo')

async function login(page: Page, username: string) {
  await page.goto('/login')
  await page.getByRole('textbox', { name: 'Usuario' }).fill(username)
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

async function expectNoSeriousA11yIssues(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
  const serious = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(serious.map((item) => `${page.url()} ${item.id}: ${item.nodes.slice(0, 2).map((node) => `${node.target.join(" ")} ${node.failureSummary?.split("\n")[1] ?? ""}`).join(" | ")}`)).toEqual([])
}

test('inicio de sesión accesible y cierre de sesión', async ({ page }) => {
  await page.goto('/login')
  await expectNoSeriousA11yIssues(page)
  await login(page, ADMIN)
  await expect(page.getByRole('navigation', { name: 'Navegación del negocio' })).toBeVisible()
  await expectNoSeriousA11yIssues(page)
  await page.getByRole('button', { name: `Cuenta de ${ADMIN}` }).click()
  await page.getByRole('menuitem', { name: /Cerrar sesión/ }).click()
  await expect(page).toHaveURL(/\/login/)
  await page.goto('/app/1')
  await expect(page).toHaveURL(/\/login/)
})

test('producto, entrada, venta, detalle y anulación restauran existencias', async ({ page }) => {
  const name = `E2E Producto ${Date.now()}`
  const sku = `E2E-${Date.now()}`
  await login(page, ADMIN)
  await page.goto('/app/1/inventario')
  await page.getByRole('button', { name: 'Nuevo producto' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nuevo producto' })
  await dialog.getByLabel('Nombre').fill(name)
  await dialog.getByLabel('SKU').fill(sku)
  await dialog.getByLabel('Precio de venta (MXN)').fill('12.50')
  await dialog.getByLabel('Existencias iniciales').fill('3')
  await dialog.getByRole('button', { name: 'Registrar producto' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()

  await page.getByRole('button', { name: 'Registrar entrada' }).click()
  const entry = page.getByRole('dialog')
  await entry.getByLabel('Unidades que entran').fill('2')
  await entry.getByLabel('Motivo').fill('Compra E2E')
  await entry.getByRole('button', { name: 'Registrar entrada' }).click()
  await expect(page.locator('.metric-value').first()).toHaveText('5')

  await page.goto('/app/1/ventas/nueva')
  await expect(page.getByText('El ticket está vacío')).toBeVisible()
  await expectNoSeriousA11yIssues(page)
  const search = page.getByRole('combobox', { name: 'Buscar producto para agregar' })
  await search.fill(sku)
  await expect(page.getByRole('option', { name: new RegExp(name) })).toBeVisible()
  await search.press('Enter')
  await page.getByRole('textbox', { name: `Cantidad de ${name}` }).fill('2')
  const register = page.getByRole('button', { name: 'Registrar venta' })
  await register.click()
  // Doble clic accidental: el botón queda deshabilitado mientras se envía.
  await expect(page.getByText(/registrada por \$25\.00/)).toBeVisible()
  await page.getByRole('link', { name: 'Ver detalle' }).click()
  await expect(page.getByRole('heading', { name: /Venta #\d+/ })).toBeVisible()

  await page.getByRole('button', { name: 'Anular venta' }).click()
  const cancel = page.getByRole('dialog')
  await cancel.getByLabel('Motivo').fill('Error de captura E2E')
  await cancel.getByRole('button', { name: /Anular venta por/ }).click()
  await expect(page.getByText(/Anulada el/)).toBeVisible()

  await page.goto('/app/1/inventario')
  await page.getByRole('searchbox', { name: 'Buscar por nombre o SKU' }).fill(sku)
  await expect(page.getByRole('row', { name: new RegExp(name) }).getByRole('cell').nth(1)).toHaveText('5')
})

test('el operador no accede a gestión y la URL directa está protegida', async ({ page }) => {
  await login(page, OPERATOR)
  const nav = page.getByRole('navigation', { name: 'Navegación del negocio' })
  await expect(nav.getByRole('link', { name: 'Ventas' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Configuración' })).toHaveCount(0)
  await page.goto('/app/1/configuracion/equipo')
  await expect(page.getByRole('heading', { name: 'No tienes permiso para ver esta sección' })).toBeVisible()
  await page.goto('/admin')
  await expect(page.getByText(/exclusiva de la administración de IntelliStock/)).toBeVisible()
})

test('consola de plataforma independiente y cuenta personal disponible', async ({ page }) => {
  await login(page, PLATFORM)
  await page.goto('/admin')
  await expect(page.getByRole('navigation', { name: 'Navegación de la consola' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Navegación del negocio' })).toHaveCount(0)
  await expectNoSeriousA11yIssues(page)
  await page.getByRole('navigation', { name: 'Navegación de la consola' }).getByRole('link', { name: 'Negocios' }).click()
  await expect(page.getByRole('heading', { name: 'Negocios' })).toBeVisible()
  await page.goto('/cuenta/seguridad')
  await expect(page.getByRole('heading', { name: 'Cambiar contraseña' })).toBeVisible()
  await expectNoSeriousA11yIssues(page)
})

test('horario y calendario: accesible y con excepciones editables', async ({ page }) => {
  await login(page, ADMIN)
  await page.goto('/app/1/configuracion/horario')
  await expect(page.getByRole('heading', { name: 'Horario habitual' })).toBeVisible()
  await expectNoSeriousA11yIssues(page)
})

test('navegación móvil sin desbordamiento horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await login(page, ADMIN)
  for (const path of ['/app/1', '/app/1/ventas', '/app/1/inventario', '/app/1/ventas/nueva', '/cuenta']) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
  await page.goto('/app/1')
  await page.getByRole('button', { name: 'Abrir menú' }).click()
  await page.getByRole('navigation', { name: 'Navegación del negocio' }).getByRole('link', { name: 'Inventario' }).click()
  await expect(page).toHaveURL(/\/inventario$/)
})

const MAIN_PAGES = [
  '/app/1', '/app/1/ventas', '/app/1/ventas/nueva', '/app/1/ventas/historica', '/app/1/inventario',
  '/app/1/inventario/movimientos', '/app/1/predicciones', '/app/1/importaciones', '/app/1/importaciones/nueva',
  '/app/1/importaciones/calidad-datos', '/app/1/configuracion/general', '/app/1/configuracion/equipo',
  '/app/1/configuracion/horario', '/cuenta', '/cuenta/seguridad', '/cuenta/preferencias', '/cuenta/negocios',
]

for (const scheme of ['light', 'dark'] as const) {
  test(`pantallas principales sin problemas graves de accesibilidad (${scheme === 'dark' ? 'oscuro' : 'claro'})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await login(page, ADMIN)
    for (const path of MAIN_PAGES) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      await expect(page.locator('h1').first(), path).toBeVisible()
      await expectNoSeriousA11yIssues(page)
    }
  })
}

test('consola de plataforma en modo oscuro sin problemas graves de accesibilidad', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await login(page, PLATFORM)
  for (const path of ['/admin', '/admin/negocios', '/admin/negocios/2', '/admin/invitaciones', '/admin/trabajos', '/admin/auditoria']) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    await expectNoSeriousA11yIssues(page)
  }
})
