-- 보스피자 Sales Mix 대시보드 스키마
-- Supabase SQL Editor에 이 파일 전체를 붙여넣어 실행하세요.
-- 이후 컬럼이 추가되면 이 파일 하단에 idempotent한 alter 문을 추가하고,
-- 그 alter 문만 다시 SQL Editor에서 실행하면 됩니다.

-- ============================================================
-- 1. 메뉴별 매출 — 업로드 시 지정한 기간(period_start~period_end)
--    단위 스냅샷으로 저장. 같은 기간으로 재업로드하면 그 스냅샷을 덮어씀.
-- ============================================================
create table if not exists menu_sales_snapshots (
  id uuid primary key default gen_random_uuid(),
  period_start date not null,
  period_end date not null,
  uploaded_at timestamptz not null default now(),
  total_qty integer not null,
  total_revenue bigint not null,
  unique (period_start, period_end)
);

create table if not exists menu_sales_items (
  id uuid primary key default gen_random_uuid(),
  -- 파일 업로드로 들어온 행만 snapshot_id가 있음 (스냅샷 통째로 교체하는
  -- 방식). 캡처 입력으로 들어온 행은 snapshot_id가 null이고 대신
  -- (sale_date, store_name, product_name, channel) unique 제약으로
  -- 여러 번 캡처해도 값이 누적되도록 처리 (saveSalesCapture 참고).
  snapshot_id uuid references menu_sales_snapshots(id) on delete cascade,
  category text not null,
  product_name text not null,
  qty integer not null,
  revenue bigint not null,
  store_name text,
  -- 배달앱 브랜드 리포트는 파일 자체의 날짜를 담고 있어 이 값이 채워짐.
  -- 자체 4컬럼 템플릿은 업로드 시 입력한 기간(period_start)을 그대로 씀.
  sale_date date,
  -- "요기요" / "배민" / "쿠팡이츠" — 자체 템플릿 업로드는 null.
  channel text,
  constraint menu_sales_items_capture_unique unique (sale_date, store_name, product_name, channel)
);

create index if not exists menu_sales_items_snapshot_id_idx
  on menu_sales_items (snapshot_id);
create index if not exists menu_sales_items_store_name_idx
  on menu_sales_items (store_name);
create index if not exists menu_sales_items_sale_date_idx
  on menu_sales_items (sale_date);
create index if not exists menu_sales_items_channel_idx
  on menu_sales_items (channel);

-- ============================================================
-- 2. 메뉴별 원가 — 매출 대비 마진 계산용. name은 업로드 파일의
--    메뉴명과 정확히 일치해야 매칭됩니다.
-- ============================================================
create table if not exists menu_costs (
  name text primary key,
  cost numeric not null,
  note text,
  updated_at timestamptz not null default now()
);

-- ============================================================
-- 3. 매장 목록 — 대시보드 매장 필터 드롭다운용 (업로드 시 자동 채워짐).
-- ============================================================
create table if not exists stores (
  name text primary key,
  first_seen date not null default current_date
);

-- ============================================================
-- 4. 매장×날짜별 주문 통계 — 건단가(매출/주문수) 계산용.
--    배달앱 브랜드 리포트의 주문ID를 세어서 만듦. 자체 템플릿 업로드에는
--    주문 단위 정보가 없어 이 테이블에 데이터가 채워지지 않음.
-- ============================================================
create table if not exists store_daily_stats (
  id uuid primary key default gen_random_uuid(),
  sale_date date not null,
  store_name text not null,
  channel text not null,
  order_count integer not null,
  total_qty integer not null,
  total_revenue bigint not null,
  unique (sale_date, store_name, channel)
);
create index if not exists store_daily_stats_sale_date_idx
  on store_daily_stats (sale_date);

-- ============================================================
-- 5. 반반피자류 맛 조합 — 메뉴명에 "반반"이 포함된 상품의 옵션에서 실제로
--    고른 두 가지 맛 조합. base_product는 어떤 상품(반반피자, 반반피자
--    +사이드+음료 등)이었는지, combo_label은 정렬된 "맛A + 맛B" 문자열.
-- ============================================================
create table if not exists menu_option_combos (
  id uuid primary key default gen_random_uuid(),
  sale_date date not null,
  store_name text,
  channel text,
  base_product text not null,
  combo_label text not null,
  qty integer not null,
  unique (sale_date, store_name, channel, base_product, combo_label)
);
create index if not exists menu_option_combos_base_product_idx
  on menu_option_combos (base_product);
create index if not exists menu_option_combos_sale_date_idx
  on menu_option_combos (sale_date);

-- ============================================================
-- 6. 리뷰 — 배달앱 리뷰 목록 화면을 캡처해서 OCR로 읽어 저장 (파일
--    다운로드가 안 되는 데이터라 캡처 입력 방식). sentiment는 별점
--    기준 자동 분류(4~5=positive, 3=neutral, 1~2=negative).
-- ============================================================
create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  review_date date not null,
  store_name text not null,
  channel text not null,
  rating numeric,
  sentiment text not null default 'neutral' check (sentiment in ('positive','neutral','negative')),
  review_text text,
  order_menu text,
  owner_reply boolean not null default false,
  capture_image_url text,
  created_at timestamptz not null default now(),
  unique (review_date, store_name, channel, review_text)
);
create index if not exists reviews_review_date_idx on reviews (review_date);
create index if not exists reviews_store_name_idx on reviews (store_name);
create index if not exists reviews_sentiment_idx on reviews (sentiment);
create index if not exists reviews_channel_idx on reviews (channel);

-- ============================================================
-- 7. 요기요 일별 할인 정산 — 요기요 사장님광장 "프랜차이즈 정산" 리포트.
--    매장/상품 구분 없이 프랜차이즈(보스피자) 전체의 일별 합계만 담고
--    있어 menu_sales_items와는 완전히 다른 입력 형식(parseSalesReport의
--    브랜드 주문 리포트/배민 리포트 파서로는 파싱되지 않음) — 할인 비용
--    추이 확인 전용으로 별도 저장한다.
-- ============================================================
create table if not exists yogiyo_discount_daily (
  id uuid primary key default gen_random_uuid(),
  sale_date date not null,
  franchise_name text not null,
  week_label text,
  weekday text,
  menu_amount bigint not null,
  delivery_amount bigint not null,
  total_order_amount bigint not null,
  franchise_discount_brand_amount bigint not null default 0,
  franchise_discount_brand_rate numeric,
  franchise_discount_store_amount bigint not null default 0,
  franchise_discount_store_rate numeric,
  franchise_discount_yogiyo_amount bigint not null default 0,
  franchise_discount_yogiyo_rate numeric,
  store_coupon_discount_brand_amount bigint not null default 0,
  store_coupon_discount_brand_rate numeric,
  store_coupon_discount_store_amount bigint not null default 0,
  store_coupon_discount_store_rate numeric,
  store_coupon_discount_yogiyo_amount bigint not null default 0,
  store_coupon_discount_yogiyo_rate numeric,
  store_discount_amount bigint not null default 0,
  yotimedeal_discount_amount bigint not null default 0,
  delivery_fee_discount_amount bigint not null default 0,
  total_discount_amount bigint not null default 0,
  unique (franchise_name, sale_date)
);
create index if not exists yogiyo_discount_daily_sale_date_idx on yogiyo_discount_daily (sale_date);

-- ============================================================
-- 8. 대시보드 집계 함수 — 한 화면에 필요한 집계(메뉴/매장/일별 추이/반반 조합/옵션)를
--    Postgres에서 한 번에 계산해 jsonb로 돌려준다 (src/lib/data.ts getDashboardData).
--    원본 행을 1000개씩 받아 JS에서 합치면 기간이 넓을 때 왕복이 수십 번 생겨 느렸음.
-- ============================================================
create index if not exists menu_option_selections_sale_date_idx
  on menu_option_selections (sale_date);

create or replace function get_dashboard(p_from date, p_to date, p_store text default null, p_channel text default null)
returns jsonb
language sql
stable
as $$
with items as (
  select category, product_name, store_name, qty, revenue
  from menu_sales_items
  where sale_date between p_from and p_to
    and (p_store is null or store_name = p_store)
    and (p_channel is null or channel = p_channel)
),
daily as (
  select sale_date, store_name, order_count, total_revenue
  from store_daily_stats
  where sale_date between p_from and p_to
    and (p_store is null or store_name = p_store)
    and (p_channel is null or channel = p_channel)
),
menu as (
  select product_name, min(category) as category, sum(qty) as qty, sum(revenue) as revenue
  from items group by product_name
),
store_items as (
  select store_name, sum(qty) as qty, sum(revenue) as revenue,
         coalesce(sum(qty) filter (where category = '피자'), 0) as pizza_qty
  from items where store_name is not null group by store_name
),
store_orders as (
  select store_name, sum(order_count) as order_count from daily group by store_name
),
trend as (
  select sale_date, sum(total_revenue) as revenue from daily group by sale_date
),
combos as (
  select combo_label, sum(qty) as qty
  from menu_option_combos
  where sale_date between p_from and p_to
    and (p_store is null or store_name = p_store)
    and (p_channel is null or channel = p_channel)
  group by combo_label
),
opts as (
  select category, option_name, sum(qty) as qty, sum(revenue) as revenue
  from menu_option_selections
  where sale_date between p_from and p_to
    and (p_store is null or store_name = p_store)
    and (p_channel is null or channel = p_channel)
  group by category, option_name
)
select jsonb_build_object(
  'menu', (select coalesce(jsonb_agg(jsonb_build_object('productName', product_name, 'category', category, 'qty', qty, 'revenue', revenue) order by revenue desc), '[]'::jsonb) from menu),
  'stores', (select coalesce(jsonb_agg(jsonb_build_object('storeName', si.store_name, 'qty', si.qty, 'pizzaQty', si.pizza_qty, 'revenue', si.revenue, 'orderCount', coalesce(so.order_count, 0)) order by si.revenue desc), '[]'::jsonb)
             from store_items si left join store_orders so on so.store_name = si.store_name),
  'trend', (select coalesce(jsonb_agg(jsonb_build_object('label', to_char(sale_date, 'YYYY-MM-DD'), 'revenue', revenue) order by sale_date), '[]'::jsonb) from trend),
  'orderCount', (select coalesce(sum(order_count), 0) from daily),
  'statsRevenue', (select coalesce(sum(total_revenue), 0) from daily),
  'combos', (select coalesce(jsonb_agg(jsonb_build_object('label', combo_label, 'qty', qty)), '[]'::jsonb) from combos),
  'options', (select coalesce(jsonb_agg(jsonb_build_object('category', category, 'name', option_name, 'qty', qty, 'revenue', revenue)), '[]'::jsonb) from opts)
);
$$;

-- ============================================================
-- 9. 등록 상태 함수 — 업로드 화면의 날짜별 배민·요기요 등록 여부 표용. 날짜×채널별
--    주문 수·매출·매장 수를 jsonb 배열로 돌려준다 (src/lib/data.ts getRegistrationStatus).
-- ============================================================
create or replace function get_registration_status(p_from date, p_to date)
returns jsonb
language sql
stable
as $$
select coalesce(jsonb_agg(jsonb_build_object(
  'date', to_char(sale_date, 'YYYY-MM-DD'), 'channel', channel,
  'orders', orders, 'revenue', revenue, 'stores', stores)), '[]'::jsonb)
from (
  select sale_date, channel, sum(order_count) as orders, sum(total_revenue) as revenue, count(*) as stores
  from store_daily_stats
  where sale_date between p_from and p_to
  group by sale_date, channel
) t;
$$;

-- ============================================================
-- 10. 매장 지역 정보 — 지역별 비교 화면용. 값은 supabase/store_regions.sql로 채운다.
--     area_type(동네 유형): 읍·면·군 / 도 지역 시(동) / 광역시(동) / 서울 / 세종(동).
-- ============================================================
alter table stores
  add column if not exists sido text,
  add column if not exists sigungu text,
  add column if not exists area_type text,
  add column if not exists address text;

-- ============================================================
-- 11. 지역별 비교 함수 — 기간 안에 주문이 있었던 매장마다 지역과 주문 수·매출·피자 판수를
--     jsonb 배열로 돌려준다 (src/lib/data.ts getRegionStats). days는 "매장당 하루 판수"를
--     계산할 때 나눌 일수 — 기간 도중에 처음 데이터가 잡힌 매장은 그날부터 센다.
-- ============================================================
create or replace function get_region_stats(p_from date, p_to date, p_channel text default null)
returns jsonb
language sql
stable
as $$
with first_sale as (
  select store_name, min(sale_date) as first_date
  from store_daily_stats
  group by store_name
),
orders as (
  select store_name,
         sum(order_count) as orders,
         sum(total_revenue) as revenue,
         coalesce(sum(order_count) filter (where channel = '배민'), 0) as baemin_orders,
         coalesce(sum(order_count) filter (where channel = '요기요'), 0) as yogiyo_orders
  from store_daily_stats
  where sale_date between p_from and p_to
    and (p_channel is null or channel = p_channel)
  group by store_name
),
pizzas as (
  select store_name, sum(qty) as pizza_qty
  from menu_sales_items
  where category = '피자'
    and sale_date between p_from and p_to
    and (p_channel is null or channel = p_channel)
  group by store_name
)
select coalesce(jsonb_agg(jsonb_build_object(
  'storeName', o.store_name,
  'sido', s.sido, 'sigungu', s.sigungu, 'areaType', s.area_type,
  'orders', o.orders, 'revenue', o.revenue, 'pizzaQty', coalesce(p.pizza_qty, 0),
  'baeminOrders', o.baemin_orders, 'yogiyoOrders', o.yogiyo_orders,
  'days', (p_to - greatest(p_from, f.first_date) + 1)
)), '[]'::jsonb)
from orders o
left join pizzas p on p.store_name = o.store_name
left join stores s on s.name = o.store_name
left join first_sale f on f.store_name = o.store_name;
$$;

-- ============================================================
-- 12. 날짜별 요약 함수 — 홈 화면의 "전주 같은 요일 대비" 비교용. 날짜마다 주문 발생 매장 수·
--     주문 수·매출·피자 판수를 jsonb 배열로 돌려준다 (src/lib/data.ts getDailySummary).
--     stores는 그날 주문이 1건 이상 잡힌 매장 수 — 채널을 합쳐 한 매장은 한 번만 센다.
-- ============================================================
create or replace function get_daily_summary(p_from date, p_to date, p_store text default null, p_channel text default null)
returns jsonb
language sql
stable
as $$
with stats as (
  select sale_date,
         count(distinct store_name) as stores,
         sum(order_count) as orders,
         sum(total_revenue) as revenue
  from store_daily_stats
  where sale_date between p_from and p_to
    and (p_store is null or store_name = p_store)
    and (p_channel is null or channel = p_channel)
  group by sale_date
),
pizzas as (
  select sale_date, sum(qty) as pizza_qty
  from menu_sales_items
  where category = '피자'
    and sale_date between p_from and p_to
    and (p_store is null or store_name = p_store)
    and (p_channel is null or channel = p_channel)
  group by sale_date
)
select coalesce(jsonb_agg(jsonb_build_object(
  'date', to_char(s.sale_date, 'YYYY-MM-DD'),
  'stores', s.stores, 'orders', s.orders, 'revenue', s.revenue,
  'pizzaQty', coalesce(p.pizza_qty, 0)
) order by s.sale_date), '[]'::jsonb)
from stats s
left join pizzas p on p.sale_date = s.sale_date;
$$;

-- ============================================================
-- 14. 배민 전체 일별 합계 — 배민 "통합 주문 현황" 일간 파일. 업주 동의 여부와 상관없이
--     브랜드 전체 가게를 합친 하루치 주문 수·주문 금액·주문발생 가게 수라서, 동의 매장만
--     들어오는 메뉴별 리포트(store_daily_stats)보다 조금 크다. 메뉴·매장 단위 내용은 없다.
--     홈 화면의 "배민 전체" 영역이 쓴다 (src/lib/data.ts getBaeminTotalDaily).
-- ============================================================
create table if not exists baemin_total_daily (
  sale_date date primary key,
  order_count integer not null,
  revenue bigint not null,
  store_count integer not null,
  customer_count integer,
  coupon_amount bigint,
  cancel_count integer,
  cancel_customer integer,
  cancel_owner integer,
  cancel_other integer,
  uploaded_at timestamptz not null default now()
);

-- ============================================================
-- 13. 매장별 기간 비교 함수 — 홈 화면의 "주문이 줄어든 기존 매장" 표용. 비교 기간(p_prev_*)에
--     주문이 있었던 매장마다 비교 기간과 이번 기간(p_from~p_to)의 주문 수·매출을 jsonb 배열로
--     돌려준다 (src/lib/data.ts getStoreCompare). 같은 조건으로 비교하려고 이번 기간 값은
--     "비교 기간에 그 매장 주문이 있었던 배달앱"만 더한다 — 배민 동의가 새로 들어와 한쪽
--     앱 데이터가 갑자기 생긴 매장이 늘어난 것처럼 보이지 않게.
-- ============================================================
create or replace function get_store_compare(p_from date, p_to date, p_prev_from date, p_prev_to date, p_channel text default null)
returns jsonb
language sql
stable
as $$
with prev as (
  select store_name, channel, sum(order_count) as orders, sum(total_revenue) as revenue
  from store_daily_stats
  where sale_date between p_prev_from and p_prev_to
    and (p_channel is null or channel = p_channel)
  group by store_name, channel
),
cur as (
  select store_name, channel, sum(order_count) as orders, sum(total_revenue) as revenue
  from store_daily_stats
  where sale_date between p_from and p_to
    and (p_channel is null or channel = p_channel)
  group by store_name, channel
),
per_store as (
  select p.store_name,
         sum(p.orders) as prev_orders, sum(p.revenue) as prev_revenue,
         coalesce(sum(c.orders), 0) as orders, coalesce(sum(c.revenue), 0) as revenue
  from prev p
  left join cur c on c.store_name = p.store_name and c.channel = p.channel
  group by p.store_name
)
select coalesce(jsonb_agg(jsonb_build_object(
  'storeName', store_name,
  'prevOrders', prev_orders, 'prevRevenue', prev_revenue,
  'orders', orders, 'revenue', revenue
)), '[]'::jsonb)
from per_store;
$$;
