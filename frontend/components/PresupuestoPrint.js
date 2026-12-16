'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/lib/auth';
import { MODULES, RECEIPT } from '@/lib/constants';
import { day, money, qty } from '@/lib/format';

export const numeroPresupuesto = (n) => String(n).padStart(4, '0');

// Presupuesto en hoja A4. Como el comprobante de venta, se monta fuera de la app, solo se ve al imprimir y abre
// el diálogo de impresión, donde se elige "Guardar como PDF". El título de la pestaña pasa a ser el nombre
// sugerido del archivo (Presupuesto-0007-Gomez-Ana) y se restaura al terminar.
export default function PresupuestoPrint({ module, presupuesto: p, onDone }) {
  const { user } = useAuth();
  useEffect(() => {
    const prevTitle = document.title;
    document.title = `Presupuesto-${numeroPresupuesto(p.numero)}-${p.cliente_nombre}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9-]+/g, '-')
      .replace(/-+$/, '');
    const done = () => {
      document.title = prevTitle;
      onDone();
    };
    window.addEventListener('afterprint', done);
    const id = requestAnimationFrame(() => window.print());
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('afterprint', done);
      document.title = prevTitle;
    };
  }, [p, onDone]);

  const negocio = user.negocio?.nombre ?? MODULES[module].name;
  const lines = RECEIPT[module]?.lines ?? [];

  return createPortal(
    <div className="presupuesto-print">
      <header className="pp-header">
        <div>
          <div className="pp-negocio">{negocio}</div>
          {lines.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
        <div className="pp-doc">
          <div className="pp-titulo">PRESUPUESTO</div>
          <div>N° {numeroPresupuesto(p.numero)}</div>
          <div>Fecha: {day(p.fecha)}</div>
          <div>
            <strong>Válido hasta: {day(p.vence_el)}</strong>
          </div>
        </div>
      </header>

      <section className="pp-cliente">
        <div>
          <span className="pp-label">Cliente:</span> {p.cliente_nombre}
        </div>
        {p.cliente_direccion && (
          <div>
            <span className="pp-label">Dirección:</span> {p.cliente_direccion}
          </div>
        )}
        {p.cliente_telefono && (
          <div>
            <span className="pp-label">Teléfono:</span> {p.cliente_telefono}
          </div>
        )}
      </section>

      <table className="pp-items">
        <thead>
          <tr>
            <th className="pp-cant">Cantidad</th>
            <th>Descripción</th>
            <th className="pp-num">Precio unitario</th>
            <th className="pp-num">Importe</th>
          </tr>
        </thead>
        <tbody>
          {p.items.map((i) => (
            <tr key={i.id}>
              <td className="pp-cant">{qty(i.qty, i.unit)}</td>
              <td>{i.product_name}</td>
              <td className="pp-num">
                {money(i.unit_price)}
                {i.unit === 'kg' ? ' /kg' : ''}
              </td>
              <td className="pp-num">{money(i.subtotal)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3} className="pp-num">
              TOTAL
            </td>
            <td className="pp-num">{money(p.total)}</td>
          </tr>
        </tfoot>
      </table>

      {p.notas && (
        <section className="pp-notas">
          <span className="pp-label">Observaciones:</span> {p.notas}
        </section>
      )}

      <footer className="pp-footer">
        <div>Precios válidos hasta el {day(p.vence_el)}. Sujeto a disponibilidad de stock.</div>
        <div>Documento no válido como factura.</div>
        {p.estado === 'anulado' && <div className="pp-anulado">PRESUPUESTO ANULADO</div>}
      </footer>
    </div>,
    document.body
  );
}
