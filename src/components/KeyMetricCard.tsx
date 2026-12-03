import { Delta } from "@/components/Delta";

// 비교 한 줄 — "전주 같은 요일 대비 ▲ 12.3% (비교값)".
export type KeyComparison = { label: string; rate: number | null; base: string | null };

// 홈 화면 맨 위의 핵심 지표 카드. 값 하나를 크게 보여주고, 그 아래에 비교 기준별 증감을
// 한 줄씩 놓는다. 봐야 할 숫자가 많아지면 정작 중요한 것이 묻혀서(2026-12-03 피드백),
// 맨 위에는 이 카드만 두고 나머지 지표는 접어 둔다.
export function KeyMetricCard({
  label,
  value,
  comparisons,
}: {
  label: string;
  value: string;
  comparisons: KeyComparison[];
}) {
  return (
    <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-5">
      <p className="text-sm text-[var(--text-secondary)] mb-1">{label}</p>
      <p className="text-3xl font-semibold tabular-nums">{value}</p>
      {comparisons.length > 0 && (
        <dl className="mt-4 pt-3 border-t border-[var(--border)] space-y-2">
          {comparisons.map((c) => (
            <div key={c.label} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt className="text-sm text-[var(--text-secondary)]">{c.label}</dt>
              <dd className="text-base font-semibold">
                <Delta rate={c.rate} />
                {c.base && (
                  <span className="ml-2 text-xs font-normal text-[var(--text-muted)] tabular-nums">{c.base}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
