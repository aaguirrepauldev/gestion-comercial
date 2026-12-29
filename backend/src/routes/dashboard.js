import { Router } from 'express';
import { db } from '../db.js';
import { getOpenSession, sessionSummary, summaryParaUsuario } from './cash.js';
import { addDays, todayLocal } from '../time.js';

const router = Router({ mergeParams: true });

router.get('/', (req, res) => {
  const { module } = req.params;
  const neg = req.negocioId;

  const today = db
    .prepare(
      `SELECT COUNT(*) AS count, ROUND(COALESCE(SUM(total), 0), 2) AS total FROM sales
       WHERE negocio_id = ? AND module = ? AND status = 'completada' AND date(created_at) = today_local()`
    )
    .get(neg, module);

  const byDay = new Map(
    db
      .prepare(
        `SELECT date(created_at) AS day, COUNT(*) AS count, ROUND(SUM(total), 2) AS total FROM sales
         WHERE negocio_id = ? AND module = ? AND status = 'completada' AND date(created_at) >= date(today_local(), '-6 days')
         GROUP BY day`
      )
      .all(neg, module)
      .map((r) => [r.day, r])
  );
  const todayDay = todayLocal();
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(todayDay, i - 6);
    return byDay.get(day) ?? { day, count: 0, total: 0 };
  });

  const topProducts = db
    .prepare(
      `SELECT i.product_name AS name, i.unit, ROUND(SUM(i.qty), 3) AS qty, ROUND(SUM(i.subtotal), 2) AS total
       FROM sale_items i JOIN sales s ON s.id = i.sale_id
       WHERE s.negocio_id = ? AND s.module = ? AND s.status = 'completada' AND date(s.created_at) = today_local()
       GROUP BY i.product_id ORDER BY total DESC LIMIT 5`
    )
    .all(neg, module);

  const lowStock = db
    .prepare(
      `SELECT id, name, unit, stock, min_stock FROM products
       WHERE negocio_id = ? AND module = ? AND active = 1 AND track_stock = 1 AND stock <= min_stock ORDER BY stock / NULLIF(min_stock, 0)`
    )
    .all(neg, module);

  const inventory = db
    .prepare(
      `SELECT COUNT(*) AS products,
         ROUND(COALESCE(SUM(CASE WHEN track_stock = 1 THEN MAX(stock, 0) * cost END), 0), 2) AS cost_value,
         ROUND(COALESCE(SUM(CASE WHEN track_stock = 1 THEN MAX(stock, 0) * price END), 0), 2) AS retail_value
       FROM products WHERE negocio_id = ? AND module = ? AND active = 1`
    )
    .get(neg, module);

  // El costo y los totales de ventas (del día, de los últimos 7 días, por producto) solo los ve un administrador;
  // el vendedor ve la cantidad de operaciones y de unidades.
  if (req.user.role !== 'admin') {
    delete inventory.cost_value;
    delete today.total;
    for (const d of last7Days) delete d.total;
    for (const p of topProducts) delete p.total;
  }

  const open = getOpenSession(neg, module);
  res.json({
    today,
    last7Days,
    topProducts,
    lowStock,
    inventory,
    cash: open ? summaryParaUsuario(sessionSummary(open.id), req.user) : null,
  });
});

export default router;
