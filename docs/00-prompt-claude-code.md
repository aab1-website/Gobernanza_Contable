# Prompt de arranque para Claude Code

Abrir Claude Code en `~/Gobernanza_Contable` y pegar el texto del bloque.

```text
Eres el agente principal del proyecto Gobernanza Contable. Trabaja en este directorio (~/Gobernanza_Contable). Responde en español latinoamericano, sin voseo.

CONTEXTO
Antes de actuar, lee en este orden: CLAUDE.md, README.md, docs/01-plan-maestro-arquitectura.md, docs/05-gcp-nivel-gratuito.md y docs/04-hoja-de-ruta.md. El resto de docs/, db/, api/ y Referencia/ es material de consulta: no lo reescribas. El proyecto está en fase 0 (diseño): hay documentación, un esquema PostgreSQL ya probado, un contrato OpenAPI, un prototipo de pantallas y la investigación normativa. No hay código de aplicación ni infraestructura.

OBJETIVO DE ESTA SESIÓN
Dejar creados el repositorio y el proyecto de Google Cloud, sin ningún recurso facturable, y detenerte ahí.

TAREA 1 — Repositorio
1. Comprueba el estado del directorio (¿ya es un repositorio Git?) y del remoto https://github.com/aab1-website/Gobernanza_Contable.git (¿vacío o con contenido?). Si el remoto tiene contenido, intégralo sin sobrescribir nada y avísame de cualquier conflicto antes de resolverlo.
2. Aplica el estándar DevSecOps vigente de SeguridadGeneral (~/SeguridadGeneral) con su procedimiento de arranque de repositorios. Si ese procedimiento genera un CLAUDE.md, un README o un .gitignore, fusiónalos con los que ya existen aquí; no reemplaces los existentes. Lee de SeguridadGeneral lo que necesites, pero no modifiques ese directorio ni ningún otro proyecto.
3. Asegura un .gitignore que excluya secretos, credenciales, archivos de estado de Terraform y dependencias. Antes del primer commit, revisa que no se suba ningún secreto.
4. Los PDF de Referencia/ se versionan (pesan menos de 2 MB en total).
5. Haz el commit inicial con Conventional Commits y súbelo. Si el estándar exige rama protegida y solicitud de cambio, síguelo; si no, sube a main.

TAREA 2 — Proyecto de Google Cloud
1. Lee infra/gcp/crear-proyecto.sh completo antes de ejecutarlo. Hace cuatro cosas: crea el proyecto, lo vincula a facturación, habilita las API y crea un presupuesto de alerta. No crea recursos facturables y no cambia la configuración activa de gcloud. Nunca se ha ejecutado: si encuentras un error, corrígelo en el guion y dime qué cambiaste.
2. Verifica la sesión de gcloud y lista las cuentas de facturación abiertas. La correcta es la cuenta compartida de mis proyectos, la que recibe los créditos del Google Developer Program; NO es la de Hipatia ni la de PRETSO. Muéstrame la que vas a usar y espera mi confirmación antes de vincularla.
3. El identificador por defecto es gobernanza-contable. Si ya está tomado, propón una alternativa y confírmala conmigo. Si mis otros proyectos cuelgan de una organización o carpeta, usa la misma con ORGANIZATION o FOLDER.
4. Ejecuta el guion. No uses "gcloud config set": pasa siempre --project.
5. Verifica con comandos de solo lectura, y muéstrame la salida: que el proyecto existe y está activo, que la facturación quedó vinculada a la cuenta confirmada, que las API están habilitadas, que el presupuesto de alerta existe, y que no hay ningún recurso creado (ni instancias de Compute Engine, ni servicios de Cloud Run, ni depósitos de Cloud Storage).
6. Si el presupuesto falla por la moneda de la cuenta, repite solo ese paso con PRESUPUESTO en la moneda correcta.

TAREA 3 — Registro
1. Actualiza CLAUDE.md, README.md y docs/05-gcp-nivel-gratuito.md con el identificador y el número reales del proyecto y con el estado «creado».
2. Si existe un registro de proyectos en ~/Claude-Proyectos o en ~/FinOps-Ecosistema, dime qué habría que anotar allí; no lo edites tú.
3. Haz commit de estos cambios.

LÍMITES
- No crees máquinas virtuales, bases de datos, depósitos, servicios de Cloud Run ni nada que pueda generar cargo. El proyecto usa solo el nivel gratuito y aún no toca desplegar.
- No inicialices el monorepositorio, no instales dependencias y no escribas código de aplicación: eso es la fase 1 y requiere mi aprobación del plan maestro.
- No toques otros proyectos de Google Cloud ni otros directorios de mi equipo.
- Si un paso necesita un permiso que no tienes o una decisión mía, detente y pregúntame; no lo rodees.

ENTREGA
Un informe corto con: URL del repositorio y commit inicial; identificador, número y cuenta de facturación del proyecto de Google Cloud; la salida de las verificaciones; cualquier desviación respecto de este prompt; y la propuesta de pasos de la fase 1 de docs/04-hoja-de-ruta.md para que yo la apruebe.
```
