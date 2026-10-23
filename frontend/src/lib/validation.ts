import * as React from 'react';
import { z } from 'zod';

/**
 * In-app form validation.
 *
 * Forms are `noValidate`, so the browser never shows its own bubbles. Rules are
 * zod schemas over the raw form strings, kept in step with the API's own
 * schemas, and every message says how to fix the field, not just that it is
 * wrong. The API still validates everything: this is for feedback, not trust.
 */

export type FieldErrors = Record<string, string>;

/** zod result -> { field: first message }. */
export function collectErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    out[key] ??= issue.message;
  }
  return out;
}

/**
 * Validate on submit, then live on every change until the form is clean, so a
 * message disappears the moment its field is fixed instead of on the next click.
 */
export function useFormValidation<S extends z.ZodType>(schema: S) {
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const attempted = React.useRef(false);

  const check = React.useCallback((values: z.input<S>) => {
    const result = schema.safeParse(values);
    setErrors(result.success ? {} : collectErrors(result.error));
    return result;
  }, [schema]);

  return {
    errors,
    /** Server-side (422) errors, mapped onto the same fields. */
    setErrors,
    /**
     * Call from onSubmit. Returns the errors right away (state lands a render
     * later), so the caller can switch tabs or move focus in the same tick.
     */
    validate: React.useCallback((values: z.input<S>): FieldErrors => {
      attempted.current = true;
      const result = check(values);
      return result.success ? {} : collectErrors(result.error);
    }, [check]),
    /** Call after every change; a no-op until the first submit attempt. */
    revalidate: React.useCallback((values: z.input<S>) => {
      if (attempted.current) check(values);
    }, [check]),
    reset: React.useCallback(() => {
      attempted.current = false;
      setErrors({});
    }, []),
  };
}

/** Move focus to the first field the form marked invalid (after it re-renders). */
export function focusFirstInvalid(form: HTMLFormElement | null) {
  requestAnimationFrame(() => {
    form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  });
}

/* ---- shared rules over raw form strings ------------------------------------ */

export const text = (max: number, label = 'This') =>
  z.string().trim().max(max, `${label} can be at most ${max} characters.`);

export const requiredText = (max: number, message: string, label?: string) =>
  text(max, label).min(1, message);

export const optionalUrl = (example = 'https://example.com/jobs/123') =>
  z.string().trim().max(2000, 'That link is too long.').refine(
    (v) => v === '' || /^https?:\/\/[^\s.]+\.\S+$/i.test(v),
    `Enter a full link, like ${example}`,
  );

export const optionalEmail = z.string().trim().max(254, 'That email is too long.').refine(
  (v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  'Enter a valid email, like jane@example.com',
);

/** '' or a whole number in range. */
export const optionalInt = (min: number, max: number, message: string) =>
  z.string().trim().refine((v) => v === '' || (/^\d+$/.test(v) && +v >= min && +v <= max), message);

/** '' or a non-negative amount; commas allowed ("60,000"). */
export const optionalAmount = z.string().trim().refine(
  (v) => v === '' || /^\d+(\.\d{1,2})?$/.test(v.replace(/,/g, '')),
  'Enter an amount in numbers, like 60000',
);

export const amount = (v: string) => (v.trim() === '' ? null : Number(v.replace(/,/g, '')));
