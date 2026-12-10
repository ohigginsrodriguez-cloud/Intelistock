# Sistema de diseño de IntelliStock

Especificación única y vigente. **Reemplaza** las reglas visuales de
`docs/requisitos.md` («60–30–10», 44 px en todos los controles), que quedan
marcadas como sustituidas.

## Principios

Operativo, sobrio, preciso y confiable. Densidad suficiente para trabajar sin
abrumar. Sin gradientes decorativos, glassmorfismo, sombras pesadas ni tarjetas
para todo: la jerarquía viene de tipografía, espacio y bordes finos.

## Estrategia técnica

CSS propio con variables (decisión en `docs/architecture/ADR/0005-estilos.md`):

| Archivo (`frontend/src/shared/styles/`) | Responsabilidad |
| --- | --- |
| `tokens.css` | Tokens semánticos claro/oscuro, tipografía, espacio, forma, medidas |
| `base.css` | Reset, elementos HTML, utilidades mínimas (`stack`, `row`, `sr-only`) |
| `components.css` | Botones, formularios, tarjetas, métricas, insignias, alertas, estados, tablas, diálogos, menús, avisos, gráfica, combobox, pasos |
| `layout.css` | Shells (negocio, consola, cuenta, acceso), página, responsive |

Una clase base con modificadores (`btn btn-primary btn-sm`). Prohibido: colores
hexadecimales en componentes, nuevas capas de sobrescritura (`*-ux.css`) y CSS
en línea salvo valores dinámicos.

## Color (tokens semánticos)

| Token | Claro | Oscuro | Uso |
| --- | --- | --- | --- |
| `--color-background` | `#f5f7fa` | `#0f1720` | Fondo de página |
| `--color-surface` | `#ffffff` | `#16212c` | Tarjetas, tablas |
| `--color-surface-muted` | `#eef2f6` | `#1f2c39` | Encabezados de tabla, hover |
| `--color-text-primary` | `#17212b` | `#e7edf3` | Texto principal |
| `--color-text-secondary` | `#46566a` | `#b3c1cf` | Texto de apoyo |
| `--color-text-muted` | `#5f6f82` | `#94a5b6` | Ayudas, metadatos |
| `--color-border` | `#dde3ea` | `#2b3a49` | Divisiones |
| `--color-primary` | `#067782` | `#2bb3c0` | Acción principal, enlaces, foco |
| `--color-primary-foreground` | `#ffffff` | `#06232a` | Texto sobre primario |
| `--color-danger` / `-foreground` | `#b42318` / blanco | `#f6796d` / `#2a0906` | Acciones destructivas |
| `--color-success`, `-warning`, `-info` (+ `-background`) | | | Estado, siempre con texto o icono |
| `--color-nav-*` | navy `#17354a` | `#0c141c` | Barra lateral del negocio |
| `--color-console-accent` | gold `#c69a40` | | Distintivo de la consola de plataforma |

Marca: navy estructura la navegación, teal es la acción, gold solo identifica la
consola y el isotipo. El dorado no se usa como advertencia. Todos los pares
texto/fondo cumplen 4.5:1 (verificado con axe en 17 pantallas, claro y oscuro).

## Tipografía

Inter Variable autoalojada (`@fontsource-variable/inter`, compatible con la CSP).
Escala: 12, 13, 14 (base), 16, 18, 20, 24 (título de página), 28 px. Pesos 400,
500, 600. Cifras tabulares (`.tabular`, `.num`) en importes y cantidades. Sin
etiquetas en mayúsculas salvo títulos de sección de la navegación.

## Espacio, forma y medidas

Espaciado base 4: 4, 8, 12, 16, 20, 24, 32, 40, 48. Radios 4/6/8 px. Sombras solo
en elementos flotantes (menús, diálogos, avisos). Controles de 40 px (32 px
compactos); botones de icono de 44 px; filas de tabla de 48 px; barra lateral
248 px; barra superior 56 px; página máx. 1280 px; diálogos 480/640 px.
Transiciones 120–200 ms, desactivadas con `prefers-reduced-motion`.

## Componentes compartidos (`frontend/src/shared/components/`)

| Componente | Notas |
| --- | --- |
| `Button`, `ButtonLink`, `IconButton` | Variantes primary/secondary/ghost/danger/danger-ghost; `loading` deshabilita y anuncia; `IconButton` exige `label` |
| `Field` | Etiqueta, ayuda y error ligados por id; marca de obligatorio/opcional |
| `PasswordInput` | Mostrar/ocultar accesible |
| `Dialog`, `ConfirmDialog` | Foco atrapado, Escape, restauración de foco, `inert` del fondo; hoja inferior en móvil |
| `Menu` | Menú de acciones con flechas, Inicio/Fin, Escape |
| `Alert`, `ErrorState`, `EmptyState`, `LoadingState`, `SkeletonRows` | Estados consistentes con roles `alert`/`status` |
| `ToastProvider` (`useToast` en `shared/context/toast`) | Confirmaciones breves; los errores corregibles van en línea |
| `Badge`, `PageHeader`, `MetricCard`, `Pagination`, `SearchInput` | |
| `BrandMark` | Isotipo SVG |

Componentes de dominio (p. ej. `ProductPicker`, `SalesTrend`) viven en su
feature, no aquí.

## Breakpoints

960 px: la barra lateral pasa a panel deslizable. 720 px: una columna, tablas
con columnas `hide-sm` ocultas, carrito en tarjetas y resumen de venta fijo al
pie, diálogos como hoja inferior. Validado sin desbordamiento horizontal a 360 px.
