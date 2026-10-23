import { cn } from '@/lib/utils';

/** A reply bubble with a tick: the callback every application is waiting for. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn('size-8', className)}>
      <rect width="32" height="32" rx="9" fill="var(--primary)" />
      <path
        d="M8.5 11a3 3 0 0 1 3-3h9a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H15l-4 3.5V20h0a3 3 0 0 1-2.5-3z"
        fill="var(--primary-foreground)"
      />
      <path d="m12.5 14 2.5 2.5 4.5-4.5" fill="none" stroke="var(--primary)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <LogoMark className="size-7" />
      <span className="font-display hidden text-lg font-bold tracking-tight sm:inline">Callback</span>
    </span>
  );
}
