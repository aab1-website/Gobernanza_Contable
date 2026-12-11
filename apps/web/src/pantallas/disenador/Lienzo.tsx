import {
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeMouseHandler,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useMemo } from 'react';
import { LETRA_TIPO, llevaRol, type PasoEditable } from './modelo';

type DatosNodo = {
  paso: PasoEditable;
  posicion: number;
  total: number;
  seleccionado: boolean;
  subir: () => void;
  bajar: () => void;
  quitar: () => void;
};
type NodoPaso = Node<DatosNodo, 'paso'>;

const CLASE_TIPO = {
  manual: 't-manual',
  automatico: 't-auto',
  decision: 't-decision',
  registro: 't-registro',
} as const;

function subtitulo(p: PasoEditable): string {
  const partes: string[] = [];
  if (llevaRol(p) && p.rol !== '') partes.push(p.rol);
  if (p.tipo === 'decision') partes.push(`decide: ${p.modo}`);
  if (p.tipo === 'automatico') partes.push(`regla: ${p.regla}`);
  if (p.norma !== '') partes.push(p.norma);
  return partes.join(' · ');
}

function NodoDePaso({ data }: NodeProps<NodoPaso>) {
  const { paso, posicion, total, seleccionado } = data;
  return (
    <div
      className={`step ${CLASE_TIPO[paso.tipo]}${seleccionado ? ' on' : ''}`}
      style={{ width: 360 }}
    >
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <span className="ico">
        <i>{LETRA_TIPO[paso.tipo]}</i>
      </span>
      <div style={{ minWidth: 0 }}>
        <div className="nm">{`${String(posicion)}. ${paso.nombre}`}</div>
        <div className="sub">{subtitulo(paso)}</div>
      </div>
      <div className="row nodrag nopan">
        <button
          type="button"
          className="sm"
          aria-label={`Subir el paso ${String(posicion)}`}
          disabled={posicion === 1}
          onClick={(e) => {
            e.stopPropagation();
            data.subir();
          }}
        >
          ↑
        </button>
        <button
          type="button"
          className="sm"
          aria-label={`Bajar el paso ${String(posicion)}`}
          disabled={posicion === total}
          onClick={(e) => {
            e.stopPropagation();
            data.bajar();
          }}
        >
          ↓
        </button>
        <button
          type="button"
          className="sm bad"
          aria-label={`Quitar el paso ${String(posicion)}`}
          onClick={(e) => {
            e.stopPropagation();
            data.quitar();
          }}
        >
          ×
        </button>
      </div>
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  );
}

const TIPOS_DE_NODO = { paso: NodoDePaso };
const ALTO_NODO = 74;
const SEPARACION = 40;

interface Props {
  pasos: readonly PasoEditable[];
  seleccionado: number | null;
  alSeleccionar: (id: number) => void;
  alMover: (indice: number, delta: -1 | 1) => void;
  alQuitar: (id: number) => void;
}

/** Lienzo de solo lectura en posición: un nodo por paso, en vertical, unidos por el orden. */
export function Lienzo({ pasos, seleccionado, alSeleccionar, alMover, alQuitar }: Props) {
  const nodos = useMemo<NodoPaso[]>(
    () =>
      pasos.map((paso, i) => ({
        id: String(paso.id),
        type: 'paso',
        position: { x: 0, y: i * (ALTO_NODO + SEPARACION) },
        draggable: false,
        connectable: false,
        data: {
          paso,
          posicion: i + 1,
          total: pasos.length,
          seleccionado: paso.id === seleccionado,
          subir: () => {
            alMover(i, -1);
          },
          bajar: () => {
            alMover(i, 1);
          },
          quitar: () => {
            alQuitar(paso.id);
          },
        },
      })),
    [pasos, seleccionado, alMover, alQuitar],
  );
  const aristas = useMemo<Edge[]>(
    () =>
      pasos.slice(1).map((paso, i) => ({
        id: `e-${String(pasos[i]?.id)}-${String(paso.id)}`,
        source: String(pasos[i]?.id),
        target: String(paso.id),
      })),
    [pasos],
  );
  const alClicEnNodo: NodeMouseHandler = (_evento, nodo) => {
    alSeleccionar(Number(nodo.id));
  };
  return (
    <div
      style={{ height: Math.min(560, Math.max(220, pasos.length * (ALTO_NODO + SEPARACION))) }}
      className="panel"
    >
      <ReactFlow
        nodes={nodos}
        edges={aristas}
        nodeTypes={TIPOS_DE_NODO}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        onNodeClick={alClicEnNodo}
        fitView
        zoomOnScroll={false}
        preventScrolling={false}
        aria-label="Lienzo del flujo"
      />
    </div>
  );
}
