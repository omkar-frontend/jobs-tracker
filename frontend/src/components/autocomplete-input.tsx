import * as React from 'react';
import { History, Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export type Suggestion = {
  /** What goes into the field when this is chosen. */
  value: string;
  /** What the row shows, if not `value` (e.g. "Pune" for "Pune, Maharashtra, India"). */
  display?: string;
  /** A muted second line under the row (e.g. "Maharashtra, India"). */
  detail?: string;
  /** A small leading icon. */
  icon?: React.ReactNode;
  /** Marks a suggestion from the person's own history. */
  recent?: boolean;
  /** The part of the shown text that matched what was typed, highlighted in the list. */
  match?: { start: number; end: number };
};

/** Wait this long after the last keystroke before asking a remote source. */
const DEBOUNCE_MS = 150;

/**
 * A text input that suggests values as you type (WAI-ARIA combobox pattern).
 *
 * It stays a free-text field: suggestions help, they never restrict. Focus
 * never leaves the input - the list follows it with aria-activedescendant -
 * so typing, the arrow keys and screen readers all keep working.
 *
 *   ↓ / ↑   move through suggestions (↓ also opens the list)
 *   Enter   take the highlighted one (without submitting the form)
 *   Esc     close the list, keep what was typed
 *   Tab     close and move on, keep what was typed
 *
 * Suggestions come from `getSuggestions` (instant, in memory) or
 * `loadSuggestions` (asynchronous, e.g. an API search). The async source is
 * debounced, and a newer keystroke cancels the request before it.
 */
export function AutocompleteInput({
  id, value, onChange, getSuggestions, loadSuggestions, className, ...inputProps
}: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'> & {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Suggestions for the current text, already ranked. */
  getSuggestions?: (query: string) => Suggestion[];
  /** Or: fetch them. Receives an AbortSignal that fires when the text changes again. */
  loadSuggestions?: (query: string, signal: AbortSignal) => Promise<Suggestion[]>;
}) {
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  const listId = `${id}-suggestions`;
  const listRef = React.useRef<HTMLUListElement>(null);

  const [loaded, setLoaded] = React.useState<{ query: string; items: Suggestion[] }>({ query: '', items: [] });
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!loadSuggestions || !open) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      loadSuggestions(value, controller.signal)
        .then((items) => setLoaded({ query: value, items }))
        .catch(() => { /* aborted or failed: suggestions are optional */ })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadSuggestions, open, value]);

  const suggestions = React.useMemo(() => {
    if (!open) return [];
    if (getSuggestions) return getSuggestions(value);
    // Keep showing the last answer while the next one loads, so the list does
    // not flicker shut on every keystroke.
    return loaded.items;
  }, [open, value, getSuggestions, loaded]);
  const showing = open && suggestions.length > 0;

  // Keep the highlighted option in view while arrowing through a long list.
  React.useEffect(() => {
    if (active < 0) return;
    listRef.current?.querySelector(`#${CSS.escape(`${listId}-${active}`)}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId]);

  const choose = (suggestion: Suggestion) => {
    onChange(suggestion.value);
    setOpen(false);
    setActive(-1);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) setOpen(true);
      setActive((i) => (suggestions.length ? (i + 1) % suggestions.length : -1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => (suggestions.length ? (i <= 0 ? suggestions.length - 1 : i - 1) : -1));
    } else if (event.key === 'Enter' && showing && active >= 0) {
      event.preventDefault(); // pick the suggestion, don't submit the form
      choose(suggestions[active]!);
    } else if (event.key === 'Escape' && showing) {
      // Close the list only; a second Esc reaches the dialog as usual.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setActive(-1);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <Popover open={showing} onOpenChange={(next) => { if (!next) setOpen(false); }}>
      <PopoverAnchor asChild>
        <Input
          {...inputProps}
          id={id}
          value={value}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showing}
          aria-controls={showing ? listId : undefined}
          aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          className={className}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={onKeyDown}
          onBlur={(event) => {
            setOpen(false);
            inputProps.onBlur?.(event);
          }}
        />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={6}
        // The input keeps focus; the list is driven from it.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        className={cn(
          'w-(--radix-popover-trigger-width) p-1',
          'data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1',
        )}
      >
        <ul ref={listRef} id={listId} role="listbox" aria-label="Suggestions" className="max-h-64 overflow-y-auto">
          {suggestions.map((suggestion, index) => {
            const shown = suggestion.display ?? suggestion.value;
            const { start, end } = suggestion.match ?? { start: 0, end: 0 };
            return (
              <li
                key={suggestion.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                // mousedown, not click: picking must not blur the input first.
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(suggestion);
                }}
                onMouseMove={() => setActive(index)}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors',
                  index === active && 'bg-muted text-foreground',
                )}
              >
                {suggestion.icon && <span className="shrink-0 text-muted-foreground [&_svg]:size-4">{suggestion.icon}</span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {shown.slice(0, start)}
                    <span className="font-medium text-foreground">{shown.slice(start, end)}</span>
                    {shown.slice(end)}
                  </span>
                  {suggestion.detail && (
                    <span className="block truncate text-xs text-muted-foreground">{suggestion.detail}</span>
                  )}
                </span>
                {suggestion.recent && (
                  <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground" title="You've used this before">
                    <History className="size-3" /> Used before
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {loading && (
          <p className="flex items-center gap-2 border-t px-2 pt-1.5 pb-1 text-xs text-muted-foreground" aria-live="polite">
            <Loader2 className="size-3 animate-spin" /> Searching…
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
