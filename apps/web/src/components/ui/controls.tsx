"use client";

import { Check, ChevronDown, Search, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** The search field inside a page. "/" stays with the global search. */
export function SearchField({ value, onChange, onClear, className, ref, ...props }: Omit<React.ComponentProps<"input">, "value" | "onChange"> & { value: string; onChange: (value: string) => void; onClear?: () => void }) {
  return (
    <div className={cn("relative w-full sm:w-72", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2" />
      <input
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        className="h-9 w-full rounded-full border border-foreground/32 bg-transparent pr-10 pl-10 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground hover:border-foreground/60 focus:border-foreground focus:bg-card"
        {...props}
      />
      {value && (
        <button type="button" onClick={onClear ?? (() => onChange(""))} aria-label="Clear search" className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-full hover:bg-foreground/10">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export interface MenuOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

/** A button that opens a short list and shows the picked one. */
export function PickMenu<T extends string>({ label, value, options, onChange, align = "end", variant = "ghost" }: { label: string; value: T; options: readonly MenuOption<T>[]; onChange: (id: T) => void; align?: "start" | "end"; variant?: "ghost" | "outline" }) {
  const picked = options.find((o) => o.id === value) ?? options[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={variant} aria-label={`${label}: ${picked?.label}`} iconEnd={<ChevronDown />}>
          {picked?.label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="max-h-80 w-56 overflow-y-auto">
        {options.map((o) => (
          <DropdownMenuItem key={o.id} onSelect={() => onChange(o.id)} className="justify-between gap-4">
            <span className="truncate">{o.label}</span>
            {o.id === value ? <Check className="size-4" /> : o.count != null && <span className="text-xs text-muted-foreground tabular-nums">{o.count.toLocaleString("en-US")}</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
