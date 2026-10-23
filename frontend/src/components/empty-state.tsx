import type { LucideIcon } from 'lucide-react';

export function EmptyState({
  icon: Icon, title, children, action,
}: {
  icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-12 text-center">
      <span className="mb-1 grid size-10 place-items-center rounded-md border bg-card text-muted-foreground shadow-xs">
        <Icon className="size-[18px]" />
      </span>
      <h3 className="text-sm font-semibold">{title}</h3>
      {children && <p className="max-w-sm text-sm text-pretty text-muted-foreground">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
