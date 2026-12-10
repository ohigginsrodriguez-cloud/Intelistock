# Matriz de permisos

Fuente de verdad: `backend/security/permissions.py` (política) y
`backend/security/dependencies.py` (aplicación en cada ruta). La interfaz oculta
lo que no corresponde, pero **toda** decisión la toma el backend.

## Perfiles

| Perfil | Dónde vive | Alcance |
| --- | --- | --- |
| Operador (`usuario`) | Membresía de un negocio | Ese negocio |
| Administrador (`administrador`) | Membresía de un negocio | Ese negocio |
| Administración de plataforma | `usuarios.es_admin_plataforma` | Consola `/admin`; **no** concede acceso a datos de negocios |

Un rol de negocio nunca concede acceso de plataforma, y el acceso de plataforma
nunca concede acceso a ventas o inventario de un negocio: para operar un negocio
se necesita una membresía en él. El privilegio de plataforma solo se cambia en el
servidor (`manage_platform_admins.py`), con auditoría.

## Operaciones de negocio

| Operación | Operador | Administrador | Permiso backend |
| --- | :---: | :---: | --- |
| Ver inicio, productos, movimientos, ventas, detalle, predicciones, horario | Sí | Sí | `CONSULTAR` |
| Exportar ventas | Sí | Sí | `CONSULTAR` |
| Registrar venta actual | Sí | Sí | `OPERAR` |
| Consultar el resultado de una venta propia por su clave | Sí (solo las suyas) | Sí (solo las suyas) | `CONSULTAR` + autoría |
| Crear/editar productos, entradas, ajustes, bajas | No | Sí | `ADMINISTRAR` |
| Anular venta actual | No | Sí | `ADMINISTRAR` |
| Captura histórica e importaciones | No | Sí | `ADMINISTRAR` |
| Calidad de datos y confirmación de días | No | Sí | `ADMINISTRAR` |
| Horario semanal y excepciones | No | Sí | `ADMINISTRAR` |
| Actualizar predicciones y ver su trabajo | No | Sí | `ADMINISTRAR` |
| Datos generales del negocio | No | Sí | `ADMINISTRAR` |
| Equipo: agregar, cambiar perfil, retirar; ver bitácora | No | Sí | `GESTIONAR_USUARIOS` |

Reglas adicionales del equipo: nadie cambia su propio perfil ni se retira a sí
mismo, y el backend impide dejar el negocio sin administradores.

Un negocio suspendido o vencido rechaza todas sus operaciones (403) para todos
los perfiles; la cuenta personal sigue disponible.

## Operaciones de plataforma (`/plataforma/*`)

| Operación | Administración de plataforma | Otros |
| --- | :---: | :---: |
| Resumen, negocios, detalle (sin datos operativos) | Sí | No |
| Cambiar suscripción, suspender/reactivar | Sí | No |
| Crear, listar y revocar invitaciones | Sí | No |
| Ver trabajos de predicción y bitácora de plataforma | Sí | No |
| Conceder o revocar acceso de plataforma | Solo en servidor (CLI) | No |

Consultar el detalle de un negocio queda auditado como acceso administrativo.
No existe suplantación de usuarios.

## Cuenta personal (cualquier sesión)

Perfil, cambio de contraseña, cerrar otras sesiones y preferencias del
dispositivo. No depende de tener un negocio activo.
