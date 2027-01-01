# Google Cloud con nivel gratuito

La plataforma se despliega en Google Cloud usando solo el nivel gratuito permanente (*Always Free*) hasta que el uso real obligue a pagar. Este documento fija qué servicio cubre cada capa, sus límites y cuándo habrá que salir del nivel gratuito.

Los límites se tomaron de la [documentación oficial del nivel gratuito](https://docs.cloud.google.com/free), consultada el 20 de noviembre de 2026; las cifras de Cloud Run, Firebase Hosting y reCAPTCHA se reconfirmaron el 1 de enero de 2027. Google puede cambiarlos con 30 días de aviso.

## Estado del proyecto en Google Cloud

**Creado el 2026-11-20** con `infra/gcp/crear-proyecto.sh`.

| Dato | Valor |
| --- | --- |
| Identificador | `gobernanza-contable` |
| Estado | Activo, etiquetas `proyecto=gobernanza-contable` y `nivel=gratuito`, sin organización ni carpeta (como los demás proyectos de la cuenta) |
| Facturación | Cuenta de facturación secundaria de Andres (la principal rechazó el vínculo por cuota de proyectos agotada) |
| Presupuesto de alerta | «Gobernanza Contable - alerta nivel gratuito»: 1 USD, avisos al 50 %, 90 % y 100 %, filtrado a este proyecto |
| API habilitadas | Las 14 del guion, más las que Google habilita como dependencia (por ejemplo `oslogin`, `pubsub`, `servicenetworking`, `containerregistry`) |
| Recursos | Ninguno: sin instancias, discos, IP, servicios de Cloud Run, depósitos, bases ni repositorios de imágenes. Solo existe la red VPC `default`, que Google crea al habilitar Compute Engine y no tiene costo |

La red `default` trae reglas de cortafuegos que admiten SSH y RDP desde cualquier origen. No afectan mientras no haya máquinas, pero la fase 1 debe eliminarla o reemplazarla por una red propia en Terraform antes de crear la VM de PostgreSQL.

## Recursos de la fase 1, bloque 3 (red e identidad federada)

Plan aprobado por Andrés el 2026-11-23. **Aplicado el 2026-11-23**: 6 recursos de Terraform creados, red `default` borrada y un segundo `terraform plan` sin cambios. No hay roles concedidos a la identidad federada ni recursos facturables. Costo esperado: 0 USD.

| Recurso | Cómo se gestiona | Costo |
| --- | --- | --- |
| Depósito `gobernanza-contable-tfstate` (us-east1): acceso uniforme, sin acceso público, versiones (se conservan 10) | `infra/gcp/crear-estado-terraform.sh` | Unos KB dentro de los 5 GB gratuitos. Las versiones no actuales se cobran igual que la actual |
| Red `gc-red` y subred `gc-us-east1` (rango privado de `infra/terraform/base/variables.tf`, acceso privado a las API de Google) | `infra/terraform/base` | Sin costo: la página de precios de VPC no cobra por red ni por subred |
| Regla `gc-denegar-ingreso`: niega toda entrada | `infra/terraform/base` | Sin costo: «las reglas de cortafuegos de las VPC son sin coste económico» |
| Pool y proveedor `github` de identidad federada. Solo el repositorio `aab1-website/Gobernanza_Contable` en la rama `main`, sin roles hasta el bloque 5 | `infra/terraform/base` | Sin costo: «el uso de la API de gestión de identidades y accesos es totalmente sin coste» |
| Red `default` y sus 4 reglas (SSH y RDP abiertos) | Se borran con `infra/gcp/borrar-red-default.sh` | — |

Sin registros de flujo de VPC: cuestan 0,25 USD por GiB. La excepción `CKV_GCP_26` está en `.devsecops.yml` hasta el 2027-02-21.

**El nivel gratuito es por cuenta de facturación, no por proyecto.** En esa cuenta de facturación ya se usan unos 2,35 GB de Artifact Registry, de otros proyectos, frente a 0,5 GB gratuitos. Cualquier imagen de este proyecto costaría unos 0,10 USD por GB al mes. Por eso el repositorio de imágenes se decide en el bloque 5. Cloud Storage usa unos 100 MB de los 5 GB.

Fuentes, consultadas el 2026-11-23: cloud.google.com/iam/pricing, cloud.google.com/firewall/pricing, cloud.google.com/vpc/pricing, cloud.google.com/storage/pricing, cloud.google.com/artifact-registry/pricing y docs.cloud.google.com/free/docs/free-cloud-features.

## Condiciones del nivel gratuito

- Exige una cuenta de facturación activa, aunque no se cobre nada.
- Los límites son mensuales y no se acumulan.
- Lo que exceda el límite se cobra a tarifa normal. Un presupuesto solo avisa; no detiene el gasto.
- Cómputo y almacenamiento gratuitos solo existen en tres regiones: `us-east1`, `us-central1` y `us-west1`.

**Región elegida: `us-east1` (Carolina del Sur)**, la más cercana a Bolivia de las tres.

## Servicio por capa

| Capa | Servicio | Límite gratuito mensual | Uso previsto |
| --- | --- | --- | --- |
| API | Cloud Run, facturación por solicitud | 2 millones de solicitudes; 180.000 vCPU-segundo; 360.000 GiB-segundo; 1 GiB de salida dentro de Norteamérica (sumados por cuenta de facturación, que comparte otros proyectos) | Un servicio, escala a cero |
| Base de datos | PostgreSQL 16 en una VM e2-micro de Compute Engine | 1 VM e2-micro; 30 GB de disco estándar; 1 GB de salida | Única instancia, con seguridad a nivel de fila |
| Evidencias | Cloud Storage regional | 5 GB; 5.000 operaciones clase A; 50.000 clase B | Archivos adjuntos de cada acción |
| Cliente web | Firebase Hosting (elegido en la fase 3) | 10 GB de almacenamiento; transferencia de 360 MB por día o 10 GB al mes, según la fuente (ver «Recursos de la fase 3»); por encima, 0,026 USD por GB almacenado y 0,15 USD por GB transferido | Activos estáticos de la SPA, con la API reescrita en el mismo origen |
| Secretos | Secret Manager | 6 versiones activas; 10.000 accesos | Credenciales de base de datos y claves |
| Imágenes | Artifact Registry | 0,5 GB | Una imagen de la API; borrar versiones antiguas |
| Compilación | Cloud Build | 2.500 minutos | Canalización de integración y despliegue |
| Registros | Cloud Logging | 50 GiB por proyecto | Registros de aplicación y de seguridad |
| Identidad | Identity Platform | Nivel 1 (correo, contraseña, Google): 0 USD hasta 50.000 personas activas al mes por cuenta de facturación; nivel 2 (OIDC o SAML): 50 por proyecto; SMS: 10 al día y luego por mensaje (Bolivia 0,14 USD) | Correo y contraseña e inicio con Google; sin SMS |

## Lo que el nivel gratuito no cubre y cómo se sustituye

| Pieza del plan original | Situación | Sustituto sin costo | Consecuencia |
| --- | --- | --- | --- |
| PostgreSQL gestionado (Cloud SQL) | Sin nivel gratuito permanente; solo prueba de 30 días | PostgreSQL en la VM e2-micro | Respaldos, parches y disponibilidad quedan a cargo propio |
| Redis gestionado (Memorystore) | No figura en el nivel gratuito | Caché en memoria del proceso y límites de tasa en una tabla de PostgreSQL | Suficiente con una sola instancia de la API |
| Balanceador y Cloud Armor | De pago | Dominio y TLS propios de Cloud Run; límites de tasa en la aplicación | Sin WAF gestionado |
| Conector de VPC sin servidor | De pago | Salida directa de Cloud Run a la VPC (Direct VPC egress, sin conector) | Resuelta (2026-11-26): el tráfico a recursos de la misma región no se cobra; solo se cobran los conectores, que no se usan |
| IP externa de la VM | La página del nivel gratuito no la menciona | Resuelta (2026-11-25): sin IPv4 pública; IPv6 externa solo de salida, sin cargo (cloud.google.com/vpc/network-pricing) | Las actualizaciones de seguridad se instalan por IPv6; las reglas niegan toda entrada y la administración va por el túnel de IAP |

## Recursos de la fase 1, bloque 4

VM `gc-postgres-1` con PostgreSQL 16, depósito de respaldos cifrados y clave de cifrado. Fuentes consultadas el 2026-11-25; los precios se verifican de nuevo antes de aplicar.

| Pieza | Costo mensual | Fuente |
| --- | --- | --- |
| VM e2-micro, disco estándar de 30 GB y 1 GB de salida | 0 USD (nivel gratuito, `us-east1`) | cloud.google.com/free |
| IPv6 externa de la VM (solo salida) | 0 USD: no se cobra por los intervalos IPv6 externos de las VM | cloud.google.com/vpc/network-pricing |
| IAP para administrar por túnel | 0 USD | cloud.google.com/iap |
| Depósito de respaldos (STANDARD, `us-east1`) | 0 USD dentro de los 5 GB gratuitos; los respaldos caducan a los 35 días | cloud.google.com/free |
| Secret Manager, una versión activa (clave privada de age) | ≈ 0,06 USD; el gratuito de 6 versiones por cuenta de facturación ya está usado | cloud.google.com/secret-manager/pricing |
| GitHub Actions (vigilancia diaria) | 0 USD (minutos del plan Team) | docs.github.com/billing |
| **Total esperado** | **≈ 0,06 USD** | |

Seguridad y operación de la VM (bloque 4):

- **Salida IPv6 solo web:** el cortafuegos permite tcp 80 y 443 desde la VM y niega el resto de la salida IPv6. Toda la entrada, por IPv4 e IPv6, está negada; solo entra SSH desde el rango de IAP.
- **Clave de cifrado fija:** todo usa la versión 1 del secreto, nunca `latest`. La VM puede agregar versiones (`secretVersionAdder`) porque crea la 1 en su primer arranque; una versión agregada después nunca se utiliza. `respaldo.json` registra la versión con la que se cifró.
- **Auditoría:** registros de acceso a datos de Cloud Storage (lectura y escritura) y de lectura de Secret Manager, dentro de los 50 GiB gratuitos de Cloud Logging con este volumen.
- **Protección contra borrado:** la VM tiene `deletion_protection`; el depósito y el secreto, `prevent_destroy` (y el secreto, `deletion_protection`).
- **Intercambio:** zram (comprimido, en memoria), sin archivo de intercambio en disco.
- **Actualizaciones:** unattended-upgrades instala las de seguridad y reinicia la VM a las 09:30 UTC si hace falta, fuera de la ventana del respaldo (07:00 UTC); la prueba de restauración se lanza al terminar bien el respaldo.
- **Editar los guiones de la VM:** `infra/vm/*.sh` viajan en los metadatos de la instancia. Un `apply` los actualiza al instante, pero surten efecto en la VM al reiniciarla (el guion de arranque los reinstala en cada arranque).
- **Riesgo aceptado:** si la vigilancia de GitHub deja de correr, la única señal es que falte su comentario semanal de los lunes en el issue `vigilancia-respaldos`.

Alternativas descartadas por costo: Cloud NAT ≈ 4,7 USD (1,02 de pasarela, 3,65 de IP y 0,045 por GiB), Cloud KMS 0,06 USD por clave y Cloud Scheduler (su gratuito de 3 trabajos ya está usado en la cuenta; por eso los respaldos usan temporizadores de la VM).

## Recursos de la fase 1, bloque 5

API en Cloud Run con despliegue automático. Plan aprobado por Andrés el 2026-11-26. Fuentes consultadas el 2026-11-26 (cloud.google.com/run/pricing, cloud.google.com/artifact-registry/pricing, cloud.google.com/secret-manager/pricing).

**Un solo proyecto hace de staging.** `gobernanza-contable` es el ambiente `staging` (`produccion: false`, modo B0 permanente) hasta la fase 7. Es un desvío del estándar, que pide un proyecto por ambiente: un segundo proyecto no sería gratuito porque la VM e2-micro gratuita es una por cuenta de facturación. Al abrir la producción real (Cloud SQL y la primera empresa) habrá un proyecto propio y el paso al modo B (licencias) o a repositorio público, porque B0 se limita a 30 días.

| Pieza | Costo mensual | Fuente |
| --- | --- | --- |
| Cloud Run (solicitudes, CPU y memoria) | ≈ 0 USD. Gratuito: 2 millones de solicitudes y 180.000 vCPU-s, **sumados por cuenta de facturación** (novutienda-stg ya tiene 14 servicios en la misma cuenta). Escala a cero | cloud.google.com/run/pricing |
| Salida a la VPC hacia la VM (Direct VPC egress) | 0 USD: el tráfico a recursos de la misma región no se cobra; solo se cobran los conectores, que no se usan | cloud.google.com/run/pricing |
| Artifact Registry, 6 versiones (3 publicaciones: la imagen y su firma; unos 0,15 GB por imagen) | ≈ 0,05 USD (0,10 USD por GB al mes; el gratuito de la cuenta, 0,5 GB, ya está agotado) | cloud.google.com/artifact-registry/pricing |
| Secret Manager, contraseña del rol `api` | ≈ 0,06 USD (el gratuito de la cuenta ya está agotado) | cloud.google.com/secret-manager/pricing |
| GitHub Environments y Actions | 0 USD (plan Team, repositorio privado) | docs.github.com/billing |
| **Total esperado** | **≈ 0,11 USD** | El presupuesto de 1 USD sigue avisando |

No se habilita `containerscanning.googleapis.com`: el escaneo de Artifact Analysis es de pago; la imagen se escanea con Trivy en el CI.

Lo que crea `infra/terraform/base/api.tf`: el repositorio de imágenes `apps` (etiquetas inmutables; conserva las 6 versiones más recientes, y cada publicación crea 2: la imagen y su firma), la subred `gc-us-east1-run` (rango privado de `infra/terraform/base/variables.tf`, IPv4, acceso privado a las API de Google), la regla `gc-permitir-run-postgres` (tcp 5432 desde esa subred hacia la VM), las cuentas `api-runtime`, `deploy-staging` y `dast-staging`, el secreto `gc-clave-api` (sin versión: la crea la VM) y la identidad federada de las cuentas de despliegue y del DAST. En `base_datos.tf`, la IP interna de la VM pasa a ser una dirección reservada (`gc-postgres-1-interna`) para que `PGHOST` no cambie; la VM no se recrea. El servicio de Cloud Run lo crea el despliegue, no Terraform.

Seguridad del bloque:

- **Servicio privado.** Sin invocación pública hasta el bloque 6 (identidad): el despliegue pasa `--no-allow-unauthenticated`; sobre el servicio existente gcloud intenta `setIamPolicy`, que `run.developer` no tiene, y solo avisa (no se amplía IAM); el paso «Verificar que el servicio no es público (CR-03)» falla si la política incluye `allUsers` o `allAuthenticatedUsers` o si la verificación de IAM del invocador está desactivada. La prueba de humo comprueba además que una petición sin token recibe 401 o 403, y obtiene su id_token de `dast-staging`, que tiene `run.invoker` solo sobre el servicio `api` (permiso en el propio servicio; un permiso de proyecto condicionado al nombre del recurso no se aplica a la invocación) y ningún otro permiso.
- **`deploy-staging`:** `run.developer` (no `run.admin`: el despliegue no puede cambiar la política IAM del servicio; `--no-allow-unauthenticated` solo deja un aviso; incluye `run.services.getIamPolicy`, solo lectura), `artifactregistry.writer` solo sobre `apps` y `iam.serviceAccountUser` solo sobre `api-runtime`. Direct VPC egress en el mismo proyecto no exige más: la documentación de Cloud Run (consultada el 2026-11-27) pide a quien despliega solo `run.developer` e `iam.serviceAccountUser`, y el agente de servicio de Cloud Run ya trae `roles/run.serviceAgent` con los permisos de red.
- **Identidad federada:** la condición del proveedor exige `assertion.ref == 'refs/heads/main'` y admite exactamente 4 `sub`: `main` y `environment:staging`, cada uno en formato clásico e inmutable. El Environment `staging` de GitHub solo admite despliegues desde `main` y se crea antes de aplicar la ampliación. Un pull request no se autentica. `deploy-staging` solo la asumen esos 4 `sub`; `dast-staging`, solo los 2 de `main`.
- **Riesgo aceptado:** las variantes `ref:refs/heads/main` de `deploy-staging` sirven a cualquier workflow futuro en `main` con `id-token: write`, no solo a los jobs de construcción. Lo mitiga la protección de `main` (todo cambio pasa por un PR con `compuerta-pr`) y se revisa cada vez que se agregue un workflow.
- **Base de datos:** PostgreSQL escucha también en la IP interna (arranca después de `network-online.target` y el guion comprueba con `ss` que escucha en `<IP>:5432`, y reinicia si no); `pg_hba` solo admite `hostssl gobernanza api` desde la subred de Cloud Run, TLS 1.2 como mínimo y registro de cada conexión y desconexión. El rol `api` no es superusuario, no salta la seguridad a nivel de fila, es miembro de `app` y tiene tope de 20 conexiones (2 revisiones a la vez × 2 instancias × 4 conexiones = 16; `max_connections` es 30). Su contraseña la genera la VM y es la versión 1 de `gc-clave-api`; nunca pasa por Terraform ni por argumentos. El pool usa SCRAM con vinculación de canal y cada transacción de la API fija `app.empresa_id`, `app.usuario_id` y `app.rol_plataforma` (vacío) y ejecuta `RESET ALL` antes de devolver la conexión.
- **Imagen y construcción:** se compila con `load`, se escanea con Trivy y se le saca el SBOM antes de publicarla; se publica esa misma imagen con la etiqueta `SHA-RUN_ID-INTENTO` (así repetir la ejecución no choca con las etiquetas inmutables) y se despliega por digest tras `cosign verify` con la identidad exacta del workflow (`workflow_ref`) y su commit. Un PR compila y escanea sin autenticarse ni publicar, y `compuerta-pr` exige `construir`. La calidad de Node exige cobertura mínima de 70 % con vitest. El humo exige 200 en `/salud` (`salud_obligatoria: true`).
- **TLS hacia la base: `sslmode=require`.** Cifra, pero no verifica el certificado autofirmado de la VM. Decisión vigente hasta la fase 7, cuando Cloud SQL permita verificación completa con CA propia.
- **Firma de la imagen:** cosign sin clave (Rekor, el registro público de transparencia, mostrará el nombre del repositorio, el workflow y el commit; ni el código ni la imagen se publican).
- **Diferidos:** PgBouncer (el pool en proceso y el tope de instancias bastan), Binary Authorization (exige KMS) y el trabajo de Cloud Run para las migraciones, que siguen manuales por IAP.
- **Reglas de nombres:** `/healthz` no se usa porque Cloud Run reserva en `*.run.app` las rutas que terminan en «z»; la salud es `/salud`.

Variables y secretos de GitHub (nombres exactos; los valores no están en el repositorio). La tabla refleja el estado tras la fase 3; los de Firebase y App Check se explican en «Recursos de la fase 3».

| Nombre | Tipo | Valor |
| --- | --- | --- |
| `GCP_WIF_PROVIDER` | Secreto | Salida `wif_provider` de Terraform |
| `GCP_SA_DEPLOY_STAGING` | Secreto | Salida `cuenta_servicio_deploy_staging` |
| `GCP_SA_DAST_STAGING` | Secreto | Salida `cuenta_servicio_dast_staging` |
| `IDP_API_KEY` | Secreto | Clave web de Identity Platform. Era una variable; GitHub imprimía su valor en la cabecera del paso, por eso pasó a secreto y se rotó (2026-12-10). La fija `crear-usuario-prueba.sh` |
| `PRUEBA_IDENTIDAD_CLAVE_STAGING` | Secreto | Contraseña de la persona de prueba de `prueba-identidad` |
| `APPCHECK_DEBUG_TOKEN_STAGING` | Secreto | Token de depuración de App Check para `prueba-identidad` con el modo `exigir`. Aún no existe: se crea en el paso 10 del plan de la fase 3 |
| `PRUEBA_IDENTIDAD_CORREO` | Variable | Correo de la persona de prueba (dominio `.invalid`) |
| `GCP_REGION` | Variable | `us-east1` |
| `ARTIFACT_REGISTRY_REPO` | Variable | `apps` |
| `CLOUD_RUN_SA_STAGING` | Variable | Salida `cuenta_servicio_api_runtime` |
| `CLOUD_RUN_SECRETS` | Variable | `PGPASSWORD=gc-clave-api:1` |
| `CLOUD_RUN_MAX_INSTANCES` | Variable | `2` |
| `PGHOST_STAGING` | Variable | Salida `ip_interna_postgres` |
| `HEALTH_PATH` | Variable | `/salud` |
| `NODE_VERSION` | Variable | `24` |
| `TERRAFORM_VERSION` | Variable | Versión de Terraform del CI (si falta, usa `~> 1.13`) |
| `FIREBASE_WEB_APP_ID` | Variable | Identificador de la app web de Firebase (salida de Terraform). Es también la lista `APPCHECK_APP_IDS` de la API |
| `RECAPTCHA_SITE_KEY` | Variable | Clave de sitio de reCAPTCHA Enterprise (salida de Terraform; pública) |
| `APPCHECK_MODO_STAGING` | Variable | `observar` desde el despliegue de la fase 3; pasa a `exigir` a partir del 2026-12-18. El despliegue rechaza `apagado` con la API pública |
| `APPCHECK_PROYECTO_NUMERO` | Variable | Número del proyecto (solo dígitos; de él salen el emisor y la audiencia de App Check) |
| `IP_SALTOS_PROXY_STAGING` | Variable | Entradas que añaden los proxies propios a `X-Forwarded-For` (0 a 3). Hoy `1`; se mide detrás de Hosting (pendiente con dueño) |
| `FIREBASE_DEPLOY_ONLY` | Variable | `hosting`: `firebase.json` solo declara Hosting y el despliegue falla cerrado con otro valor |
| Environment `staging` | Entorno | Solo despliegues desde `main` |

Las variables de la API (`APPCHECK_MODO`, `APPCHECK_PROYECTO_NUMERO`, `APPCHECK_APP_IDS`, `LIMITES_TASA`, `IP_SALTOS_PROXY`, entre otras) están en `apps/api/VARIABLES.md`; el despliegue las toma de las variables de arriba.

## Recursos de la fase 1, bloque 6 (identidad de personas)

Plan aprobado por Andrés el 2026-11-27 (Identity Platform, API privada, correo y contraseña e inicio con Google). **Aplicado el 2026-11-27**: 5 recursos de Terraform creados y un segundo `terraform plan` sin cambios. Costo esperado: 0 USD.

Precios leídos el 2026-11-27 en https://cloud.google.com/identity-platform/pricing: nivel 1 (correo, teléfono, anónimo y redes sociales, Google incluido) 0 USD hasta 50.000 personas activas al mes y luego 0,0055 USD; nivel 2 (OIDC y SAML) 50 gratis y luego 0,015 USD; SMS por mensaje, 10 al día gratis. La cuota del nivel 1 se cuenta por cuenta de facturación y se comparte con los otros proyectos de esa cuenta que usan la API (hoy, con uso mínimo). TOTP requiere Identity Platform (https://firebase.google.com/docs/auth/web/totp-mfa) y no se cobra.

| Recurso | Dónde | Detalle |
| --- | --- | --- |
| Identity Platform | `infra/terraform/base/identidad_personas.tf` | Correo con contraseña; alta y baja desde el cliente desactivadas; sin teléfono ni anónimo; MFA habilitado solo con TOTP; dominios autorizados `<proyecto>.firebaseapp.com` y `<proyecto>.web.app` (`localhost` se quitó el 2026-12-23); registro de cada petición en Cloud Logging (dentro de los 50 GiB) |
| Política de contraseñas y protección contra la enumeración | `infra/gcp/configurar-identidad.sh` | 12 caracteres o más con mayúscula, minúscula y número (ENFORCE). El proveedor de Terraform 8.11 no los admite |
| Proveedor `google.com` | `infra/gcp/configurar-identidad.sh --google` | Cliente OAuth web creado por Andrés en la consola (pantalla de consentimiento con `openid`, `email` y `profile`); su secreto no pasa por Terraform ni queda en el estado |
| Clave de API `gc-identidad-web` | `identidad_personas.tf` | Restringida a `identitytoolkit` y `securetoken` (en la fase 3 se agregó `firebaseappcheck`). Es un identificador público; la restricción por referente está preparada y apagada (`clave_web_con_referentes`, ver «Recursos de la fase 3») |
| Retiro de `roles/editor` de la cuenta por defecto de Compute | `identidad_personas.tf` | Nada la usa; reduce quién podría firmar tokens personalizados |
| Persona y «Empresa de prueba» | `infra/gcp/crear-usuario-prueba.sh` | Solo datos ficticios en staging, para el job `prueba-identidad` |

Notas de operación:

- **Proyecto de cuota.** La API de Identity Platform rechaza credenciales de usuario sin proyecto de cuota: Terraform se corre con `USER_PROJECT_OVERRIDE=true GOOGLE_BILLING_PROJECT=gobernanza-contable`, y los guiones envían `x-goog-user-project`.
- **Sin `sms_region_config`.** La API no guarda una lista de permitidos vacía y dejaba una diferencia perpetua. Ningún SMS puede salir porque el teléfono está apagado y el único segundo factor es TOTP; los dos están declarados en Terraform.
- **API privada (hasta la fase 3).** Cloud Run exigía `run.invoker`; el token de Google viaja en `X-Serverless-Authorization` y el de la persona en `Authorization`. La fase 3 la abrió a internet (ver «Recursos de la fase 3»); los llamadores de los guiones y del CI siguen enviando el token de Google.
- **Resuelto en la fase 2:**
  - La empresa activa se valida en la misma transacción de cada ruta: `enTransaccionDeEmpresa` es la única puerta para fijarla.
  - Decidir exige un TOTP de 12 horas o menos. Se probó en staging con TOTP real: 403 sin TOTP.
  - El dueño de `usuario_por_sub` es el rol `gc_definidor`, sin login (migración 0003).
  - La invitación de personas y el alta de empresas son guiones del repositorio (`infra/gcp/invitar-persona.sh`, `alta-empresa.sh`) que corre Claude con el botón de Andrés; no hay ruta de administración en la API ni permisos de IAM para crear cuentas desde Cloud Run.
  - `REVOKE TEMPORARY` en vigor en staging: ni `public` ni `app` crean tablas temporales.
- **Resuelto en la fase 3:** la API se abrió a internet con App Check y límites de tasa por IP, persona, empresa y decisiones, y el TOTP se enrola desde el cliente web (pantalla «Cuenta»).
- **Sigue pendiente:**
  - Cloud SQL antes de cargar datos reales (fase 7).
  - Anclaje externo de la última huella de la bitácora (producción).
  - Los pendientes de la fase 3 con dueño están en `docs/07-cierre-fase-3.md`.

## Recursos de la fase 3 (cliente web y API pública)

Plan aprobado por Andrés el 2026-12-03 (decisiones D-c, D-c2 y D-c3, todas en su opción a). Costo esperado: 0 USD. Las cifras y las fuentes de abajo son las del plan, consultadas el 2026-12-03; lo que se comprobó en staging lleva su fecha.

| Pieza | Dónde | Costo y límite | Fuente |
| --- | --- | --- | --- |
| Firebase Hosting, sitio `gobernanza-contable.web.app` (sin dominio propio) | `firebase.json`; despliegue del componente `web` de `.devsecops.yml` | 10 GB de almacenamiento (por encima, 0,026 USD por GB). Transferencia: 360 MB por día en la página de precios y 10 GB al mes en la guía de cuotas (las dos fuentes se contradicen; confirmado de nuevo el 2027-01-01, se planifica con el límite menor, 360 MB por día); por encima, 0,15 USD por GB | firebase.google.com/pricing y firebase.google.com/docs/hosting/usage-quotas-pricing |
| Reescritura `/v1/**` → Cloud Run `api` | `firebase.json` | Una solicitud reescrita tiene un límite de 60 s. Misma región (`us-east1`), sin CORS | firebase.google.com/docs/hosting/full-config y firebase.google.com/docs/hosting/cloud-run |
| App Check con reCAPTCHA Enterprise | `infra/terraform/base/cliente_web.tf` | 10.000 evaluaciones al mes gratis **por organización**; con facturación, de 10.001 a 100.000 se cobran 8 USD fijos, y sobre 100.000, 1 USD por cada 1.000. La documentación no dice cómo se cuenta un proyecto sin organización (este no tiene nodo padre): se confirma en la primera factura. Cada renovación del token de App Check crea una evaluación; con el TTL de 3.600 s son unas 2 por hora y sesión abierta | docs.cloud.google.com/recaptcha/docs/billing-information y docs.cloud.google.com/recaptcha/docs/compare-tiers |
| App Check verificado en la API | `apps/api/src/app-check.ts` | 0 USD (verificación local con el JWKS público) | firebase.google.com/docs/app-check/custom-resource-backend |
| API pública (`allUsers` como invocador) | `infra/terraform/base/api_publica.tf` | Cloud Run: 2 millones de solicitudes, 180.000 vCPU-s y 360.000 GiB-s gratis, **compartidos por la cuenta de facturación**. Ver el peor caso abajo | cloud.google.com/run/pricing |
| Límites de tasa | `apps/api/src/limites.ts`, `consumir_cupos` | 0 USD; una consulta más a PostgreSQL por solicitud autenticada (se vigila la latencia de `/salud` en la e2-micro) | — |

**Reescritura de Hosting en `us-east1`.** La documentación de Firebase la admite y un informe de usuario decía lo contrario («Cloud Run region is not supported»). Se resolvió probando: el 2026-12-11 se publicó un canal temporal de vista previa (`prueba-f3`, vence el 2026-12-18) y la reescritura se aceptó; la API, todavía privada entonces, respondió 403. Quedó comprobado también que la CSP y las cabeceras llegan completas, que `/` y `/index.html` van con `no-cache`, que los activos son `immutable` y que la página carga sin violaciones de CSP. Hosting impone además su propio HSTS en `web.app` (`max-age=31556926; includeSubDomains; preload`), que reemplaza al de `firebase.json`. Alternativa descartada: API Gateway delante del Cloud Run privado (2 millones de llamadas gratis por cuenta y luego 3 USD por millón, más la salida por GB, 0,105 USD en Norteamérica; segundo contrato OpenAPI 2.0 y App Check igual en la API) y la API pública directa en `run.app` con CORS.

**API pública y su peor caso de costo.** Con `max-instances=2`, dos instancias ocupadas todo el mes consumirían unos 5,18 millones de vCPU-s frente a 180.000 gratis. A la tarifa publicada (0,000024 USD por vCPU-s y 0,0000025 USD por GiB-s, confirmada el 2027-01-01 en cloud.google.com/run/pricing), el cómputo saturado ronda 126 USD en 30 días (130 en 31). A eso se suma lo que `max-instances` no acota: 0,40 USD por millón de solicitudes (también las que reciben 429) y 0,12 USD por GiB de salida. Cada 100 solicitudes por segundo sostenidas suman unos 118 USD al mes, y a 1.000 por segundo el total ronda 1.300 USD si nadie corta el ataque (estimación, no cifra oficial). El tope de la revisión es 2 y el del servicio 20: rige el menor, pero mientras dos revisiones reciben tráfico pueden correr 4 instancias. El presupuesto de 1 USD solo avisa. Mitigaciones: JWT verificado, App Check, límites de tasa y `max-instances`. Para cerrarla basta un `apply` con `api_publica=false` (un minuto) y `acceso: iam` en el manifiesto.

**Cómo aplicar Terraform desde la fase 3.** La API se abrió el 2026-12-11 con `terraform apply -var api_publica=true`, con botón de Andrés (amplía IAM: `roles/run.invoker` para `allUsers` sobre el servicio `api`). La variable vale `false` por defecto: **todo `apply` posterior debe llevar `-var api_publica=true`**, o Terraform retirará el invocador y cerrará la API sin aviso (el humo y ZAP de `main` fallarían con 403). Antes de cada `apply`, el `plan` debe mostrar cero cambios sobre ese recurso.

**IAM ampliado en esta fase** (con aprobación de Andrés): `roles/firebasehosting.admin` a nivel de proyecto para `deploy-staging` (ningún rol predefinido más estrecho permite publicar) e invocador `allUsers` en el servicio `api`. La identidad federada sigue limitada a `main` y al Environment `staging`. Mejora opcional: un rol personalizado que quite crear y borrar sitios.

**Firebase y la clave de API.** `google_firebase_web_app` solo existe en el proveedor `google-beta` (8.12.0, fijado igual que `google`). Se registra con `api_key_id` para que Firebase no cree una clave sin restricciones. La clave `gc-identidad-web` se rotó el 2026-12-10 (pasó a `gc-identidad-web-2`, con las mismas restricciones) porque su valor había quedado visible en los registros del CI. Existe además una clave «Browser key (auto created by Firebase)» del 2026-11-27, con destinos amplios y sin uso, que se borra o se restringe aparte, con botón.

**Restricción de la clave por referente.** `clave_web_con_referentes=true` limita la clave a `web.app`, `firebaseapp.com` y `localhost:5173`. Se encendió con un `apply` el 2026-12-23 (paso 11 de la fase 3) y desde entonces vale `true` por defecto. Una llamada sin `Referer` recibe 403; `prueba-identidad` y `probar-flujos-staging.sh` lo envían.

**CSP y orígenes de Google.** Lección de otro proyecto del propietario: los orígenes de Google van en `script-src` **y** en `frame-src`. `firebase.json` los declara para el ingreso con Google y reCAPTCHA. El dominio `gobernanza-contable.web.app` está en `authorized_domains` de Identity Platform; los de los canales de vista previa no (se agrega el dominio exacto mientras dura la prueba, nunca `web.app` completo). `localhost` se quitó de la clave de reCAPTCHA y de `authorized_domains` el 2026-12-23, al pasar App Check a `exigir`.

**Variables y secretos nuevos:** ver la tabla de la fase 1, bloque 5.

**Pendientes con dueño:** `docs/07-cierre-fase-3.md`.

## Límites prácticos de la base en e2-micro

Una e2-micro tiene memoria muy limitada. Sirve para el arranque con pocas empresas; no para carga sostenida.

Medidas obligatorias mientras se use:

1. **Respaldo diario** con `pg_dump` cifrado hacia Cloud Storage, y prueba periódica de restauración. Es el riesgo principal: la VM es un punto único de falla.
2. **Conexiones acotadas** desde Cloud Run mediante un agrupador de conexiones, porque cada instancia abre las suyas.
3. **Configuración de memoria conservadora** de PostgreSQL.
4. **Disco:** los 30 GB incluyen el sistema operativo. Las evidencias van a Cloud Storage, nunca a la base.

## Cuándo salir del nivel gratuito

| Señal | Qué se paga primero |
| --- | --- |
| Primera empresa con datos reales en producción | Cloud SQL con respaldo automático y recuperación a un punto en el tiempo |
| Se exige un compromiso de disponibilidad | Cloud SQL con alta disponibilidad |
| Más de 5 GB de evidencias | Almacenamiento adicional de Cloud Storage |
| Más de una instancia de la API de forma sostenida | Redis gestionado para caché y límites compartidos |
| Exposición pública con tráfico hostil (la API ya es pública desde la fase 3, protegida solo en el código) | Balanceador con Cloud Armor |

La primera fila es la decisiva. El nivel gratuito es adecuado para desarrollo, pruebas y demostraciones; guardar el respaldo contable real de una empresa en una VM sin respaldo gestionado no es un riesgo que convenga asumir para ahorrar el costo de una base pequeña.

## Control del gasto

- Presupuesto de alerta de importe mínimo sobre el proyecto, con avisos al 50 %, 90 % y 100 %.
- Etiquetas `proyecto=gobernanza-contable` y `nivel=gratuito` para distinguirlo en la facturación compartida.
- Sin recursos fuera de `us-east1`.
- Revisión mensual del informe de facturación filtrado por proyecto.
