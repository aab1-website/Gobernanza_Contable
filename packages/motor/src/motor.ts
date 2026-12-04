import { limiteEfectivoAgente } from './agente.js';
import { centavosATexto, exigirCentavos } from './dinero.js';
import { rolPorMatriz } from './matriz.js';
import type {
  AccionNueva,
  AccionPrevia,
  Actor,
  Centavos,
  ContextoRegla,
  DatosInstancia,
  Entorno,
  ErrorMotor,
  Evento,
  FlujoDef,
  Instancia,
  PasoDef,
  Pendiente,
  RecomendacionAgente,
  ResultadoMotor,
} from './tipos.js';

type EventoDe<T extends Evento['tipo']> = Extract<Evento, { tipo: T }>;

const CLAVES_CORREGIBLES = [
  'documentoNumero',
  'medioPago',
  'contraparteVerificada',
  'dentroPresupuesto',
] as const;

/**
 * Datos que se pueden corregir según la regla del paso donde se bloqueó la instancia: solo el que
 * usa esa regla. Así una corrección no deshace un control ya validado en un paso anterior (por
 * ejemplo, borrar el número de documento para llegar a otro paso). Un bloqueo de matriz, de modo o
 * de rol, o de un paso sin regla de datos, no admite cambios: se reintenta sin corregir nada.
 */
export const CLAVES_POR_REGLA: Readonly<Record<string, (typeof CLAVES_CORREGIBLES)[number]>> = {
  documento: 'documentoNumero',
  bancarizacion: 'medioPago',
  contraparte: 'contraparteVerificada',
  presupuesto: 'dentroPresupuesto',
};

const FUNDAMENTO_MINIMO = 10;

function fallo(error: ErrorMotor, mensaje: string): ResultadoMotor {
  return { ok: false, error, mensaje };
}

function ordenar(f: FlujoDef): PasoDef[] {
  return [...f.pasos].sort((a, b) => a.orden - b.orden);
}

function aPrevia(a: AccionNueva): AccionPrevia {
  const ev = a.datos['evidencias'];
  return {
    pasoOrden: a.pasoOrden,
    resultado: a.resultado,
    usuarioId: a.usuarioId,
    evidencias: Array.isArray(ev) ? (ev as AccionPrevia['evidencias']) : [],
  };
}

type Decision =
  | {
      tipo: 'bloqueo';
      motivo: NonNullable<Pendiente['bloqueo']>['motivo'];
      texto: string;
      rolExigido: string | null;
      datos?: Record<string, unknown>;
    }
  | { tipo: 'auto'; rec: Extract<RecomendacionAgente, { tipo: 'aprobar' }>; limite: Centavos }
  | { tipo: 'pendiente'; pendiente: Pendiente; rec: RecomendacionAgente | null };

/** Determina quién decide un paso de decisión (o si el agente decide solo, o si no se puede continuar). */
function resolverDecision(paso: PasoDef, ctx: ContextoRegla, en: Entorno): Decision {
  const importe = ctx.instancia.datos.importe;
  const pend = (
    rolExigido: string,
    origen: Pendiente['origen'],
    recomendacionAgente: string | null,
  ): Pendiente => ({
    tipo: 'decision',
    pasoOrden: paso.orden,
    rolExigido,
    origen,
    recomendacionAgente,
    bloqueo: null,
  });
  if (paso.modo === null) {
    return {
      tipo: 'bloqueo',
      motivo: 'sin_modo',
      texto: `El paso «${paso.nombre}» no define el modo de decisión.`,
      rolExigido: paso.rol,
    };
  }
  if (paso.modo === 'matriz') {
    const r = rolPorMatriz(en.matriz, ctx.flujo.familia, importe);
    if (!r.ok) {
      return {
        tipo: 'bloqueo',
        motivo: r.motivo,
        rolExigido: null,
        texto: `No hay una regla de autoridad vigente para Bs ${centavosATexto(importe)} en la familia ${ctx.flujo.familia}.`,
        datos: { motivo: r.motivo },
      };
    }
    return { tipo: 'pendiente', pendiente: pend(r.rol, 'matriz', null), rec: null };
  }
  if (!paso.rol) {
    return {
      tipo: 'bloqueo',
      motivo: 'sin_rol',
      texto: `El paso «${paso.nombre}» no tiene un rol que decida.`,
      rolExigido: null,
    };
  }
  if (paso.modo === 'humano') {
    return { tipo: 'pendiente', pendiente: pend(paso.rol, 'rol', null), rec: null };
  }
  const limite = limiteEfectivoAgente(paso, en.topeAgenteEmpresa, en.topeAgenteGlobal);
  const rec = en.agente.evaluar(paso, ctx, limite);
  if (rec.tipo === 'aprobar' && paso.autonomia === 'decide' && limite > 0 && importe <= limite) {
    return { tipo: 'auto', rec, limite };
  }
  const texto = rec.tipo === 'aprobar' ? `Aprobar: ${rec.fundamento}` : rec.motivo;
  return { tipo: 'pendiente', pendiente: pend(paso.rol, 'agente', texto), rec };
}

interface Avance {
  instancia: Instancia;
  pendiente: Pendiente | null;
  cierre: { pasoOrden: number } | null;
}

/** Bucle de avance desde la posición `desde` de los pasos ordenados; agrega a `nuevas` las acciones de sistema o de agente. */
function avanzar(
  f: FlujoDef,
  pasos: readonly PasoDef[],
  inst: Instancia,
  previas: readonly AccionPrevia[],
  nuevas: AccionNueva[],
  en: Entorno,
  desde: number,
): Avance {
  let pos = desde;
  let estado: Instancia['estado'] = 'en_curso';
  let actual = inst.pasoActual;
  let pendiente: Pendiente | null = null;
  let cierre: { pasoOrden: number } | null = null;
  const sistema = (paso: PasoDef, resultado: string, fundamento: string, datos = {}): void => {
    nuevas.push({
      pasoOrden: paso.orden,
      pasoNombre: paso.nombre,
      actorTipo: 'sistema',
      usuarioId: null,
      rolNombre: null,
      agenteModelo: null,
      resultado,
      fundamento,
      norma: paso.norma,
      datos,
    });
  };
  const contexto = (paso: PasoDef): ContextoRegla => ({
    flujo: f,
    instancia: { ...inst, estado: 'en_curso', pasoActual: paso.orden },
    acciones: [...previas, ...nuevas.map(aPrevia)],
  });

  for (;;) {
    const paso = pasos[pos];
    if (paso === undefined) {
      estado = 'completada';
      break;
    }
    actual = paso.orden;
    if (paso.tipo === 'automatico') {
      if (paso.regla === null) {
        sistema(paso, 'Bloqueado', `El paso «${paso.nombre}» no tiene una regla definida.`);
        estado = 'bloqueada';
        break;
      }
      const r = en.reglas.evaluar(paso.regla, contexto(paso));
      sistema(paso, r.conforme ? 'Conforme' : 'Bloqueado', r.fundamento, r.datos ?? {});
      if (!r.conforme) {
        estado = 'bloqueada';
        break;
      }
      pos++;
      continue;
    }
    if (paso.tipo === 'registro') {
      estado = 'completada';
      cierre = { pasoOrden: paso.orden };
      break;
    }
    if (paso.tipo === 'manual') {
      if (!paso.rol) {
        sistema(paso, 'Bloqueado', `El paso «${paso.nombre}» no tiene un rol responsable.`);
        estado = 'bloqueada';
        break;
      }
      pendiente = {
        tipo: 'manual',
        pasoOrden: paso.orden,
        rolExigido: paso.rol,
        origen: 'rol',
        recomendacionAgente: null,
        bloqueo: null,
      };
      break;
    }
    const d = resolverDecision(paso, contexto(paso), en);
    if (d.tipo === 'bloqueo') {
      sistema(paso, 'Bloqueado', d.texto, d.datos ?? {});
      estado = 'bloqueada';
      break;
    }
    if (d.tipo === 'auto') {
      nuevas.push({
        pasoOrden: paso.orden,
        pasoNombre: paso.nombre,
        actorTipo: 'agente',
        usuarioId: null,
        rolNombre: null,
        agenteModelo: d.rec.modelo,
        resultado: 'Aprobado',
        fundamento: `Decisión autónoma dentro del límite de Bs ${centavosATexto(d.limite)}. ${d.rec.fundamento}`,
        norma: paso.norma,
        datos: { limite: d.limite, modelo: d.rec.modelo },
      });
      pos++;
      continue;
    }
    if (d.rec?.tipo === 'aprobar') {
      nuevas.push({
        pasoOrden: paso.orden,
        pasoNombre: paso.nombre,
        actorTipo: 'agente',
        usuarioId: null,
        rolNombre: null,
        agenteModelo: d.rec.modelo,
        resultado: 'Recomendación: Aprobar',
        fundamento: d.rec.fundamento,
        norma: paso.norma,
        datos: {},
      });
    } else if (d.rec?.tipo === 'escalar') {
      sistema(paso, 'Escalada a revisión humana', d.rec.motivo);
    }
    pendiente = d.pendiente;
    break;
  }

  return { instancia: { ...inst, estado, pasoActual: actual }, pendiente, cierre };
}

function exito(a: Avance, acciones: AccionNueva[]): ResultadoMotor {
  return { ok: true, acciones, ...a };
}

function accionPersona(
  paso: PasoDef | null,
  nombre: string,
  actor: Actor,
  rolNombre: string | null,
  resultado: string,
  fundamento: string | null,
  datos: Record<string, unknown>,
): AccionNueva {
  return {
    pasoOrden: paso ? paso.orden : null,
    pasoNombre: nombre,
    actorTipo: 'persona',
    usuarioId: actor.usuarioId,
    rolNombre,
    agenteModelo: null,
    resultado,
    fundamento,
    norma: paso ? paso.norma : null,
    datos,
  };
}

/** Rechaza si la instancia no admite más eventos. */
function estadoTerminal(i: Instancia): ResultadoMotor | null {
  if (i.estado === 'completada' || i.estado === 'rechazada') {
    return fallo('estado_terminal', `La instancia ya está ${i.estado}.`);
  }
  return null;
}

function iniciar(
  f: FlujoDef,
  i: Instancia,
  previas: readonly AccionPrevia[],
  e: EventoDe<'iniciar'>,
  en: Entorno,
): ResultadoMotor {
  const terminal = estadoTerminal(i);
  if (terminal) return terminal;
  // Contrato con la API (bloque 12): no se exige que el actor sea el solicitante; la API lo fija al crear.
  if (i.datos.importe <= 0) {
    throw new RangeError('El importe debe ser mayor que cero.');
  }
  if (i.estado !== 'en_curso' || previas.length > 0) {
    return fallo('paso_no_esperado', 'La instancia ya fue iniciada.');
  }
  const pasos = ordenar(f);
  const nuevas: AccionNueva[] = [
    accionPersona(
      null,
      'Inicio de la instancia',
      e.actor,
      null,
      'Iniciada',
      `Flujo «${f.nombre}» versión ${f.version}. ${i.datos.descripcion}`,
      // Instantánea de lo que se solicitó: queda encadenada en la huella de la bitácora.
      { instantanea: { ...i.datos } },
    ),
  ];
  const primero = pasos[0];
  const base: Instancia = { ...i, pasoActual: primero ? primero.orden : i.pasoActual };
  return exito(avanzar(f, pasos, base, previas, nuevas, en, 0), nuevas);
}

function ejecutarManual(
  f: FlujoDef,
  i: Instancia,
  previas: readonly AccionPrevia[],
  e: EventoDe<'ejecutar_manual'>,
  en: Entorno,
): ResultadoMotor {
  const terminal = estadoTerminal(i);
  if (terminal) return terminal;
  const pasos = ordenar(f);
  const pos = pasos.findIndex((p) => p.orden === i.pasoActual);
  const paso = pasos[pos];
  if (i.estado !== 'en_curso' || paso === undefined || paso.tipo !== 'manual') {
    return fallo('paso_no_esperado', 'El paso actual no es una acción manual en curso.');
  }
  if (!paso.rol || !e.actor.roles.includes(paso.rol)) {
    return fallo(
      'rol_no_autorizado',
      `El paso «${paso.nombre}» lo ejecuta el rol «${paso.rol ?? ''}».`,
    );
  }
  if (paso.configuracion.pago === true) {
    if (e.actor.usuarioId === i.solicitanteId) {
      return fallo(
        'segregacion_funciones',
        'Segregación de funciones: quien solicita no ejecuta el pago.',
      );
    }
    const decisiones = new Set(pasos.filter((p) => p.tipo === 'decision').map((p) => p.orden));
    const aprobo = previas.some(
      (a) =>
        a.pasoOrden !== null &&
        decisiones.has(a.pasoOrden) &&
        a.resultado === 'Aprobado' &&
        a.usuarioId === e.actor.usuarioId,
    );
    if (aprobo) {
      return fallo(
        'segregacion_funciones',
        'Segregación de funciones: quien aprobó una decisión de esta instancia no ejecuta el pago.',
      );
    }
  }
  if (paso.evidenciaExigida && e.evidencias.length === 0) {
    return fallo('evidencia_faltante', `Adjunte la evidencia requerida: ${paso.evidenciaExigida}.`);
  }
  const nuevas: AccionNueva[] = [
    accionPersona(paso, paso.nombre, e.actor, paso.rol, 'Ejecutado', e.nota, {
      evidencias: e.evidencias,
    }),
  ];
  return exito(avanzar(f, pasos, i, previas, nuevas, en, pos + 1), nuevas);
}

function decidir(
  f: FlujoDef,
  i: Instancia,
  previas: readonly AccionPrevia[],
  e: EventoDe<'decidir'>,
  en: Entorno,
): ResultadoMotor {
  const terminal = estadoTerminal(i);
  if (terminal) return terminal;
  const pasos = ordenar(f);
  const pos = pasos.findIndex((p) => p.orden === i.pasoActual);
  const paso = pasos[pos];
  // FASE 6: la recomendación del agente se vuelve a consultar aquí; debe leerse de las acciones previas.
  const pendiente = pendienteDe(f, i, previas, en);
  if (paso === undefined || pendiente === null || pendiente.tipo !== 'decision') {
    return fallo('paso_no_esperado', 'El paso actual no es una decisión pendiente.');
  }
  if (e.actor.usuarioId === i.solicitanteId) {
    return fallo(
      'segregacion_funciones',
      'Segregación de funciones: quien solicita no puede aprobar.',
    );
  }
  // La matriz o los datos cambiaron desde que la decisión quedó pendiente: se bloquea para que `corregir` la retome.
  if (pendiente.bloqueo !== null) {
    const bloqueo: AccionNueva[] = [];
    return exito(avanzar(f, pasos, i, previas, bloqueo, en, pos), bloqueo);
  }
  const rolExigido = pendiente.rolExigido;
  if (rolExigido === null || !e.actor.roles.includes(rolExigido)) {
    return fallo(
      'rol_no_autorizado',
      `La decisión del paso «${paso.nombre}» corresponde al rol «${rolExigido ?? ''}».`,
    );
  }
  const fundamento = e.fundamento.trim();
  if (fundamento.length < FUNDAMENTO_MINIMO) {
    return fallo(
      'fundamento_insuficiente',
      `Escriba el fundamento de la decisión (al menos ${FUNDAMENTO_MINIMO} caracteres).`,
    );
  }
  const nuevas: AccionNueva[] = [
    accionPersona(
      paso,
      paso.nombre,
      e.actor,
      rolExigido,
      e.aprobar ? 'Aprobado' : 'Rechazado',
      fundamento,
      {
        rolExigido,
        origen: pendiente.origen,
        agente: pendiente.recomendacionAgente,
        // Lo que se aprueba, a la vista en la bitácora encadenada.
        importe: i.datos.importe,
        contraparte: i.datos.contraparte,
        fechaDocumento: i.datos.fechaDocumento,
      },
    ),
  ];
  if (!e.aprobar) {
    return exito(
      { instancia: { ...i, estado: 'rechazada' }, pendiente: null, cierre: null },
      nuevas,
    );
  }
  return exito(avanzar(f, pasos, i, previas, nuevas, en, pos + 1), nuevas);
}

function corregir(
  f: FlujoDef,
  i: Instancia,
  previas: readonly AccionPrevia[],
  e: EventoDe<'corregir'>,
  en: Entorno,
): ResultadoMotor {
  const terminal = estadoTerminal(i);
  if (terminal) return terminal;
  if (i.estado !== 'bloqueada') {
    return fallo('instancia_no_bloqueada', 'Solo se corrige una instancia bloqueada.');
  }
  if (e.actor.usuarioId !== i.solicitanteId) {
    return fallo(
      'correccion_no_permitida',
      'Solo el solicitante corrige los datos de su instancia.',
    );
  }
  const pasosOrdenados = ordenar(f);
  const bloqueado = pasosOrdenados.find((p) => p.orden === i.pasoActual);
  const clave =
    bloqueado !== undefined && bloqueado.tipo === 'automatico' && bloqueado.regla !== null
      ? CLAVES_POR_REGLA[bloqueado.regla]
      : undefined;
  const ajena = Object.keys(e.cambios).find((k) => k !== clave);
  if (ajena !== undefined) {
    return fallo(
      'correccion_no_permitida',
      `El dato «${ajena}» no se corrige en el paso «${bloqueado?.nombre ?? ''}».`,
    );
  }
  // Con factura, el número de documento no puede quedar vacío.
  if (
    i.datos.conFactura &&
    'documentoNumero' in e.cambios &&
    (e.cambios.documentoNumero === null ||
      e.cambios.documentoNumero === undefined ||
      e.cambios.documentoNumero.trim() === '')
  ) {
    return fallo(
      'correccion_no_permitida',
      'Con factura, el número del documento no puede quedar vacío.',
    );
  }
  const fundamento = e.fundamento.trim();
  if (fundamento.length < FUNDAMENTO_MINIMO) {
    return fallo(
      'fundamento_insuficiente',
      `Escriba el fundamento de la corrección (al menos ${FUNDAMENTO_MINIMO} caracteres).`,
    );
  }
  const antes: Record<string, unknown> = {};
  const despues: Record<string, unknown> = {};
  const datos: DatosInstancia = { ...i.datos };
  const mutable = datos as unknown as Record<string, unknown>;
  for (const k of CLAVES_CORREGIBLES) {
    if (!(k in e.cambios)) continue;
    const nuevo = e.cambios[k];
    if (datos[k] !== nuevo) {
      antes[k] = datos[k];
      despues[k] = nuevo;
      mutable[k] = nuevo;
    }
  }
  const pasos = ordenar(f);
  const pos = pasos.findIndex((p) => p.orden === i.pasoActual);
  if (pos < 0) {
    return fallo('paso_no_esperado', 'El paso actual de la instancia no existe en el flujo.');
  }
  const nuevas: AccionNueva[] = [
    accionPersona(null, 'Corrección de datos', e.actor, null, 'Datos corregidos', fundamento, {
      antes,
      despues,
    }),
  ];
  const base: Instancia = { ...i, estado: 'en_curso', datos };
  return exito(avanzar(f, pasos, base, previas, nuevas, en, pos), nuevas);
}

/** Aplica un evento a la instancia. No hace E/S: devuelve las acciones nuevas y la instancia resultante. */
export function aplicar(
  f: FlujoDef,
  i: Instancia,
  previas: readonly AccionPrevia[],
  e: Evento,
  en: Entorno,
): ResultadoMotor {
  exigirCentavos(i.datos.importe);
  switch (e.tipo) {
    case 'iniciar':
      return iniciar(f, i, previas, e, en);
    case 'ejecutar_manual':
      return ejecutarManual(f, i, previas, e, en);
    case 'decidir':
      return decidir(f, i, previas, e, en);
    case 'corregir':
      return corregir(f, i, previas, e, en);
  }
}

/** Quién debe actuar ahora, o `null` si la instancia no espera a nadie. */
export function pendienteDe(
  f: FlujoDef,
  i: Instancia,
  previas: readonly AccionPrevia[],
  en: Entorno,
): Pendiente | null {
  exigirCentavos(i.datos.importe);
  if (i.estado !== 'en_curso') return null;
  const paso = f.pasos.find((p) => p.orden === i.pasoActual);
  if (paso === undefined) return null;
  if (paso.tipo === 'manual') {
    return {
      tipo: 'manual',
      pasoOrden: paso.orden,
      rolExigido: paso.rol,
      origen: 'rol',
      recomendacionAgente: null,
      bloqueo: paso.rol
        ? null
        : { motivo: 'sin_rol', mensaje: `El paso «${paso.nombre}» no tiene un rol responsable.` },
    };
  }
  if (paso.tipo !== 'decision') return null;
  const d = resolverDecision(paso, { flujo: f, instancia: i, acciones: previas }, en);
  if (d.tipo === 'bloqueo') {
    // `decidir` lo registrará como bloqueo y `corregir` retomará.
    return {
      tipo: 'decision',
      pasoOrden: paso.orden,
      rolExigido: d.rolExigido,
      origen: paso.modo === 'matriz' ? 'matriz' : 'rol',
      recomendacionAgente: null,
      bloqueo: { motivo: d.motivo, mensaje: d.texto },
    };
  }
  return d.tipo === 'pendiente' ? d.pendiente : null;
}
