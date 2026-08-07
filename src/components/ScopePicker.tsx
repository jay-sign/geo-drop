import { useMemo, useState } from "react";
import { Check, Globe2, Layers, MapPinned, Search, X } from "lucide-react";
import { flagUrl, type Country } from "@/lib/countries";
import {
  CONTINENTS,
  PICKABLE_COUNTRIES,
  scopeCountries,
  type PlayScope,
} from "@/lib/scope";

const KINDS: { id: PlayScope["kind"]; label: string; hint: string; Icon: typeof Globe2 }[] = [
  { id: "world", label: "World", hint: "Anywhere", Icon: Globe2 },
  { id: "continent", label: "Continent", hint: "One region", Icon: Layers },
  { id: "countries", label: "Countries", hint: "Your pick", Icon: MapPinned },
];

export default function ScopePicker({
  value,
  onChange,
}: {
  value: PlayScope;
  onChange: (scope: PlayScope) => void;
}) {
  const [query, setQuery] = useState("");
  const selected = value.kind === "countries" ? value.codes : [];

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q
      ? PICKABLE_COUNTRIES.filter(
          (c) => c.name.toLowerCase().includes(q) || c.continent.toLowerCase().includes(q),
        )
      : PICKABLE_COUNTRIES;
    // Chosen countries float to the top so a long list never hides your picks.
    return [...base].sort(
      (a, b) => Number(selected.includes(b.code)) - Number(selected.includes(a.code)),
    );
  }, [query, selected]);

  const toggle = (c: Country) => {
    const next = selected.includes(c.code)
      ? selected.filter((x) => x !== c.code)
      : [...selected, c.code];
    onChange({ kind: "countries", codes: next });
  };

  return (
    <div>
      <div className="grid grid-cols-3 gap-2.5">
        {KINDS.map((k) => {
          const on = value.kind === k.id;
          const Icon = k.Icon;
          return (
            <button
              key={k.id}
              onClick={() =>
                onChange(
                  k.id === "world"
                    ? { kind: "world" }
                    : k.id === "continent"
                      ? { kind: "continent", continent: CONTINENTS[0]! }
                      : { kind: "countries", codes: selected },
                )
              }
              aria-pressed={on}
              className={`flex h-[3.25rem] items-center gap-2.5 rounded-lg border px-3 text-left transition-colors ${
                on
                  ? "border-primary/60 bg-secondary"
                  : "border-border bg-surface-raised/30 hover:border-foreground/25"
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${on ? "text-primary" : "text-muted-foreground"}`}
              />
              <span className="min-w-0">
                <span
                  className={`block truncate font-display text-sm font-medium ${
                    on ? "text-foreground" : "text-muted-foreground"
                  }`}
                >
                  {k.label}
                </span>
                <span className="block truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                  {k.hint}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {value.kind === "continent" ? (
        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {CONTINENTS.map((c) => {
            const on = value.continent === c;
            return (
              <button
                key={c}
                onClick={() => onChange({ kind: "continent", continent: c })}
                aria-pressed={on}
                className={`flex h-11 items-center gap-2 rounded-md border px-3 text-left text-sm transition-colors ${
                  on
                    ? "border-primary/60 bg-secondary text-foreground"
                    : "border-border text-muted-foreground hover:border-foreground/25"
                }`}
              >
                <span className="min-w-0 truncate">{c}</span>
                {on ? <Check className="ml-auto h-3.5 w-3.5 shrink-0 text-primary" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {value.kind === "countries" ? (
        <div className="mt-2.5 overflow-hidden rounded-lg border border-border bg-surface-raised/30">
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search countries"
              className="h-10 w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            {selected.length ? (
              <button
                onClick={() => onChange({ kind: "countries", codes: [] })}
                className="shrink-0 text-[10px] uppercase tracking-[0.18em] text-muted-foreground transition-colors hover:text-foreground"
              >
                Clear
              </button>
            ) : null}
          </div>

          {selected.length ? (
            <div className="flex flex-wrap gap-1.5 border-b border-border p-2.5">
              {scopeCountries({ kind: "countries", codes: selected }).map((c) => (
                <button
                  key={c.code}
                  onClick={() => toggle(c)}
                  className="group flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/[0.08] py-1 pl-1.5 pr-2 text-[11px] text-foreground transition-colors hover:border-destructive/50"
                >
                  <img
                    src={flagUrl(c.code) ?? ""}
                    alt=""
                    className="h-3 w-[1.125rem] rounded-[2px] object-cover ring-1 ring-border"
                  />
                  <span className="max-w-[9rem] truncate">{c.name}</span>
                  <X className="h-3 w-3 text-muted-foreground transition-colors group-hover:text-destructive" />
                </button>
              ))}
            </div>
          ) : null}

          <div className="max-h-52 overflow-y-auto overscroll-contain">
            {list.map((c) => {
              const on = selected.includes(c.code);
              return (
                <button
                  key={c.code}
                  onClick={() => toggle(c)}
                  className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors ${
                    on ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/50"
                  }`}
                >
                  <img
                    src={flagUrl(c.code) ?? ""}
                    alt=""
                    loading="lazy"
                    className="h-3.5 w-5 shrink-0 rounded-[2px] object-cover ring-1 ring-border"
                  />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="shrink-0 text-[10px] uppercase tracking-[0.14em] opacity-60">
                    {c.continent}
                  </span>
                  {on ? <Check className="h-3.5 w-3.5 shrink-0 text-primary" /> : null}
                </button>
              );
            })}
            {!list.length ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                No country matches “{query}”.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
