import { XIcon } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Colores de los avisos (Alert de shadcn): los mismos tonos que usaba el CSS de antes.
export const TONOS = {
  info: 'border-border bg-muted text-foreground',
  ok: 'border-green-200 bg-green-50 text-ok',
  warn: 'border-amber-200 bg-amber-50 text-warn',
  error: 'border-red-200 bg-red-50 text-destructive',
};

// Aviso de una línea con el tono pedido. Con `onClose` suma la ✕ para cerrarlo.
export default function Aviso({ tone = 'info', className, children, onClose, ...props }) {
  return (
    <Alert
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex flex-wrap items-center gap-2', TONOS[tone], className)}
      {...props}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {onClose && (
        <Button variant="ghost" size="icon-xs" aria-label="Cerrar aviso" title="Cerrar" onClick={onClose}>
          <XIcon />
        </Button>
      )}
    </Alert>
  );
}
