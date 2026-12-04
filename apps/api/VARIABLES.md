# Variables de entorno de la API

La configuración se lee de `apps/api/src/config.ts`. Aquí no hay valores reales: las credenciales se
inyectan en el despliegue (Secret Manager) y nunca se confirman. Si una variable es inválida, el
proceso termina nombrando solo la variable, nunca su valor.

## Existentes

| Variable | Por defecto | Para qué sirve |
| --- | --- | --- |
| `APP_ENV` | `local` | Ambiente: `local`, `test`, `staging` o `production`. En `staging` y `production` se exige TLS hacia la base. |
| `APP_VERSION` | `desconocida` | Versión que informa `/version`. |
| `COMMIT_SHA` | `desconocido` | Commit que informa `/version`. |
| `PORT` | `8080` | Puerto de escucha (1 a 65535). |
| `LOG_LEVEL` | `info` | Nivel de registro: `fatal`, `error`, `warn`, `info`, `debug`, `trace` o `silent`. |
| `IDP_PROYECTO` | sin valor (obligatoria) | Identificador del proyecto de Identity Platform; de él salen el emisor y la audiencia de los tokens de persona. |
| `PGHOST` | sin valor (obligatoria) | Servidor de PostgreSQL. |
| `PGPORT` | `5432` | Puerto de PostgreSQL. |
| `PGDATABASE` | sin valor (obligatoria) | Base de datos. |
| `PGUSER` | sin valor (obligatoria) | Rol de la API (sin `BYPASSRLS`). |
| `PGPASSWORD` | sin valor (obligatoria) | Contraseña del rol; viene de un secreto, nunca del código. |
| `PGSSLMODE` | `require` | `require` o `disable`; `disable` solo en local y pruebas (se rechaza en `staging` y `production`). |

## Borde de la API (bloque 20)

| Variable | Por defecto seguro | Para qué sirve |
| --- | --- | --- |
| `APPCHECK_MODO` | `apagado` | `apagado` no verifica; `observar` verifica y registra el resultado (`valido`, `ausente`, `invalido`) sin bloquear ni guardar el token; `exigir` responde 401 sin un token válido, antes de verificar la identidad. `production` rechaza `apagado`. Plan: `observar` en `staging` primero. |
| `APPCHECK_PROYECTO_NUMERO` | sin valor | Número (solo dígitos, no el identificador) del proyecto de Google Cloud; de él salen el emisor y la audiencia de App Check. Obligatoria si el modo no es `apagado`. |
| `APPCHECK_APP_IDS` | sin valor | Identificadores de las apps web admitidas (la reclamación `sub`), separados por comas. Obligatoria si el modo no es `apagado`. |
| `LIMITES_TASA` | `activo` | `activo` aplica el límite por IP (en memoria) y los cupos por persona, empresa y decisiones (en PostgreSQL); `apagado` los desactiva (solo para pruebas o emergencias). |
| `IP_SALTOS_PROXY` | `1` | Cantidad de proxies propios que añaden una entrada a `X-Forwarded-For` (0 a 3). La IP del cliente es la entrada `largo - saltos`. |

**Advertencia sobre `IP_SALTOS_PROXY`:** debe igualar los saltos reales entre el cliente y la API. Con
Cloud Run directo vale 1; detrás de Firebase Hosting probablemente vale 2, pero **hay que verificarlo
en staging** antes de fiarse. Un valor menor al real agrupa a todos los clientes bajo la IP del
proxy (un atacante bloquearía a todos); uno mayor toma una entrada que el cliente puede escribir
(evade el límite).
