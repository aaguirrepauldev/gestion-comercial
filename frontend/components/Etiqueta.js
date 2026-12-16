import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const TONOS = {
  ok: 'bg-green-100 text-ok',
  warn: 'bg-amber-100 text-warn',
  danger: 'bg-red-100 text-destructive',
  '': 'text-muted-foreground',
};

// Badge de estado con un tono ('ok', 'warn', 'danger' o '' para gris).
export default function Etiqueta({ tono = '', className, children, ...props }) {
  return (
    <Badge variant="secondary" className={cn(TONOS[tono] ?? TONOS[''], className)} {...props}>
      {children}
    </Badge>
  );
}
