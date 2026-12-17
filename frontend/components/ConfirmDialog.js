'use client';

import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { CircleAlertIcon, InfoIcon } from 'lucide-react';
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
import { cn } from '@/lib/utils';

// Reemplazo de window.confirm / window.alert, con el AlertDialog de shadcn.
// Uso:
//   const { confirm, alert } = useDialog();
//   if (!(await confirm({ title: '¿Anular venta?', message: '…', confirmLabel: 'Anular', danger: true }))) return;
//   await alert({ title: 'No se pudo guardar', message: err.message });
// Funciona también encima de un Modal: Escape o un clic afuera cierran solo este diálogo.

const DialogContext = createContext(null);

export function DialogProvider({ children }) {
  const [dialog, setDialog] = useState(null);
  const confirmRef = useRef(null);

  const open = useCallback(
    (opts, alertOnly) =>
      new Promise((resolve) => {
        setDialog({ ...(typeof opts === 'string' ? { message: opts } : opts), alertOnly, resolve });
      }),
    []
  );

  const value = useRef({
    confirm: (opts) => open(opts, false),
    alert: (opts) => open(opts, true),
  }).current;

  const close = (result) => {
    dialog?.resolve(result);
    setDialog(null);
  };

  const { title, message, confirmLabel, cancelLabel = 'Cancelar', danger = false, alertOnly = false } = dialog ?? {};
  const Icon = danger ? CircleAlertIcon : InfoIcon;

  return (
    <DialogContext.Provider value={value}>
      {children}
      <AlertDialog open={!!dialog} onOpenChange={(o) => !o && close(false)}>
        <AlertDialogContent
          className="sm:max-w-[420px]"
          // Radix arranca con el foco en "Cancelar" (así un Enter apurado no borra nada). Si no es destructivo,
          // el foco va a confirmar.
          onOpenAutoFocus={(e) => {
            if (danger && !alertOnly) return;
            e.preventDefault();
            confirmRef.current?.focus();
          }}
        >
          <AlertDialogHeader className="items-center text-center sm:items-center sm:text-center">
            <div
              className={cn(
                'mb-1 grid size-11 place-items-center rounded-full',
                danger ? 'bg-red-100 text-destructive' : 'bg-primary/10 text-primary'
              )}
              aria-hidden="true"
            >
              <Icon className="size-5" />
            </div>
            <AlertDialogTitle>{title || (alertOnly ? 'Aviso' : '¿Confirmar?')}</AlertDialogTitle>
            {message && <AlertDialogDescription className="whitespace-pre-line">{message}</AlertDialogDescription>}
          </AlertDialogHeader>
          <AlertDialogFooter className="sm:justify-center [&>*]:flex-1">
            {!alertOnly && <AlertDialogCancel>{cancelLabel}</AlertDialogCancel>}
            <AlertDialogAction
              ref={confirmRef}
              variant={danger && !alertOnly ? 'destructive' : 'default'}
              onClick={() => close(true)}
            >
              {confirmLabel || (alertOnly ? 'Entendido' : 'Confirmar')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DialogContext.Provider>
  );
}

export function useDialog() {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error('useDialog requiere <DialogProvider>');
  return ctx;
}
