import Link from "next/link";
import { format, subDays, startOfMonth } from "date-fns";
import { MetricCard } from "@/components/MetricCard";
import { FilterBar } from "@/components/FilterBar";
import { MenuMixSection } from "@/components/MenuMixSection";
import { ComboMixSection } from "@/components/ComboMixSection";
import { OptionMixSection } from "@/components/OptionMixSection";
import { TrendChart } from "@/components/TrendChart";
import { UploadStatusBar } from "@/components/UploadStatusBar";
import { WeekdayCompareTable, SAME_WEEKDAY_WEEKS } from "@/components/WeekdayCompareTable";
import { dayLabel } from "@/components/RegistrationStatus";
import {
  getDateBounds,
  getStoreNames,
  getChannels,
  getDashboardData,
  getDailySummary,
  getOptionCategories,
  getRegistrationStatus,
  getStoreCompare,
  getBaeminTotalDaily,
} from "@/lib/data";
import { BaeminTotalSection } from "@/components/BaeminTotalSection";
import {
  AVERAGE_WEEKS,
  changeRate,
  comparisonShift,
  daysInRange,
  mean,
  priorPeriods,
  shiftDate,
  summarizePeriod,
} from "@/lib/compare";
import { KeyMetricCard } from "@/components/KeyMetricCard";
import { DecliningStores } from "@/components/DecliningStores";
import { normalizeOptionName, isCatalogOption } from "@/lib/optionPriceCatalog";

export const dynamic = "force-dynamic";
// Supabase 프로젝트가 ap-southeast-1(싱가포르)에 있어 같은 지역에서 실행해야 DB 왕복이 짧다.
export const preferredRegion = "sin1";

function fmt(d: Date) {
  return format(d, "yyyy-MM-dd");
}

function clamp(date: string, min: string, max: string) {
  if (date < min) return min;
  if (date > max) return max;
  return date;
}

// "오늘"은 당일 매출 파일이 아직 안 올라와 있는 게 보통이라 의미가 없다.
// 대신 "어제"는 데이터가 있는 가장 최근 날짜(maxDate) 하루로 본다.
function buildPresets(minDate: string, maxDate: string) {
  const max = new Date(`${maxDate}T00:00:00Z`);
  const last7 = fmt(subDays(max, 6));
  const monthStart = fmt(startOfMonth(max));
  return [
    { label: "어제", from: maxDate, to: maxDate },
    { label: "최근 7일", from: clamp(last7, minDate, maxDate), to: maxDate },
    { label: "이번달", from: clamp(monthStart, minDate, maxDate), to: maxDate },
    { label: "전체기간", from: minDate, to: maxDate },
  ];
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; store?: string; channel?: string }>;
}) {
  const sp = await searchParams;
  const [bounds, stores] = await Promise.all([getDateBounds(), getStoreNames()]);
  const channels = getChannels();

  if (!bounds.min || !bounds.max) {
    return (
      <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-8 text-center">
        <p className="text-sm text-[var(--text-secondary)] mb-4">
          아직 업로드된 매출 데이터가 없습니다.
        </p>
        <Link
          href="/upload"
          className="inline-block h-9 px-4 rounded-md bg-[var(--fill-accent)] text-white text-sm font-medium leading-9"
        >
          매출 데이터 업로드하러 가기
        </Link>
      </div>
    );
  }

  const presets = buildPresets(bounds.min, bounds.max);
  const defaultRange = presets.find((p) => p.label === "최근 7일")!;

  const from = clamp(sp.from || defaultRange.from, bounds.min, bounds.max);
  const to = clamp(sp.to || defaultRange.to, bounds.min, bounds.max);
  const store = sp.store && sp.store !== "all" ? sp.store : null;
  const channel = sp.channel && sp.channel !== "all" ? sp.channel : null;

  // 증감은 "전주 같은 요일", "최근 4주 같은 요일 평균" 두 가지와 비교한다 — 비교 기간은
  // 지금 기간을 7일 단위로 당긴 것(하루·1주일이면 7일 전)이고, 4주 평균은 그렇게 1~4번
  // 당긴 기간들의 평균이다. 날짜별 요약은 그 4번째 기간까지, 하루만 볼 때는 표에 나란히
  // 놓을 같은 요일 몇 주치와 그 각각의 4주 전까지 한 번에 받아온다.
  const isSingleDay = from === to;
  const shift = comparisonShift(from, to);
  const prevFrom = shiftDate(from, -shift);
  const prevTo = shiftDate(to, -shift);
  const hasComparison = prevFrom >= bounds.min;
  const summaryFrom = isSingleDay
    ? shiftDate(to, -7 * (SAME_WEEKDAY_WEEKS + AVERAGE_WEEKS))
    : shiftDate(from, -shift * AVERAGE_WEEKS);

  // "주문이 줄어든 기존 매장" 표는 매장 하나하나를 비교하므로 하루치로는 편차가 너무 크다 —
  // 1주일보다 짧은 기간을 보고 있으면 끝 날짜까지의 최근 7일로 넓혀서 비교한다.
  // 매장을 하나 골라 보고 있을 때는 의미가 없어 내지 않는다.
  const declineFrom = daysInRange(from, to) >= 7 ? from : shiftDate(to, -6);
  const declineShift = comparisonShift(declineFrom, to);
  const declinePrevFrom = shiftDate(declineFrom, -declineShift);
  const declinePrevTo = shiftDate(to, -declineShift);
  const showDecline = !store && declinePrevFrom >= bounds.min;

  // 업로드 상태는 매장·채널 필터와 무관하게 "이 기간에 파일이 올라왔는지"만 본다.
  // "배민 전체"(미동의 매장 포함 합계)는 매장·메뉴 단위가 없는 자료라 매장을 골랐거나
  // 다른 배달앱만 보고 있을 때는 내지 않는다.
  const showBaeminTotal = !store && (channel === null || channel === "배민");

  const [data, registrationDays, dailySummary, storeCompare, baeminTotal] = await Promise.all([
    getDashboardData(from, to, store, channel),
    getRegistrationStatus(from, to),
    getDailySummary(summaryFrom, to, store, channel),
    showDecline ? getStoreCompare(declineFrom, to, declinePrevFrom, declinePrevTo, channel) : Promise.resolve([]),
    showBaeminTotal ? getBaeminTotalDaily(summaryFrom, to) : Promise.resolve([]),
  ]);
  const optionCategories = getOptionCategories();

  const menuMix = data.menu;
  const totalRevenue = menuMix.reduce((sum, m) => sum + m.revenue, 0);
  const pizzaQty = menuMix.filter((m) => m.category === "피자").reduce((sum, m) => sum + m.qty, 0);
  const orderCount = data.orderCount;
  const avgTicket = orderCount > 0 ? Math.round(data.statsRevenue / orderCount) : null;
  const pizzasPerOrder = orderCount > 0 ? pizzaQty / orderCount : null;

  // 매장당 평균은 "그날 주문이 1건 이상 잡힌 매장" 기준의 하루 평균이다 — 여러 날을 보면
  // 날짜별 주문 발생 매장 수를 모두 더한 값으로 나눈다.
  const cur = summarizePeriod(dailySummary, from, to);
  const prev = hasComparison ? summarizePeriod(dailySummary, prevFrom, prevTo) : null;
  // 최근 4주 같은 요일 평균 — 데이터가 온전히 있는 주만 평균한다 (4주보다 적을 수 있다).
  const prior = priorPeriods(dailySummary, from, to, shift);
  const avgRevenue = mean(prior.map((p) => p.revenue));
  const avgPizzasPerStore = mean(prior.map((p) => p.pizzasPerStore));
  const averageLabel =
    prior.length === AVERAGE_WEEKS ? "최근 4주 같은 요일 평균 대비" : `최근 ${prior.length}주 같은 요일 평균 대비`;
  const won =(v: number | null) => (v !== null ? `${Math.round(v).toLocaleString()}원` : null);
  const fixed = (v: number | null, unit: string) => (v !== null ? `${v.toFixed(2)}${unit}` : null);
  // 비교 기간에 데이터가 하나도 없으면 증감을 내지 않는다.
  const delta = (current: number | null, previous: number | null, base: string | null) =>
    prev && prev.days > 0 ? { rate: changeRate(current, previous), base } : undefined;

  const categoryTotals = new Map<string, { qty: number; revenue: number }>();
  for (const m of menuMix) {
    const existing = categoryTotals.get(m.category);
    if (existing) {
      existing.qty += m.qty;
      existing.revenue += m.revenue;
    } else {
      categoryTotals.set(m.category, { qty: m.qty, revenue: m.revenue });
    }
  }
  const categoryMix = [...categoryTotals.entries()]
    .map(([category, v]) => ({ category, ...v }))
    .sort((a, b) => b.revenue - a.revenue);

  // 매장별 표는 수량을 "주문 건수"(주문번호당 1건)와 "피자판수"로 나눠 보여준다. qty는
  // 소스·음료까지 합친 전체 메뉴 개수라 판수로 오해하기 쉬워서 표에는 내지 않는다
  // (2026-11-24, 41개를 41판으로 읽은 사례). 피자판수는 상단 "총 피자판수"와 같은 기준
  // (피자 카테고리 수량)이다 — L/M 옵션 수로 세면 단일 사이즈 피자와 요기요 다판 주문이 빠진다.
  const storeMix = data.stores.map((s) => ({
    ...s,
    avgTicket: s.orderCount > 0 ? Math.round(s.revenue / s.orderCount) : null,
  }));

  const trend = data.trend;

  const optionMixByCategory: Record<string, { name: string; qty: number; revenue: number }[]> = {};
  for (const category of optionCategories) {
    const totalsByName = new Map<string, { qty: number; revenue: number }>();
    for (const o of data.options) {
      if (o.category !== category) continue;
      // 정식 옵션 가격표에 없는 옵션(오분류·원본 표기 차이로 섞여든 값)은 노출하지 않는다.
      if (!isCatalogOption(category, o.name)) continue;
      const name = normalizeOptionName(category, o.name);
      const existing = totalsByName.get(name);
      if (existing) {
        existing.qty += o.qty;
        existing.revenue += o.revenue;
      } else {
        totalsByName.set(name, { qty: o.qty, revenue: o.revenue });
      }
    }
    optionMixByCategory[category] = [...totalsByName.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.qty - a.qty);
  }

  // 반반피자 두 번째 맛에는 "(반반)"/"(반/반)" 접미어가 붙어 나올 때가 있고, 두 맛의
  // 저장 순서가 store/date별로 뒤바뀌어 있을 수도 있어 — 집계 전에 항상 같은 규칙(접미어
  // 제거 + 가나다순 정렬)으로 라벨을 다시 만들어야 같은 조합/맛이 갈라지지 않는다.
  function canonicalComboLabel(comboLabel: string): string {
    return comboLabel
      .split(" + ")
      .map((flavor) => flavor.replace(/\(반\/?반\)$/, ""))
      .sort((a, b) => a.localeCompare(b, "ko"))
      .join(" + ");
  }

  const comboTotals = new Map<string, number>();
  const flavorTotals = new Map<string, number>();
  for (const c of data.combos) {
    const label = canonicalComboLabel(c.label);
    comboTotals.set(label, (comboTotals.get(label) ?? 0) + c.qty);
    for (const flavor of label.split(" + ")) {
      flavorTotals.set(flavor, (flavorTotals.get(flavor) ?? 0) + c.qty);
    }
  }
  const comboMix = [...comboTotals.entries()]
    .map(([label, qty]) => ({ label, qty }))
    .sort((a, b) => b.qty - a.qty);
  const flavorMix = [...flavorTotals.entries()]
    .map(([label, qty]) => ({ label, qty }))
    .sort((a, b) => b.qty - a.qty);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold mb-1">대시보드</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          {from} ~ {to} · {store ?? "전체 매장"} · {channel ?? "전체 배달앱"}
        </p>
      </div>

      <FilterBar
        from={from}
        to={to}
        store={store ?? "all"}
        channel={channel ?? "all"}
        stores={stores}
        channels={channels}
        minDate={bounds.min}
        maxDate={bounds.max}
        presets={presets}
      />

      <UploadStatusBar days={registrationDays} />

      <section aria-label="핵심 지표" className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <KeyMetricCard
            label="총 매출"
            value={`${totalRevenue.toLocaleString()}원`}
            comparisons={
              prev && prev.days > 0
                ? [
                    { label: "전주 같은 요일 대비", rate: changeRate(cur.revenue, prev.revenue), base: won(prev.revenue) },
                    ...(prior.length > 0
                      ? [{ label: averageLabel, rate: changeRate(cur.revenue, avgRevenue), base: won(avgRevenue) }]
                      : []),
                  ]
                : []
            }
          />
          <KeyMetricCard
            label={isSingleDay ? "매장당 판수" : "매장당 하루 판수"}
            value={fixed(cur.pizzasPerStore, "판") ?? "-"}
            comparisons={
              prev && prev.days > 0
                ? [
                    {
                      label: "전주 같은 요일 대비",
                      rate: changeRate(cur.pizzasPerStore, prev.pizzasPerStore),
                      base: fixed(prev.pizzasPerStore, "판"),
                    },
                    ...(prior.length > 0
                      ? [
                          {
                            label: averageLabel,
                            rate: changeRate(cur.pizzasPerStore, avgPizzasPerStore),
                            base: fixed(avgPizzasPerStore, "판"),
                          },
                        ]
                      : []),
                  ]
                : []
            }
          />
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          {prev && prev.days > 0 ? (
            <>
              전주 비교 기간 {prevFrom === prevTo ? dayLabel(prevFrom) : `${dayLabel(prevFrom)} ~ ${dayLabel(prevTo)}`} ·{" "}
            </>
          ) : (
            "비교할 이전 기간 데이터가 없어 증감은 표시하지 않습니다. · "
          )}
          매장당 판수는 그날 주문이 1건 이상 잡힌 매장 기준 · 메뉴별 리포트 기준(배민은 동의 매장만)
        </p>
      </section>

      <WeekdayCompareTable rows={dailySummary} from={from} to={to} />

      <details className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 [&[open]>summary]:mb-4">
        <summary className="cursor-pointer select-none text-sm font-medium">
          다른 지표{" "}
          <span className="text-xs font-normal text-[var(--text-muted)]">
            주문 발생 매장 · 매장당 매출 · 피자판수 · 주문 건수 · 건단가 · 건당 판수
          </span>
        </summary>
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
            label="총 피자판수"
            value={`${pizzaQty.toLocaleString()}개`}
            delta={delta(cur.pizzaQty, prev?.pizzaQty ?? null, prev ? `${prev.pizzaQty.toLocaleString()}개` : null)}
          />
          <MetricCard
            label="주문 건수"
            value={orderCount > 0 ? `${orderCount.toLocaleString()}건` : "-"}
            delta={delta(cur.orders, prev?.orders ?? null, prev ? `${prev.orders.toLocaleString()}건` : null)}
          />
          <MetricCard
            label="건단가"
            value={avgTicket !== null ? `${avgTicket.toLocaleString()}원` : "-"}
            delta={delta(cur.avgTicket, prev?.avgTicket ?? null, won(prev?.avgTicket ?? null))}
          />
          <MetricCard
            label="건당 판수"
            value={pizzasPerOrder !== null ? `${pizzasPerOrder.toFixed(2)}개` : "-"}
            delta={delta(cur.pizzasPerOrder, prev?.pizzasPerOrder ?? null, fixed(prev?.pizzasPerOrder ?? null, "개"))}
          />
        </div>
        <p className="text-xs text-[var(--text-muted)] mt-3">증감은 전주 같은 요일 대비입니다.</p>
      </details>

      {showBaeminTotal && (
        <BaeminTotalSection
          rows={baeminTotal}
          from={from}
          to={to}
          shift={shift}
          mixDays={registrationDays}
          showEmptyNote={to === bounds.max}
        />
      )}

      <TrendChart data={trend} />

      {showDecline && (
        <DecliningStores
          rows={storeCompare}
          from={declineFrom}
          to={to}
          prevFrom={declinePrevFrom}
          prevTo={declinePrevTo}
          channel={channel}
        />
      )}

      {!store && storeMix.length > 0 && (
        <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 overflow-x-auto">
          <p className="text-sm font-medium mb-4">매장별 매출 ({storeMix.length}개 매장)</p>
          <table className="w-full text-sm min-w-[520px]">
            <thead>
              <tr className="text-left text-[var(--text-secondary)] border-b border-[var(--border)]">
                <th className="py-2 font-normal">매장</th>
                <th className="py-2 font-normal text-right">주문 건수</th>
                <th className="py-2 font-normal text-right">피자판수</th>
                <th className="py-2 font-normal text-right">매출</th>
                <th className="py-2 font-normal text-right">건단가</th>
                <th className="py-2 font-normal text-right">비중</th>
              </tr>
            </thead>
            <tbody>
              {storeMix.map((s) => (
                <tr key={s.storeName} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2">{s.storeName}</td>
                  <td className="py-2 text-right">{s.orderCount > 0 ? `${s.orderCount.toLocaleString()}건` : "-"}</td>
                  <td className="py-2 text-right">{(s.pizzaQty ?? 0).toLocaleString()}판</td>
                  <td className="py-2 text-right">{s.revenue.toLocaleString()}원</td>
                  <td className="py-2 text-right">{s.avgTicket !== null ? `${s.avgTicket.toLocaleString()}원` : "-"}</td>
                  <td className="py-2 text-right">
                    {totalRevenue > 0 ? ((s.revenue / totalRevenue) * 100).toFixed(1) : "0.0"}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div id="menu-mix" className="scroll-mt-4 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4">
        <p className="text-sm font-medium mb-4">메뉴 믹스</p>
        <MenuMixSection menuMix={menuMix} categoryMix={categoryMix} />
      </div>

      {comboMix.length > 0 && (
        <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 overflow-x-auto">
          <ComboMixSection combos={comboMix} flavors={flavorMix} />
        </div>
      )}

      {data.options.length > 0 && (
        <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-4 overflow-x-auto">
          <OptionMixSection categories={[...optionCategories]} mixByCategory={optionMixByCategory} />
        </div>
      )}
    </div>
  );
}
