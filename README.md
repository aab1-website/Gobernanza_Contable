# Gobernanza Contable — Bolivia

Plataforma multiempresa de gobernanza para empresas privadas en Bolivia. Cada empresa tiene sus propios parámetros, flujos y matriz de autoridad, sobre parámetros globales comunes a todas. La empresa diseña sus flujos de costos e ingresos con pasos manuales, automáticos y de decisión fundamentada (incluso con agentes de IA). Cada operación concluida produce una fila en una tabla unificada que alimenta el libro mayor y es trazable hasta cada acción individual.

## Estado

Fase de diseño. Existe un prototipo funcional de las pantallas y la documentación de arquitectura. La nube es Google Cloud, solo con nivel gratuito mientras alcance. **El proyecto de Google Cloud está creado** (`gobernanza-contable`, número `1062033118366`) con sus API habilitadas y un presupuesto de alerta, sin ningún recurso. El repositorio está en https://github.com/aab1-website/Gobernanza_Contable con el estándar DevSecOps. La infraestructura y el código esperan la aprobación del plan maestro.

## Contenido

| Ruta | Qué es |
| --- | --- |
| `prototipo/index.html` | Prototipo interactivo de las ocho pantallas. Se abre con doble clic en cualquier navegador; no necesita instalación ni servidor |
| `docs/01-plan-maestro-arquitectura.md` | Arquitectura en nueve pilares, diagrama, estructura de directorios y tecnologías |
| `docs/02-modelo-de-datos.md` | Tabla unificada, trazabilidad y bitácora encadenada |
| `docs/03-catalogo-de-flujos-bolivia.md` | Los siete flujos estándar, sus pasos, controles y normas |
| `docs/04-hoja-de-ruta.md` | Fases, riesgos y decisiones pendientes |
| `docs/05-gcp-nivel-gratuito.md` | Servicios de Google Cloud por capa, límites del nivel gratuito y cuándo salir de él |
| `db/schema.sql` | Esquema PostgreSQL con dos niveles (global y empresa) y seguridad a nivel de fila. Ejecutado en PostgreSQL 16 |
| `db/pruebas/aislamiento_y_parametros.sql` | 18 comprobaciones de aislamiento entre empresas y de jerarquía de parámetros |
| `infra/gcp/crear-proyecto.sh` | Crea el proyecto de Google Cloud sin recursos facturables. Ejecutado el 2026-11-20 |
| `api/openapi.yaml` | Contrato OpenAPI 3.1 de la API. Validado contra la especificación |
| `Referencia/` | Investigación: estándares de referencia, compendio normativo por artículo y particularización de once países, en PDF y en Markdown |
| `CLAUDE.md` | Contexto, decisiones y reglas del proyecto para Claude Code |
| `docs/00-prompt-claude-code.md` | Prompt de arranque para crear el repositorio y el proyecto de Google Cloud desde Claude Code |

## El prototipo

Ocho pantallas sobre datos de ejemplo de tres empresas ficticias, con selector de empresa en la cabecera:

1. **Panel:** indicadores, integridad de la bitácora y pendientes.
2. **Flujos:** catálogo de los siete flujos estándar.
3. **Diseñador:** arma y reordena pasos, configura roles, reglas, criterios y agentes; valida el diseño contra los controles de referencia.
4. **Matriz de autoridad:** qué rol aprueba según familia e importe.
5. **Ejecución:** inicia instancias y ejecuta cada paso; aplica segregación de funciones, bancarización y demás controles.
6. **Tabla unificada:** costos e ingresos con la misma estructura, totales y exportación para el libro mayor.
7. **Trazabilidad:** del asiento propuesto a cada acción, con su huella encadenada.
8. **Parámetros:** los globales, comunes a todas las empresas, y los propios de la empresa activa, que solo pueden ser más estrictos que el global.

Límites del prototipo:

- Los datos viven solo en el navegador donde se abre.
- La validación de facturas ante el SIN está simulada.
- El agente de IA está simulado con reglas deterministas.
- Las personas, empresas e importes son ficticios.
- Varios parámetros tributarios están marcados «por confirmar» y requieren validación de un profesional boliviano.
