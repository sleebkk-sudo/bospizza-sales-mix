import * as XLSX from "xlsx";

export type ParsedSalesRow = {
  category: string;
  productName: string;
  qty: number;
  revenue: number;
  storeName: string | null;
  saleDate: string | null;
  channel: string | null;
};

export type ParsedDailyStat = {
  storeName: string;
  saleDate: string;
  channel: string;
  orderCount: number;
  totalQty: number;
  totalRevenue: number;
};

// 반반피자류(메뉴명에 "반반" 포함) 주문에서 실제로 고른 두 가지 맛의 조합.
// 예: baseProduct "반반피자", comboLabel "더블치즈 피자 + 슈퍼콤비네이션 피자".
export type ParsedComboRow = {
  saleDate: string;
  storeName: string | null;
  channel: string;
  baseProduct: string;
  comboLabel: string;
  qty: number;
};

// 피자 주문 시 고르는 옵션(맛 선택 제외) 한 건. category는 "사이즈"/"도우 선택"/
// "추가토핑"/"추가메뉴"/"음료 추가"/"리뷰이벤트"/"사이드 선택" 중 하나.
export type ParsedOptionSelection = {
  saleDate: string;
  storeName: string | null;
  channel: string;
  category: string;
  optionName: string;
  qty: number;
  revenue: number;
};

export type ParsedSalesReport = {
  rows: ParsedSalesRow[];
  dailyStats: ParsedDailyStat[];
  combos: ParsedComboRow[];
  optionSelections: ParsedOptionSelection[];
  totalQty: number;
  totalRevenue: number;
  // 파일에서 날짜를 읽을 수 있으면 자동으로 채워짐 (브랜드 주문 리포트). 없으면 null —
  // 업로드 폼에서 직접 입력한 기간을 그대로 쓴다 (자체 4컬럼 템플릿).
  periodStart: string | null;
  periodEnd: string | null;
};

const GENERIC_HEADER_ALIASES: Record<string, "category" | "productName" | "qty" | "revenue"> = {
  카테고리: "category",
  분류: "category",
  메뉴명: "productName",
  상품명: "productName",
  메뉴: "productName",
  수량: "qty",
  판매수량: "qty",
  매출액: "revenue",
  매출: "revenue",
  금액: "revenue",
};

const DRINK_KEYWORDS = ["콜라", "사이다", "환타", "스프라이트", "밀키스", "제로"];
const KEY_SEP = "|||";

// 같은 메뉴인데 배달앱마다 이름이 다르게 내려오는 것들을 하나로 맞춘다 (2026-11-24 대표 확인).
// 기준은 배민 표기 — 요기요·쿠팡이츠 쪽 이름을 배민 이름으로 바꾼다.
// - 표기만 다른 것: "페페로니"→"페퍼로니", "…+사이드+음료"→"…+사이드+음료 세트",
//   음료의 "500ml"/"1.25L"→"500"/"1.25", 치즈한근폭탄피자+불닭발 세트의 말머리.
// - 조각 수 때문에 갈라진 사이드: 배민은 한 메뉴에서 조각을 옵션으로 고르고 요기요는
//   "윙&봉 6조각"/"윙&봉 10조각"처럼 메뉴가 따로 있다 — 조각 구분 없이 한 메뉴로 합친다.
// - 사이다 대용량: 배민이 2026-10-29에 1.25→1.5로 바꿨고 가격은 같다 — "사이다1.5" 하나로 합친다.
// 기존 DB 행도 같은 규칙으로 한 번 바꿔두었다. 규칙을 바꾸면 DB 쪽도 같이 맞춰야 한다.
const MENU_NAME_ALIASES: Record<string, string> = {
  "페페로니 100장 피자 L": "페퍼로니 100장 피자 L",
  "페페로니 50장 피자 M": "페퍼로니 50장 피자 M",
  "반반피자+사이드+음료": "반반피자+사이드+음료 세트",
  "피자+사이드+음료": "피자+사이드+음료 세트",
  "[매콤고소 꿀조합]치즈한근폭탄피자+불닭발 세트": "[매콤고소] 치즈한근폭탄피자 + 불닭발 세트",
  "사이다1.25": "사이다1.5",
};

export function normalizeMenuName(rawName: string): string {
  let name = rawName.trim();
  name = name.replace(/^(콜라|제로콜라|사이다)(\d+(?:\.\d+)?)(?:ml|L)$/i, "$1$2");
  name = name.replace(/^(윙&봉|텐더치킨|통새우링) \d+조각$/, "$1");
  return MENU_NAME_ALIASES[name] ?? name;
}

// "피자+사이드+음료 세트"처럼 세트 메뉴 이름에 "피자"/"세트"가 같이 들어있는 경우가
// 많아, 세트 여부보다 피자 포함 여부를 먼저 판별해야 한다 — 안 그러면 세트로 나가는
// 피자 판매량이 전부 "세트" 카테고리로 빠져서 피자 판매수량이 실제보다 적게 집계된다.
export function categorizeMenuName(name: string): string {
  if (name.includes("피자")) return "피자";
  if (name.includes("스파게티") || name.includes("파스타")) return "파스타";
  if (DRINK_KEYWORDS.some((k) => name.includes(k))) return "음료";
  // "세트" 카테고리는 쓰지 않는다 (2026-11-24 대표 요청) — 피자가 들어간 세트는 위에서 이미
  // "피자"로 잡히고, 남는 "닭꼬치 4종 세트" 같은 메뉴는 사이드로 본다.
  return "사이드";
}

// "반반피자" 등에서 고른 개별 맛 옵션인지 판별 (사이즈/도우/리뷰이벤트 등 다른 옵션과 구분).
// 반반피자 두 번째 맛에는 "(반/반)" 또는 "(반반)"이 붙어 나올 때가 있다.
function isFlavorOptionName(name: string): boolean {
  return /피자(\(반\/?반\))?$/.test(name);
}

// 맛 이름 자체는 같은데 두 번째 맛에만 "(반반)"/"(반/반)" 접미어가 붙어 나와서 같은 맛이
// "더블페퍼로니 피자"/"더블페퍼로니 피자(반반)"로 갈라지는 걸 막기 위해 조합 라벨을 만들기
// 전에 접미어를 벗겨낸다.
function normalizeFlavorName(name: string): string {
  return name.replace(/\(반\/?반\)$/, "");
}

// 요기요 OPTION 행은 옵션그룹 컬럼이 없어서 옵션명 자체로 카테고리를 판별해야 한다
// (배민은 "옵션그룹이름" 컬럼이 있어 그대로 쓴다 — parseBaeminShopOrderDetail 참고).
// 쿠팡이츠의 "우유도우"는 배민/요기요의 "기본 도우"와 같은 옵션이라 이름을 통일한다.
const DOUGH_NAMES = new Set(["기본 도우", "고구마링", "치즈크러스트", "크림치즈링", "더블치즈크러스트"]);
const TOPPING_BASE_NAMES = [
  "옥수수",
  "올리브",
  "반달감자",
  "파인애플",
  "베이컨",
  "카나디언햄",
  "페퍼로니",
  "바베큐치킨",
  "불갈비",
  "불고기",
  "스파이스치킨",
  "새우",
];
const ADDON_MENU_NAMES = new Set(["피클", "핫소스", "치즈가루", "갈릭디핑소스"]);
const DRINK_PREFIXES = ["콜라", "제로콜라", "사이다"];

function normalizeDoughName(name: string): string {
  return name === "우유도우" ? "기본 도우" : name;
}

// 배민은 "L(8조각)"/"M(6조각)"처럼 조각수가 붙은 사이즈 표기가 그대로 내려올 때가 있다 —
// 기본 사이즈(L/M)와 같은 옵션이라 합친다.
function normalizeSizeName(name: string): string {
  return name.replace(/\(\d+조각\)$/, "");
}

// 피자 맛 선택 옵션(예: "더블페퍼로니 피자")은 반반피자 조합 통계(ComboMixSection)에서
// 이미 다루므로 여기서는 제외(null 반환)한다.
export function classifyOptionSelection(rawName: string): { category: string; optionName: string } | null {
  const name = rawName.trim();
  if (!name) return null;
  if (name.startsWith("[리뷰+사진]") || name === "선택 안함" || name === "참여 안함") {
    const stripped = name.replace(/^\[리뷰\+사진\]/, "");
    return { category: "리뷰이벤트", optionName: stripped || "선택 안함" };
  }
  const sizeName = normalizeSizeName(name);
  if (sizeName === "M" || sizeName === "L") return { category: "사이즈", optionName: sizeName };
  const dough = normalizeDoughName(name);
  if (DOUGH_NAMES.has(dough)) return { category: "도우 선택", optionName: dough };
  if (TOPPING_BASE_NAMES.some((base) => name.startsWith(`${base}(`))) return { category: "추가토핑", optionName: name };
  if (ADDON_MENU_NAMES.has(name)) return { category: "추가메뉴", optionName: name };
  if (DRINK_PREFIXES.some((prefix) => name.startsWith(prefix))) return { category: "음료 추가", optionName: name };
  if (isFlavorOptionName(name)) return null;
  return { category: "사이드 선택", optionName: name };
}

// 배민은 "옵션그룹이름" 컬럼이 그대로 카테고리 역할을 한다. "피자 선택"은 반반피자
// 조합 통계에서 이미 다루므로 제외한다.
const BAEMIN_GROUP_TO_CATEGORY: Record<string, string> = {
  "가격/사이즈": "사이즈",
  "도우 선택": "도우 선택",
  "추가 메뉴": "추가메뉴",
  "음료 선택": "음료 추가",
  "리뷰 이벤트": "리뷰이벤트",
  "사이드 선택": "사이드 선택",
};

function comboLabelFor(flavors: string[]): string {
  return [...flavors].sort((a, b) => a.localeCompare(b, "ko")).join(" + ");
}

function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  const cleaned = String(value ?? "").replace(/[,\s원]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

// 같은 매장인데 리포트마다 표기가 갈리는 경우(예: 요기요가 어떤 날짜엔 "갈산점",
// 다른 날짜엔 "부평갈산점"으로 내려줌 — 쿠팡이츠 크롤링(매장ID 1057915)에서도 동일한
// 매장이 같은 이유로 둘로 쪼개졌던 적이 있다, automation/COUPANG_CATCHUP_SOP.md 13절
// 참고). 여기서 강제로 하나로 합쳐서 매출/옵션이 갈라지지 않게 한다.
const STORE_NAME_ALIASES: Record<string, string> = {
  "보스피자-부평갈산점": "보스피자-갈산점",
  // 배민과 요기요가 같은 매장을 다른 이름으로 내려주는 경우 — 홈페이지 매장 목록에서
  // 주소가 같은 것을 확인하고(2026-12-02) 요기요 쪽 이름으로 합쳤다. 기존 DB 행도 같이 바꿨다.
  "보스피자-송악기지시점": "보스피자-당진송악기지시점",
  "보스피자-금산상리점": "보스피자-상리점",
  "보스피자-충남홍성점": "보스피자-홍성점",
};

// 배달앱마다 매장명 표기가 달라서("B.BOSS피자 하남미사점" vs "보스피자-하남미사점")
// 같은 매장이 필터에서 따로 잡히지 않도록 "보스피자-XX점" 형태로 통일한다.
// (리뷰 리포트 파서도 그대로 재사용 — parseReviewReport.ts)
export function normalizeStoreName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (trimmed.startsWith("보스피자-")) return STORE_NAME_ALIASES[trimmed] ?? trimmed;
  const match = trimmed.match(/(\S+점)\s*$/);
  const normalized = match ? `보스피자-${match[1]}` : trimmed;
  return STORE_NAME_ALIASES[normalized] ?? normalized;
}

function isZipBuffer(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer.slice(0, 2));
  return bytes[0] === 0x50 && bytes[1] === 0x4b; // "PK" — 진짜 .xlsx/.xls(zip 기반) 파일
}

// 큰따옴표로 묶인 필드(콤마·줄바꿈 포함 가능) CSV 파서. 리뷰 내용처럼 필드 안에
// 개행이 들어있는 경우가 흔해서(리뷰 리포트), 줄 단위로 먼저 쪼개면 따옴표 안의
// 개행에서 행이 깨진다 — 그래서 전체 텍스트를 문자 단위로 훑으면서 따옴표 밖에
// 있는 개행만 실제 행 구분자로 취급한다.
// xlsx 라이브러리로 CSV를 읽으면 "2026-08-16" 같은 날짜 문자열을 엑셀 시리얼 숫자로
// 잘못 해석하는 문제가 있어, CSV는 직접 파싱해서 원본 문자열을 그대로 보존한다.
function parseCsvText(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\r") {
      // \r\n의 \n에서 행을 끊으므로 여기서는 무시
    } else if (ch === "\n") {
      row.push(cur);
      cur = "";
      rows.push(row);
      row = [];
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }

  const nonEmptyRows = rows.filter((r) => !(r.length === 1 && r[0] === ""));
  if (nonEmptyRows.length === 0) return [];

  const headers = nonEmptyRows[0].map((h) => h.trim());
  return nonEmptyRows.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((h, i) => {
      record[h] = (cells[i] ?? "").trim();
    });
    return record;
  });
}

export function readSheetRows(buffer: ArrayBuffer): Record<string, unknown>[] {
  if (isZipBuffer(buffer)) {
    const workbook = XLSX.read(buffer, { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: "",
      raw: false,
      dateNF: "yyyy-mm-dd",
    });
  }

  let text = new TextDecoder("utf-8").decode(buffer);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // BOM 제거
  return parseCsvText(text);
}

// 배달앱(요기요 등)에서 내려받는 브랜드 단위 주문 리포트.
// 프랜차이즈명/가게명/메뉴유형(MENU|OPTION)/날짜/주문ID 컬럼이 있는 원본 export 형식을 그대로 지원한다.
// MENU 행의 주문금액은 메뉴 기본가 × 수량뿐이고, OPTION 행(사이즈 변경/도우/추가 메뉴 등)의
// 주문금액은 거기에 포함돼 있지 않다 — 요기요 "주문별" 리포트의 주문당 메뉴금액과 맞춰 보면
// 주문마다 MENU 합 + OPTION 합이 정확히 일치한다(2026-08 주문 85건 전부 확인). 그래서 옵션
// 금액도 매출에 더한다. 배민 쪽 상품 금액이 옵션까지 반영된 값인 것과 같은 기준이다.
// 반반피자류의 "맛 선택" 옵션(예: "더블치즈 피자")은 조합 통계용으로 따로 모은다.
// 건단가 계산을 위해 (매장, 날짜)별 고유 주문ID 개수도 함께 집계한다.
// 주의: 이 리포트에는 주문상태 컬럼이 없어 취소된 주문도 섞여 있다 — 걸러낼 방법이 없어
// 건수·매출이 요기요 화면의 완료 주문 기준 숫자보다 조금 크게 나온다.

// 한 주문의 옵션 금액 합계를 그 주문의 메뉴들에 나눠 붙인다. OPTION 행에는 어느 메뉴에 딸린
// 옵션인지 표시가 없어서, 옵션이 붙는 메뉴인 피자에 (피자가 없으면 전체 메뉴에) 메뉴 금액
// 비율대로 나눈다. 대부분의 주문은 피자가 한 판이라 나눌 것 없이 그대로 붙는다.
// 반환값은 menus와 같은 순서의 추가 금액이고, 합계는 항상 optionTotal과 같다.
function splitOptionRevenue(menus: { category: string; revenue: number }[], optionTotal: number): number[] {
  const extras = menus.map(() => 0);
  if (optionTotal === 0 || menus.length === 0) return extras;
  const pizzaIdx = menus.map((m, i) => (m.category === "피자" ? i : -1)).filter((i) => i >= 0);
  const targets = pizzaIdx.length > 0 ? pizzaIdx : menus.map((_, i) => i);
  const weightSum = targets.reduce((sum, i) => sum + menus[i].revenue, 0);
  let remaining = optionTotal;
  targets.forEach((i, n) => {
    const isLast = n === targets.length - 1;
    const share = isLast
      ? remaining
      : Math.round(weightSum > 0 ? (optionTotal * menus[i].revenue) / weightSum : optionTotal / targets.length);
    extras[i] = share;
    remaining -= share;
  });
  return extras;
}

function parseBrandOrderReport(raw: Record<string, unknown>[]): ParsedSalesReport {
  const CHANNEL = "요기요";
  const productGroups = new Map<string, ParsedSalesRow>();
  const orderIdsByStoreDate = new Map<string, Set<string>>();
  const revenueByStoreDate = new Map<string, number>();
  const qtyByStoreDate = new Map<string, number>();
  const comboGroups = new Map<string, ParsedComboRow>();
  const optionGroups = new Map<string, ParsedOptionSelection>();
  let minDate: string | null = null;
  let maxDate: string | null = null;

  // 반반피자 조합을 같은 주문의 MENU 행과 연결하려면 주문 단위로 묶어야 한다.
  const orderGroups = new Map<string, Record<string, unknown>[]>();
  const orderKeyList: string[] = [];
  for (const record of raw) {
    const orderId = String(record["주문ID"] ?? record["주문번호"] ?? "").trim();
    const groupKey = orderId || `__row_${orderKeyList.length}`;
    if (!orderGroups.has(groupKey)) {
      orderGroups.set(groupKey, []);
      orderKeyList.push(groupKey);
    }
    orderGroups.get(groupKey)!.push(record);
  }

  for (const groupKey of orderKeyList) {
    const orderRows = orderGroups.get(groupKey)!;
    const first = orderRows[0];
    const storeName = normalizeStoreName(String(first["가게명"] ?? "").trim()) || "미상";
    const saleDate = String(first["날짜"] ?? "").trim() || null;
    const orderId = String(first["주문ID"] ?? first["주문번호"] ?? "").trim();

    if (saleDate) {
      if (!minDate || saleDate < minDate) minDate = saleDate;
      if (!maxDate || saleDate > maxDate) maxDate = saleDate;
    }

    const menuRows = orderRows.filter((r) => String(r["메뉴유형"] ?? "").trim() === "MENU");
    if (menuRows.length === 0) continue;

    // 주문ID는 MENU 행이 있는 주문만 센다 — OPTION 행만 있고 MENU 행이 아직 없는 주문(예:
    // 리포트를 하루 중간에 받아서 아직 결제 완료 전인 주문)까지 건수에 잡히는 걸 방지.
    if (orderId && saleDate) {
      const sdKey = `${storeName}${KEY_SEP}${saleDate}`;
      if (!orderIdsByStoreDate.has(sdKey)) orderIdsByStoreDate.set(sdKey, new Set());
      orderIdsByStoreDate.get(sdKey)!.add(orderId);
    }

    const optionRows = orderRows.filter((r) => String(r["메뉴유형"] ?? "").trim() === "OPTION");
    const flavorOptions = optionRows
      .map((r) => String(r["옵션명"] ?? "").trim())
      .filter((name) => isFlavorOptionName(name))
      .map((name) => normalizeFlavorName(name));
    let flavorCursor = 0;

    if (saleDate) {
      for (const record of optionRows) {
        const classified = classifyOptionSelection(String(record["옵션명"] ?? ""));
        if (!classified) continue;
        const qty = toNumber(record["메뉴or옵션수량"]);
        const revenue = toNumber(record["주문금액"]);
        const optKey = `${storeName}${KEY_SEP}${saleDate}${KEY_SEP}${classified.category}${KEY_SEP}${classified.optionName}`;
        const existingOpt = optionGroups.get(optKey);
        if (existingOpt) {
          existingOpt.qty += qty;
          existingOpt.revenue += revenue;
        } else {
          optionGroups.set(optKey, {
            saleDate,
            storeName,
            channel: CHANNEL,
            category: classified.category,
            optionName: classified.optionName,
            qty,
            revenue,
          });
        }
      }
    }

    const menus = menuRows
      .map((record) => {
        const productName = normalizeMenuName(String(record["메뉴명"] ?? ""));
        return {
          productName,
          category: categorizeMenuName(productName),
          qty: toNumber(record["메뉴or옵션수량"]),
          revenue: toNumber(record["주문금액"]),
        };
      })
      .filter((m) => m.productName);
    const optionTotal = optionRows.reduce((sum, r) => sum + toNumber(r["주문금액"]), 0);
    const optionExtras = splitOptionRevenue(menus, optionTotal);

    for (const [menuIndex, menu] of menus.entries()) {
      const { productName, qty } = menu;
      const revenue = menu.revenue + optionExtras[menuIndex];
      const key = `${storeName}${KEY_SEP}${productName}${KEY_SEP}${saleDate ?? ""}`;

      const existing = productGroups.get(key);
      if (existing) {
        existing.qty += qty;
        existing.revenue += revenue;
      } else {
        productGroups.set(key, {
          category: menu.category,
          productName,
          qty,
          revenue,
          storeName,
          saleDate,
          channel: CHANNEL,
        });
      }

      if (saleDate) {
        const sdKey = `${storeName}${KEY_SEP}${saleDate}`;
        revenueByStoreDate.set(sdKey, (revenueByStoreDate.get(sdKey) ?? 0) + revenue);
        qtyByStoreDate.set(sdKey, (qtyByStoreDate.get(sdKey) ?? 0) + qty);
      }

      if (saleDate && productName.includes("반반") && flavorCursor + 1 < flavorOptions.length) {
        const comboLabel = comboLabelFor([flavorOptions[flavorCursor], flavorOptions[flavorCursor + 1]]);
        flavorCursor += 2;
        const comboKey = `${storeName}${KEY_SEP}${saleDate}${KEY_SEP}${productName}${KEY_SEP}${comboLabel}`;
        const existingCombo = comboGroups.get(comboKey);
        if (existingCombo) existingCombo.qty += qty;
        else
          comboGroups.set(comboKey, {
            saleDate,
            storeName,
            channel: CHANNEL,
            baseProduct: productName,
            comboLabel,
            qty,
          });
      }
    }
  }

  const rows = [...productGroups.values()];
  if (rows.length === 0) {
    throw new Error("MENU 타입 행을 찾지 못했습니다. 파일 형식을 확인해주세요.");
  }

  const dailyStats: ParsedDailyStat[] = [...orderIdsByStoreDate.entries()].map(([key, orderIds]) => {
    const [storeName, saleDate] = key.split(KEY_SEP);
    return {
      storeName,
      saleDate,
      channel: CHANNEL,
      orderCount: orderIds.size,
      totalQty: qtyByStoreDate.get(key) ?? 0,
      totalRevenue: revenueByStoreDate.get(key) ?? 0,
    };
  });

  const totalQty = rows.reduce((sum, r) => sum + r.qty, 0);
  const totalRevenue = rows.reduce((sum, r) => sum + r.revenue, 0);

  return {
    rows,
    dailyStats,
    combos: [...comboGroups.values()],
    optionSelections: [...optionGroups.values()],
    totalQty,
    totalRevenue,
    periodStart: minDate,
    periodEnd: maxDate,
  };
}

// 배민(배달의민족) "가게별 주문 상세(취소, 옵션 포함)" 리포트.
// 한 상품에 옵션이 여러 개면 옵션 그룹마다 행이 반복되고, "상품금액/상품 총 금액"은
// 그 상품 인스턴스의 최종 금액(옵션까지 반영된 값)이 모든 옵션 행에 동일하게 반복된다
// — 즉 옵션 총 금액을 또 더하면 이중 집계된다. 실제 매출은 (주문번호, 상품명, 상품금액)이
// 연속으로 반복되는 구간을 한 상품 인스턴스로 묶어 그 금액을 한 번만 센다.
// "피자 선택" 옵션그룹은 반반피자류의 맛 조합 통계용으로 따로 모은다.
// 주문상태가 "주문완료"가 아닌 행(주문취소 등)은 전부 제외한다.
function parseBaeminShopOrderDetail(raw: Record<string, unknown>[]): ParsedSalesReport {
  const CHANNEL = "배민";
  const productGroups = new Map<string, ParsedSalesRow>();
  const qtyByStoreDate = new Map<string, number>();
  const revenueByStoreDate = new Map<string, number>();
  const orderCountByStoreDate = new Map<string, number>();
  const comboGroups = new Map<string, ParsedComboRow>();
  const optionGroups = new Map<string, ParsedOptionSelection>();
  const seenOrderIds = new Set<string>();
  let minDate: string | null = null;
  let maxDate: string | null = null;

  let curOrderNo: string | null = null;
  let curProductName: string | null = null;
  let curProductAmount: string | null = null;
  let curAccum: { storeName: string; saleDate: string; category: string; productName: string; qty: number; revenue: number } | null = null;
  let curFlavors: string[] = [];

  // "가게별 주문 상세(옵션)" 리포트는 주문상태 컬럼 자체가 없다 — 이 리포트는 완료 주문만
  // 내려주는 것으로 확인됨(2026-09-03). 컬럼이 있으면(취소 포함 리포트) 기존대로 필터링.
  const hasStatusColumn = raw.length > 0 && "주문상태" in raw[0];

  function flushCurrent() {
    if (!curAccum) return;
    // 일별 매출 합계는 "주문금액" 컬럼(가게별 주문 상세(옵션) 리포트에는 이 컬럼 자체가 없어
    // 늘 0으로 잡히는 버그가 있었다)이 아니라, 실제로 집계한 상품 인스턴스 금액의 합으로
    // 계산한다 — 어차피 주문 총액은 그 주문에 속한 상품 총액의 합과 같아야 하므로 더 안전하다.
    const sdKey = `${curAccum.storeName}${KEY_SEP}${curAccum.saleDate}`;
    revenueByStoreDate.set(sdKey, (revenueByStoreDate.get(sdKey) ?? 0) + curAccum.revenue);

    const key = `${curAccum.storeName}${KEY_SEP}${curAccum.productName}${KEY_SEP}${curAccum.saleDate}`;
    const existing = productGroups.get(key);
    if (existing) {
      existing.qty += curAccum.qty;
      existing.revenue += curAccum.revenue;
    } else {
      productGroups.set(key, {
        category: curAccum.category,
        productName: curAccum.productName,
        qty: curAccum.qty,
        revenue: curAccum.revenue,
        storeName: curAccum.storeName,
        saleDate: curAccum.saleDate,
        channel: CHANNEL,
      });
    }

    if (curAccum.productName.includes("반반") && curFlavors.length >= 2) {
      const comboLabel = comboLabelFor(curFlavors.slice(0, 2));
      const comboKey = `${curAccum.storeName}${KEY_SEP}${curAccum.saleDate}${KEY_SEP}${curAccum.productName}${KEY_SEP}${comboLabel}`;
      const existingCombo = comboGroups.get(comboKey);
      if (existingCombo) existingCombo.qty += curAccum.qty;
      else
        comboGroups.set(comboKey, {
          saleDate: curAccum.saleDate,
          storeName: curAccum.storeName,
          channel: CHANNEL,
          baseProduct: curAccum.productName,
          comboLabel,
          qty: curAccum.qty,
        });
    }

    curAccum = null;
    curFlavors = [];
  }

  for (const record of raw) {
    if (hasStatusColumn && String(record["주문상태"] ?? "").trim() !== "주문완료") continue;

    const storeName = normalizeStoreName(String(record["가게이름"] ?? "").trim()) || "미상";
    const saleDate = String(record["주문일자"] ?? "").trim() || "";
    const orderNo = String(record["주문번호"] ?? "").trim();
    const productName = normalizeMenuName(String(record["상품명"] ?? ""));
    const productAmountRaw = String(record["상품금액"] ?? "").trim();

    if (saleDate) {
      if (!minDate || saleDate < minDate) minDate = saleDate;
      if (!maxDate || saleDate > maxDate) maxDate = saleDate;
    }

    if (orderNo && !seenOrderIds.has(orderNo)) {
      seenOrderIds.add(orderNo);
      const sdKey = `${storeName}${KEY_SEP}${saleDate}`;
      orderCountByStoreDate.set(sdKey, (orderCountByStoreDate.get(sdKey) ?? 0) + 1);
    }

    if (!productName) continue;

    const sameGroup =
      curAccum && curOrderNo === orderNo && curProductName === productName && curProductAmount === productAmountRaw;

    if (!sameGroup) {
      flushCurrent();
      curOrderNo = orderNo;
      curProductName = productName;
      curProductAmount = productAmountRaw;
      const qty = toNumber(record["상품수"]);
      curAccum = {
        storeName,
        saleDate,
        category: categorizeMenuName(productName),
        productName,
        qty,
        revenue: toNumber(record["상품 총 금액"]),
      };
      const sdKey = `${storeName}${KEY_SEP}${saleDate}`;
      qtyByStoreDate.set(sdKey, (qtyByStoreDate.get(sdKey) ?? 0) + qty);
    }

    const optionGroup = String(record["옵션그룹이름"] ?? "").trim();
    const optionNameRaw = String(record["옵션명"] ?? "").trim();
    if (optionNameRaw && (optionGroup === "피자 선택" || isFlavorOptionName(optionNameRaw))) {
      curFlavors.push(normalizeFlavorName(optionNameRaw));
    } else if (optionNameRaw && saleDate) {
      const category = BAEMIN_GROUP_TO_CATEGORY[optionGroup];
      if (category) {
        // 리뷰 이벤트 옵션은 "[리뷰+사진]피클"처럼 접두어가 붙어 나올 때가 있다 —
        // 요기요 쪽(classifyOptionSelection)과 옵션명을 맞추기 위해 여기서도 벗겨낸다.
        const optionName =
          category === "리뷰이벤트"
            ? optionNameRaw.replace(/^\[리뷰\+사진\]/, "") || "선택 안함"
            : category === "사이즈"
              ? normalizeSizeName(optionNameRaw)
              : optionNameRaw;
        const qty = toNumber(record["옵션수"]);
        const revenue = toNumber(record["옵션 총 금액"]);
        const optKey = `${storeName}${KEY_SEP}${saleDate}${KEY_SEP}${category}${KEY_SEP}${optionName}`;
        const existingOpt = optionGroups.get(optKey);
        if (existingOpt) {
          existingOpt.qty += qty;
          existingOpt.revenue += revenue;
        } else {
          optionGroups.set(optKey, {
            saleDate,
            storeName,
            channel: CHANNEL,
            category,
            optionName,
            qty,
            revenue,
          });
        }
      }
    }
  }
  flushCurrent();

  const rows = [...productGroups.values()];
  if (rows.length === 0) {
    throw new Error("주문완료 상태의 상품 행을 찾지 못했습니다. 파일 형식을 확인해주세요.");
  }

  const dailyStats: ParsedDailyStat[] = [...orderCountByStoreDate.entries()].map(([key, orderCount]) => {
    const [storeName, saleDate] = key.split(KEY_SEP);
    return {
      storeName,
      saleDate,
      channel: CHANNEL,
      orderCount,
      totalQty: qtyByStoreDate.get(key) ?? 0,
      totalRevenue: revenueByStoreDate.get(key) ?? 0,
    };
  });

  const totalQty = rows.reduce((sum, r) => sum + r.qty, 0);
  const totalRevenue = rows.reduce((sum, r) => sum + r.revenue, 0);

  return {
    rows,
    dailyStats,
    combos: [...comboGroups.values()],
    optionSelections: [...optionGroups.values()],
    totalQty,
    totalRevenue,
    periodStart: minDate,
    periodEnd: maxDate,
  };
}

// 자체 정의한 4컬럼 템플릿 (카테고리, 메뉴명, 수량, 매출액) — 매장/날짜/채널 구분 없음.
function parseGenericTemplate(raw: Record<string, unknown>[]): ParsedSalesReport {
  const firstRowKeys = Object.keys(raw[0]);
  const fieldByKey = new Map<string, "category" | "productName" | "qty" | "revenue">();
  for (const key of firstRowKeys) {
    const mapped = GENERIC_HEADER_ALIASES[key.trim()];
    if (mapped) fieldByKey.set(key, mapped);
  }

  const missing = (["category", "productName", "qty", "revenue"] as const).filter(
    (field) => ![...fieldByKey.values()].includes(field)
  );
  if (missing.length > 0) {
    throw new Error(
      "필수 컬럼을 찾지 못했습니다: 카테고리, 메뉴명, 수량, 매출액 (헤더명을 확인해주세요)"
    );
  }

  const rows: ParsedSalesRow[] = [];
  for (const record of raw) {
    const row: Partial<Pick<ParsedSalesRow, "category" | "productName" | "qty" | "revenue">> = {};
    for (const [key, field] of fieldByKey) {
      const value = record[key];
      if (field === "qty" || field === "revenue") {
        row[field] = toNumber(value);
      } else {
        row[field] = String(value ?? "").trim();
      }
    }
    if (!row.productName) continue;
    rows.push({
      category: row.category || "미분류",
      productName: row.productName!,
      qty: row.qty ?? 0,
      revenue: row.revenue ?? 0,
      storeName: null,
      saleDate: null,
      channel: null,
    });
  }

  if (rows.length === 0) {
    throw new Error("유효한 데이터 행이 없습니다.");
  }

  const totalQty = rows.reduce((sum, r) => sum + r.qty, 0);
  const totalRevenue = rows.reduce((sum, r) => sum + r.revenue, 0);
  return {
    rows,
    dailyStats: [],
    combos: [],
    optionSelections: [],
    totalQty,
    totalRevenue,
    periodStart: null,
    periodEnd: null,
  };
}

export function parseSalesReport(buffer: ArrayBuffer): ParsedSalesReport {
  const raw = readSheetRows(buffer);
  if (raw.length === 0) {
    throw new Error("업로드한 파일에서 데이터를 찾지 못했습니다.");
  }

  const headerKeys = Object.keys(raw[0]);
  const isBrandOrderReport =
    headerKeys.includes("메뉴유형") &&
    headerKeys.includes("가게명") &&
    headerKeys.includes("주문금액");
  // 배민 리포트는 "가게별 주문 상세(취소 포함)"(주문상태 컬럼 있음, 주문완료만 걸러야 함)와
  // "가게별 주문 상세(옵션)"(주문상태 컬럼 자체가 없음 — 이 리포트는 완료 주문만 내려줌)
  // 두 형식이 있다. 둘 다 나머지 컬럼 구조(가게이름/상품 총 금액/옵션그룹이름 등)는 같다.
  const isBaeminShopOrderDetail =
    headerKeys.includes("가게이름") &&
    headerKeys.includes("옵션그룹이름") &&
    headerKeys.includes("상품 총 금액");

  if (isBrandOrderReport) return parseBrandOrderReport(raw);
  if (isBaeminShopOrderDetail) return parseBaeminShopOrderDetail(raw);
  return parseGenericTemplate(raw);
}
