# Plan maestro de arquitectura — Gobernanza Contable Bolivia

Estado: **fases 0, 1 y 2 terminadas**; la siguiente es la fase 3 (ver `04-hoja-de-ruta.md` y `06-cierre-fase-2.md`). El plan maestro está aprobado por Andrés (bloque por bloque desde el 2026-11-20, y en su conjunto el 2026-12-03). La plataforma es **multiempresa** y se despliega en **Google Cloud usando solo el nivel gratuito** mientras sea suficiente (ver `05-gcp-nivel-gratuito.md`). Hay repositorio, infraestructura, API con el motor y la bitácora, y despliegue automático a `staging`. El prototipo de pantallas sigue en `prototipo/index.html` como referencia funcional.

## 1. Qué es el sistema

Una plataforma multiempresa de gobernanza previa al libro mayor para empresas privadas en Bolivia, sin especialización sectorial. Cada empresa diseña sus flujos de costos e ingresos; cada flujo se ejecuta paso a paso; cada acción queda en una bitácora inalterable; y cada operación concluida produce una fila en una **tabla unificada de costos e ingresos** que alimenta al sistema contable.

El sistema no lleva contabilidad. Entrega el respaldo: qué se decidió, quién, con qué fundamento, con qué evidencia y bajo qué norma.

Tres tipos de paso gobiernan los flujos:

| Tipo | Quién actúa | Qué deja en la bitácora |
| --- | --- | --- |
| Manual | Una persona con el rol exigido | Actor, nota y evidencia adjunta |
| Automático | El sistema, aplicando una regla | Regla, datos evaluados y resultado |
| Decisión fundamentada | Una persona por matriz de autoridad, una persona con rol fijo, o un agente de IA | Decisión, fundamento, criterios y, si hubo agente, su recomendación |

Un cuarto tipo, **Registro**, cierra el flujo y genera la fila de la tabla unificada.

## 2. Modelo multiempresa

La plataforma atiende a muchas empresas con una sola instalación. Hay dos niveles de gobernanza:

| Nivel | Qué contiene | Quién lo cambia | Quién lo ve |
| --- | --- | --- | --- |
| Global | Parámetros legales por país con su vigencia, plantillas de flujos estándar, controles de diseño obligatorios, tope de autonomía de agentes | Administrador de la plataforma | Todas las empresas |
| Empresa | Parámetros propios, flujos y sus versiones, matriz de autoridad, personas y roles, bitácora, evidencias y tabla unificada | Administrador de la empresa | Solo esa empresa |

Reglas del modelo:

1. **Lo global se hereda.** Una empresa nueva nace con los parámetros globales y una copia de las plantillas de flujos.
2. **Lo propio solo puede ser más estricto.** Cada parámetro declara si es personalizable y en qué sentido. Una empresa puede bajar su límite de pagos en efectivo o alargar su conservación de registros, nunca al revés. Las alícuotas de impuestos no son personalizables.
3. **El valor vigente se resuelve en un solo lugar:** el propio de la empresa si existe y es válido; si no, el global del país en la fecha de la transacción.
4. **Los controles obligatorios no se desactivan.** Segregación de funciones, decisión previa al registro, bancarización y evidencia se validan en el diseño de todo flujo.
5. **Aislamiento total.** Ninguna empresa ve datos de otra, ni siquiera ante un fallo de la aplicación; lo garantiza la base de datos.
6. **Una persona, varias empresas.** La identidad es global y la pertenencia es por membresía, lo que permite que un estudio contable o un auditor trabaje con varias empresas sin duplicar cuentas.
7. **Una bitácora por empresa.** La cadena de huellas es independiente para cada empresa, de modo que su verificación no depende de datos ajenos.

Se eligió base de datos compartida con seguridad a nivel de fila, y no una base por empresa, porque es lo único viable dentro del nivel gratuito y mantiene una sola fuente de verdad. El esquema permite mover una empresa grande a su propia base más adelante, porque todas sus tablas llevan `empresa_id`.

## 3. Diagrama conceptual

```mermaid
flowchart LR
  subgraph Cliente
    SPA[SPA React: diseñador, bandeja, tabla, traza, parámetros]
  end
  subgraph Google Cloud us-east1
    WEB[Activos estáticos: Cloud Storage o Firebase Hosting]
    subgraph Cloud Run
      API[API REST OpenAPI 3.1]
      DIS[Diseño]
      MOT[Motor de flujos]
      REG[Reglas y parámetros]
      AGE[Agentes de IA]
      LED[Tabla unificada]
      INT[Integridad]
    end
    PG[(PostgreSQL 16 en VM e2-micro, con RLS)]
    OBJ[(Cloud Storage: evidencias y respaldos)]
    SEC[Secret Manager]
  end
  subgraph Externos
    IDP[Proveedor de identidad OIDC]
    SIN[SIN: validación de facturas]
    LLM[Modelo de lenguaje]
    ERP[Sistema contable de cada empresa]
  end
  SPA --> WEB
  SPA --> API
  API --> DIS & MOT & LED & INT & REG
  MOT --> REG & AGE
  DIS & MOT & LED & INT & REG --> PG
  MOT --> OBJ
  API --> SEC
  API -.-> IDP
  REG -.-> SIN
  AGE -.-> LLM
  LED -.-> ERP
```

## 4. Los nueve pilares

### 4.1 Capa de base de datos (fuente única de verdad)

- **Motor:** PostgreSQL 16. El esquema propuesto está en `db/schema.sql` y fue ejecutado sin errores en un PostgreSQL 16 local.
- **Dos niveles:** tablas globales sin `empresa_id` (`parametro_def`, `parametro_pais`, `plantilla_flujo`, `control_obligatorio`) y tablas de empresa con `empresa_id`.
- **Núcleo del modelo:** `flujo → flujo_version → paso` (diseño), `instancia → accion → evidencia` (ejecución) y `registro_unificado → registro_linea` (salida contable). Detalle en `02-modelo-de-datos.md`.
- **Inmutabilidad:** `accion` es de solo inserción (disparador que rechaza `UPDATE` y `DELETE`) y cada fila guarda la huella SHA-256 de la anterior. La base asigna la secuencia, la huella previa, la hora y la huella con un candado consultivo por empresa (migración 0004); `verificar_cadena()` recorre la cadena y detecta cualquier alteración.
- **Versionado:** una instancia apunta a la `flujo_version` con la que nació; rediseñar un flujo nunca altera instancias en curso.
- **Reglas con vigencia:** `parametro_pais` y `parametro_empresa` llevan `vigente_desde` y `vigente_hasta`; la función `parametro_vigente` resuelve el valor aplicable. Es necesario porque la Ley 1733 cambia el cálculo del IVA en una fecha aún no fijada.
- **Migraciones:** archivos SQL numerados, solo hacia adelante, aplicados por la canalización. Migrador propio (`db/aplicar_migraciones.sh`); Atlas se puede adoptar después.
- **Volumen:** particionar `accion` y `registro_unificado` por mes solo cuando una empresa supere decenas de millones de acciones. No se justifica al inicio; el esquema lo permite sin rediseño porque ambas tablas ya llevan fecha y empresa.

### 4.2 Seguridad a nivel de fila (RLS)

- Todas las tablas de empresa llevan `empresa_id` y una política `USING (empresa_id = empresa_actual())` con `WITH CHECK` idéntico.
- Las tablas globales son de lectura para todos y de escritura solo para el administrador de la plataforma.
- `empresa` y `usuario` se ven por membresía: una persona ve las empresas a las que pertenece y una empresa ve a sus miembros.
- `FORCE ROW LEVEL SECURITY` en todas, para que ni el dueño de la tabla las eluda.
- La API fija `SET LOCAL app.empresa_id` y `app.usuario_id` al abrir cada transacción, tras validar la membresía. Sin esos valores ninguna fila de empresa es visible.
- El rol de base de datos de la aplicación no es dueño de las tablas y no tiene `BYPASSRLS`. Las migraciones usan otro rol.
- Un disparador impide que una empresa fije un parámetro global o un valor menos estricto que el global.

Estas reglas ya están probadas. `db/pruebas/aislamiento_y_parametros.sql` ejecuta 140 comprobaciones (una por línea de `aislamiento_y_parametros.esperado`) con varias empresas y un rol sin privilegios, y todas dan el resultado esperado: sin empresa fijada no se ve nada, una empresa no puede leer, insertar ni modificar filas de otra, los parámetros menos estrictos se rechazan, el diseño publicado y la instancia no cambian y la bitácora no admite cambios ni borrados, y su cadena se verifica. Esa prueba debe correr en la canalización en cada cambio de esquema.

### 4.3 Control de versiones y flujo de trabajo

- **Estrategia:** desarrollo basado en tronco. Ramas cortas, integración a `main` por solicitud de cambio con revisión obligatoria.
- **Convención:** Conventional Commits; versionado semántico generado desde los mensajes.
- **Revisión automática:** análisis estático, formato, pruebas, auditoría de dependencias y detección de secretos en cada solicitud de cambio.
- **Protección de `main`:** sin envíos directos, verificaciones en verde, historial lineal.
- **Estándar DevSecOps:** al crear el repositorio corresponde aplicar el estándar que usted ya mantiene para sus proyectos.

### 4.4 Arquitectura API-first

- **Estilo:** REST sin estado, con contrato OpenAPI 3.1 en `api/openapi.yaml`. El contrato fue validado con un verificador de especificación.
- **Contrato primero:** tipos del cliente y validadores del servidor se generan desde el contrato; una divergencia rompe la compilación.
- **Empresa activa:** la persona sale del token; la empresa se indica en la cabecera `X-Empresa-Id` y el servidor la valida contra sus membresías. Nunca va en la ruta ni en el cuerpo.
- **Errores:** `application/problem+json`.
- **Idempotencia:** cabecera `Idempotency-Key` en toda escritura. Una aprobación repetida por reintento de red no debe generar dos acciones.
- **Paginación:** por cursor en bitácora y tabla unificada.

### 4.5 Despliegue y alojamiento

Google Cloud, región `us-east1`, solo con nivel gratuito mientras alcance. El detalle de servicios, límites y sustituciones está en `05-gcp-nivel-gratuito.md`.

- **API:** una imagen Docker en Cloud Run, con escala a cero. Desde el bloque 5 de la fase 1 corre como servicio `api` (Node 24, Fastify), con una imagen por digest firmada con cosign, salida directa a la VPC hacia la VM y un despliegue automático a `staging` en cada push a `main`. Fue privado hasta la fase 3; desde entonces es público (ver «Cliente web y API pública» más abajo); un solo proyecto de Google Cloud hace de staging hasta la fase 7 (docs/05).
- **Base de datos:** PostgreSQL 16 en una VM e2-micro. Cloud SQL no tiene nivel gratuito permanente; es lo primero que se pagará cuando haya datos reales de una empresa.
- **Cliente web:** la SPA de `apps/web` se compila con Vite y se publica en Firebase Hosting (`gobernanza-contable.web.app`, sin dominio propio). Un solo origen: `firebase.json` reescribe `/v1/**` al servicio `api` de Cloud Run en `us-east1`, de modo que no hay CORS. La CSP, HSTS y demás cabeceras de seguridad las fija Hosting; `/` y `/index.html` van con `no-cache` y los activos con huella son `immutable`. El despliegue de Hosting es parte del pipeline de `main` (componente `web` de `.devsecops.yml`) y `verificar-dist` rechaza publicar una compilación de prueba.
- **Cliente web y API pública:** Hosting solo puede reescribir hacia un servicio que admita llamadas sin token de Google, así que el invocador `allUsers` del servicio `api` lo agrega Terraform (`api_publica`, con botón de Andrés). La protección pasa al código, como pide CR-03 para una API pública consumida por una SPA: JWT de Identity Platform verificado, App Check (§4.6 y §4.7), límites de tasa, `max-instances` y el presupuesto de alerta. Se deshace con `api_publica=false`. La reescritura a `us-east1` se comprobó en un canal de vista previa el 2026-12-11 (detalle en `docs/05` y `docs/07`).
- **Evidencias:** Cloud Storage en la misma región (fase 5).
- **Canalización (push a `main`):** compilar → pruebas con cobertura mínima y de contrato → prueba de aislamiento RLS → análisis de seguridad → imagen compilada, escaneada (Trivy) y con SBOM → publicación en Artifact Registry y firma con cosign → verificación de la firma → despliegue de una revisión nueva en Cloud Run (toma el 100 % del tráfico, sin traslado gradual) → prueba de humo y ZAP con token de identidad, que incluye la verificación de salud. Las migraciones son manuales por IAP, con autorización, y no forman parte del pipeline; la revisión anterior queda disponible para volver atrás.
- **Sin tiempo de inactividad en la API:** revisiones de Cloud Run y migraciones en dos pasos (expandir, luego contraer). La base en una sola VM sí tiene ventanas de mantenimiento.
- **Entornos:** un solo proyecto de Google Cloud al inicio. Desarrollo y pruebas corren en local con contenedores; separar entornos en la nube duplicaría recursos fuera del nivel gratuito.
- **Infraestructura como código:** Terraform, con el estado en un depósito de Cloud Storage.

### 4.6 Alta seguridad

- **Modelo de confianza cero:** toda petición se autentica y autoriza; ninguna red interna se considera confiable.
- **Identidad:** Identity Platform; tokens de ID de una hora verificados en la API (RS256, emisor y audiencia exactos, proveedores permitidos) y App Check desde la fase 3 y la persona activa resuelta en la base en cada petición, de modo que desactivarla corta el acceso sin esperar al vencimiento del token. Alta solo por invitación. Autenticación reforzada para aprobar: TOTP habilitado desde el bloque 6 y exigido desde la fase 2 (decidir exige un TOTP de 12 horas o menos).
- **Autorización en tres capas:** rol exigido por el paso, segregación de funciones (quien solicita no aprueba, y quien solicita o aprueba no ejecuta el paso de pago) y RLS como última barrera.
- **Cifrado:** TLS 1.3 en tránsito; cifrado en reposo en base de datos y almacén de evidencias; secretos en un gestor de secretos.
- **OWASP Top 10:** consultas parametrizadas, validación de esquema en toda entrada, cabeceras de seguridad y política de contenido estricta, registro de eventos de seguridad, análisis de dependencias.
- **Evidencias:** cada archivo se guarda con su huella SHA-256 y fecha de conservación; se sirve con URL firmada de corta duración.
- **Agentes de IA:** el agente solo recibe los datos de la instancia, no tiene acceso de escritura, y su salida se valida contra un esquema antes de registrarse. El texto de documentos adjuntos se trata como dato, nunca como instrucción.
- **Normas de respaldo:** ISO/IEC 27001 A.5.3, A.5.15 a A.5.18, A.5.33, A.8.5 y A.8.15 a A.8.17.

### 4.7 Limitación de tasa

| Ámbito | Regla inicial sugerida | Motivo |
| --- | --- | --- |
| Por IP, sin autenticar | 30 peticiones por minuto | Frenar fuerza bruta contra el inicio de sesión |
| Por usuario | 300 peticiones por minuto | Uso normal de pantallas |
| Por empresa | 3.000 peticiones por minuto | Que una empresa no agote la cuota gratuita compartida |
| Decisiones y pagos | 20 por minuto por usuario | Operaciones críticas; un ritmo mayor indica automatización indebida |
| Exportación al libro mayor | 6 por hora por empresa | Operación pesada |
| Llamadas al agente de IA | Cuota diaria por empresa | Control de costo |

Sin balanceador ni Cloud Armor, que son de pago, los límites se aplican en la API. Además, el número máximo de instancias de Cloud Run acota el consumo total. Las respuestas `429` incluyen `Retry-After`. Cuando haya más de una instancia sostenida, los contadores pasan a Redis.

**Construido en la fase 3** (`apps/api/src/limites.ts`, migración 0005; variable `LIMITES_TASA`):

- **Por IP, sin autenticar:** 30 por minuto, en memoria de cada instancia; las direcciones IPv6 se agrupan por /64. La IP del cliente es la entrada de `X-Forwarded-For` que indica `IP_SALTOS_PROXY` (cantidad de proxies propios; detrás de Hosting hay que medirla, porque un valor equivocado agrupa a todos los clientes o deja que el cliente evada el límite). Las IP no se registran.
- **Por persona (300), por empresa (3.000) y decisiones (20 por persona):** en PostgreSQL, con la función `consumir_cupos` (ventana fija de 60 s, `SECURITY DEFINER`, tabla `cupo_tasa` con RLS `FORCE`). Se llama en una sentencia propia antes de la transacción de negocio. El cupo de una empresa solo se cuenta si la persona tiene membresía activa en ella, de modo que un `X-Empresa-Id` ajeno no agota la cuota de otra empresa.
- **Sin construir:** exportación al libro mayor (fase 4) y llamadas al agente de IA (fase 6).
- **App Check** (`apps/api/src/app-check.ts`): el cliente envía `X-Firebase-AppCheck` y la API lo verifica con `jose` (RS256, emisor y audiencia exactos, la app web en la lista admitida). `APPCHECK_MODO` vale `apagado`, `observar` (verifica y registra el resultado sin bloquear) o `exigir` (401 sin token válido; con el JWKS caído falla cerrado). En staging se observa 7 días y después se exige; `production` rechaza `apagado`.

### 4.8 Caché multinivel

- **Navegador y red de entrega:** activos del cliente con nombre por huella de contenido y caché de larga duración.
- **Memoria del proceso de la API:** parámetros globales, plantillas de flujos y controles obligatorios, con vida de pocos minutos. Son iguales para todas las empresas y cambian rara vez.
- **Por empresa, con vida corta:** versiones publicadas, matriz de autoridad y parámetros propios. La clave siempre incluye la empresa, para que la caché no rompa el aislamiento que garantiza RLS.
- **Sin caché:** bitácora, estado de instancias y tabla unificada. Son datos de control; se leen siempre de la base.
- **Redis:** no se usa mientras haya una sola instancia; Memorystore no tiene nivel gratuito.

### 4.9 Frontend estructurado

- **Tipo:** SPA con React y TypeScript, compilada con Vite. No hay contenido público que justifique renderizado en servidor.
- **Capas:** componentes de interfaz sin lógica de negocio, capa de servicios generada desde el contrato OpenAPI, y estado de servidor con TanStack Query. El estado local de interfaz no se mezcla con el de servidor.
- **Diseñador de flujos:** lienzo con React Flow sobre el mismo modelo de pasos del prototipo.
- **Módulos de pantalla:** panel, catálogo de flujos, diseñador, matriz de autoridad, personas y roles, ejecución, cuenta, parámetros, tabla unificada y trazabilidad, con selector de empresa en la cabecera. La fase 3 construyó todas salvo las dos últimas, que son pestañas deshabilitadas («Disponible en la fase 4») hasta que existan `/registros` y `/traza`.
- **Implementación (fase 3):** `apps/web`, con enrutador por hash, `openapi-fetch` sobre el contrato (envía `Authorization`, `X-Empresa-Id`, `X-Firebase-AppCheck` y una `Idempotency-Key` estable al reintentar) y caché de TanStack Query que se vacía al cambiar de empresa. Ingreso con correo y contraseña o Google, y TOTP enrolado desde «Cuenta». El diseño se edita en memoria, sin `localStorage`, con aviso de cambios sin publicar. El archivo de una evidencia no se sube: el navegador calcula su SHA-256 y envía solo los metadatos.
- **Rendimiento:** carga diferida por pantalla, tablas virtualizadas para bitácora y tabla unificada.

## 5. Agentes de IA en las decisiones

Un paso de decisión puede delegar en un agente con dos grados de autonomía:

- **Recomienda:** el agente evalúa y fundamenta; una persona con el rol configurado confirma o rechaza.
- **Decide hasta un límite:** el agente aprueba solo si el importe no supera el límite y no hay factores de riesgo. En cualquier otro caso escala a una persona.

Reglas de diseño:

1. El agente nunca rechaza de forma definitiva ni autoriza por encima de su límite.
2. El límite efectivo de un agente es el menor entre el del paso, el tope propio de la empresa y el tope global de la plataforma.
3. Cada intervención queda en la bitácora con modelo, versión del prompt, datos evaluados y fundamento.
4. Los controles legales (bancarización, validación de factura, segregación de funciones) son reglas deterministas del sistema; el agente no puede sustituirlas ni eludirlas.
5. La salida del agente es estructurada: recomendación, factores y fundamento.

En el prototipo el agente está simulado con reglas deterministas para mostrar el comportamiento sin depender de un modelo.

## 6. Estructura de directorios propuesta

```
Gobernanza_Contable/
├── README.md
├── Referencia/                 documentos normativos de referencia (PDF)
├── docs/                       plan maestro, modelo de datos, flujos, hoja de ruta
├── prototipo/index.html        prototipo de pantallas, autocontenido
├── api/openapi.yaml            contrato de la API
├── db/
│   ├── schema.sql              esquema propuesto, global y por empresa
│   ├── pruebas/                prueba de aislamiento y de jerarquía de parámetros
│   └── migrations/             (al aprobar) migraciones numeradas
├── infra/gcp/
│   └── crear-proyecto.sh       crea el proyecto de Google Cloud, sin recursos facturables
├── apps/                       (al aprobar)
│   ├── api/                    monolito modular: diseño, motor, reglas, agentes, tabla, integridad
│   └── web/                    SPA React
├── packages/                   (al aprobar)
│   ├── contrato/               tipos y clientes generados desde OpenAPI
│   ├── motor/                  motor de flujos puro, sin E/S, con pruebas
│   └── paquete-bo/             reglas y parámetros de Bolivia
└── infra/terraform/            (al aprobar) infraestructura como código
```

Las entradas marcadas «al aprobar» ya existen. La estructura real está en la tabla «Dónde está cada cosa» de `CLAUDE.md`.

## 7. Tecnologías recomendadas

| Capa | Tecnología | Cuando el nivel gratuito no alcance |
| --- | --- | --- |
| Base de datos | PostgreSQL 16 en VM e2-micro | Cloud SQL |
| Migraciones | Migrador propio con psql (Atlas se puede adoptar después) | — |
| API | Node.js LTS, TypeScript, Fastify, en Cloud Run | Más instancias |
| Contrato | OpenAPI 3.1 con generación de tipos | — |
| Motor de flujos | Paquete propio en TypeScript, sin E/S | — |
| Reglas | Tablas de decisión al estilo DMN | — |
| Agentes | API de un modelo de lenguaje con salida estructurada | — |
| Caché y límites | Memoria del proceso y tabla de PostgreSQL | Memorystore (Redis) |
| Evidencias | Cloud Storage regional con versionado | Más almacenamiento |
| Cliente | React, TypeScript, Vite, TanStack Query, React Flow | — |
| Gestor de paquetes | pnpm con monorepositorio | — |
| Canalización | GitHub Actions con Cloud Build | — |
| Infraestructura | Terraform | — |
| Identidad | Identity Platform (decidido el 2026-11-27): correo y contraseña e inicio con Google, alta por invitación, TOTP | Más de 50.000 personas activas al mes |

## 8. Qué requiere su aprobación

Nube y región ya están definidas: Google Cloud, `us-east1`. Estado de los cuatro puntos originales:

1. **Proyecto de Google Cloud:** creado el 2026-11-20.
2. **Aprobación del plan:** dada por Andrés, bloque por bloque.
3. **Proveedor de identidad:** resuelto el 2026-11-27, Identity Platform (precio confirmado: 0 USD hasta 50.000 personas activas al mes; ver docs/05).
4. **Sistema contable de destino:** sigue pendiente. Fija el formato exacto de exportación (fase 4); en un esquema multiempresa puede ser distinto por empresa.
