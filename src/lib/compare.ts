// 홈 화면의 "전주 같은 요일 대비" 비교용 계산. 날짜별 요약(get_daily_summary)을 받아
// 기간 합계와 매장당 평균을 만들고, 비교 기간과의 증감률을 구한다.

export type DailySummary = {
  date: string;
  // 그날 주문이 1건 이상 잡힌 매장 수 (채널을 합쳐 한 매장은 한 번만 센다).
  stores: number;
  orders: number;
  revenue: number;
  pizzaQty: number;
};

// 매장 하나의 비교 기간 대비 이번 기간 주문 수·매출 (get_store_compare).
export type StoreCompareRow = {
  storeName: string;
  prevOrders: number;
  prevRevenue: number;
  orders: number;
  revenue: number;
};

export type PeriodSummary = {
  // 기간 안에서 데이터가 있는 날 수.
  days: number;
  revenue: number;
  orders: number;
  pizzaQty: number;
  // 날짜별 주문 발생 매장 수의 합 — 매장당 "하루" 평균의 분모.
  storeDays: number;
  avgStores: number | null;
  pizzasPerStore: number | null;
  revenuePerStore: number | null;
  avgTicket: number | null;
  pizzasPerOrder: number | null;
};

export function shiftDate(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysInRange(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

// 비교 기간은 "같은 요일끼리" 맞도록 7일 단위로만 당긴다 — 하루·1주일은 7일 전,
// 8~14일은 14일 전처럼 기간 길이 이상인 가장 작은 7의 배수만큼. 이렇게 해야 비교 기간이
// 지금 기간과 겹치지 않고 요일 구성도 같다.
export function comparisonShift(from: string, to: string): number {
  return Math.ceil(daysInRange(from, to) / 7) * 7;
}

export function summarizePeriod(rows: DailySummary[], from: string, to: string): PeriodSummary {
  const inRange = rows.filter((r) => r.date >= from && r.date <= to);
  const revenue = inRange.reduce((s, r) => s + r.revenue, 0);
  const orders = inRange.reduce((s, r) => s + r.orders, 0);
  const pizzaQty = inRange.reduce((s, r) => s + r.pizzaQty, 0);
  const storeDays = inRange.reduce((s, r) => s + r.stores, 0);
  const days = inRange.length;
  return {
    days,
    revenue,
    orders,
    pizzaQty,
    storeDays,
    avgStores: days > 0 ? storeDays / days : null,
    pizzasPerStore: storeDays > 0 ? pizzaQty / storeDays : null,
    revenuePerStore: storeDays > 0 ? revenue / storeDays : null,
    avgTicket: orders > 0 ? revenue / orders : null,
    pizzasPerOrder: orders > 0 ? pizzaQty / orders : null,
  };
}

// "최근 4주 같은 요일 평균"에 쓰는 주 수.
export const AVERAGE_WEEKS = 4;

// 지금 기간(from~to)을 shift일씩 1~4번 당긴 기간들의 요약 — "최근 4주 같은 요일 평균"의 재료.
// 데이터가 지금 기간보다 적게 들어 있는 기간(파일이 빠진 주, 데이터 시작 전)은 평균을
// 끌어내리므로 뺀다. 그래서 4개보다 적게 돌아올 수 있다.
export function priorPeriods(rows: DailySummary[], from: string, to: string, shift: number): PeriodSummary[] {
  const currentDays = summarizePeriod(rows, from, to).days;
  const periods: PeriodSummary[] = [];
  for (let k = 1; k <= AVERAGE_WEEKS; k++) {
    const p = summarizePeriod(rows, shiftDate(from, -shift * k), shiftDate(to, -shift * k));
    if (p.days > 0 && p.days >= currentDays) periods.push(p);
  }
  return periods;
}

// null을 뺀 평균. 값이 하나도 없으면 null.
export function mean(values: (number | null)[]): number | null {
  const nums = values.filter((v): v is number => v !== null);
  return nums.length > 0 ? nums.reduce((s, v) => s + v, 0) / nums.length : null;
}

// 증감률(0.1 = +10%). 비교값이 없거나 0이면 계산할 수 없어 null.
export function changeRate(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return current / previous - 1;
}
