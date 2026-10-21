import { cn } from '@/lib/utils';

/** Three lanes of falling height: the pipeline, narrowing towards an offer. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn('size-8', className)}>
      <rect width="32" height="32" rx="9" fill="var(--primary)" />
      <rect x="7" y="8" width="4" height="16" rx="2" fill="var(--primary-foreground)" />
      <rect x="14" y="8" width="4" height="11" rx="2" fill="var(--primary-foreground)" opacity=".8" />
      <rect x="21" y="8" width="4" height="7" rx="2" fill="var(--primary-foreground)" opacity=".6" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <LogoMark className="size-7" />
      <span className="font-display hidden text-lg font-bold tracking-tight sm:inline">Lanes</span>
    </span>
  );
}
