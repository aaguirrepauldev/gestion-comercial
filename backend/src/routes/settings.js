import { Router } from 'express';
import { requireAdmin } from '../auth.js';
import { getModuleSettings, saveModuleSettings } from '../settings.js';
import { HttpError } from '../util.js';

const router = Router({ mergeParams: true });

router.get('/', (req, res) => res.json(getModuleSettings(req.negocioId, req.params.module)));

router.put('/', requireAdmin, (req, res) => {
  const value = req.body?.control_stock;
  if (typeof value !== 'boolean') throw new HttpError(400, 'control_stock debe ser verdadero o falso');
  res.json(saveModuleSettings(req.negocioId, req.params.module, { control_stock: value }));
});

export default router;
