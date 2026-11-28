import { db } from './db.js';

// Ajustes de un rubro del negocio. Si todavía no se guardó nada, se usan los valores por defecto.
const DEFAULTS = { control_stock: 0 };

export function getModuleSettings(negocioId, module) {
  const row = db
    .prepare('SELECT control_stock FROM module_settings WHERE negocio_id = ? AND module = ?')
    .get(negocioId, module);
  return { ...DEFAULTS, ...row };
}

export function saveModuleSettings(negocioId, module, { control_stock }) {
  db.prepare(
    `INSERT INTO module_settings (negocio_id, module, control_stock) VALUES (?, ?, ?)
     ON CONFLICT (negocio_id, module) DO UPDATE SET control_stock = excluded.control_stock`
  ).run(negocioId, module, control_stock ? 1 : 0);
  return getModuleSettings(negocioId, module);
}
