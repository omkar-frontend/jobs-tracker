import * as React from 'react';
import { format, isValid, parseISO } from 'date-fns';
import { CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

const toDate = (value: string) => {
  const d = value ? parseISO(value) : undefined;
  return d && isValid(d) ? d : undefined;
};

/**
 * shadcn date picker: a button that opens a Calendar in a Popover.
 *
 * Speaks the same 'YYYY-MM-DD' strings as the <input type="date"> it replaces
 * ('' when empty), so form state and API payloads are unchanged. Dates are
 * calendar days, parsed and formatted in local time.
 */
export function DatePicker({
  id, value, onChange, placeholder = 'Pick a date', clearable = true, invalid, className, ...aria
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  clearable?: boolean;
  invalid?: boolean;
  className?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const selected = toDate(value);
  const [month, setMonth] = React.useState<Date | undefined>(selected);

  // Open on the selected month, or this month when empty.
  React.useEffect(() => {
    if (open) setMonth(selected ?? new Date());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = (date: Date | undefined) => {
    onChange(date ? format(date, 'yyyy-MM-dd') : '');
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          {...aria}
          aria-invalid={invalid || aria['aria-invalid'] || undefined}
          className={cn(
            'w-full justify-start gap-2 px-3 font-normal',
            !selected && 'text-muted-foreground',
            'aria-invalid:border-destructive',
            className,
          )}
        >
          <CalendarIcon className="text-muted-foreground" />
          {selected ? format(selected, 'd MMM yyyy') : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-auto p-0"
        align="start"
        // Radix would focus the first focusable element, which is "previous month";
        // arrow keys then do nothing and Enter flips the month. Start on the
        // selected day (or today) instead, so the keyboard works straight away.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const root = event.currentTarget as HTMLElement;
          const day =
            root.querySelector<HTMLButtonElement>('[data-selected-single="true"]') ??
            root.querySelector<HTMLButtonElement>('.rdp-today button') ??
            root.querySelector<HTMLButtonElement>('[data-day]');
          day?.focus();
        }}
      >
        <Calendar
          mode="single"
          // Without `required`, choosing the already-selected day deselects it, so
          // Enter on the highlighted day would silently wipe the date. Clearing is
          // what the Clear button is for.
          required
          selected={selected}
          onSelect={pick}
          month={month}
          onMonthChange={setMonth}
        />
        <div className="flex items-center justify-between border-t px-3 py-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => pick(new Date())}>
            Today
          </Button>
          {clearable && selected && (
            <Button type="button" variant="ghost" size="sm" onClick={() => pick(undefined)}>
              Clear
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
