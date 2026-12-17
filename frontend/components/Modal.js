'use client';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

// Ventana modal de la app, sobre el Dialog de shadcn. Se monta cuando hay que mostrarla y se cierra con onClose
// (✕, Escape o clic afuera). `wide` para tablas; `description` va debajo del título.
export default function Modal({ title, description, onClose, children, wide = false, className }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn('max-h-[90vh] gap-3 overflow-y-auto', wide ? 'sm:max-w-[min(1000px,96vw)]' : 'sm:max-w-[560px]', className)}
        // Sin descripción, Radix avisa en la consola: se le dice explícitamente que no hay.
        {...(!description && { 'aria-describedby': undefined })}
      >
        <DialogHeader className="pr-6">
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
