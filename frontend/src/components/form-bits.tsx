import * as React from 'react';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';

/** A styled native <select>: keyboard- and mobile-friendly with no extra deps. */
export function Select({ className, ...props }: React.ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'flex h-9 w-full cursor-pointer appearance-none rounded-md border border-input bg-card bg-no-repeat px-3 pr-9 text-base shadow-xs outline-none transition-[border-color,box-shadow] md:text-sm',
        'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25',
        'aria-invalid:border-destructive aria-invalid:ring-destructive/20',
        "bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23888' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E\")] bg-[position:right_0.65rem_center]",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Label + control + its error (or hint).
 *
 * The control is given aria-invalid and aria-describedby, so the red border
 * appears and a screen reader reads the message with the field. The error is
 * a live region, so it is announced as it appears.
 */
export function Field({
  label, htmlFor, error, hint, optional, className, children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  /** Shows a quiet "Optional" next to the label. */
  optional?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const messageId = `${htmlFor}-message`;
  const control = React.isValidElement<Record<string, unknown>>(children)
    ? React.cloneElement(children, {
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error || hint ? messageId : undefined,
      })
    : children;

  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {optional && <span className="font-normal text-muted-foreground">Optional</span>}
      </Label>
      {control}
      <p
        id={messageId}
        aria-live="polite"
        className={cn('text-xs', error ? 'font-medium text-destructive' : 'text-muted-foreground', !error && !hint && 'sr-only')}
      >
        {error ?? hint}
      </p>
    </div>
  );
}

/** { fieldName: message } from a 422, so each input can show its own. */
export function fieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiError) || !err.details) return {};
  return Object.fromEntries(err.details.map((d) => [d.field, d.message]));
}

export const blankToNull = (v: string) => (v.trim() === '' ? null : v.trim());
export const numberOrNull = (v: string) => {
  const n = Number(v.replace(/,/g, ''));
  return v.trim() === '' || Number.isNaN(n) ? null : n;
};
