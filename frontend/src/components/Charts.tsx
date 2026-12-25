import { useMemo } from "react";

/**
 * Own simple SVG bar chart (no third-party code). It shows real data only:
 * the caller passes the counts, and an empty list shows an empty state.
 * Calm transitions (150-250 ms) and transform/opacity only.
 */
export interface ChartDatum {
  label: string;
  value: number;
}

const BAR_COLORS = ["#D9A441", "#2FA36B", "#D9534F", "#2F6FA3", "#8a7a5c", "#6b7f77"];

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
    <figure className="rounded-2xl border border-[#0B1F1A]/10 bg-white/70 p-4 dark:border-[#F2E9D8]/10 dark:bg-white/5">
      <figcaption className="mb-3 flex items-baseline justify-between gap-2">
        <span className="font-serif text-base font-semibold">{title}</span>
        <span className="text-xs opacity-65">{total} au total</span>
      </figcaption>
      {total === 0 ? (
        <p className="text-sm opacity-65">{emptyText}</p>
      ) : (
        <ul className="space-y-2">
          {data.map((d, i) => {
            const pct = Math.round((d.value / max) * 100);
            return (
              <li key={d.label} className="text-sm">
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="opacity-80">{d.label}</span>
                  <span className="font-mono text-xs">{d.value}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#0B1F1A]/10 dark:bg-[#F2E9D8]/10">
                  <div
                    aria-hidden="true"
                    className="h-full origin-left rounded-full transition-transform duration-200 ease-out motion-reduce:transition-none"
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
    <div className="rounded-2xl border border-[#0B1F1A]/10 bg-white/70 p-4 dark:border-[#F2E9D8]/10 dark:bg-white/5">
      <p className="text-xs uppercase tracking-wider opacity-60">{label}</p>
      <p className="mt-1 font-serif text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs opacity-65">{hint}</p> : null}
    </div>
  );
}
