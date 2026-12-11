import type { IdVista } from '../app/rutas';

// Contenido del manual y de la ayuda rápida, como datos tipados. Cada afirmación se confirmó contra
// el archivo que se cita en `fuentes`; si el código cambia, se corrige aquí. Sin normas ni alícuotas.

export type Bloque =
  | { tipo: 'parrafo'; texto: string }
  | { tipo: 'lista'; items: readonly string[] }
  | { tipo: 'pasos'; items: readonly string[] };

export interface Seccion {
  id: string;
  titulo: string;
  bloques: readonly Bloque[];
  /** Archivos del repositorio donde se confirma lo dicho (se muestran como «Fuente en el código»). */
  fuentes: readonly string[];
}

export interface AyudaDeVista {
  que: string;
  /** De tres a cinco pasos. */
  pasos: readonly string[];
  quien: string;
  /** Identificador de la sección del manual que amplía esta ayuda. */
  seccion: string;
}

const p = (texto: string): Bloque => ({ tipo: 'parrafo', texto });
const lista = (...items: string[]): Bloque => ({ tipo: 'lista', items });
const pasos = (...items: string[]): Bloque => ({ tipo: 'pasos', items });

const LECTURA = 'Cualquier persona con membresía activa en la empresa puede ver esta pantalla.';

export const SECCIONES: readonly Seccion[] = [
  {
    id: 'introduccion',
    titulo: 'Qué es esta plataforma',
    bloques: [
      p(
        'Gobernanza Contable ayuda a una empresa a ordenar cómo se aprueban y registran sus costos e ingresos antes de que lleguen al libro mayor. Cada empresa define sus flujos, es decir, la secuencia de pasos que sigue una operación, y la plataforma deja constancia de quién hizo qué, cuándo y con qué fundamento.',
      ),
      p(
        'La plataforma no lleva la contabilidad: no emite asientos ni estados financieros. Entrega el respaldo de cada operación, con su recorrido completo, para que el sistema contable de la empresa lo reciba y para que cualquier operación pueda revisarse hasta cada acción individual.',
      ),
      p(
        'Este manual está disponible solo con la sesión iniciada. En cada pantalla encontrará un botón «Ayuda» con un resumen breve y un enlace a la sección correspondiente de este manual.',
      ),
    ],
    fuentes: ['CLAUDE.md', 'docs/01-plan-maestro-arquitectura.md'],
  },
  {
    id: 'conceptos',
    titulo: 'Conceptos básicos',
    bloques: [
      p('Estas son las palabras que se repiten en toda la plataforma.'),
      lista(
        'Empresa y membresía: una persona puede trabajar en varias empresas. Su pertenencia a cada una se llama membresía y puede estar activa o inactiva. Todo lo que ve y hace la persona corresponde a la empresa elegida en la parte superior de la pantalla.',
        'Flujo: la secuencia de pasos que sigue un tipo de operación. Pertenece a una familia, «Costo» o «Ingreso», y tiene un tratamiento fiscal, «Con IVA» o «Sin IVA».',
        'Versión de un flujo: cada vez que se publica un diseño nace una versión nueva, numerada, que ya no se modifica. Una operación en curso conserva la versión con la que nació, aunque después se publique otra.',
        'Tipos de paso: «Manual» (lo realiza una persona con el rol indicado), «Automático» (el sistema aplica una regla, por ejemplo verificar presupuesto o calcular impuestos), «Decisión» (alguien aprueba o rechaza y debe fundamentarlo) y «Registro» (cierra el flujo y alimenta la tabla unificada).',
        'Modos de decisión: «Por matriz de autoridad» (el rol que decide depende de la familia y del importe), «Una persona» (un rol fijo decide) y «Un agente de IA» (hoy no habilitado; ver la sección «Segregación de funciones y agentes de IA»).',
        'Matriz de autoridad: una tabla de tramos de importe, por familia, que indica qué rol aprueba cada tramo. El importe inicial de cada tramo se incluye y el final se excluye.',
        'Instancia: una operación concreta que recorre un flujo, por ejemplo una compra. Su estado es «En curso», «Bloqueada» (una regla no se cumplió y espera una corrección), «Rechazada» o «Completada». Las dos últimas son definitivas.',
        'Bitácora: el registro de todo lo que ocurre en la empresa. Cada acción queda encadenada a la anterior mediante una huella digital (SHA-256), una por empresa; si alguien alterara una acción pasada, la verificación de integridad lo detecta.',
        'Tabla unificada: una fila por cada operación concluida, lista para alimentar el libro mayor. Su pantalla estará disponible en la fase 4.',
        'Segregación de funciones: quien solicita una operación no la aprueba ni ejecuta su pago. Se explica en su propia sección.',
        'Verificación en dos pasos (TOTP): un código de seis dígitos que genera una aplicación de autenticación en su teléfono. Las decisiones y los cambios de administración la exigen.',
      ),
    ],
    fuentes: [
      'packages/motor/src/tipos.ts',
      'packages/motor/src/matriz.ts',
      'apps/web/src/pantallas/ejecucion/comun.tsx',
      'apps/web/src/pantallas/disenador/modelo.ts',
      'CLAUDE.md',
    ],
  },
  {
    id: 'primeros-pasos',
    titulo: 'Primeros pasos',
    bloques: [
      pasos(
        'Ingrese con su correo y contraseña o con Google. El acceso es solo por invitación: si no tiene una, pídala al administrador de la plataforma.',
        'Elija la empresa en el selector «Empresa» de la parte superior. Sin empresa elegida, las pantallas piden que elija una.',
        'Active la verificación en dos pasos en «Cuenta»: escanee el código QR con su aplicación de autenticación e ingrese el código de seis dígitos. Al confirmar, la sesión se cierra; ingrese de nuevo con el código.',
        'Recuerde que la verificación en dos pasos solo vale si su ingreso fue hace 12 horas o menos. Pasado ese tiempo, la plataforma pide ingresar de nuevo con el código antes de decidir o de cambiar la administración.',
      ),
      p(
        'El menú lateral se abre y se cierra con el botón de tres rayas de la parte superior izquierda. En una pantalla ancha puede dejarlo con íconos y etiquetas o solo con íconos, y la plataforma recuerda su elección. En un teléfono el menú aparece sobre la pantalla y se cierra con la tecla Escape o al elegir una vista.',
      ),
    ],
    fuentes: [
      'apps/web/src/identidad/Ingreso.tsx',
      'apps/web/src/pantallas/cuenta/index.tsx',
      'apps/api/src/segundo-factor.ts',
      'apps/web/src/app/Marco.tsx',
    ],
  },
  {
    id: 'panel',
    titulo: 'Panel',
    bloques: [
      p(
        'Es la pantalla de inicio. Resume el estado de la empresa elegida y le avisa qué le toca hacer.',
      ),
      lista(
        'Indicadores: cuántas operaciones están «En curso», «Bloqueadas», «Rechazadas» y «Completadas», y cuántos flujos tiene la empresa.',
        '«Me corresponden»: las operaciones pendientes que esperan una acción suya, con su código, descripción, importe y paso actual. El enlace «Ir a Ejecución» lleva a la bandeja completa.',
        '«Integridad de la bitácora»: el botón «Verificar integridad» recorre la cadena de huellas de la empresa. Si está intacta informa «Cadena íntegra» con el número de acciones verificadas; si no, indica desde qué acción aparece la alteración.',
        '«Últimos cambios de gobernanza»: una tabla con los cambios de gobernanza más recientes de la empresa, es decir, las acciones que no pertenecen a una operación concreta, con su objeto, su resultado, quién los hizo y cuándo.',
      ),
      p(`${LECTURA} Verificar la integridad no exige rol especial ni verificación en dos pasos.`),
    ],
    fuentes: [
      'apps/web/src/pantallas/panel/index.tsx',
      'apps/api/src/rutas/integridad.ts',
      'apps/api/src/rutas/gobernanza.ts',
    ],
  },
  {
    id: 'flujos',
    titulo: 'Flujos',
    bloques: [
      p(
        'Lista los flujos de la empresa. Cada empresa parte de las plantillas globales de flujos estándar y las adapta a su gobernanza; los cambios son solo suyos.',
      ),
      lista(
        'La tabla muestra el nombre, la familia (Costo o Ingreso), el tratamiento (Con IVA o Sin IVA) y la versión vigente («Sin publicar» si todavía no tiene ninguna).',
        '«Diseñar» abre el flujo en el Diseñador y «Ejecutar» abre la pantalla de Ejecución para ese flujo.',
        '«Nuevo flujo» pide un nombre de 3 a 120 caracteres, la familia y el tratamiento fiscal. El botón aparece solo para quien administra la empresa.',
      ),
      p(
        `${LECTURA} Para crear un flujo hace falta el rol «Administrador de la empresa» y la verificación en dos pasos reciente. La plataforma comprueba primero la verificación en dos pasos y después el rol; sin el rol responde «Sin permiso».`,
      ),
    ],
    fuentes: ['apps/web/src/pantallas/flujos/index.tsx', 'apps/api/src/rutas/diseno.ts'],
  },
  {
    id: 'disenador',
    titulo: 'Diseñador',
    bloques: [
      p(
        'Permite armar un flujo combinando pasos manuales, automáticos, decisiones y un registro final. Mientras edita, la plataforma lo valida contra los controles de referencia y muestra los resultados en «Validación del diseño».',
      ),
      pasos(
        'Elija el flujo en el selector «Flujo».',
        'Agregue pasos con los botones «Manual», «Automático», «Decisión» y «Registro», y ordénelos con los controles del lienzo.',
        'Seleccione un paso para editar sus propiedades: tipo, norma de respaldo («Norma:edición, cláusula»), evidencia exigida, regla que aplica el sistema, modo de decisión, rol, límite de autonomía y criterios de decisión.',
        'Revise «Validación del diseño». Los mensajes en rojo son errores que impiden publicar; los de color ámbar son avisos que no lo impiden.',
        'Pulse «Publicar versión N». Un flujo necesita al menos dos pasos para publicarse. La versión publicada ya no se modifica.',
      ),
      p(
        'Cada control es obligatorio (un error impide publicar) o recomendado (un aviso) según la configuración global de la plataforma. Los doce controles y su mensaje son:',
      ),
      lista(
        'Estructura: «un paso automático necesita una regla» y «una decisión necesita su modo». Siempre es un error.',
        'Registro final: «El flujo no termina en un paso de Registro: no alimentará la tabla unificada.»',
        'Registro último: «El paso de Registro debería ser el último del flujo.»',
        'Decisión previa al registro: «No hay una decisión fundamentada antes del registro.»',
        'Segregación de funciones: «el rol que aprueba es el mismo que solicita. Falta segregación de funciones.»',
        'Criterios de decisión: «defina los criterios de decisión para que el fundamento sea verificable.»',
        'Límite del agente: «un agente con autonomía necesita un límite de importe mayor a cero.»',
        'Rol en los pasos: «indique el rol que decide o confirma» y «falta el rol responsable.»',
        'Bancarización en pagos: «Hay un pago sin regla de bancarización previa.» (solo en flujos de costo).',
        'Impuestos con IVA: «El flujo lleva IVA pero no tiene el paso de cálculo de impuestos y retenciones.»',
        'Evidencia documental: «Ningún paso exige evidencia documental.»',
        'Norma citada: «la norma debe citarse con el formato «Norma:edición, cláusula».»',
      ),
      p(
        'Además, la pantalla avisa si el límite de autonomía de un paso no es un importe en Bs válido y si el rol indicado no existe en la empresa. Un rol inexistente impide publicar. Mientras haya cambios sin publicar, la pantalla muestra «Cambios sin publicar» y el navegador pide confirmación antes de cerrarse.',
      ),
      p(
        `${LECTURA} Publicar una versión exige el rol «Administrador de la empresa» y la verificación en dos pasos reciente; el botón de publicar aparece solo para quien administra.`,
      ),
    ],
    fuentes: [
      'packages/motor/src/validar-flujo.ts',
      'apps/web/src/pantallas/disenador/index.tsx',
      'apps/web/src/pantallas/disenador/modelo.ts',
      'apps/api/src/rutas/diseno.ts',
    ],
  },
  {
    id: 'matriz',
    titulo: 'Matriz de autoridad',
    bloques: [
      p(
        'Define qué rol aprueba según la familia (Costos o Ingresos) y el importe de la operación. Los pasos de decisión configurados «por matriz» la consultan al ejecutarse.',
      ),
      lista(
        'Cada fila es un tramo: «Desde Bs» (incluido), «Hasta Bs (excluido)», que puede quedar vacío para «Sin límite», y el «Rol que aprueba».',
        'Los tramos de una misma familia no pueden superponerse. La pantalla lo señala antes de guardar.',
        'Si entre dos tramos queda un vacío, o si no hay tramo para un importe, las operaciones de ese importe se bloquean hasta que exista una regla; la plataforma avisa de estos vacíos al guardar.',
        'Una familia sin tramos no puede decidir ninguna operación por matriz.',
      ),
      p(
        `${LECTURA} Agregar, quitar y guardar tramos exige el rol «Administrador de la empresa» y la verificación en dos pasos reciente. La plataforma comprueba primero la verificación en dos pasos y después el rol. Sin el rol, los campos aparecen deshabilitados.`,
      ),
    ],
    fuentes: [
      'apps/web/src/pantallas/matriz/index.tsx',
      'apps/web/src/pantallas/matriz/modelo.ts',
      'apps/api/src/rutas/matriz.ts',
      'packages/motor/src/matriz.ts',
    ],
  },
  {
    id: 'ejecucion',
    titulo: 'Ejecución',
    bloques: [
      p('Es el lugar de trabajo diario: aquí se inician las operaciones y se avanza en cada paso.'),
      lista(
        'Bandeja: «Me corresponden» muestra lo que espera una acción suya y «Todas» muestra todas las operaciones de la empresa, con un filtro por estado.',
        'Nueva instancia: elija el flujo e indique descripción, contraparte, importe en Bs, número y fecha del documento, medio de pago (transferencia, cheque o efectivo), si tiene factura y, en costos con IVA, si es un bien o un servicio. Las declaraciones del solicitante (contraparte verificada y gasto dentro del presupuesto) las hace quien inicia la operación. La fecha del documento no puede ser posterior a hoy.',
        'Paso manual: si le corresponde, escriba una nota y adjunte evidencias; luego «Registrar paso». El archivo no se sube: la plataforma registra solo su huella digital.',
        'Decisión: lea los criterios, escriba el fundamento (mínimo 10 caracteres) y pulse «Aprobar» o «Rechazar». Una operación rechazada termina ahí.',
        'Corregir y reintentar: cuando una regla automática no se cumple, la operación queda «Bloqueada». Solo quien la solicitó puede corregir el dato que usa esa regla y reintentar, desde «Corregir y reintentar», con un fundamento de al menos 10 caracteres. Si el bloqueo es por la matriz o por la configuración del paso, no hay datos que corregir: quien la solicitó la reintenta sin corregir nada, una vez arreglada la causa.',
        'Cada operación muestra su recorrido por pasos y su bitácora, con el fundamento y las huellas de cada acción.',
      ),
      p(
        'Quién puede qué: cualquier miembro de la empresa puede iniciar una operación. Un paso manual lo ejecuta quien tiene el rol que el paso indica. Una decisión la toma quien tiene el rol exigido (el que fija la matriz según el importe o el que indica el paso) y exige la verificación en dos pasos reciente. Las reglas de segregación de funciones se explican en su sección.',
      ),
    ],
    fuentes: [
      'apps/web/src/pantallas/ejecucion/Bandeja.tsx',
      'apps/web/src/pantallas/ejecucion/NuevaInstancia.tsx',
      'apps/web/src/pantallas/ejecucion/Acciones.tsx',
      'apps/web/src/pantallas/ejecucion/Detalle.tsx',
      'apps/api/src/rutas/instancias.ts',
      'packages/motor/src/motor.ts',
    ],
  },
  {
    id: 'tabla',
    titulo: 'Tabla unificada',
    bloques: [
      p(
        'Reunirá una fila por cada operación concluida, con los datos que necesita el libro mayor y el camino hasta cada acción que la originó. Esta pantalla estará disponible en la fase 4; hoy aparece deshabilitada en el menú.',
      ),
    ],
    fuentes: ['apps/web/src/pantallas/tabla/index.tsx', 'docs/04-hoja-de-ruta.md'],
  },
  {
    id: 'traza',
    titulo: 'Trazabilidad',
    bloques: [
      p(
        'Permitirá seguir una fila de la tabla unificada hasta las acciones individuales de la bitácora. Esta pantalla estará disponible en la fase 4; hoy aparece deshabilitada en el menú. Mientras tanto, la bitácora de cada operación se consulta en «Ejecución» y su integridad se verifica en el «Panel».',
      ),
    ],
    fuentes: ['apps/web/src/pantallas/traza/index.tsx', 'docs/04-hoja-de-ruta.md'],
  },
  {
    id: 'parametros',
    titulo: 'Parámetros',
    bloques: [
      p(
        'Muestra, para cada parámetro, el valor global, el valor propio de la empresa y el vigente hoy, con su base normativa.',
      ),
      lista(
        'Un valor propio solo puede ser más estricto que el global. La plataforma lo rechaza si no lo es.',
        'Un valor propio rige desde hoy o desde una fecha posterior; no se pueden fijar vigencias pasadas.',
        'La columna «Tipo» indica si el parámetro es «Personalizable» o «Solo global». Los de tipo «Solo global», como las alícuotas de impuestos, no se pueden personalizar.',
        '«Fijar» guarda el valor propio con su fecha de vigencia y «Retirar» lo elimina para volver al valor global.',
      ),
      p(
        `${LECTURA} Fijar y retirar valores exige el rol «Administrador de la empresa» y la verificación en dos pasos reciente (se comprueba primero la verificación y después el rol); los controles de edición aparecen solo para quien administra.`,
      ),
    ],
    fuentes: ['apps/web/src/pantallas/parametros/index.tsx', 'apps/api/src/rutas/parametros.ts'],
  },
  {
    id: 'personas',
    titulo: 'Personas',
    bloques: [
      p(
        'Muestra quiénes pertenecen a la empresa, el estado de su membresía y los roles que tienen vigentes.',
      ),
      lista(
        'La invitación de personas nuevas la hace el administrador de la plataforma, no esta pantalla.',
        'Se pueden asignar y retirar roles, y activar o desactivar la membresía de una persona.',
        '«Nuevo rol» crea un rol de la empresa, con un nombre de al menos dos caracteres, que luego puede usarse en la matriz y en los flujos.',
        'El rol «Administrador de la empresa» es el que habilita los cambios de diseño, matriz, parámetros y personas.',
      ),
      p(
        `${LECTURA} Crear roles, asignarlos y retirarlos, y activar o desactivar membresías exige el rol «Administrador de la empresa» y la verificación en dos pasos reciente (se comprueba primero la verificación y después el rol).`,
      ),
      lista(
        'Nadie cambia sus propios roles ni su propia membresía: «No puede cambiar sus propios roles ni su membresía; lo hace otro administrador.»',
        'La empresa debe conservar al menos un administrador: «La empresa debe conservar al menos una persona con el rol «Administrador de la empresa».»',
      ),
    ],
    fuentes: [
      'apps/web/src/pantallas/personas/index.tsx',
      'apps/api/src/rutas/personas.ts',
      'apps/api/src/rutas/gobernanza.ts',
      'apps/api/src/autorizacion.ts',
    ],
  },
  {
    id: 'cuenta',
    titulo: 'Cuenta',
    bloques: [
      p('Muestra con qué persona inició sesión y si esa sesión trae verificación en dos pasos.'),
      pasos(
        'Si ingresó con correo y contraseña, escriba su contraseña en el campo indicado; si ingresó con Google, déjelo vacío.',
        'Pulse «Activar verificación en dos pasos» y escanee el código QR con su aplicación de autenticación. Si no puede escanearlo, cargue a mano la clave que se muestra.',
        'Escriba el código de 6 dígitos y pulse «Confirmar». La sesión se cierra por seguridad.',
        'Ingrese de nuevo con el código. En «Cuenta» verá «La sesión actual trae verificación en dos pasos».',
      ),
      p(
        'Si la sesión no trae verificación en dos pasos, la pantalla lo advierte porque las decisiones la exigen. Cualquier persona puede activarla en su propia cuenta.',
      ),
    ],
    fuentes: ['apps/web/src/pantallas/cuenta/index.tsx', 'apps/api/src/segundo-factor.ts'],
  },
  {
    id: 'segregacion',
    titulo: 'Segregación de funciones y agentes de IA',
    bloques: [
      p(
        'Estas reglas son deterministas: la plataforma las aplica siempre y ninguna persona ni agente puede eludirlas.',
      ),
      lista(
        'Quien solicita una operación no la aprueba: «Segregación de funciones: quien solicita no puede aprobar.»',
        'El pago no lo ejecuta quien solicitó la operación ni quien aprobó una decisión de esa misma operación.',
        'Solo quien solicitó una operación bloqueada puede corregir sus datos.',
        'Toda decisión y toda corrección exigen un fundamento de al menos 10 caracteres.',
        'Al diseñar un flujo, el control de segregación señala una decisión que no va por matriz cuando el rol que decide es el mismo del primer paso, si este es manual. Según la configuración global puede ser un error, que impide publicar, o un aviso.',
      ),
      p(
        'Agentes de IA: hasta la fase 6 no hay agente habilitado. Si un paso se configura con un agente, la decisión siempre pasa a una persona. Cuando se habilite, el agente nunca decidirá por encima del menor de tres límites: el del paso, el de la empresa y el global.',
      ),
    ],
    fuentes: [
      'packages/motor/src/motor.ts',
      'packages/motor/src/agente.ts',
      'apps/api/src/ejecucion.ts',
    ],
  },
  {
    id: 'errores',
    titulo: 'Preguntas frecuentes: mensajes de error',
    bloques: [
      p(
        'Estos son los mensajes que puede ver, qué significan y qué hacer. Los textos están copiados tal como los muestra la plataforma.',
      ),
      lista(
        '«No autorizado» («La solicitud no se pudo completar (código 401)»): la sesión no es válida o venció. Ingrese de nuevo.',
        '«Sin permiso» con «Se requiere el rol «Administrador de la empresa»»: la acción es de administración y su cuenta no tiene ese rol vigente hoy (se comprueba después de la verificación en dos pasos). Pídalo a un administrador.',
        '«Sin permiso» por rol en un paso: «La decisión del paso … corresponde al rol …» o «El paso … lo ejecuta el rol …». Otro rol debe actuar.',
        '«Sin permiso» por segregación de funciones: «Segregación de funciones: quien solicita no puede aprobar.», «quien solicita no ejecuta el pago» o «quien aprobó una decisión de esta instancia no ejecuta el pago». Debe actuar otra persona.',
        '«Verificación en dos pasos» («Esta acción exige verificación en dos pasos reciente. Ingrese de nuevo con el código de su aplicación desde «Cuenta».»): la sesión no trae el código o su ingreso tiene más de 12 horas. Si nunca la activó, hágalo en «Cuenta»; si venció, ingrese de nuevo con el código.',
        '«Conflicto»: la operación no está en el estado que la acción necesita, por ejemplo «La instancia ya está completada.», «El paso actual no es una decisión pendiente.» o «Solo se corrige una instancia bloqueada.». Actualice la pantalla para ver el estado real.',
        '«Solicitud no válida»: los datos no cumplen una regla, por ejemplo «Escriba el fundamento de la decisión (al menos 10 caracteres).», «Adjunte la evidencia requerida: …» o «El diseño no cumple los controles obligatorios.», seguido de la lista de errores que debe corregir.',
        '«Demasiadas solicitudes» («Demasiadas solicitudes; reintente en N s»): se superó un límite de uso. Espere el tiempo indicado. Los límites son 300 solicitudes por minuto por persona, 3.000 por empresa y 20 decisiones o pasos manuales por minuto por persona; además, 30 respuestas «No autorizado» en 60 segundos desde una misma dirección bloquean temporalmente esa dirección.',
      ),
    ],
    fuentes: [
      'apps/web/src/api/errores.ts',
      'apps/api/src/errores-motor.ts',
      'apps/api/src/autorizacion.ts',
      'apps/api/src/segundo-factor.ts',
      'apps/api/src/limites.ts',
      'packages/motor/src/motor.ts',
    ],
  },
];

export const AYUDA: Readonly<Record<IdVista, AyudaDeVista>> = {
  panel: {
    que: 'Resume el estado de la empresa elegida y le muestra qué operaciones esperan una acción suya.',
    pasos: [
      'Revise los indicadores de operaciones en curso, bloqueadas, rechazadas y completadas.',
      'Mire «Me corresponden» para ver lo que debe hacer usted.',
      'Pulse «Verificar integridad» para comprobar que la bitácora no fue alterada.',
    ],
    quien: 'Cualquier miembro activo de la empresa.',
    seccion: 'panel',
  },
  flujos: {
    que: 'Lista los flujos de la empresa y permite abrirlos para diseñarlos o ejecutarlos.',
    pasos: [
      'Busque el flujo en la tabla y revise su familia y su versión vigente.',
      'Pulse «Diseñar» para editarlo o «Ejecutar» para iniciar una operación.',
      'Para crear uno nuevo, pulse «Nuevo flujo», escriba el nombre y elija familia y tratamiento.',
    ],
    quien:
      'Todos pueden ver los flujos. Crear uno exige ser administrador de la empresa y tener la verificación en dos pasos.',
    seccion: 'flujos',
  },
  disenador: {
    que: 'Arma el flujo con pasos manuales, automáticos, decisiones y registro, y lo valida mientras se edita.',
    pasos: [
      'Elija el flujo y agregue los pasos que necesita.',
      'Seleccione cada paso y complete su rol, su norma y su evidencia.',
      'Corrija lo que marque «Validación del diseño»: lo rojo impide publicar.',
      'Pulse «Publicar versión» cuando el diseño esté listo.',
    ],
    quien:
      'Todos pueden ver el diseño. Publicar exige ser administrador de la empresa y tener la verificación en dos pasos.',
    seccion: 'disenador',
  },
  matriz: {
    que: 'Define qué rol aprueba según la familia y el importe de la operación.',
    pasos: [
      'En cada familia, agregue un tramo con su importe inicial, su importe final y el rol que aprueba.',
      'Verifique que los tramos no se superpongan ni dejen vacíos.',
      'Pulse «Guardar» para aplicar la matriz.',
    ],
    quien:
      'Todos pueden verla. Cambiarla exige ser administrador de la empresa y tener la verificación en dos pasos.',
    seccion: 'matriz',
  },
  ejecucion: {
    que: 'Inicia operaciones y avanza en cada paso: registrar, decidir y corregir.',
    pasos: [
      'Revise «Me corresponden» o pulse «Nueva instancia» para iniciar una operación.',
      'Abra la operación y realice el paso que le toca.',
      'En una decisión, escriba un fundamento de al menos 10 caracteres y apruebe o rechace.',
      'Si la operación queda bloqueada, quien la solicitó corrige el dato y reintenta.',
    ],
    quien:
      'Cualquier miembro puede iniciar. Cada paso lo hace el rol que indica; decidir exige la verificación en dos pasos.',
    seccion: 'ejecucion',
  },
  tabla: {
    que: 'Reunirá una fila por cada operación concluida para alimentar el libro mayor.',
    pasos: [
      'Esta pantalla estará disponible en la fase 4.',
      'Mientras tanto, consulte la bitácora de cada operación en «Ejecución».',
      'Verifique la integridad de la bitácora en el «Panel».',
    ],
    quien: 'Todavía no está disponible.',
    seccion: 'tabla',
  },
  traza: {
    que: 'Permitirá seguir cada fila de la tabla unificada hasta las acciones que la originaron.',
    pasos: [
      'Esta pantalla estará disponible en la fase 4.',
      'Mientras tanto, consulte la bitácora de cada operación en «Ejecución».',
      'Verifique la integridad de la bitácora en el «Panel».',
    ],
    quien: 'Todavía no está disponible.',
    seccion: 'traza',
  },
  parametros: {
    que: 'Muestra el valor global, el propio y el vigente de cada parámetro, con su base normativa.',
    pasos: [
      'Revise el valor vigente y su tipo: «Personalizable» o «Solo global».',
      'Para fijar un valor propio, escríbalo, elija la fecha desde la que rige y pulse «Fijar».',
      'Para volver al valor global, pulse «Retirar».',
    ],
    quien:
      'Todos pueden verlos. Cambiarlos exige ser administrador de la empresa y tener la verificación en dos pasos; un valor propio solo puede ser más estricto que el global.',
    seccion: 'parametros',
  },
  personas: {
    que: 'Muestra quiénes pertenecen a la empresa, sus roles y el estado de su membresía.',
    pasos: [
      'Busque a la persona en la tabla.',
      'Asigne o retire roles, o active o desactive su membresía.',
      'Cree un rol nuevo con «Nuevo rol» si la empresa lo necesita.',
    ],
    quien:
      'Todos pueden verla. Cambiarla exige ser administrador de la empresa y tener la verificación en dos pasos. Las invitaciones las hace el administrador de la plataforma.',
    seccion: 'personas',
  },
  cuenta: {
    que: 'Muestra su sesión y le permite activar la verificación en dos pasos.',
    pasos: [
      'Escriba su contraseña si ingresó con correo y pulse «Activar verificación en dos pasos».',
      'Escanee el código QR con su aplicación de autenticación.',
      'Escriba el código de 6 dígitos y pulse «Confirmar».',
      'Ingrese de nuevo con el código.',
    ],
    quien: 'Cualquier persona con sesión iniciada, para su propia cuenta.',
    seccion: 'cuenta',
  },
  manual: {
    que: 'Explica qué hace cada pantalla, quién puede usarla y qué significan los mensajes de error.',
    pasos: [
      'Elija una sección en el índice.',
      'Lea qué permite hacer la pantalla y qué rol exige.',
      'Abra «Fuente en el código» si necesita saber dónde se confirma cada dato.',
    ],
    quien: 'Cualquier persona con sesión iniciada.',
    seccion: 'introduccion',
  },
};
