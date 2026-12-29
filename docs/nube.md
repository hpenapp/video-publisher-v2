# Llevar el Centro de publicación a la nube

La aplicación se diseñó con **puertos** (interfaces) para que cada pieza local tenga un reemplazo en la nube sin tocar el dominio ni la interfaz. Hoy no se implementa ninguno: esto es el mapa de qué sustituir.

| Pieza local | Puerto | Reemplazo en la nube | Qué hay que hacer |
|---|---|---|---|
| SQLite (`node:sqlite`) | `Almacen` (`src/server/puertos/almacen.ts`) | **PostgreSQL** | Un adaptador nuevo en `src/server/almacen/` que implemente el puerto. El SQL es portable; la batería `tests/integracion/almacen.contrato.ts` es reutilizable: se ejecuta contra el adaptador nuevo y debe pasar entera. Las migraciones de `migraciones.ts` se traducen una a una. |
| Carpeta de contenido en disco | `AlmacenMedios` (`src/server/puertos/medios.ts`) | **S3 / Cloudflare R2** | Un adaptador que lea por clave de objeto, calcule hash y sirva `Range`. La subida a las redes necesita el archivo: descargarlo a un temporal o transmitirlo en trozos. |
| Sesión por clave compartida (`VP_ACCESO_CLAVE`) | `ProveedorSesion` (`src/server/puertos/sesion.ts`) | **OIDC** (Google, Microsoft, Auth0…) | Un proveedor que valide el token/cookie del IdP y devuelva la identidad del usuario (`identificar(req)`). |
| Variables de entorno de Windows | `LectorEntorno` (`src/server/puertos/entorno.ts`) | Gestor de secretos del proveedor | Un lector que consulte el gestor de secretos; `ocultar()` sigue protegiendo logs y errores. |
| Trabajador en el mismo proceso | `trabajador.ts` | Cola externa (opcional) | Mientras haya una sola instancia, el trabajador en serie basta. Con varias instancias hace falta un candado distribuido o una cola. |

## Antes de exponerla a Internet

- Servir por **HTTPS** (proxy inverso): hoy la LAN va en HTTP sin cifrar y por eso solo se recomienda en red doméstica de confianza.
- Poner `VP_HOSTS_PERMITIDOS` con el dominio público y revisar la CSP (`src/server/app.ts`).
- Revisar el límite de intentos de acceso y la duración de la sesión.
- Una sola instancia con un solo escritor: el candado `servidor.lock` es de archivo local y no sirve entre máquinas.
- La carpeta `data/` (base, respaldos) deja de existir como tal: su equivalente es PostgreSQL con respaldos del proveedor.

La interfaz no cambia: solo habla con `/api/*` y `/media/*`.
