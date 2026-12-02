import { Delta } from "@/components/Delta";

export type MetricCardRole = "accent" | "success" | "warning" | "danger" | "neutral";

// 비교 기간 대비 증감. rate는 증감률(0.1 = +10%, 계산 불가면 null), base는 비교 기간의 값.
export type MetricDelta = { rate: number | null; base: string | null };

export function MetricCard({
  label,
  value,
  role,
  delta,
}: {
  label: string;
  value: string;
  role?: MetricCardRole;
  delta?: MetricDelta;
}) {
  if (!role) {
    return (
      <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4">
        <p className="text-xs text-[var(--text-secondary)] mb-1">{label}</p>
        <p className="text-lg font-semibold">{value}</p>
        {delta && (
          <p className="text-xs mt-1">
            <Delta rate={delta.rate} />
            {delta.base && <span className="text-[var(--text-muted)] tabular-nums"> · 비교 {delta.base}</span>}
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="rounded-xl p-4" style={{ background: `var(--bg-${role})` }}>
      <p className="text-xs mb-1" style={{ color: `var(--text-${role})` }}>
        {label}
      </p>
      <p className="text-lg font-semibold" style={{ color: `var(--text-${role})` }}>
        {value}
      </p>
      {delta && (
        <p className="text-xs mt-1" style={{ color: `var(--text-${role})` }}>
          <Delta rate={delta.rate} inherit />
          {delta.base && <span className="tabular-nums"> · 비교 {delta.base}</span>}
        </p>
      )}
    </div>
  );
}
