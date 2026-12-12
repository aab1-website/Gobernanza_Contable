import { useState } from 'react';
import { Bandeja } from './Bandeja';
import { Detalle } from './Detalle';
import { NuevaInstancia } from './NuevaInstancia';
import { Encabezado } from '../../ayuda/Encabezado';

type Modo =
  { tipo: 'bandeja' } | { tipo: 'nueva' } | { tipo: 'detalle'; id: string; esSolicitante: boolean };

export default function Pantalla() {
  const [modo, setModo] = useState<Modo>({ tipo: 'bandeja' });
  return (
    <section>
      <Encabezado vista="ejecucion" />
      {modo.tipo === 'bandeja' && (
        <Bandeja
          onAbrir={(id, esSolicitante) => {
            setModo({ tipo: 'detalle', id, esSolicitante });
          }}
          onNueva={() => {
            setModo({ tipo: 'nueva' });
          }}
        />
      )}
      {modo.tipo === 'nueva' && (
        <NuevaInstancia
          onCreada={(i) => {
            setModo({ tipo: 'detalle', id: i.id, esSolicitante: true });
          }}
          onCancelar={() => {
            setModo({ tipo: 'bandeja' });
          }}
        />
      )}
      {modo.tipo === 'detalle' && (
        <Detalle
          id={modo.id}
          esSolicitante={modo.esSolicitante}
          onVolver={() => {
            setModo({ tipo: 'bandeja' });
          }}
        />
      )}
    </section>
  );
}
