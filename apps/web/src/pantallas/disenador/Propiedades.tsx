import { bsTextoANumero } from '../../ui/dinero';
import {
  DESCRIPCION_TIPO,
  MODOS,
  NOMBRES_TIPO,
  REGLAS,
  llevaRol,
  normaConFormatoInvalido,
  type Autonomia,
  type Modo,
  type PasoEditable,
  type Regla,
  type TipoPaso,
} from './modelo';

interface Props {
  paso: PasoEditable;
  roles: readonly string[];
  alCambiar: (cambios: Partial<PasoEditable>) => void;
}

/** Panel de propiedades del paso: los campos dependen del tipo (como en `vDisenador`). */
export function Propiedades({ paso: p, roles, alCambiar }: Props) {
  const etiquetaRol =
    p.tipo === 'decision'
      ? p.modo === 'agente'
        ? 'Rol que confirma'
        : 'Rol que decide'
      : 'Rol responsable';
  // Un rol que ya no existe se conserva visible en la lista para que la persona lo corrija.
  const opcionesRol = p.rol !== '' && !roles.includes(p.rol) ? [...roles, p.rol] : roles;
  return (
    <>
      <div className="form">
        <label className="full">
          Nombre del paso
          <input
            value={p.nombre}
            maxLength={200}
            onChange={(e) => {
              alCambiar({ nombre: e.target.value });
            }}
          />
        </label>
        <label>
          Tipo
          <select
            value={p.tipo}
            onChange={(e) => {
              alCambiar({ tipo: e.target.value as TipoPaso });
            }}
          >
            {(Object.keys(NOMBRES_TIPO) as TipoPaso[]).map((t) => (
              <option key={t} value={t}>
                {NOMBRES_TIPO[t]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Norma de respaldo
          <input
            value={p.norma}
            maxLength={300}
            placeholder="Norma:edición, cláusula"
            aria-invalid={normaConFormatoInvalido(p.norma)}
            onChange={(e) => {
              alCambiar({ norma: e.target.value });
            }}
          />
          {normaConFormatoInvalido(p.norma) && (
            <span className="small" style={{ color: 'var(--bad)' }}>
              Use el formato «Norma:edición, cláusula».
            </span>
          )}
        </label>
        {p.tipo === 'manual' && (
          <>
            <label>
              Evidencia exigida
              <input
                value={p.evidenciaExigida}
                maxLength={300}
                placeholder="Ej.: Orden de compra"
                onChange={(e) => {
                  alCambiar({ evidenciaExigida: e.target.value });
                }}
              />
            </label>
            <label className="chk">
              <input
                type="checkbox"
                checked={p.pago}
                onChange={(e) => {
                  alCambiar({ pago: e.target.checked });
                }}
              />
              Paso de pago
            </label>
          </>
        )}
        {p.tipo === 'automatico' && (
          <label className="full">
            Regla que aplica el sistema
            <select
              value={p.regla}
              onChange={(e) => {
                alCambiar({ regla: e.target.value as Regla });
              }}
            >
              {(Object.keys(REGLAS) as Regla[]).map((r) => (
                <option key={r} value={r}>
                  {REGLAS[r]}
                </option>
              ))}
            </select>
          </label>
        )}
        {p.tipo === 'decision' && (
          <>
            <label>
              Quién decide
              <select
                value={p.modo}
                onChange={(e) => {
                  alCambiar({ modo: e.target.value as Modo });
                }}
              >
                {(Object.keys(MODOS) as Modo[]).map((m) => (
                  <option key={m} value={m}>
                    {MODOS[m]}
                  </option>
                ))}
              </select>
            </label>
            {p.modo === 'matriz' && (
              <div className="small mut" style={{ alignSelf: 'end' }}>
                El rol sale de la matriz de autoridad según el importe.
              </div>
            )}
          </>
        )}
        {llevaRol(p) && (
          <label>
            {etiquetaRol}
            <select
              value={p.rol}
              onChange={(e) => {
                alCambiar({ rol: e.target.value });
              }}
            >
              <option value="">—</option>
              {opcionesRol.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
        )}
        {p.tipo === 'decision' && p.modo === 'agente' && (
          <>
            <label>
              Autonomía del agente
              <select
                value={p.autonomia}
                onChange={(e) => {
                  alCambiar({ autonomia: e.target.value as Autonomia });
                }}
              >
                <option value="recomienda">Recomienda; una persona confirma</option>
                <option value="decide">Decide solo hasta un límite</option>
              </select>
            </label>
            <label>
              Límite de autonomía (Bs)
              <input
                inputMode="decimal"
                value={p.limiteBs}
                aria-invalid={bsTextoANumero(p.limiteBs) === null}
                onChange={(e) => {
                  alCambiar({ limiteBs: e.target.value });
                }}
              />
            </label>
          </>
        )}
        {p.tipo === 'decision' && (
          <label className="full">
            Criterios de decisión
            <textarea
              value={p.criterios}
              maxLength={1000}
              onChange={(e) => {
                alCambiar({ criterios: e.target.value });
              }}
            />
          </label>
        )}
        {p.tipo === 'registro' && (
          <>
            <label className="full">
              Concepto
              <input
                value={p.concepto}
                maxLength={200}
                onChange={(e) => {
                  alCambiar({ concepto: e.target.value });
                }}
              />
            </label>
            <label>
              Cuenta sugerida al debe
              <input
                value={p.debe}
                maxLength={120}
                onChange={(e) => {
                  alCambiar({ debe: e.target.value });
                }}
              />
            </label>
            <label>
              Cuenta sugerida al haber
              <input
                value={p.haber}
                maxLength={120}
                onChange={(e) => {
                  alCambiar({ haber: e.target.value });
                }}
              />
            </label>
          </>
        )}
      </div>
      <p className="small mut" style={{ margin: '10px 0 0' }}>
        {DESCRIPCION_TIPO[p.tipo]}
      </p>
    </>
  );
}
