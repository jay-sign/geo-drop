import { Suspense, lazy, useMemo, useState } from "react";
import { ClientOnly } from "@tanstack/react-router";
import { Check, Globe2, Search, X } from "lucide-react";
import { MapLoadingSurface } from "@/components/Loader";
import { flagUrl } from "@/lib/countries";
import { CONTINENTS, SCOPE_COUNTRIES, scopeCountries, type Scope } from "@/lib/scope";
import type { ScopeGeometry } from "@/lib/borders";

const WorldMap = lazy(() => import("@/components/WorldMap"));

const MAX_COUNTRIES = 8;

type Tab = "world" | "continent" | "countries";

function tabOf(scope: Scope): Tab {
  return scope.kind;
}

/**
 * Choose the board: the whole planet, one continent, or a handful of countries.
 * The live preview underneath is the same map the game plays on, so the choice
 * reads as a place rather than a setting.
 */
export default function ScopePicker({
  scope,
  onChange,
  geometry,
}: {
  scope: Scope;
  onChange: (next: Scope) => void;
  geometry: ScopeGeometry | null;
}) {
  const [tab, setTab] = useState<Tab>(tabOf(scope));
  const [query, setQuery] = useState("");

  const selected = scope.kind === "countries" ? scope.codes : [];
  const chosen = useMemo(() => scopeCountries(scope), [scope]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? SCOPE_COUNTRIES.filter((c) => c.name.toLowerCase().includes(q))
      : SCOPE_COUNTRIES;
    return list.slice(0, 240);
  }, [query]);

  const toggle = (code: string) => {
    const has = selected.includes(code);
    const next = has
      ? selected.filter((c) => c !== code)
      : [...selected, code].slice(0, MAX_COUNTRIES);
    onChange(next.length ? { kind: "countries", codes: next } : { kind: "world" });
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "world", label: "World" },
    { id: "continent", label: "Continent" },
    { id: "countries", label: "Countries" },
  ];

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface-raised/30">
      <div className="flex items-stretch gap-px border-b border-border bg-border">
        {tabs.map((t) => {
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                if (t.id === "world") onChange({ kind: "world" });
                if (t.id === "continent" && scope.kind !== "continent")
                  onChange({ kind: "continent", id: "Europe" });
                if (t.id === "countries" && scope.kind !== "countries") onChange({ kind: "world" });
              }}
              aria-pressed={on}
              className={`flex-1 px-2 py-2.5 text-[10px] uppercase tracking-[0.18em] transition-colors ${
                on
                  ? "bg-secondary text-foreground"
                  : "bg-surface-raised/40 text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === "world" ? (
        <div className="flex items-center gap-3 px-4 py-4">
          <Globe2 className="h-4 w-4 shrink-0 text-primary" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            Drops come from every covered road on Earth. The classic board.
          </p>
        </div>
      ) : null}

      {tab === "continent" ? (
        <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3">
          {CONTINENTS.map((id) => {
            const on = scope.kind === "continent" && scope.id === id;
            const n = scopeCountries({ kind: "continent", id }).length;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChange({ kind: "continent", id })}
                aria-pressed={on}
                className={`flex flex-col items-start gap-1 px-3 py-3 text-left transition-colors ${
                  on ? "bg-secondary" : "bg-card hover:bg-secondary/50"
                }`}
              >
                <span
                  className={`font-display text-sm font-medium ${
                    on ? "text-foreground" : "text-muted-foreground"
                  }`}
                >
                  {id}
                </span>
                <span className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                  {n} countries
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {tab === "countries" ? (
        <div>
          {chosen.length ? (
            <div className="flex flex-wrap gap-1.5 border-b border-border px-3 py-2.5">
              {chosen.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => toggle(c.code)}
                  className="group inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 py-1 pl-1.5 pr-2 text-[11px] text-foreground transition-colors hover:border-destructive/50"
                >
                  <img
                    src={flagUrl(c.code) ?? ""}
                    alt=""
                    className="h-3 w-[1.125rem] rounded-[2px] object-cover"
                  />
                  {c.name}
                  <X className="h-3 w-3 text-muted-foreground group-hover:text-destructive" />
                </button>
              ))}
            </div>
          ) : null}

          <label className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search countries with coverage…"
              className="h-8 w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            <span className="shrink-0 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              {chosen.length}/{MAX_COUNTRIES}
            </span>
          </label>

          <div className="max-h-52 overflow-y-auto overscroll-contain">
            {matches.map((c) => {
              const on = selected.includes(c.code);
              return (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => toggle(c.code)}
                  aria-pressed={on}
                  className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors ${
                    on
                      ? "bg-secondary text-foreground"
                      : "text-muted-foreground hover:bg-secondary/50"
                  }`}
                >
                  <img
                    src={flagUrl(c.code) ?? ""}
                    alt=""
                    loading="lazy"
                    className="h-3.5 w-5 shrink-0 rounded-[2px] object-cover ring-1 ring-border"
                  />
                  <span className="min-w-0 truncate">{c.name}</span>
                  {on ? <Check className="ml-auto h-3.5 w-3.5 shrink-0 text-primary" /> : null}
                </button>
              );
            })}
            {!matches.length ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                No covered country matches that.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {geometry ? (
        <div className="relative h-32 border-t border-border sm:h-36">
          <ClientOnly fallback={<MapLoadingSurface />}>
            <Suspense fallback={<MapLoadingSurface />}>
              <WorldMap mode="result" focus={geometry} />
            </Suspense>
          </ClientOnly>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-card to-transparent px-3 py-2">
            <span className="text-[10px] uppercase tracking-[0.18em] text-hud-foreground/90 [text-shadow:0_1px_3px_rgba(0,0,0,.8)]">
              Your board
            </span>
            <span className="text-[10px] tabular-nums text-hud-foreground/80 [text-shadow:0_1px_3px_rgba(0,0,0,.8)]">
              ~{Math.round(geometry.spanKm).toLocaleString()} km across
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
