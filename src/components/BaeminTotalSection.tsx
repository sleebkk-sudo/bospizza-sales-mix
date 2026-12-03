import { Delta } from "@/components/Delta";
import { MetricCard } from "@/components/MetricCard";
import { TrendChart } from "@/components/TrendChart";
import { WeekdayCompareTable } from "@/components/WeekdayCompareTable";
import type { BaeminTotalDay, RegistrationDay } from "@/lib/data";
import {
  changeRate,
  daysInRange,
  mean,
  priorPeriods,
  shiftDate,
  summarizePeriod,
  type DailySummary,
  type PeriodSummary,
} from "@/lib/compare";
import { dayLabel } from "@/components/RegistrationStatus";

// 홈 화면의 "배민 전체" 영역. 배민 "통합 주문 현황" 파일(미동의 매장까지 포함한 브랜드 전체
// 일별 합계)로 배민 추세를 보여준다 — 메뉴별 리포트는 업주가 동의한 가게만 들어와서, 동의
// 매장이 늘면 매출이 늘어난 것처럼 보이기 때문에 추세는 이 자료로 보는 게 맞다.
// 메뉴·매장 단위 내용은 이 자료에 없어 판수 대신 주문 수로 본다.
//
// 화면이 길어지지 않게 평소에는 한 줄(매출·매장당 주문과 증감)만 보이고, 눌러서 펼치면
// 일별 표·다른 지표·추이 그래프가 나온다.
//
// rows에는 비교 기간(4주 전까지)과 하루만 볼 때 표에 놓을 지난 몇 주도 들어 있어야 한다.
// shift는 "전주 같은 요일" 비교 기간까지의 일수. mixDays는 같은 기간의 메뉴별 리포트 등록
// 상태 — 전체 대비 얼마나 잡히는지 계산하는 데 쓴다.
export function BaeminTotalSection({
  rows,
  from,
  to,
  shift,
  mixDays,
  showEmptyNote,
}: {
  rows: BaeminTotalDay[];
  from: string;
  to: string;
  shift: number;
  mixDays: RegistrationDay[];
  // 이 기간에 등록된 날이 하나도 없을 때 "파일을 올려 달라"는 안내를 낼지.
  showEmptyNote: boolean;
}) {
  const inRange = rows.filter((r) => r.date >= from && r.date <= to);
  if (inRange.length === 0) {
    if (!showEmptyNote) return null;
    return (
      <section aria-label="배민 전체" className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4">
        <p className="text-sm">
          <span className="font-medium">배민 전체</span>{" "}
          <span className="text-[var(--text-secondary)]">
            이 기간의 &quot;통합 주문 현황&quot; 파일이 아직 등록되지 않았습니다.
          </span>
        </p>
      </section>
    );
  }

  const isSingleDay = from === to;
  const daily: DailySummary[] = rows.map((r) => ({
    date: r.date,
    stores: r.stores,
    orders: r.orders,
    revenue: r.revenue,
    pizzaQty: 0,
  }));
  const prevFrom = shiftDate(from, -shift);
  const prevTo = shiftDate(to, -shift);
  const cur = summarizePeriod(daily, from, to);
  const prevSummary = summarizePeriod(daily, prevFrom, prevTo);
  const prev = prevSummary.days > 0 ? prevSummary : null;
  const prior = priorPeriods(daily, from, to, shift);

  const ordersPerStore = (p: PeriodSummary | null) => (p && p.storeDays > 0 ? p.orders / p.storeDays : null);
  const avgRevenue = mean(prior.map((p) => p.revenue));
  const avgOrdersPerStore = mean(prior.map(ordersPerStore));

  const sumOf = (list: BaeminTotalDay[], pick: (r: BaeminTotalDay) => number | null) =>
    list.reduce((s, r) => s + (pick(r) ?? 0), 0);
  const prevRows = prev ? rows.filter((r) => r.date >= prevFrom && r.date <= prevTo) : [];
  const coupon = sumOf(inRange, (r) => r.couponAmount);
  const prevCoupon = sumOf(prevRows, (r) => r.couponAmount);
  const cancels = sumOf(inRange, (r) => r.cancelCount);
  const prevCancels = sumOf(prevRows, (r) => r.cancelCount);

  const won = (v: number | null) => (v !== null ? `${Math.round(v).toLocaleString()}원` : null);
  const delta = (current: number | null, previous: number | null, base: string | null) =>
    prev ? { rate: changeRate(current, previous), base } : undefined;

  // 기간 안에서 이 파일이 등록되지 않은 날.
  const registered = new Set(inRange.map((r) => r.date));
  const missing: string[] = [];
  for (let i = 0; i < daysInRange(from, to); i++) {
    const date = shiftDate(from, i);
    if (!registered.has(date)) missing.push(date);
  }

  // 메뉴별 리포트(동의 매장)가 전체의 몇 %를 담고 있는지 — 두 자료가 모두 있는 날만 비교한다.
  const mixByDate = new Map(mixDays.map((d) => [d.date, d.byChannel["배민"] ?? null]));
  let coveredTotal = 0;
  let coveredMix = 0;
  for (const r of inRange) {
    const mix = mixByDate.get(r.date);
    if (!mix) continue;
    coveredTotal += r.revenue;
    coveredMix += mix.revenue;
  }
  const coverage = coveredTotal > 0 ? (coveredMix / coveredTotal) * 100 : null;

  const curOrdersPerStore = ordersPerStore(cur);

  return (
    <details
      aria-label="배민 전체"
      className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 [&[open]>summary]:mb-4"
    >
      <summary className="cursor-pointer select-none">
        <span className="text-sm font-medium">배민 전체</span>{" "}
        <span className="text-xs text-[var(--text-muted)]">미동의 매장 포함 · 눌러서 자세히</span>
        <span className="mt-2 flex flex-wrap gap-x-8 gap-y-2 text-sm tabular-nums">
          <span>
            <span className="text-[var(--text-secondary)]">매출</span>{" "}
            <span className="font-semibold">{won(cur.revenue)}</span>
            <span className="ml-2 text-xs">
              <span className="text-[var(--text-muted)]">전주</span> <Delta rate={changeRate(cur.revenue, prev?.revenue ?? null)} />
              <span className="ml-2 text-[var(--text-muted)]">4주 평균</span> <Delta rate={changeRate(cur.revenue, avgRevenue)} />
            </span>
          </span>
          <span>
            <span className="text-[var(--text-secondary)]">{isSingleDay ? "매장당 주문" : "매장당 하루 주문"}</span>{" "}
            <span className="font-semibold">{curOrdersPerStore !== null ? `${curOrdersPerStore.toFixed(2)}건` : "-"}</span>
            <span className="ml-2 text-xs">
              <span className="text-[var(--text-muted)]">전주</span>{" "}
              <Delta rate={changeRate(curOrdersPerStore, ordersPerStore(prev))} />
              <span className="ml-2 text-[var(--text-muted)]">4주 평균</span>{" "}
              <Delta rate={changeRate(curOrdersPerStore, avgOrdersPerStore)} />
            </span>
          </span>
        </span>
      </summary>

      <div className="space-y-4">
        <p className="text-xs text-[var(--text-secondary)]">
          배민 &quot;통합 주문 현황&quot; 파일 기준입니다.
          {coverage !== null && ` 메뉴별 리포트(동의 매장)는 이 매출의 ${coverage.toFixed(1)}%를 담고 있습니다.`}
          {missing.length > 0 && (
            <span className="text-[var(--text-danger)]">
              {" "}
              미등록: {missing.slice(0, 5).map(dayLabel).join(", ")}
              {missing.length > 5 ? ` 외 ${missing.length - 5}일` : ""} — 등록된 날만 합쳤습니다.
            </span>
          )}
        </p>

        <WeekdayCompareTable rows={daily} from={from} to={to} volume="orders" bare />

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <MetricCard
            label={isSingleDay ? "주문 발생 매장" : "주문 발생 매장 (하루 평균)"}
            value={cur.avgStores !== null ? `${Math.round(cur.avgStores).toLocaleString()}곳` : "-"}
            delta={delta(
              cur.avgStores,
              prev?.avgStores ?? null,
              prev?.avgStores != null ? `${Math.round(prev.avgStores).toLocaleString()}곳` : null
            )}
          />
          <MetricCard
            label={isSingleDay ? "매장당 매출" : "매장당 하루 매출"}
            value={won(cur.revenuePerStore) ?? "-"}
            delta={delta(cur.revenuePerStore, prev?.revenuePerStore ?? null, won(prev?.revenuePerStore ?? null))}
          />
          <MetricCard
            label="주문 건수"
            value={`${cur.orders.toLocaleString()}건`}
            delta={delta(cur.orders, prev?.orders ?? null, prev ? `${prev.orders.toLocaleString()}건` : null)}
          />
          <MetricCard
            label="건단가"
            value={won(cur.avgTicket) ?? "-"}
            delta={delta(cur.avgTicket, prev?.avgTicket ?? null, won(prev?.avgTicket ?? null))}
          />
          <MetricCard
            label="쿠폰 사용 금액"
            value={won(coupon) ?? "-"}
            delta={delta(coupon, prev ? prevCoupon : null, prev ? won(prevCoupon) : null)}
          />
          <MetricCard
            label="취소 주문"
            value={`${cancels.toLocaleString()}건`}
            delta={delta(cancels, prev ? prevCancels : null, prev ? `${prevCancels.toLocaleString()}건` : null)}
          />
        </div>

        <TrendChart
          title="배민 전체 매출 추이"
          data={inRange.map((r) => ({ label: r.date, revenue: r.revenue }))}
        />
      </div>
    </details>
  );
}
