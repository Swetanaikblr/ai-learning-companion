// Small, accessible charts for the parent dashboard (plain HTML/CSS, server-rendered).
// One series each, so one colour (the series-1 step for light and dark); values are
// labelled at the bar tip, every bar has a hover tooltip, and each chart has a table view.
import type { ReactNode } from "react";

const BAR = "bg-[#2a78d6] dark:bg-[#3987e5]";

function Tip({ children }: { children: ReactNode }) {
  return (
    <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background shadow group-hover:block group-focus-visible:block">
      {children}
    </span>
  );
}

/** Horizontal bars: a label, a bar from a shared baseline, and the value at the tip. */
export function HBarChart({ rows, unit, empty }: { rows: { label: string; value: number; note?: string }[]; unit: string; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <>
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(7rem,10rem)_1fr] items-center gap-3 text-sm">
            <span className="truncate text-muted-foreground" title={r.label}>
              {r.label}
            </span>
            <span className="flex items-center gap-2">
              <span
                tabIndex={0}
                className={`group relative h-4 rounded-r-[4px] ${BAR} outline-none`}
                style={{ width: `${Math.max(2, (r.value / max) * 85)}%` }}
                aria-label={`${r.label}: ${r.value} ${unit}${r.note ? `, ${r.note}` : ""}`}
              >
                <Tip>
                  {r.label}: {r.value} {unit}
                  {r.note ? ` · ${r.note}` : ""}
                </Tip>
              </span>
              <span className="shrink-0 tabular-nums font-medium">
                {r.value} {unit}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <TableView headers={["", unit]} rows={rows.map((r) => [r.label, String(r.value)])} />
    </>
  );
}

/** Columns per day from a shared baseline; the value sits on the cap when there is one. */
export function DayColumns({ days, unit }: { days: { label: string; full: string; value: number; extra?: string }[]; unit: string }) {
  const max = Math.max(1, ...days.map((d) => d.value));
  return (
    <>
      <div className="flex h-40 items-end gap-1.5 border-b border-border pb-px" role="list">
        {days.map((d) => (
          <div key={d.full} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" role="listitem">
            {d.value ? <span className="text-[10px] font-medium tabular-nums text-muted-foreground">{d.value}</span> : null}
            <span
              tabIndex={0}
              className={`group relative w-full max-w-6 rounded-t-[4px] outline-none ${d.value ? BAR : "bg-transparent"}`}
              style={{ height: `${d.value ? Math.max(4, (d.value / max) * 100) : 0}%` }}
              aria-label={`${d.full}: ${d.value} ${unit}${d.extra ? `, ${d.extra}` : ""}`}
            >
              <Tip>
                {d.full}: {d.value} {unit}
                {d.extra ? ` · ${d.extra}` : ""}
              </Tip>
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1.5">
        {days.map((d, i) => (
          <span key={d.full} className="flex-1 truncate text-center text-[10px] text-muted-foreground">
            {days.length <= 10 || i % Math.ceil(days.length / 8) === 0 ? d.label : ""}
          </span>
        ))}
      </div>
      <TableView headers={["Day", unit]} rows={days.map((d) => [d.full, `${d.value}${d.extra ? ` (${d.extra})` : ""}`])} />
    </>
  );
}

/** A 0–100 meter with its number (for understanding scores). */
export function Meter({ value }: { value: number | null }) {
  if (value === null) return <span className="text-xs text-muted-foreground">Not checked yet</span>;
  return (
    <span className="flex items-center gap-2" title={`${value}% understood`}>
      <span className="h-2 w-20 overflow-hidden rounded-full bg-muted">
        <span className={`block h-full rounded-r-[4px] ${BAR}`} style={{ width: `${value}%` }} />
      </span>
      <span className="text-xs font-medium tabular-nums">{value}%</span>
    </span>
  );
}

function TableView({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <details className="mt-3 text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none hover:text-foreground">Show as table</summary>
      <table className="mt-2 w-full text-left">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} className="py-1 pr-3 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border">
              {r.map((c, j) => (
                <td key={j} className="py-1 pr-3 tabular-nums">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
