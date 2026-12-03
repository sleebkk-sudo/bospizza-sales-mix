import { Delta } from "@/components/Delta";
import { dayLabel } from "@/components/RegistrationStatus";
import { changeRate, shiftDate, type DailySummary } from "@/lib/compare";

// 표가 너무 길어지지 않게 여러 날을 볼 때는 최근 날짜부터 이만큼만 보여준다.
const MAX_ROWS = 31;
// 하루만 볼 때는 같은 요일을 몇 주 전까지 나란히 보여줄지.
export const SAME_WEEKDAY_WEEKS = 5;

// 날짜별로 매출·주문 발생 매장 수·매장당 판수·매장당 매출을 "7일 전 같은 요일"과 비교해
// 보여준다. 하루만 보고 있으면(from === to) 그 요일의 최근 몇 주를 나란히 놓고,
// 여러 날이면 기간 안의 날짜를 최신순으로 놓는다. rows에는 비교에 쓸 이전 날짜도 들어 있어야 한다.
//
// volume은 "매장당" 열에 무엇을 놓을지 — 기본은 피자 판수, 판수를 알 수 없는 자료(배민 전체
// 합계)는 "orders"로 주문 수를 놓는다. title을 주면 표 제목 앞에 붙는다.
export function WeekdayCompareTable({
  rows,
  from,
  to,
  volume = "pizza",
  title,
}: {
  rows: DailySummary[];
  from: string;
  to: string;
  volume?: "pizza" | "orders";
  title?: string;
}) {
  const volumeOf = (r: DailySummary) => (volume === "pizza" ? r.pizzaQty : r.orders);
  const volumeUnit = volume === "pizza" ? "판" : "건";
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const isSingleDay = from === to;

  const dates = isSingleDay
    ? Array.from({ length: SAME_WEEKDAY_WEEKS }, (_, i) => shiftDate(to, -7 * i)).filter((d) => byDate.has(d))
    : rows
        .map((r) => r.date)
        .filter((d) => d >= from && d <= to)
        .sort((a, b) => b.localeCompare(a));
  const shown = dates.slice(0, MAX_ROWS);
  if (shown.length === 0) return null;

  const perStore = (r: DailySummary | undefined, value: (r: DailySummary) => number) =>
    r && r.stores > 0 ? value(r) / r.stores : null;

  return (
    <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 overflow-x-auto">
      <p className="text-sm font-medium mb-1">
        {title ? `${title} · ` : ""}
        {isSingleDay ? "최근 같은 요일 비교" : "일별 · 전주 같은 요일 대비"}
      </p>
      <p className="text-xs text-[var(--text-muted)] mb-4">
        증감은 각 날짜를 7일 전 같은 요일과 비교한 값입니다.
        {dates.length > shown.length ? ` 최근 ${shown.length}일만 표시합니다.` : ""}
      </p>
      <table className="w-full text-sm min-w-[640px] tabular-nums">
        <thead>
          <tr className="text-left text-[var(--text-secondary)] border-b border-[var(--border)]">
            <th className="py-2 font-normal">날짜</th>
            <th className="py-2 font-normal text-right">매출</th>
            <th className="py-2 font-normal text-right">주문 발생 매장</th>
            <th className="py-2 font-normal text-right">{volume === "pizza" ? "매장당 판수" : "매장당 주문"}</th>
            <th className="py-2 font-normal text-right">매장당 매출</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((date) => {
            const cur = byDate.get(date)!;
            const prev = byDate.get(shiftDate(date, -7));
            const curPizzas = perStore(cur, volumeOf);
            const curRevenue = perStore(cur, (r) => r.revenue);
            return (
              <tr key={date} className="border-b border-[var(--border)] last:border-0">
                <td className="py-2 whitespace-nowrap">{dayLabel(date)}</td>
                <Cell value={`${cur.revenue.toLocaleString()}원`} rate={changeRate(cur.revenue, prev?.revenue ?? null)} />
                <Cell value={`${cur.stores.toLocaleString()}곳`} rate={changeRate(cur.stores, prev?.stores ?? null)} />
                <Cell
                  value={curPizzas !== null ? `${curPizzas.toFixed(2)}${volumeUnit}` : "-"}
                  rate={changeRate(curPizzas, perStore(prev, volumeOf))}
                />
                <Cell
                  value={curRevenue !== null ? `${Math.round(curRevenue).toLocaleString()}원` : "-"}
                  rate={changeRate(curRevenue, perStore(prev, (r) => r.revenue))}
                />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Cell({ value, rate }: { value: string; rate: number | null }) {
  return (
    <td className="py-2 text-right whitespace-nowrap">
      {value}
      <span className="inline-block w-[72px] text-xs">
        <Delta rate={rate} />
      </span>
    </td>
  );
}
