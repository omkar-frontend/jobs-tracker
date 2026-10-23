import { Squirrel } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Lucide's squirrel on the brand blue: quick, persistent, keeps what it gathers. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('grid size-8 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground', className)}>
      <Squirrel className="size-[62%]" strokeWidth={2.25} />
    </span>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <LogoMark className="size-6" />
      <span className="hidden text-[15px] font-semibold tracking-tight sm:inline">Callback</span>
    </span>
  );
}
