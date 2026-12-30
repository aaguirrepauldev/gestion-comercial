import { Router } from 'express';
import { db, tx } from '../db.js';
import { requireAdmin } from '../auth.js';
import { HttpError, round2, toNumber } from '../util.js';

const router = Router({ mergeParams: true });

export function getOpenSession(negocioId, module) {
  return db
    .prepare("SELECT * FROM cash_sessions WHERE negocio_id = ? AND module = ? AND status = 'abierta'")
    .get(negocioId, module);
}

// Resumen de una caja: lo cobrado por medio de pago, movimientos manuales y efectivo esperado.
// Lo cobrado se cuenta en la caja en la que entró la plata (pago_session_id): incluye los cobros de ventas
// pendientes de otras cajas, y no incluye las ventas de esta caja que quedaron pendientes de pago.
export function sessionSummary(id) {
  const session = db
    .prepare(
      `SELECT cs.*, uo.name AS opened_by_name, uc.name AS closed_by_name
       FROM cash_sessions cs
       JOIN users uo ON uo.id = cs.opened_by
       LEFT JOIN users uc ON uc.id = cs.closed_by
       WHERE cs.id = ?`
    )
    .get(id);
  if (!session) return null;

  const salesByMethod = db
    .prepare(
      `SELECT payment_method, COUNT(*) AS count, ROUND(SUM(total), 2) AS total
       FROM sales WHERE pago_session_id = ? AND status = 'completada' AND pago_estado = 'pagada'
       GROUP BY payment_method ORDER BY total DESC`
    )
    .all(id);
  // Las transferencias, separadas por la cuenta que las recibió (para controlar contra cada banco o billetera).
  const transfersByAccount = db
    .prepare(
      `SELECT cuenta_id, COALESCE(cuenta_nombre, 'Sin cuenta indicada') AS cuenta_nombre,
         COUNT(*) AS count, ROUND(SUM(total), 2) AS total
       FROM sales WHERE pago_session_id = ? AND status = 'completada' AND pago_estado = 'pagada'
         AND payment_method = 'transferencia'
       GROUP BY cuenta_id, cuenta_nombre ORDER BY total DESC`
    )
    .all(id);
  const { cancelled } = db
    .prepare("SELECT COUNT(*) AS cancelled FROM sales WHERE session_id = ? AND status = 'anulada'")
    .get(id);
  // Cobros de ventas que se registraron pendientes en otra caja (ya están sumados en salesByMethod).
  const cobrosAnteriores = db
    .prepare(
      `SELECT COUNT(*) AS count, ROUND(COALESCE(SUM(total), 0), 2) AS total FROM sales
       WHERE pago_session_id = ?1 AND session_id <> ?1 AND status = 'completada' AND pago_estado = 'pagada'`
    )
    .get(id);
  // Ventas de esta caja que siguen sin cobrarse (no suman). Las que se cobraron después ya no aparecen acá.
  const pendientes = db
    .prepare(
      `SELECT COUNT(*) AS count, ROUND(COALESCE(SUM(total), 0), 2) AS total FROM sales
       WHERE session_id = ? AND status = 'completada' AND pago_estado = 'pendiente'`
    )
    .get(id);
  const movements = db
    .prepare(
      `SELECT m.*, u.name AS user_name FROM cash_movements m
       JOIN users u ON u.id = m.user_id WHERE m.session_id = ? ORDER BY m.id`
    )
    .all(id);
  const changes = db
    .prepare(
      `SELECT c.*, u.name AS user_name FROM cash_session_changes c
       JOIN users u ON u.id = c.user_id WHERE c.session_id = ? ORDER BY c.id`
    )
    .all(id);

  const sum = (rows, pick) => round2(rows.reduce((acc, r) => acc + pick(r), 0));
  const cashSales = sum(salesByMethod.filter((s) => s.payment_method === 'efectivo'), (s) => s.total);
  const ingresos = sum(movements.filter((m) => m.type === 'ingreso'), (m) => m.amount);
  const egresos = sum(movements.filter((m) => m.type === 'egreso'), (m) => m.amount);

  return {
    ...session,
    sales_by_method: salesByMethod,
    transfers_by_account: transfersByAccount,
    sales_total: sum(salesByMethod, (s) => s.total),
    sales_count: salesByMethod.reduce((acc, s) => acc + s.count, 0),
    cancelled_count: cancelled,
    cobros_anteriores: cobrosAnteriores,
    pendientes,
    cash_sales: cashSales,
    ingresos,
    egresos,
    movements,
    changes,
    expected_cash:
      session.status === 'cerrada'
        ? session.expected_cash
        : round2(session.opening_amount + cashSales + ingresos - egresos),
  };
}

// Los totales de ventas (lo cobrado por medio de pago, por cuenta y en total) solo los ve un administrador.
// Al vendedor le queda lo que necesita para manejar y cerrar la caja: el efectivo esperado y cuántas ventas hubo.
export function summaryParaUsuario(summary, user) {
  if (!summary || user.role === 'admin') return summary;
  const { sales_by_method, transfers_by_account, sales_total, cobros_anteriores, ...resto } = summary;
  return { ...resto, cobros_anteriores: { count: cobros_anteriores.count } };
}

router.get('/current', (req, res) => {
  const session = getOpenSession(req.negocioId, req.params.module);
  res.json(session ? summaryParaUsuario(sessionSummary(session.id), req.user) : null);
});

router.get('/history', (req, res) => {
  const cajas = db
      .prepare(
        `SELECT cs.*, uo.name AS opened_by_name, uc.name AS closed_by_name,
           (SELECT ROUND(COALESCE(SUM(total), 0), 2) FROM sales s
            WHERE s.pago_session_id = cs.id AND s.status = 'completada' AND s.pago_estado = 'pagada') AS sales_total
         FROM cash_sessions cs
         JOIN users uo ON uo.id = cs.opened_by
         LEFT JOIN users uc ON uc.id = cs.closed_by
         WHERE cs.negocio_id = ? AND cs.module = ? AND cs.status = 'cerrada'
         ORDER BY cs.id DESC LIMIT 100`
      )
      .all(req.negocioId, req.params.module);
  if (req.user.role !== 'admin') for (const c of cajas) delete c.sales_total;
  res.json(cajas);
});

router.get('/:id', (req, res) => {
  const summary = sessionSummary(Number(req.params.id));
  if (!summary || summary.negocio_id !== req.negocioId || summary.module !== req.params.module) throw new HttpError(404, 'Caja no encontrada');
  res.json(summaryParaUsuario(summary, req.user));
});

// Corrige los valores de una caja ya cerrada: monto inicial, efectivo contado y observaciones. Solo un admin
// puede hacerlo (el vendedor no modifica una caja cerrada de ninguna forma). Al cambiar el monto inicial se
// corre el efectivo esperado en la misma cantidad, y la diferencia se recalcula. Cada cambio queda registrado.
router.put('/:id', requireAdmin, (req, res) => {
  const session = db
    .prepare('SELECT * FROM cash_sessions WHERE id = ? AND negocio_id = ? AND module = ?')
    .get(Number(req.params.id), req.negocioId, req.params.module);
  if (!session) throw new HttpError(404, 'Caja no encontrada');
  if (session.status !== 'cerrada') throw new HttpError(409, 'La caja está abierta: los valores se corrigen una vez cerrada');

  const body = req.body ?? {};
  const next = { opening_amount: session.opening_amount, counted_cash: session.counted_cash, notes: session.notes };
  if (body.opening_amount !== undefined) {
    next.opening_amount = round2(toNumber(body.opening_amount, 'Monto inicial'));
    if (next.opening_amount < 0) throw new HttpError(400, 'El monto inicial no puede ser negativo');
  }
  if (body.counted_cash !== undefined) {
    next.counted_cash = round2(toNumber(body.counted_cash, 'Efectivo contado'));
    if (next.counted_cash < 0) throw new HttpError(400, 'El efectivo contado no puede ser negativo');
  }
  if (body.notes !== undefined) next.notes = String(body.notes ?? '').trim() || null;

  const changed = Object.keys(next).filter((f) => next[f] !== session[f]);
  if (changed.length === 0) throw new HttpError(400, 'No hay cambios para guardar');

  const expected = round2(session.expected_cash + (next.opening_amount - session.opening_amount));
  const insert = db.prepare(
    `INSERT INTO cash_session_changes (session_id, field, from_value, to_value, user_id, created_at)
     VALUES (?, ?, ?, ?, ?, now_local())`
  );
  tx(() => {
    for (const f of changed) {
      insert.run(session.id, f, session[f] === null ? null : String(session[f]), next[f] === null ? null : String(next[f]), req.user.id);
    }
    db.prepare(
      `UPDATE cash_sessions SET opening_amount = ?, counted_cash = ?, notes = ?, expected_cash = ?, difference = ?
       WHERE id = ?`
    ).run(next.opening_amount, next.counted_cash, next.notes, expected, round2(next.counted_cash - expected), session.id);
  });
  res.json(summaryParaUsuario(sessionSummary(session.id), req.user));
});

router.post('/open', (req, res) => {
  const { module } = req.params;
  if (getOpenSession(req.negocioId, module)) throw new HttpError(409, 'Ya hay una caja abierta para este módulo');
  const amount = round2(toNumber(req.body?.opening_amount ?? 0, 'Monto inicial'));
  if (amount < 0) throw new HttpError(400, 'El monto inicial no puede ser negativo');

  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO cash_sessions (negocio_id, module, numero, opened_by, opening_amount, opened_at)
       SELECT ?1, ?2, COALESCE(MAX(numero), 0) + 1, ?3, ?4, now_local()
       FROM cash_sessions WHERE negocio_id = ?1 AND module = ?2`
    )
    .run(req.negocioId, module, req.user.id, amount);
  res.status(201).json(summaryParaUsuario(sessionSummary(Number(lastInsertRowid)), req.user));
});

router.post('/movements', (req, res) => {
  const session = getOpenSession(req.negocioId, req.params.module);
  if (!session) throw new HttpError(409, 'La caja está cerrada');
  const { type, description } = req.body ?? {};
  if (!['ingreso', 'egreso'].includes(type)) throw new HttpError(400, 'Tipo inválido');
  const amount = round2(toNumber(req.body?.amount, 'Monto'));
  if (amount <= 0) throw new HttpError(400, 'El monto debe ser mayor a cero');
  if (!String(description ?? '').trim()) throw new HttpError(400, 'La descripción es obligatoria');

  if (type === 'egreso') {
    const { expected_cash } = sessionSummary(session.id);
    if (amount > expected_cash) throw new HttpError(400, 'El egreso supera el efectivo disponible en caja');
  }
  db.prepare('INSERT INTO cash_movements (session_id, type, amount, description, user_id, created_at) VALUES (?, ?, ?, ?, ?, now_local())').run(
    session.id, type, amount, String(description).trim(), req.user.id
  );
  res.status(201).json(summaryParaUsuario(sessionSummary(session.id), req.user));
});

router.post('/close', (req, res) => {
  const session = getOpenSession(req.negocioId, req.params.module);
  if (!session) throw new HttpError(409, 'No hay una caja abierta');
  const counted = round2(toNumber(req.body?.counted_cash, 'Efectivo contado'));
  if (counted < 0) throw new HttpError(400, 'El efectivo contado no puede ser negativo');

  const { expected_cash } = sessionSummary(session.id);
  db.prepare(
    `UPDATE cash_sessions
     SET status = 'cerrada', closed_by = ?, closed_at = now_local(),
         expected_cash = ?, counted_cash = ?, difference = ?, notes = ?
     WHERE id = ?`
  ).run(
    req.user.id, expected_cash, counted, round2(counted - expected_cash),
    String(req.body?.notes ?? '').trim() || null, session.id
  );
  res.json(summaryParaUsuario(sessionSummary(session.id), req.user));
});

export default router;
