import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

// Tarjeta de una sección de pantalla (Card de shadcn) con título, descripción y acción opcionales.
export default function Seccion({ title, description, action, className, contentClassName, children }) {
  const header = title || description || action;
  return (
    <Card className={cn('mb-[18px] gap-3 p-[18px]', className)}>
      {header && (
        // En el celular la acción (filtro, selector) baja debajo del título.
        <CardHeader className="px-0 max-sm:has-data-[slot=card-action]:grid-cols-1">
          {title && <CardTitle className="text-base">{title}</CardTitle>}
          {description && <CardDescription>{description}</CardDescription>}
          {action && (
            <CardAction className="max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-auto max-sm:justify-self-stretch">
              {action}
            </CardAction>
          )}
        </CardHeader>
      )}
      <CardContent className={cn('flex flex-col gap-3 px-0', contentClassName)}>{children}</CardContent>
    </Card>
  );
}
