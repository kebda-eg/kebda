create extension if not exists pgcrypto;

create sequence if not exists public.order_number_seq;

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name_ar text not null unique check (length(btrim(name_ar)) between 1 and 120),
  sort_order integer not null default 0 check (sort_order >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id),
  name_ar text not null check (length(btrim(name_ar)) between 1 and 160),
  description_ar text not null default '',
  price_minor bigint not null check (price_minor >= 0),
  image_url text not null default '',
  is_available boolean not null default true,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now()
);

create index if not exists products_category_sort_idx
  on public.products (category_id, sort_order, name_ar);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(btrim(full_name)) between 2 and 150),
  phone text not null check (phone ~ '^0(1[0125][0-9]{8}|[2-9][0-9]{7,9})$'),
  address text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists customers_phone_idx on public.customers (phone);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_id uuid not null references public.customers(id),
  fulfillment text not null check (fulfillment in ('delivery', 'pickup')),
  payment_method text not null check (payment_method in ('cash', 'transfer')),
  transfer_reference text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'completed', 'cancelled')),
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  delivery_fee_minor bigint not null default 0 check (delivery_fee_minor >= 0),
  total_minor bigint not null check (total_minor = subtotal_minor + delivery_fee_minor),
  delivery_address text not null default '',
  delivery_area text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_status_created_at_idx on public.orders (status, created_at desc);
create index if not exists orders_customer_id_idx on public.orders (customer_id);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity integer not null check (quantity between 1 and 20),
  unit_price_minor bigint not null check (unit_price_minor >= 0)
);

create index if not exists order_items_order_id_idx on public.order_items (order_id);

create table if not exists public.settings (
  key text primary key check (length(btrim(key)) between 1 and 100),
  value text
);

create table if not exists public.staff_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null,
  role_name text not null check (role_name in ('owner', 'manager', 'staff')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index if not exists staff_roles_email_lower_unique
  on public.staff_roles (lower(email));

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.settings enable row level security;
alter table public.staff_roles enable row level security;

revoke all on public.categories, public.products, public.customers, public.orders,
  public.order_items, public.settings, public.staff_roles from public, anon, authenticated;
grant all on public.categories, public.products, public.customers, public.orders,
  public.order_items, public.settings, public.staff_roles to service_role;
revoke all on sequence public.order_number_seq from public, anon, authenticated;
grant usage, select on sequence public.order_number_seq to service_role;

create or replace function public.create_order(p_payload jsonb)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_customer_name text;
  v_phone text;
  v_fulfillment text;
  v_payment_method text;
  v_transfer_reference text;
  v_address text;
  v_area text;
  v_items jsonb;
  v_normalized_items jsonb;
  v_settings_value text;
  v_areas jsonb;
  v_fee numeric;
  v_delivery_fee_minor bigint := 0;
  v_subtotal_minor bigint := 0;
  v_order_id uuid;
  v_customer_id uuid;
  v_order_number text;
  v_item_count integer;
begin
  if jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'بيانات الطلب غير صالحة.';
  end if;

  v_customer_name := btrim(coalesce(p_payload->>'customerName', ''));
  v_phone := btrim(coalesce(p_payload->>'phone', ''));
  v_fulfillment := p_payload->>'fulfillment';
  v_payment_method := p_payload->>'paymentMethod';
  v_transfer_reference := btrim(coalesce(p_payload->>'transferReference', ''));
  v_address := btrim(coalesce(p_payload->>'address', ''));
  v_area := btrim(coalesce(p_payload->>'area', ''));
  v_items := p_payload->'items';

  if length(v_customer_name) not between 2 and 150
    or v_phone !~ '^0(1[0125][0-9]{8}|[2-9][0-9]{7,9})$'
    or v_fulfillment not in ('delivery', 'pickup')
    or v_payment_method not in ('cash', 'transfer')
    or (v_fulfillment = 'delivery' and (v_address = '' or length(v_address) > 500 or v_area = ''))
    or length(v_transfer_reference) > 100 then
    raise exception using errcode = '22023', message = 'يرجى مراجعة بيانات الطلب.';
  end if;

  if jsonb_typeof(v_items) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'قائمة الأصناف غير صالحة.';
  end if;
  if jsonb_array_length(v_items) not between 1 and 50 then
    raise exception using errcode = '22023', message = 'قائمة الأصناف غير صالحة.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(v_items) as entry(value)
    where jsonb_typeof(value) <> 'object'
      or jsonb_typeof(value->'productId') <> 'string'
      or (value->>'productId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(value->'quantity') <> 'number'
      or (value->>'quantity') !~ '^[0-9]+$'
  ) then
    raise exception using errcode = '22023', message = 'قائمة الأصناف غير صالحة.';
  end if;

  select jsonb_agg(jsonb_build_object('productId', grouped.product_id, 'quantity', grouped.quantity))
  into v_normalized_items
  from (
    select items."productId" as product_id, sum(items.quantity)::integer as quantity
    from jsonb_to_recordset(v_items) as items("productId" uuid, quantity integer)
    group by items."productId"
  ) as grouped;

  if exists (
    select 1
    from jsonb_to_recordset(v_normalized_items) as items("productId" uuid, quantity integer)
    where items.quantity not between 1 and 20
  ) then
    raise exception using errcode = '22023', message = 'كمية أحد الأصناف غير صالحة.';
  end if;

  select count(*) into v_item_count from jsonb_array_elements(v_normalized_items);

  perform products.id
  from public.products
  join jsonb_to_recordset(v_normalized_items) as items("productId" uuid, quantity integer)
    on items."productId" = products.id
  where products.is_available
  for share of products;

  select count(*), coalesce(sum(products.price_minor * items.quantity), 0)
  into v_item_count, v_subtotal_minor
  from public.products
  join jsonb_to_recordset(v_normalized_items) as items("productId" uuid, quantity integer)
    on items."productId" = products.id
  where products.is_available;

  if v_item_count <> jsonb_array_length(v_normalized_items) then
    raise exception using errcode = 'P0001', message = 'بعض الأصناف لم تعد متاحة. حدّث القائمة وحاول مرة أخرى.';
  end if;
  if v_subtotal_minor <= 0 then
    raise exception using errcode = '22023', message = 'إجمالي الطلب غير صالح.';
  end if;

  if v_fulfillment = 'delivery' then
    select value into v_settings_value from public.settings where key = 'deliveryAreas';
    if v_settings_value is null then
      raise exception using errcode = 'P0001', message = 'التوصيل غير متاح حاليًا.';
    end if;

    begin
      v_areas := v_settings_value::jsonb;
    exception when invalid_text_representation then
      raise exception using errcode = 'P0001', message = 'التوصيل غير متاح حاليًا.';
    end;

    if jsonb_typeof(v_areas) is distinct from 'array' then
      raise exception using errcode = 'P0001', message = 'التوصيل غير متاح حاليًا.';
    end if;

    if exists (
      select 1 from jsonb_array_elements(v_areas) as entry(value)
      where jsonb_typeof(value) <> 'object'
        or jsonb_typeof(value->'name') <> 'string'
        or btrim(coalesce(value->>'name', '')) = ''
        or jsonb_typeof(value->'fee') <> 'number'
    ) then
      raise exception using errcode = 'P0001', message = 'التوصيل غير متاح حاليًا.';
    end if;

    select (value->>'fee')::numeric into v_fee
    from jsonb_array_elements(v_areas) as entry(value)
    where lower(btrim(value->>'name')) = lower(v_area)
    limit 1;

    if not found or v_fee < 0 or v_fee > 999999 then
      raise exception using errcode = 'P0001', message = 'منطقة التوصيل غير متاحة.';
    end if;

    v_delivery_fee_minor := round(v_fee * 100)::bigint;
  end if;

  if v_payment_method = 'transfer' then
    select value into v_settings_value from public.settings where key = 'transferInstructions';
    if coalesce(btrim(v_settings_value), '') = '' then
      raise exception using errcode = 'P0001', message = 'الدفع بالتحويل غير متاح حاليًا.';
    end if;
  end if;

  insert into public.customers (full_name, phone, address)
  values (v_customer_name, v_phone, case when v_fulfillment = 'delivery' then v_address else '' end)
  returning id into v_customer_id;

  v_order_number := 'KE-' || lpad(nextval('public.order_number_seq')::text, 8, '0');

  insert into public.orders (
    order_number, customer_id, fulfillment, payment_method, transfer_reference,
    subtotal_minor, delivery_fee_minor, total_minor, delivery_address, delivery_area
  )
  values (
    v_order_number, v_customer_id, v_fulfillment, v_payment_method, v_transfer_reference,
    v_subtotal_minor, v_delivery_fee_minor, v_subtotal_minor + v_delivery_fee_minor,
    case when v_fulfillment = 'delivery' then v_address else '' end,
    case when v_fulfillment = 'delivery' then v_area else '' end
  )
  returning id into v_order_id;

  insert into public.order_items (order_id, product_id, quantity, unit_price_minor)
  select v_order_id, products.id, items.quantity, products.price_minor
  from public.products
  join jsonb_to_recordset(v_normalized_items) as items("productId" uuid, quantity integer)
    on items."productId" = products.id
  where products.is_available;

  return jsonb_build_object(
    'orderId', v_order_id,
    'orderNumber', v_order_number,
    'subtotal', v_subtotal_minor / 100.0,
    'deliveryFee', v_delivery_fee_minor / 100.0,
    'total', (v_subtotal_minor + v_delivery_fee_minor) / 100.0,
    'status', 'pending'
  );
end;
$$;

create or replace function public.lookup_order(p_order_number text, p_phone text)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'orderNumber', orders.order_number,
    'status', orders.status,
    'total', orders.total_minor / 100.0,
    'fulfillment', orders.fulfillment,
    'createdAt', orders.created_at
  )
  from public.orders
  join public.customers on customers.id = orders.customer_id
  where orders.order_number = p_order_number and customers.phone = p_phone
  limit 1;
$$;

create or replace function public.admin_orders(p_status text, p_search text)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', orders.id,
    'orderNumber', orders.order_number,
    'customerName', customers.full_name,
    'phone', customers.phone,
    'fulfillment', orders.fulfillment,
    'paymentMethod', orders.payment_method,
    'transferReference', orders.transfer_reference,
    'status', orders.status,
    'subtotal', orders.subtotal_minor / 100.0,
    'deliveryFee', orders.delivery_fee_minor / 100.0,
    'total', orders.total_minor / 100.0,
    'address', orders.delivery_address,
    'area', orders.delivery_area,
    'createdAt', orders.created_at,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', products.name_ar,
        'quantity', order_items.quantity,
        'unitPrice', order_items.unit_price_minor / 100.0
      ) order by products.name_ar)
      from public.order_items
      join public.products on products.id = order_items.product_id
      where order_items.order_id = orders.id
    ), '[]'::jsonb)
  ) order by orders.created_at desc), '[]'::jsonb)
  from public.orders
  join public.customers on customers.id = orders.customer_id
  where (p_status is null or orders.status = p_status)
    and (p_search is null
      or orders.order_number ilike '%' || p_search || '%'
      or customers.full_name ilike '%' || p_search || '%'
      or customers.phone ilike '%' || p_search || '%');
$$;

create or replace function public.admin_customers(p_search text)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', customers.id,
    'name', customers.full_name,
    'phone', customers.phone,
    'address', customers.address,
    'createdAt', customers.created_at,
    'orderCount', customers.order_count,
    'totalSpent', customers.total_spent,
    'lastOrderAt', customers.last_order_at
  ) order by customers.last_order_at desc nulls last), '[]'::jsonb)
  from (
    select customers.id, customers.full_name, customers.phone, customers.address,
      customers.created_at,
      count(orders.id)::integer as order_count,
      coalesce(sum(orders.total_minor) filter (where orders.status <> 'cancelled'), 0) / 100.0 as total_spent,
      max(orders.created_at) as last_order_at
    from public.customers
    left join public.orders on orders.customer_id = customers.id
    where p_search is null
      or customers.full_name ilike '%' || p_search || '%'
      or customers.phone ilike '%' || p_search || '%'
    group by customers.id, customers.created_at
  ) as customers;
$$;

create or replace function public.admin_sales(p_from date, p_to date, p_status text)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'orderCount', count(orders.id),
    'total', coalesce(sum(orders.total_minor), 0) / 100.0,
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', daily.day,
        'orderCount', daily.orders_count,
        'total', daily.total_sales
      ) order by daily.day)
      from (
        select orders.created_at::date as day,
          count(*)::integer as orders_count,
          sum(orders.total_minor) / 100.0 as total_sales
        from public.orders
        where (p_from is null or orders.created_at::date >= p_from)
          and (p_to is null or orders.created_at::date <= p_to)
          and (p_status is null or orders.status = p_status)
        group by orders.created_at::date
      ) as daily
    ), '[]'::jsonb)
  )
  from public.orders
  where (p_from is null or orders.created_at::date >= p_from)
    and (p_to is null or orders.created_at::date <= p_to)
    and (p_status is null or orders.status = p_status);
$$;

create or replace function public.save_product(
  p_id uuid,
  p_name text,
  p_description text,
  p_category text,
  p_price_minor bigint,
  p_image_url text,
  p_available boolean,
  p_sort_order integer
)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_category_id uuid;
  v_product_id uuid;
begin
  if length(btrim(coalesce(p_name, ''))) not between 1 and 160
    or length(coalesce(p_description, '')) > 1000
    or length(btrim(coalesce(p_category, ''))) not between 1 and 120
    or p_price_minor < 0
    or length(coalesce(p_image_url, '')) > 1000
    or p_available is null
    or p_sort_order < 0 then
    raise exception using errcode = '22023', message = 'بيانات الصنف غير صالحة.';
  end if;

  insert into public.categories (name_ar)
  values (btrim(p_category))
  on conflict (name_ar) do update set is_active = true
  returning id into v_category_id;

  if p_id is null then
    insert into public.products (category_id, name_ar, description_ar, price_minor, image_url, is_available, sort_order)
    values (v_category_id, btrim(p_name), coalesce(p_description, ''), p_price_minor, coalesce(p_image_url, ''), p_available, p_sort_order)
    returning id into v_product_id;
  else
    update public.products
    set category_id = v_category_id,
      name_ar = btrim(p_name),
      description_ar = coalesce(p_description, ''),
      price_minor = p_price_minor,
      image_url = coalesce(p_image_url, ''),
      is_available = p_available,
      sort_order = p_sort_order
    where id = p_id
    returning id into v_product_id;
    if not found then
      raise exception using errcode = 'P0002', message = 'الصنف غير موجود.';
    end if;
  end if;

  return v_product_id;
end;
$$;

revoke all on function public.create_order(jsonb) from public, anon, authenticated;
revoke all on function public.lookup_order(text, text) from public, anon, authenticated;
revoke all on function public.admin_orders(text, text) from public, anon, authenticated;
revoke all on function public.admin_customers(text) from public, anon, authenticated;
revoke all on function public.admin_sales(date, date, text) from public, anon, authenticated;
revoke all on function public.save_product(uuid, text, text, text, bigint, text, boolean, integer) from public, anon, authenticated;
grant execute on function public.create_order(jsonb) to service_role;
grant execute on function public.lookup_order(text, text) to service_role;
grant execute on function public.admin_orders(text, text) to service_role;
grant execute on function public.admin_customers(text) to service_role;
grant execute on function public.admin_sales(date, date, text) to service_role;
grant execute on function public.save_product(uuid, text, text, text, bigint, text, boolean, integer) to service_role;
