'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { moduleApi } from '@/lib/api';
import Modal from '@/components/Modal';

export const EMPTY_CLIENTE = { nombre: '', apellido: '', direccion: '', telefono: '', active: true };

// Alta o edición de un cliente del rubro actual. Se usa en la sección Clientes y, para dar de alta uno al vuelo, en Ventas.
export default function ClienteForm({ initial = EMPTY_CLIENTE, onClose, onSaved }) {
  const { module } = useParams();
  const isNew = !initial.id;
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const body = {
        nombre: form.nombre,
        apellido: form.apellido,
        direccion: form.direccion ?? '',
        telefono: form.telefono ?? '',
        active: form.active,
      };
      const cliente = await moduleApi(module, isNew ? '/clientes' : `/clientes/${initial.id}`, { method: isNew ? 'POST' : 'PUT', body });
      onSaved(cliente);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={isNew ? 'Nuevo cliente' : `Editar: ${initial.apellido}, ${initial.nombre}`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label>
          Nombre
          <input value={form.nombre} onChange={set('nombre')} required maxLength={60} autoFocus={isNew} />
        </label>
        <label>
          Apellido
          <input value={form.apellido} onChange={set('apellido')} required maxLength={60} />
        </label>
        <label className="span-2">
          Dirección
          <input value={form.direccion ?? ''} onChange={set('direccion')} maxLength={120} placeholder="Calle, número, localidad" />
        </label>
        <label className="span-2">
          Teléfono
          <input value={form.telefono ?? ''} onChange={set('telefono')} maxLength={30} inputMode="tel" type="tel" />
        </label>
        {!isNew && (
          <label className="check span-2">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />{' '}
            Cliente activo (los dados de baja no aparecen al vender)
          </label>
        )}
        {error && <div className="alert error span-2">{error}</div>}
        <div className="span-2 form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" disabled={busy}>
            Guardar
          </button>
        </div>
      </form>
    </Modal>
  );
}
