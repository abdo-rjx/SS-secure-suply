import { useMemo } from "react";

/**
 * Own simple bar chart drawn like ledger lines (no third-party code).
 * It shows real data only: the caller passes the counts, and an empty list
 * shows an empty state. Calm transitions, transform/opacity only.
 */
export interface ChartDatum {
  label: string;
  value: number;
}

const BAR_COLORS = ["var(--accent)", "var(--ok)", "var(--warn)", "var(--soft)"];

export function BarChart({
  title,
  data,
  emptyText = "Aucune donnée pour le moment.",
}: {
  title: string;
  data: ChartDatum[];
  emptyText?: string;
}) {
  const total = useMemo(() => data.reduce((sum, d) => sum + d.value, 0), [data]);
  const max = useMemo(() => Math.max(1, ...data.map((d) => d.value)), [data]);

  return (
    <figure className="border border-ink/25 bg-card p-4">
      <figcaption className="mb-3 flex items-baseline justify-between gap-2 border-b border-ink/20 pb-2">
        <span className="font-serif text-base font-semibold">{title}</span>
        <span className="font-mono text-[11px] text-soft">{total} au total</span>
      </figcaption>
      {total === 0 ? (
        <p className="text-sm text-soft">{emptyText}</p>
      ) : (
        <ul className="space-y-2">
          {data.map((d, i) => {
            const pct = Math.round((d.value / max) * 100);
            return (
              <li key={d.label} className="text-sm">
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span>{d.label}</span>
                  <span className="font-mono text-xs">{d.value}</span>
                </div>
                <div className="h-2 w-full overflow-hidden bg-ink/10">
                  <div
                    aria-hidden="true"
                    className="h-full origin-left transition-transform duration-200 ease-out motion-reduce:transition-none"
                    style={{
                      backgroundColor: BAR_COLORS[i % BAR_COLORS.length],
                      transform: `scaleX(${pct / 100})`,
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </figure>
  );
}

/** A ledger entry for the dashboards: real number, serif figure, mono label. */
export function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: number | string;
  hint?: string;
}) {
  return (
    <div className="border-l-2 border-accent py-1 pl-3">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-soft">{label}</p>
      <p className="mt-0.5 font-serif text-3xl font-semibold leading-none tabular-nums">
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-soft">{hint}</p> : null}
    </div>
  );
}
