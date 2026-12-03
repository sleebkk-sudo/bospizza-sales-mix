import Link from "next/link";
import { Delta } from "@/components/Delta";
import { dayLabel } from "@/components/RegistrationStatus";
import { changeRate, daysInRange, type StoreCompareRow } from "@/lib/compare";

// 표에 보여줄 매장 수.
const MAX_ROWS = 20;

function rangeLabel(from: string, to: string) {
  return from === to ? dayLabel(from) : `${dayLabel(from)} ~ ${dayLabel(to)}`;
}

// 비교 기간에 주문이 있었던 "기존 매장" 가운데 이번 기간에 주문이 많이 줄어든 곳을 보여준다.
// 전체 매출은 새로 집계되는 매장이 늘면 올라가므로, 기존 매장이 빠지는 것은 합계만 봐서는
// 보이지 않는다 (2026-12-02 분석). rows는 get_store_compare 결과.
export function DecliningStores({
  rows,
  from,
  to,
  prevFrom,
  prevTo,
  channel,
}: {
  rows: StoreCompareRow[];
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  channel: string | null;
}) {
  if (rows.length === 0) return null;
  const days = daysInRange(from, to);

  const down = rows.filter((r) => r.orders < r.prevOrders);
  const up = rows.filter((r) => r.orders > r.prevOrders);
  const totalPrev = rows.reduce((s, r) => s + r.prevOrders, 0);
  const totalCur = rows.reduce((s, r) => s + r.orders, 0);

  // 주문이 원래 적던 매장은 한두 건 차이로도 크게 흔들려서, 비교 기간에 하루 평균 1건 이상이던
  // 매장만 표에 올린다. 순서는 줄어든 주문 건수가 큰 순.
  const listed = down
    .filter((r) => r.prevOrders >= days)
    .sort((a, b) => a.orders - a.prevOrders - (b.orders - b.prevOrders) || a.revenue - a.prevRevenue - (b.revenue - b.prevRevenue));
  const shown = listed.slice(0, MAX_ROWS);

  const storeHref = (storeName: string) => {
    const sp = new URLSearchParams({ from, to, store: storeName });
    if (channel) sp.set("channel", channel);
    return `/?${sp.toString()}`;
  };

  return (
    <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 overflow-x-auto">
      <p className="text-sm font-medium mb-1">주문이 줄어든 기존 매장</p>
      <p className="text-xs text-[var(--text-muted)] mb-3">
        {rangeLabel(from, to)} 주문을 {rangeLabel(prevFrom, prevTo)}와 비교했습니다. 비교 기간에 주문이 있었던
        매장·배달앱만 같은 조건으로 봅니다.
      </p>

      <p className="text-sm mb-4 tabular-nums">
        기존 매장 {rows.length.toLocaleString()}곳의 주문 {totalPrev.toLocaleString()}건 → {totalCur.toLocaleString()}건{" "}
        <span className="text-xs">
          <Delta rate={changeRate(totalCur, totalPrev)} />
        </span>
        <span className="text-[var(--text-secondary)]">
          {" "}
          · 줄어든 곳 {down.length.toLocaleString()}곳 · 늘어난 곳 {up.length.toLocaleString()}곳
        </span>
      </p>

      {shown.length === 0 ? (
        <p className="text-sm text-[var(--text-secondary)]">주문이 눈에 띄게 줄어든 매장이 없습니다.</p>
      ) : (
        <>
          <table className="w-full text-sm min-w-[600px] tabular-nums">
            <thead>
              <tr className="text-left text-[var(--text-secondary)] border-b border-[var(--border)]">
                <th className="py-2 font-normal">매장</th>
                <th className="py-2 font-normal text-right">비교 기간 주문</th>
                <th className="py-2 font-normal text-right">이번 기간 주문</th>
                <th className="py-2 font-normal text-right">주문 증감</th>
                <th className="py-2 font-normal text-right">매출 증감</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.storeName} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2">
                    <Link href={storeHref(r.storeName)} className="underline underline-offset-2 decoration-[var(--border-strong)]">
                      {r.storeName}
                    </Link>
                  </td>
                  <td className="py-2 text-right">{r.prevOrders.toLocaleString()}건</td>
                  <td className="py-2 text-right">
                    {r.orders > 0 ? `${r.orders.toLocaleString()}건` : <span className="text-[var(--text-danger)]">주문 없음</span>}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">
                    {(r.orders - r.prevOrders).toLocaleString()}건
                    <span className="inline-block w-[72px] text-xs">
                      <Delta rate={changeRate(r.orders, r.prevOrders)} />
                    </span>
                  </td>
                  <td className="py-2 text-right">{(r.revenue - r.prevRevenue).toLocaleString()}원</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-[var(--text-muted)] mt-3">
            비교 기간에 하루 평균 1건 이상 주문이 있던 매장 중 줄어든 건수가 큰 순서입니다.
            {listed.length > shown.length ? ` 해당 매장 ${listed.length}곳 중 ${shown.length}곳만 표시합니다.` : ""}{" "}
            매장 이름을 누르면 그 매장만 볼 수 있습니다.
          </p>
        </>
      )}
    </div>
  );
}
