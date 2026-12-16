'use client';

import { useCallback, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

// Confirmación con AlertDialog de shadcn. Reemplaza a useDialog() en las pantallas ya migradas: el diálogo viejo
// no funciona encima de un Dialog de shadcn (este bloquea los clics fuera de él).
// Uso:
//   const [confirmar, dialogoConfirmar] = useConfirmar();
//   if (!(await confirmar({ title: '¿Anular?', message: '…', confirmLabel: 'Anular', danger: true }))) return;
//   …y renderizar {dialogoConfirmar} en la pantalla.
export function useConfirmar() {
  const [pedido, setPedido] = useState(null);

  const confirmar = useCallback((opts) => new Promise((resolve) => setPedido({ ...opts, resolve })), []);

  const cerrar = (ok) => {
    pedido?.resolve(ok);
    setPedido(null);
  };

  const dialogo = (
    <AlertDialog open={!!pedido} onOpenChange={(open) => !open && cerrar(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{pedido?.title}</AlertDialogTitle>
          {pedido?.message && <AlertDialogDescription>{pedido.message}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{pedido?.cancelLabel ?? 'Cancelar'}</AlertDialogCancel>
          <AlertDialogAction variant={pedido?.danger ? 'destructive' : 'default'} onClick={() => cerrar(true)}>
            {pedido?.confirmLabel ?? 'Aceptar'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return [confirmar, dialogo];
}
