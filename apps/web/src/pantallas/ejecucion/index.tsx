import { useState } from 'react';
import { destinoDeVista, leerParametroHash } from '../../ui/hash';
import { Bandeja } from './Bandeja';
import { Detalle } from './Detalle';
import { NuevaInstancia } from './NuevaInstancia';
import { Encabezado } from '../../ayuda/Encabezado';

type Modo = { tipo: 'bandeja' } | { tipo: 'nueva' } | { tipo: 'detalle'; id: string };

export default function Pantalla() {
  // `?flujo=` se lee una sola vez al montar y abre «Nueva instancia» con ese flujo.
  const [flujoInicial, setFlujoInicial] = useState(() =>
    leerParametroHash(window.location.hash, 'flujo'),
  );
  const [modo, setModo] = useState<Modo>(() => ({ tipo: flujoInicial ? 'nueva' : 'bandeja' }));

  /** Al salir de «Nueva instancia», quita `?flujo=` sin agregar una entrada al historial. */
  function olvidarFlujoInicial() {
    if (flujoInicial === null) return;
    history.replaceState(null, '', destinoDeVista('ejecucion'));
    setFlujoInicial(null);
  }

  return (
    <section>
      <Encabezado vista="ejecucion" />
      {modo.tipo === 'bandeja' && (
        <Bandeja
          onAbrir={(id) => {
            setModo({ tipo: 'detalle', id });
          }}
          onNueva={() => {
            setModo({ tipo: 'nueva' });
          }}
        />
      )}
      {modo.tipo === 'nueva' && (
        <NuevaInstancia
          flujoInicial={flujoInicial ?? ''}
          onCreada={(i) => {
            olvidarFlujoInicial();
            setModo({ tipo: 'detalle', id: i.id });
          }}
          onCancelar={() => {
            olvidarFlujoInicial();
            setModo({ tipo: 'bandeja' });
          }}
        />
      )}
      {modo.tipo === 'detalle' && (
        <Detalle
          id={modo.id}
          onVolver={() => {
            setModo({ tipo: 'bandeja' });
          }}
        />
      )}
    </section>
  );
}
