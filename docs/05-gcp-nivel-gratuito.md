# Google Cloud con nivel gratuito

La plataforma se despliega en Google Cloud usando solo el nivel gratuito permanente (*Always Free*) hasta que el uso real obligue a pagar. Este documento fija qué servicio cubre cada capa, sus límites y cuándo habrá que salir del nivel gratuito.

Los límites se tomaron de la [documentación oficial del nivel gratuito](https://docs.cloud.google.com/free), consultada el 20 de noviembre de 2026. Google puede cambiarlos con 30 días de aviso.

## Estado del proyecto en Google Cloud

**Creado el 2026-11-20** con `infra/gcp/crear-proyecto.sh`.

| Dato | Valor |
| --- | --- |
| Identificador | `gobernanza-contable` |
| Número | `1062033118366` |
| Estado | Activo, etiquetas `proyecto=gobernanza-contable` y `nivel=gratuito`, sin organización ni carpeta (como los demás proyectos de la cuenta) |
| Facturación | «My Billing Account 2» (…1B15). La cuenta principal (…3EC8), que recibe los créditos, rechazó el vínculo por cuota de proyectos agotada |
| Presupuesto de alerta | «Gobernanza Contable - alerta nivel gratuito»: 1 USD, avisos al 50 %, 90 % y 100 %, filtrado a este proyecto |
| API habilitadas | Las 14 del guion, más las que Google habilita como dependencia (por ejemplo `oslogin`, `pubsub`, `servicenetworking`, `containerregistry`) |
| Recursos | Ninguno: sin instancias, discos, IP, servicios de Cloud Run, depósitos, bases ni repositorios de imágenes. Solo existe la red VPC `default`, que Google crea al habilitar Compute Engine y no tiene costo |

La red `default` trae reglas de cortafuegos que admiten SSH y RDP desde cualquier origen. No afectan mientras no haya máquinas, pero la fase 1 debe eliminarla o reemplazarla por una red propia en Terraform antes de crear la VM de PostgreSQL.

## Recursos de la fase 1, bloque 3 (red e identidad federada)

Plan aprobado por Andrés el 2026-11-23. **Aplicado el 2026-11-23**: 6 recursos de Terraform creados, red `default` borrada y un segundo `terraform plan` sin cambios. No hay roles concedidos a la identidad federada ni recursos facturables. Costo esperado: 0 USD.

| Recurso | Cómo se gestiona | Costo |
| --- | --- | --- |
| Depósito `gobernanza-contable-tfstate` (us-east1): acceso uniforme, sin acceso público, versiones (se conservan 10) | `infra/gcp/crear-estado-terraform.sh` | Unos KB dentro de los 5 GB gratuitos. Las versiones no actuales se cobran igual que la actual |
| Red `gc-red` y subred `gc-us-east1` (`10.10.0.0/24`, acceso privado a las API de Google) | `infra/terraform/base` | Sin costo: la página de precios de VPC no cobra por red ni por subred |
| Regla `gc-denegar-ingreso`: niega toda entrada | `infra/terraform/base` | Sin costo: «las reglas de cortafuegos de las VPC son sin coste económico» |
| Pool y proveedor `github` de identidad federada. Solo el repositorio `aab1-website/Gobernanza_Contable` en la rama `main`, sin roles hasta el bloque 5 | `infra/terraform/base` | Sin costo: «el uso de la API de gestión de identidades y accesos es totalmente sin coste» |
| Red `default` y sus 4 reglas (SSH y RDP abiertos) | Se borran con `infra/gcp/borrar-red-default.sh` | — |

Sin registros de flujo de VPC: cuestan 0,25 USD por GiB. La excepción `CKV_GCP_26` está en `.devsecops.yml` hasta el 2027-02-21.

**El nivel gratuito es por cuenta de facturación, no por proyecto.** En «My Billing Account 2» ya se usan unos 2,35 GB de Artifact Registry, de otros proyectos, frente a 0,5 GB gratuitos. Cualquier imagen de este proyecto costaría unos 0,10 USD por GB al mes. Por eso el repositorio de imágenes se decide en el bloque 5. Cloud Storage usa unos 100 MB de los 5 GB.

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
| API | Cloud Run, facturación por solicitud | 2 millones de solicitudes; 180.000 vCPU-segundo; 360.000 GB-segundo; 1 GB de salida | Un servicio, escala a cero |
| Base de datos | PostgreSQL 16 en una VM e2-micro de Compute Engine | 1 VM e2-micro; 30 GB de disco estándar; 1 GB de salida | Única instancia, con seguridad a nivel de fila |
| Evidencias | Cloud Storage regional | 5 GB; 5.000 operaciones clase A; 50.000 clase B | Archivos adjuntos de cada acción |
| Cliente web | Cloud Storage o Firebase Hosting | Dentro de los 5 GB anteriores, o el plan sin costo de Firebase | Activos estáticos de la SPA |
| Secretos | Secret Manager | 6 versiones activas; 10.000 accesos | Credenciales de base de datos y claves |
| Imágenes | Artifact Registry | 0,5 GB | Una imagen de la API; borrar versiones antiguas |
| Compilación | Cloud Build | 2.500 minutos | Canalización de integración y despliegue |
| Registros | Cloud Logging | 50 GiB por proyecto | Registros de aplicación y de seguridad |
| Identidad | Identity Platform o Firebase Authentication | No figura en la página del nivel gratuito | Inicio de sesión OIDC; confirmar precio antes de activarlo |

## Lo que el nivel gratuito no cubre y cómo se sustituye

| Pieza del plan original | Situación | Sustituto sin costo | Consecuencia |
| --- | --- | --- | --- |
| PostgreSQL gestionado (Cloud SQL) | Sin nivel gratuito permanente; solo prueba de 30 días | PostgreSQL en la VM e2-micro | Respaldos, parches y disponibilidad quedan a cargo propio |
| Redis gestionado (Memorystore) | No figura en el nivel gratuito | Caché en memoria del proceso y límites de tasa en una tabla de PostgreSQL | Suficiente con una sola instancia de la API |
| Balanceador y Cloud Armor | De pago | Dominio y TLS propios de Cloud Run; límites de tasa en la aplicación | Sin WAF gestionado |
| Conector de VPC sin servidor | De pago | Salida directa de Cloud Run a la VPC | Por confirmar que no genera cargo |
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
| Exposición pública con tráfico hostil | Balanceador con Cloud Armor |

La primera fila es la decisiva. El nivel gratuito es adecuado para desarrollo, pruebas y demostraciones; guardar el respaldo contable real de una empresa en una VM sin respaldo gestionado no es un riesgo que convenga asumir para ahorrar el costo de una base pequeña.

## Control del gasto

- Presupuesto de alerta de importe mínimo sobre el proyecto, con avisos al 50 %, 90 % y 100 %.
- Etiquetas `proyecto=gobernanza-contable` y `nivel=gratuito` para distinguirlo en la facturación compartida.
- Sin recursos fuera de `us-east1`.
- Revisión mensual del informe de facturación filtrado por proyecto.
