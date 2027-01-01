# Cierre de la fase 3: diseñador y ejecución

Criterio de salida: una persona diseña, publica y ejecuta un flujo sin intervención técnica. Se cumple en el CI (`prueba-e2e`, en cada PR) y se comprobó en staging el 2026-12-11 con identidad real y TOTP real. Queda pendiente la sesión con una persona no técnica (ver la sección 5).

## 1. Qué se construyó

| Bloque | PR | Resultado |
| --- | --- | --- |
| 16 | 43 | `cross-spawn` 7.1.2 (dependencia de desarrollo) y retiro de las excepciones CVE-2026-137198 y CVE-2026-137199; también corrige CVE-2026-137197 |
| 17 | 36 | Migración 0005: matriz sin tramos superpuestos (disparador con candado), acciones de cambio de gobernanza sin instancia en la misma cadena, índice de la bandeja y cupos de tasa (`cupo_tasa`, `consumir_cupos`). Pruebas T111 a T130c: el archivo esperado pasa a 140 líneas |
| 18 | 34 | Segregación de funciones: quien solicitó o aprobó no ejecuta un paso de pago (403 `segregacion_funciones`); `CLAVES_POR_REGLA` exportado; los guiones de staging usan una tercera persona pagadora |
| 19 | 38 | API de gobernanza: persona actual, controles, roles, personas y membresías, matriz con vigencia, lectura de versiones publicadas y `GET /v1/cambios` |
| 20 | 39 | Bandeja `GET /v1/instancias` por cursor, límites de tasa (IP en memoria; persona, empresa y decisiones en PostgreSQL) y App Check verificado con `jose` |
| 24 | 35 | Infraestructura del cliente: app web de Firebase, clave de reCAPTCHA Enterprise, App Check, dominio `web.app` autorizado, `roles/firebasehosting.admin` para `deploy-staging` y `retirar-totp.sh` |
| 21 | 52 | Cliente web base: ingreso (correo y contraseña, Google), TOTP, App Check, cliente de la API, caché por empresa, enrutador y `firebase.json` con la CSP |
| 22 | 53 | Pantallas de diseño: flujos, diseñador con React Flow, matriz, personas y parámetros |
| 23 | 54 | Pantallas de ejecución: bandeja, detalle de la instancia, panel y cuenta |
| 25 | 55 y 56 | Publicación y CI: componente `web` en Hosting, API con `acceso: publico` (`api_publica`), `prueba-e2e` con Playwright, `servidor-e2e.ts`, `preparar_e2e.sh`, `probar-criterio-fase3-staging.sh` y `security-local.sh` 2.14. El PR 56 corrigió un defecto de la prueba (buscaba a las personas por el nombre exacto) |
| 26 | — | Esta documentación |

Cambios del repositorio que no son bloques del plan:

- **PR 44:** la clave web de Identity Platform se veía en los registros del CI (GitHub imprime los valores de `vars` en la cabecera del paso). Pasó a secreto (`IDP_API_KEY`) y se rotó (`gc-identidad-web-2`).
- **PR 46:** menos minutos de Actions sin quitar controles (B1 y B2 del estándar y un salto verificado en `main`); ver los desvíos locales en `CLAUDE.md`.
- **PR 48:** se quitaron de los documentos vigentes las rutas locales, el número del proyecto, la cuenta de facturación y las IP internas, porque el repositorio es público. No se reescribió el historial.
- **PR 51:** dependencias de diciembre y `minimatch` 11.0.10.

Reglas de la API que conviene recordar:

- Las escrituras de administración (diseño, parámetros, matriz, roles y membresías) exigen el rol «Administrador de la empresa», TOTP de 12 horas o menos y dejan una acción de cambio en la cadena.
- El administrador no cambia sus propios roles ni su membresía.
- Un tramo de la matriz que se superpone da 422.
- Todos los miembros activos ven todas las instancias.
- Una escritura rechazada no deja acción.
- Los límites responden 429 con `Retry-After`.

## 2. Evidencia de staging (2026-12-11)

- **Web:** `https://gobernanza-contable.web.app`, con la API pública detrás de Hosting (PR 55).
- **Recorrido:** Playwright recorrió en la web real, con identidad real y TOTP real, los 8 pasos del criterio: 1 prueba aprobada en 2,4 minutos.
  - Ana (administradora) enrola su TOTP, asigna roles, carga la matriz (prueba un tramo superpuesto y lo corrige) y diseña y publica un flujo desde cero.
  - Bruno inicia las instancias, con evidencia calculada en el navegador, y corrige una bloqueada.
  - Carla aprueba con fundamento y TOTP. Diego paga.
  - Bruno, que tiene «Solicitante» y «Tesorería», intenta pagar su propia compra y la segregación de funciones lo frena.
  - Ana publica la v2 y una instancia iniciada antes conserva la v1.
- **Empresa:** `PRUEBA-FASE3-2`. La primera corrida (`PRUEBA-FASE3`) falló en el paso 2 por un defecto de la prueba, no del sistema: los nombres de las personas en staging no coincidían con el texto exacto que buscaba. Lo corrigió el PR 56.
- **Base:** la cadena de la bitácora es íntegra (38 acciones). I-0001 e I-0002 quedaron completadas con los registros R-0001 y R-0002 (costo, 2026-12-11); I-0003 sigue en curso con la v1 después de publicar la v2.
- **Capturas:** 13, una por paso, con máscara sobre la clave TOTP, el QR, las contraseñas y el código. No se guardan traza ni video, porque llevarían credenciales.
- **Limpieza:** se retiró el TOTP de las 4 cuentas, que quedaron inhabilitadas en Identity Platform y desactivadas en la base.
- **Ingreso con Google, verificado:** Andres lo probó sobre el dominio real de staging el 2026-12-11 y confirmó con un botón que ingresó correctamente.
- **Canal de vista previa:** el 2026-12-11 se publicó el canal `prueba-f3` (vence el 2026-12-18). Resultado: Hosting acepta la reescritura `/v1/**` hacia Cloud Run en `us-east1`; la CSP y las cabeceras llegan completas; la página carga sin violaciones de CSP; el sitio principal no cambió. En el canal App Check da `recaptcha-error` porque la clave de reCAPTCHA solo admite los dominios `web.app`, `firebaseapp.com` y `localhost`: es lo esperado.
- **Migración 0005:** aplicada en staging antes de fusionar el bloque 19, que la necesita (el plan exigía comprobar antes que no hubiera tramos superpuestos vigentes ni vigencias invertidas).
- **API pública:** el 2026-12-11 se aplicó `terraform apply -var api_publica=true` (con botón de Andres) antes de fusionar el PR 55.

**Todo `apply` de Terraform debe llevar `-var api_publica=true`.** La variable vale `false` por defecto; sin ella, el `apply` retira el invocador `allUsers` y cierra la API. Ver `docs/05`.

El paquete de capturas y el resumen están fuera del repositorio, en `~/CLAUDE_DESCARGAS/GobernanzaContable_evidencia-fase-3_2026-12-11.zip`.

## 3. Decisiones de Andrés

Las once del plan de la fase 3 (sección 4, documento fuera del repositorio; el 2026-12-03 las tomó todas en su opción a): D-a, D-b, D-c, D-c2, D-c3, D-d y D-e1 a D-e5.

1. **D-a:** quien solicitó o aprobó no ejecuta el paso de pago. Las personas mínimas por flujo están en `docs/03`.
2. **D-b:** los cambios de diseño, parámetros, matriz, roles y membresías, en la misma cadena encadenada, como acciones sin instancia.
3. **D-c:** SPA en Firebase Hosting con reescritura de `/v1/**` a Cloud Run y API pública protegida en el código.
4. **D-c2:** App Check, observar 7 días y después exigir.
5. **D-c3:** límites por IP en memoria; por persona, empresa y decisiones en PostgreSQL.
6. **D-d:** matriz sin tramos superpuestos (422 en la API, disparador y candado en la base); los vacíos son un aviso.
7. **D-e1:** invitar personas sigue siendo un guion.
8. **D-e2:** el administrador no se asigna ni se retira roles, ni cambia su propia membresía.
9. **D-e3:** TOTP de 12 horas o menos en las escrituras de administración.
10. **D-e4:** todos los miembros activos ven todas las instancias.
11. **D-e5:** Playwright contra staging y además una persona no técnica (esto último, pendiente).

Decisiones tomadas durante la ejecución (botones del 10 y 11 de diciembre):

12. Paquetes `@firebase/*` separados, no `firebase`, por la CVE de `@grpc/grpc-js` (CVE-2026-101916, HIGH) que trae Firestore.
13. D-e3 en la interfaz: el aviso es un enlace «Ir a Cuenta» que no navega solo; si hay un borrador sin publicar, pide confirmación.
14. En el E2E, Bruno tiene «Solicitante» y «Tesorería» para demostrar la segregación.
15. La evidencia de staging son capturas con máscara, sin traza ni video.
16. La v1 se publica sin avisos; los avisos se prueban en la v2.
17. El ingreso con Google en el dominio real se prueba aparte (hecho, ver la sección 2).
18. La API se abrió con `terraform apply -var api_publica=true`; todo `apply` futuro la lleva.
19. Limpiar solo lo vigente (PR 48): el historial no se reescribe.

## 4. Lo que no se construyó, y por qué

- **Agentes de IA:** fase 6. El diseñador ofrece el modo «Agente de IA» con la etiqueta «hoy escala a una persona (fase 6)».
- **Tabla unificada y trazabilidad en pantalla:** necesitan `/registros` y `/traza` (fase 4). Son pestañas deshabilitadas con el texto «Disponible en la fase 4».
- **Invitar personas desde la interfaz:** sigue el guion (D-e1). Se reabre solo si Andrés lo pide.
- **Archivos de evidencia:** el navegador calcula el SHA-256 y envía solo los metadatos (fase 5).
- **Editar nombre, familia o tratamiento de un flujo y borrar roles:** sin ruta; si hace falta, se crea otro flujo.
- **Borradores guardados en el servidor:** el diseño se edita en memoria, sin `localStorage`, con aviso de cambios sin publicar.
- **Dominio propio:** se usa `gobernanza-contable.web.app`, sin costo.
- **Segregación configurable por paso (D-a c) y «nadie decide dos veces» (D-a b):** no se construyeron.
- **Disparador de base para la segregación:** el control vive en el motor y la API; un disparador queda para una fase posterior.
- **Exportación al libro mayor y llamadas al agente en los límites de tasa:** fases 4 y 6.

## 5. Pendientes con dueño

| Pendiente | Dueño y momento |
| --- | --- |
| ~~Medir `IP_SALTOS_PROXY_STAGING` detrás de Hosting (paso 9)~~ Hecho el 2026-12-23: medido con el límite por IP, sin registrar IP; vale 2 (ver `apps/api/VARIABLES.md`). Desplegado con el PR 59 y verificado: por Hosting, con `X-Forwarded-For` inventado distinto en cada solicitud, la 31.ª da 429 | Claude (hecho) |
| ~~Pasar App Check a `exigir` (paso 10)~~ Hecho el 2026-12-23, con botón de Andrés: la web reintenta el token (PR 59), token de depuración `ci-prueba-identidad-staging` en App Check y secreto `APPCHECK_DEBUG_TOKEN_STAGING`, `APPCHECK_MODO_STAGING=exigir` y nuevo despliegue con `prueba-identidad` en verde; `localhost` quitado de reCAPTCHA y de `authorized_domains`. Se deshace volviendo a `observar` y desplegando | Claude (hecho) |
| ~~`terraform apply` con `clave_web_con_referentes=true` (paso 11)~~ Hecho el 2026-12-23, con botón de Andrés (3 recursos cambiados, sin altas ni bajas). Verificado: sin `Referer` la clave da 403; con el del sitio, 200. La variable vale `true` por defecto desde entonces | Claude (hecho) |
| Sesión con una persona no técnica que designe Andrés, con el protocolo escrito de la sección 5 del plan, y acta (D-e5 a, paso 13) | Andrés designa; Claude invita por guion y acompaña |
| ~~Borrar o restringir la clave «Browser key (auto created by Firebase)» del 2026-11-27, con destinos amplios y sin uso~~ Borrada el 2027-01-01 con botón de Andres: 42 días sin ninguna solicitud según Cloud Monitoring y ninguna app enlazada a ella; se puede recuperar dentro de 30 días | Claude, con botón de Andrés |
| Agregar dominios exactos de los canales de vista previa solo mientras dure la prueba; el canal `prueba-f3` vence el 2026-12-18 | Claude |
| ~~`REVOKE` explícito de `cupo_tasa` a `app` en `infra/vm/arranque.sh` (hoy `app` tiene todas las tablas y la tabla depende solo del RLS)~~ Hecho en el bloque de corrección (2027-01-01): `arranque.sh` y los tres guiones de prueba revocan todo privilegio de `app` sobre `cupo_tasa` (solo `consumir_cupos()` la toca; T120 lo comprueba). En la VM se aplica con `terraform apply` y reejecución del arranque, con botón | Claude, en un bloque de infraestructura posterior |
| ~~Rol personalizado para `deploy-staging` que quite crear y borrar sitios de Hosting~~ Cerrado sin hacerlo (2027-01-01): la documentación de Firebase dice que Hosting no admite roles personalizados, el sitio por defecto no se puede borrar y la cuenta solo se asume desde el Environment `staging` por WIF | Claude, opcional, con botón |
| ~~Confirmar en la primera factura el gratuito de reCAPTCHA (es «por organización» y el proyecto no tiene organización) y el peor caso de costo de la API pública (cifra aproximada)~~ Cifras reconfirmadas el 2027-01-01 en `05-gcp-nivel-gratuito.md`; el peor caso ahora suma solicitudes y salida. Queda la primera factura para reCAPTCHA | Claude |
| ~~Confirmar cuál de las dos cifras de transferencia de Hosting rige (360 MB por día o 10 GB al mes)~~ Reconfirmado el 2027-01-01: la contradicción sigue; se planifica con el límite menor | Claude |

Anotaciones de los PR 52 a 55 que no bloquearon y quedan para la fase 4 (o para un bloque de corrección):

- **PR 52:** el ingreso con Google quedó verificado (arriba); `verificar-dist` ya corre en el CI desde el PR 55.
- **PR 53** (resueltas en el bloque de corrección del 2027-01-01):
  - ~~la navegación lateral y el cambio de empresa descartan el borrador sin avisar, porque `beforeunload` no cubre los cambios de hash~~;
  - ~~la invalidación de la caché usa la empresa del render, no la capturada (inocuo), y `X-Empresa-Id` puede ir vacío sin empresa~~;
  - ~~`ui/entorno-prueba.tsx` cuenta en la cobertura y conviene moverlo a `src/test/`~~;
  - ~~Parámetros acepta más de 2 decimales (los valida el servidor)~~;
  - ~~las filas propias de personas muestran botones que la D-e2 rechaza en el servidor~~.
- **PR 54** (resueltas en el bloque de corrección del 2027-01-01; `meCorresponde` ahora respeta la segregación en el pago y el tipo de evidencia admite hasta 300 caracteres):
  - ~~`esSolicitante` no viene en `GET /instancias/{id}`: el detalle lo recibe de la bandeja (la API rechaza igual a quien no es el solicitante)~~;
  - ~~sin `evidenciaExigida`, el tipo de la evidencia queda como «Evidencia»~~;
  - ~~un fallo al calcular una huella se muestra como «Revise la conexión», lo que confunde~~;
  - ~~el aviso de bloqueo ya no dice el motivo (queda en la bitácora)~~;
  - ~~«Ejecutar» lleva `?flujo=` pero ejecución todavía no lo lee para preseleccionar el flujo~~;
  - ~~`ejecucion/utiles-prueba.tsx` conviene moverlo a `src/test/`~~;
  - ~~`meCorresponde` de la bandeja es indicativo frente a la segregación~~.
- **PR 55:** ~~`error-context.md` de Playwright podría quedar en la salida si una prueba falla en «Cuenta»; las credenciales ya no servirían, porque las cuentas quedan inhabilitadas.~~ Resuelta en el bloque de corrección: la limpieza borra los `error-context.md`.
- **PR 34:** el control de pago depende de que el diseño marque `pago`; «Entrega del fondo» sin `pago` (decisión D14) queda para el profesional local.
- **PR 37:** excepción temporal de CVE-2026-137198 (cross-spawn, solo desarrollo), retirada en el PR 43.
- **PR 38:** el formato de `datos` de las acciones de los guiones difiere del de la API (matriz y roles); la pantalla de cambios admite los dos.

Huecos de la fase 2 que siguen con su dueño original (profesional local en la fase 5, anclaje externo en producción, zona horaria por empresa en la fase 8 y nombres de campo de ISO 21378 en la fase 4): ver `06-cierre-fase-2.md`, sección 5.
