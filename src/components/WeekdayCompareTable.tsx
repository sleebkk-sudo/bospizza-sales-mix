import { Delta } from "@/components/Delta";
import { dayLabel } from "@/components/RegistrationStatus";
import { AVERAGE_WEEKS, changeRate, mean, shiftDate, type DailySummary } from "@/lib/compare";

// 표가 너무 길어지지 않게 여러 날을 볼 때는 최근 날짜부터 이만큼만 보여준다.
const MAX_ROWS = 31;
// 하루만 볼 때는 같은 요일을 몇 주 전까지 나란히 보여줄지.
export const SAME_WEEKDAY_WEEKS = 5;

// 날짜별로 매출과 매장당 판수를 "7일 전 같은 요일", "최근 4주 같은 요일 평균"과 비교해
// 보여준다. 하루만 보고 있으면(from === to) 그 요일의 최근 몇 주를 나란히 놓고,
// 여러 날이면 기간 안의 날짜를 최신순으로 놓는다. rows에는 비교에 쓸 이전 날짜(4주 전까지)도
// 들어 있어야 한다.
//
// volume은 "매장당" 열에 무엇을 놓을지 — 기본은 피자 판수, 판수를 알 수 없는 자료(배민 전체
// 합계)는 "orders"로 주문 수를 놓는다. title을 주면 표 제목 앞에 붙는다.
// bare를 주면 바깥 카드 테두리 없이 표만 그린다 (다른 카드 안에 넣을 때).
export function WeekdayCompareTable({
  rows,
  from,
  to,
  volume = "pizza",
  title,
  bare = false,
}: {
  rows: DailySummary[];
  from: string;
  to: string;
  volume?: "pizza" | "orders";
  title?: string;
  bare?: boolean;
}) {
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

  const revenueOf = (date: string) => byDate.get(date)?.revenue ?? null;
  const perStoreOf = (date: string) => {
    const r = byDate.get(date);
    if (!r || r.stores <= 0) return null;
    return (volume === "pizza" ? r.pizzaQty : r.orders) / r.stores;
  };
  // 최근 4주 같은 요일 평균 — 데이터가 있는 주만 평균한다.
  const average = (date: string, valueOf: (date: string) => number | null) =>
    mean(Array.from({ length: AVERAGE_WEEKS }, (_, i) => valueOf(shiftDate(date, -7 * (i + 1)))));

  return (
    <div className={bare ? "overflow-x-auto" : "bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 overflow-x-auto"}>
      <p className="text-sm font-medium mb-3">
        {title ? `${title} · ` : ""}
        {isSingleDay ? "최근 같은 요일" : "일별"}
        {dates.length > shown.length ? (
          <span className="font-normal text-[var(--text-muted)]"> 최근 {shown.length}일</span>
        ) : null}
      </p>
      <table className="w-full text-sm min-w-[620px] tabular-nums">
        <thead>
          <tr className="text-[var(--text-secondary)] border-b border-[var(--border)]">
            <th className="py-2 font-normal text-left">날짜</th>
            <th className="py-2 font-normal text-right">매출</th>
            <th className="py-2 font-normal text-right">전주 대비</th>
            <th className="py-2 font-normal text-right">4주 평균 대비</th>
            <th className="py-2 pl-6 font-normal text-right">{volume === "pizza" ? "매장당 판수" : "매장당 주문"}</th>
            <th className="py-2 font-normal text-right">전주 대비</th>
            <th className="py-2 font-normal text-right">4주 평균 대비</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((date) => {
            const revenue = revenueOf(date);
            const perStore = perStoreOf(date);
            const lastWeek = shiftDate(date, -7);
            return (
              <tr key={date} className="border-b border-[var(--border)] last:border-0">
                <td className="py-2 whitespace-nowrap">{dayLabel(date)}</td>
                <td className="py-2 text-right whitespace-nowrap font-medium">
                  {revenue !== null ? `${revenue.toLocaleString()}원` : "-"}
                </td>
                <td className="py-2 text-right">
                  <Delta rate={changeRate(revenue, revenueOf(lastWeek))} />
                </td>
                <td className="py-2 text-right">
                  <Delta rate={changeRate(revenue, average(date, revenueOf))} />
                </td>
                <td className="py-2 pl-6 text-right whitespace-nowrap font-medium">
                  {perStore !== null ? `${perStore.toFixed(2)}${volumeUnit}` : "-"}
                </td>
                <td className="py-2 text-right">
                  <Delta rate={changeRate(perStore, perStoreOf(lastWeek))} />
                </td>
                <td className="py-2 text-right">
                  <Delta rate={changeRate(perStore, average(date, perStoreOf))} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
