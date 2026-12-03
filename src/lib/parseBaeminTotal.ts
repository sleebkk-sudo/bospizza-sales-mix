import * as XLSX from "xlsx";

// 배민 사장님광장(브랜드관) "통합 주문 현황" 일간 엑셀 한 줄 — 업주 동의 여부와 상관없이
// 브랜드 전체 가게를 합친 하루치 숫자다. 메뉴·매장 단위 내용은 없다.
export type BaeminTotalRow = {
  saleDate: string;
  orderCount: number;
  revenue: number;
  // 그날 주문이 1건 이상 있었던 가게(업주) 수.
  storeCount: number;
  customerCount: number | null;
  couponAmount: number | null;
  cancelCount: number | null;
  cancelCustomer: number | null;
  cancelOwner: number | null;
  cancelOther: number | null;
};

function toInt(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
  return Number.isFinite(n) ? Math.round(n) : null;
}

// 파일이 "통합 주문 현황" 형식이면 날짜별 행을 돌려주고, 아니면 null (다른 파서로 넘어간다).
// 형식은 맞는데 쓸 수 없는 파일(주간·월간 집계, 성별·연령·광고 필터가 걸린 파일)은 오류를 던진다 —
// 필터가 걸린 숫자를 전체 매출로 저장하면 조용히 작게 들어가기 때문.
//
// 파일 모양: 위쪽 6줄이 "주제/브랜드/기간/광고/성별/연령" 설명이고, 그 아래 "날짜"로 시작하는
// 머리글 줄, "총계" 줄, 날짜별 줄이 이어진다.
export function tryParseBaeminTotal(buffer: ArrayBuffer): BaeminTotalRow[] | null {
  const bytes = new Uint8Array(buffer);
  // xlsx(zip) 파일이 아니면 이 형식일 수 없다.
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null;

  const workbook = XLSX.read(buffer, { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return null;
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });

  const label = (row: unknown[] | undefined, col: number) => String(row?.[col] ?? "").trim();
  if (label(grid[0], 0) !== "주제" || !label(grid[0], 1).includes("통합 주문 현황")) return null;

  const headerIndex = grid.findIndex((row) => label(row, 0) === "날짜");
  if (headerIndex < 0) throw new Error("통합 주문 현황 파일에서 날짜별 표를 찾지 못했습니다.");

  for (const row of grid.slice(0, headerIndex)) {
    const key = label(row, 0);
    if ((key === "광고" || key === "성별" || key === "연령") && label(row, 1) !== "전체") {
      throw new Error(`통합 주문 현황 파일에 ${key} 필터(${label(row, 1)})가 걸려 있습니다. 전체로 다시 받아 주세요.`);
    }
  }

  const header = grid[headerIndex].map((h) => String(h ?? "").trim());
  const col = (name: string) => header.indexOf(name);
  const cOrders = col("주문 수");
  const cRevenue = col("주문 금액");
  const cStores = col("주문발생 업주 수");
  if (cOrders < 0 || cRevenue < 0 || cStores < 0) {
    throw new Error("통합 주문 현황 파일의 열 이름이 예상과 다릅니다 (주문 수·주문 금액·주문발생 업주 수).");
  }
  const optional = (row: unknown[], name: string) => (col(name) >= 0 ? toInt(row[col(name)]) : null);

  const rows: BaeminTotalRow[] = [];
  for (const row of grid.slice(headerIndex + 1)) {
    const date = label(row, 0);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue; // "총계" 줄 등
    const orderCount = toInt(row[cOrders]);
    const revenue = toInt(row[cRevenue]);
    const storeCount = toInt(row[cStores]);
    if (orderCount === null || revenue === null || storeCount === null) continue;
    rows.push({
      saleDate: date,
      orderCount,
      revenue,
      storeCount,
      customerCount: optional(row, "주문 고객 수"),
      couponAmount: optional(row, "쿠폰 사용 금액"),
      cancelCount: optional(row, "총 취소 주문 수"),
      cancelCustomer: optional(row, "고객 취소 주문 수"),
      cancelOwner: optional(row, "업주 취소 주문 수"),
      cancelOther: optional(row, "기타 취소 주문 수"),
    });
  }
  if (rows.length === 0) {
    throw new Error("통합 주문 현황 파일에 날짜별 행이 없습니다. 기간을 '일간'으로 받아 주세요.");
  }
  return rows;
}
