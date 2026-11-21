# Gobernanza Contable

Plataforma multiempresa de gobernanza previa al libro mayor, para empresas privadas sin especialización sectorial. Jurisdicción inicial: Bolivia. Países objetivo posteriores: Perú, Argentina, Paraguay, Ecuador, Chile, Colombia, Panamá, El Salvador, Uruguay y Costa Rica.

Cada empresa diseña sus flujos de costos e ingresos con pasos manuales, automáticos y de decisión fundamentada (por matriz de autoridad, por una persona o por un agente de IA). Cada operación concluida genera una fila en una tabla unificada de costos e ingresos que alimenta el libro mayor y es trazable hasta cada acción individual. El sistema no lleva contabilidad: entrega el respaldo.

## Estado

Fase 0, diseño. Hay documentación, esquema de base de datos probado, contrato de API y un prototipo de pantallas. No hay código de aplicación ni infraestructura.

- Repositorio: https://github.com/aab1-website/Gobernanza_Contable.git
- Nube: Google Cloud, región `us-east1`, solo nivel gratuito mientras alcance.
- Proyecto de Google Cloud: pendiente de crear con `infra/gcp/crear-proyecto.sh`.

## Dónde está cada cosa

| Ruta | Contenido |
| --- | --- |
| `docs/01-plan-maestro-arquitectura.md` | Arquitectura: modelo multiempresa y nueve pilares. Punto de partida |
| `docs/02-modelo-de-datos.md` | Parámetros en dos niveles, tabla unificada, trazabilidad, bitácora |
| `docs/03-catalogo-de-flujos-bolivia.md` | Siete flujos estándar con pasos, controles y normas |
| `docs/04-hoja-de-ruta.md` | Fases y criterios de salida |
| `docs/05-gcp-nivel-gratuito.md` | Servicios, límites del nivel gratuito y cuándo salir de él |
| `db/schema.sql` | Esquema PostgreSQL 16 con seguridad a nivel de fila |
| `db/pruebas/aislamiento_y_parametros.sql` | 18 comprobaciones de aislamiento y de jerarquía de parámetros |
| `api/openapi.yaml` | Contrato OpenAPI 3.1 |
| `prototipo/index.html` | Prototipo autocontenido de las ocho pantallas; referencia funcional del motor |
| `infra/gcp/crear-proyecto.sh` | Crea el proyecto de Google Cloud sin recursos facturables |
| `Referencia/` | Investigación normativa y por país, en PDF y Markdown |

## Decisiones tomadas

1. **Multiempresa con dos niveles de gobernanza.** Global: parámetros legales por país con vigencia, plantillas de flujos, controles obligatorios, tope de autonomía de agentes. Empresa: parámetros propios, flujos, matriz de autoridad, personas, bitácora y tabla unificada.
2. **Lo propio solo puede ser más estricto que lo global.** Lo impone un disparador en la base. Las alícuotas de impuestos no son personalizables.
3. **Aislamiento por seguridad a nivel de fila** en una base compartida, con `FORCE ROW LEVEL SECURITY`. La API fija `app.empresa_id` y `app.usuario_id` por transacción.
4. **Identidad global, pertenencia por membresía.** Una persona puede trabajar en varias empresas.
5. **Bitácora de solo inserción, encadenada por huella SHA-256, una cadena por empresa.**
6. **Las instancias conservan la versión del flujo con la que nacieron.**
7. **Reglas y parámetros con fecha de vigencia.** La Ley 1733 de Bolivia cambia el cálculo del IVA en una fecha aún no fijada.
8. **Google Cloud con nivel gratuito:** Cloud Run para la API, PostgreSQL en una VM e2-micro, Cloud Storage para evidencias. Sin Redis ni balanceador. Cloud SQL se paga antes de cargar datos reales de la primera empresa.
9. **Pila prevista:** monorepositorio con pnpm; API en Node.js, TypeScript y Fastify; cliente en React, Vite, TanStack Query y React Flow; Terraform; GitHub Actions.

## Reglas de trabajo

- Idioma del proyecto: español latinoamericano, sin voseo, en documentación, mensajes de commit e interfaz.
- No crear recursos facturables en Google Cloud ni salir del nivel gratuito sin aprobación explícita de Andrés.
- No cambiar la configuración activa de `gcloud` ni tocar otros proyectos de la cuenta; usar siempre `--project`.
- Todo cambio de esquema debe pasar `db/pruebas/aislamiento_y_parametros.sql`. Un resultado distinto del esperado bloquea el cambio.
- Toda tabla nueva con datos de empresa lleva `empresa_id`, política de aislamiento y `FORCE ROW LEVEL SECURITY`.
- La caché nunca guarda datos de control (bitácora, instancias, tabla unificada), y toda clave de caché de empresa incluye la empresa.
- Los controles legales (bancarización, validación de factura, segregación de funciones) son reglas deterministas. Un agente de IA no los sustituye ni los elude, y nunca decide por encima del menor de sus tres límites: el del paso, el de la empresa y el global.
- Cada paso de un flujo cita su norma con el formato `Norma:edición, cláusula`, tomado de `Referencia/`.
- Los datos marcados «por confirmar» o «CG» no se promueven a requisito ni a parámetro de producción sin validación de un profesional local.
- Aplicar el estándar DevSecOps de SeguridadGeneral. No modificar otros directorios de proyectos de Andrés sin pedirlo.
- Antes de inicializar, desplegar o cambiar arquitectura, presentar el plan y esperar aprobación.

## Cómo ejecutar la prueba del esquema

Sobre un PostgreSQL 16 vacío y como superusuario: cargar `db/schema.sql` y luego `db/pruebas/aislamiento_y_parametros.sql`. Cada línea `Tn` indica el resultado esperado; los errores que anuncia como esperados son los controles funcionando.

## Pendientes que decide Andrés

- Aprobación del plan maestro.
- Proveedor de identidad: Identity Platform o Firebase Authentication, previa confirmación de su precio.
- Sistema contable de destino, que puede variar por empresa.
- Validación profesional de los parámetros tributarios de Bolivia.
