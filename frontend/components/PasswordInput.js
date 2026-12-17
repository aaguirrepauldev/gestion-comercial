'use client';

import { useState } from 'react';
import { EyeIcon, EyeOffIcon } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

// Campo de contraseña con un botón (ojo) para mostrar u ocultar lo que se escribió.
export default function PasswordInput({ className, ...props }) {
  const [visible, setVisible] = useState(false);
  const label = visible ? 'Ocultar contraseña' : 'Mostrar contraseña';
  return (
    <span className="relative flex">
      <Input {...props} className={cn('pr-10', className)} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="absolute top-1/2 right-1 grid size-7 -translate-y-1/2 place-items-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        onClick={() => setVisible((v) => !v)}
        aria-label={label}
        title={label}
      >
        {visible ? <EyeOffIcon className="size-[18px]" /> : <EyeIcon className="size-[18px]" />}
      </button>
    </span>
  );
}
