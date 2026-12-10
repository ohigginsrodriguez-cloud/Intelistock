# Accesibilidad

Objetivo: WCAG 2.2 AA.

## Implementado

- HTML semántico: `header`/`nav`/`main`, tablas con `caption` y `th scope`,
  encabezados en orden, enlace «Saltar al contenido».
- Formularios: etiqueta asociada por id, ayuda y error con `aria-describedby`,
  `aria-invalid`; obligatorios marcados visual y programáticamente.
- Teclado: todo operable; foco visible (2 px, color de foco); menú con flechas,
  Inicio/Fin y Escape; combobox de productos con `aria-activedescendant`; panel
  de navegación móvil con Escape y retorno de foco.
- Diálogos: `role="dialog"`/`alertdialog`, `aria-modal`, foco inicial, foco
  atrapado, Escape, restauración del foco, fondo `inert`.
- Estados anunciados: errores `role="alert"`, cargas y confirmaciones
  `role="status"`/`aria-live`.
- Color: contraste ≥ 4.5:1 en claro y oscuro; estados nunca solo por color
  (texto en insignias, signo +/− en movimientos, patrón en días cerrados/sin
  información).
- Gráficas con descripción textual y tabla equivalente («Ver como tabla»);
  calendario como tabla de botones con nombre completo de cada día.
- Movimiento reducido respetado; objetivos táctiles de 44 px en botones de icono.

## Verificación

- Automática: Playwright + axe (`frontend/e2e/app.spec.ts`), etiquetas WCAG 2.0/2.1/2.2
  A y AA, falla con impacto serio o crítico. Cubre 17 pantallas del negocio y la
  cuenta en modo claro y oscuro, la consola en oscuro y el inicio de sesión.
  Resultado 2026-12-10: sin violaciones graves.
- Unitarias: diálogo (foco/Escape), navegación por roles.
- Manual: recorridos con teclado de nueva venta, menú de acciones del catálogo,
  diálogo de entrada y panel móvil.

## Pendiente

Pruebas con lectores de pantalla reales (NVDA/VoiceOver) y con usuarios.
