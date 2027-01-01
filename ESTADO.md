# Estado de Gobernanza Contable

Estado vigente del proyecto. Se actualiza al cerrar cada bloque o fase; `CLAUDE.md` es estable y remite aquí (regla 6 de «Delegación entre agentes y costo»).

## Fases

Fases 0, 1, 2 y 3 terminadas (ver `docs/04-hoja-de-ruta.md`, `docs/06-cierre-fase-2.md` y `docs/07-cierre-fase-3.md`); la siguiente es la fase 4. Hay documentación, esquema con migración y prueba RLS en CI, contrato de API con tipos generados, el monorepositorio con la API (`/`, `/salud`, `/version` y, con identidad de personas, las rutas `/v1` de diseño, parámetros, ejecución, registro, integridad, gobernanza y bandeja), el cliente web, el motor de flujos y el paquete de Bolivia con sus semillas, la bitácora encadenada en la base, la imagen de contenedor, el pipeline de despliegue a `staging` y un prototipo de pantallas. En Google Cloud hay red propia con subredes privadas y cortafuegos, la VM de PostgreSQL con su respaldo cifrado, el depósito de respaldos, el repositorio de imágenes, las cuentas de despliegue con identidad federada e Identity Platform (correo y contraseña, y Google; alta solo por invitación), la app web de Firebase y App Check; el servicio `api` de Cloud Run lo crea el despliegue desde `main` y es público (con JWT, App Check y límites de tasa), y la web se publica en Firebase Hosting. Los recursos facturables son mínimos (centavos al mes) y el resto cae en el nivel gratuito.

## Pendientes menores de staging (anotados el 2026-12-23, dueño: sesión de Gobernanza Contable)

Ninguno afecta lo que está en vivo; Andres decidió dejarlos anotados.

- El reintento del token de App Check en el cliente web suma unos 2 s por petición si App Check falla siempre.
- `localhost:5173` sigue entre los referentes permitidos de la clave `gc-identidad-web-2`; quitarlo exige un `terraform apply` con el botón de Andres.
- El guion que registra el token de depuración de App Check no está versionado en el repositorio.
- Sin empresa elegida, las pantallas de diseño quedan en «Cargando…» (anotado el 2027-01-01 en el bloque de corrección; dueño: sesión de Gobernanza Contable, fase 4).
