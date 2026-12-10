# Arquitectura de información

Tres entornos con shell propio, más el acceso. Solo se exponen rutas
implementadas.

## Negocio — `/app/:businessId`

```
IntelliStock
[Selector de negocio]         (estático si hay uno; menú si hay varios)
OPERACIÓN    Inicio · Ventas · Inventario
INTELIGENCIA Predicciones
GESTIÓN      Importaciones · Configuración      (solo administradores)
[Consola de plataforma]       (solo administración de plataforma)
Barra superior: migas de pan · menú de perfil
```

| Ruta | Pantalla |
| --- | --- |
| `/app/:id` | Inicio (tablero) |
| `/ventas` · `/ventas/nueva` · `/ventas/:saleId` · `/ventas/historica` | Historial · Nueva venta · Detalle · Captura histórica (admin) |
| `/inventario` · `/inventario/productos/:productId` · `/inventario/movimientos` | Catálogo · Detalle de producto · Movimientos |
| `/predicciones` | Estimaciones |
| `/importaciones` · `/nueva` · `/:importId` · `/calidad-datos` | Historial · Importación por pasos · Detalle · Calidad de datos (admin) |
| `/configuracion/general` · `/equipo` · `/horario` | Datos del negocio · Equipo y permisos · Horario y calendario (admin) |

Cambiar de negocio conserva la sección (`/app/3/ventas` → `/app/5/ventas`).
Negocio suspendido o vencido: se muestra un aviso y solo la cuenta personal.

## Consola — `/admin`

```
IntelliStock [CONSOLA]
PLATAFORMA Resumen · Negocios · Invitaciones
SISTEMA    Trabajos de predicción · Auditoría
```

Rutas: `/admin`, `/admin/negocios`, `/admin/negocios/:id`, `/admin/invitaciones`,
`/admin/trabajos`, `/admin/auditoria`. Acento dorado y barra superior con borde
dorado para distinguirla. No usa ni requiere un negocio.

## Cuenta — `/cuenta`

Perfil · Seguridad (contraseña, sesiones) · Preferencias (tema) · Mis negocios.
Accesible desde el menú de perfil en cualquier entorno, sin negocio activo.

## Acceso

`/login`, `/activar?invite=…` (los enlaces antiguos `/?invite=…` redirigen).

## Menú de perfil

Mi perfil · Seguridad · Preferencias · (Ir a mi negocio | Consola de plataforma,
según entorno y permisos) · Cerrar sesión.

## Decisiones

- Sin notificaciones, reportes ni ayuda en la navegación: no hay funcionalidad real.
- «Mi negocio» desapareció: sus datos están en Configuración → General y en Inicio.
- Integrantes y Calendario pasaron a Configuración; la cobertura histórica pasó a
  Importaciones → Calidad de datos.
- Subnavegación con enlaces (no pestañas) cuando cada sección es una ruta.
