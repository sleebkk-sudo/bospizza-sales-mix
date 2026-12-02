// 증감률 표시 (▲ 12.3% / ▼ 4.5%). rate는 0.1 = +10%, 계산할 수 없으면 null.
// inherit를 주면 색을 입히지 않고 부모 글자색을 따른다 (색 배경 카드 안에서 쓸 때).
export function Delta({ rate, inherit = false }: { rate: number | null; inherit?: boolean }) {
  if (rate === null) return <span className="text-[var(--text-muted)]">-</span>;
  const pct = rate * 100;
  const flat = Math.abs(pct) < 0.05;
  const color = inherit
    ? undefined
    : flat
      ? "var(--text-muted)"
      : pct > 0
        ? "var(--text-success)"
        : "var(--text-danger)";
  return (
    <span className="tabular-nums whitespace-nowrap" style={{ color }}>
      {flat ? "–" : pct > 0 ? "▲" : "▼"} {Math.abs(pct).toFixed(1)}%
    </span>
  );
}
