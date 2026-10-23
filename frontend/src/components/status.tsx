import { STATUS_LABEL, statusColor } from '@/lib/constants';
import type { Status } from '@/lib/types';
import { cn } from '@/lib/utils';

export function StatusDot({ status, className }: { status: Status; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-block size-1.5 shrink-0 rounded-full', className)}
      style={{ background: statusColor(status) }}
    />
  );
}

/** A tinted pill in the status's own hue; readable in both themes. */
export function StatusBadge({ status, className }: { status: Status; className?: string }) {
  return (
    <span
      className={cn('inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap', className)}
      style={{
        background: `color-mix(in oklab, ${statusColor(status)} 9%, transparent)`,
        borderColor: `color-mix(in oklab, ${statusColor(status)} 22%, transparent)`,
        color: `color-mix(in oklab, ${statusColor(status)} 65%, var(--foreground))`,
      }}
    >
      <StatusDot status={status} />
      {STATUS_LABEL[status]}
    </span>
  );
}
