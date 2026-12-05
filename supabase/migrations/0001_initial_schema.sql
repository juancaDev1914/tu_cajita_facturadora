-- ============================================================================
-- Tu Cajita Facturadora - Esquema Multi-Tenant en Supabase (PostgreSQL)
-- Aplicando supabase-postgres-best-practices:
--   - UUID / bigint apropiados, numeric(12,2) para dinero, timestamptz
--   - Índices en todas las claves foráneas y columnas usadas en RLS
--   - Row Level Security (RLS) habilitado y forzado en todas las tablas
--   - Funciones helper en esquema `private` con `(select auth.uid())`
--   - RPCs atómicas para crear negocio y registrar ventas sin race conditions
-- ============================================================================

create extension if not exists pgcrypto;

-- Esquema privado no expuesto por PostgREST
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ----------------------------------------------------------------------------
-- 1. Perfiles de usuario (1:1 con auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = id);

create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Trigger para crear perfil automáticamente al registrarse en Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.email, '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. Negocios (Tenants) y Miembros (RBAC por negocio)
-- ----------------------------------------------------------------------------
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  name text not null check (char_length(trim(name)) > 0),
  business_type text not null default 'tienda',
  tax_id text not null default '',
  address text not null default '',
  phone text not null default '',
  currency text not null default 'COP',
  ticket_footer text not null default 'Gracias por su compra!',
  payment_methods jsonb not null default '[{"id":"efectivo","label":"Efectivo"},{"id":"tarjeta","label":"Tarjeta"},{"id":"transferencia","label":"Transferencia"},{"id":"nequi","label":"Nequi / Daviplata"}]'::jsonb,
  cash_drawer_ids text[] not null default array['efectivo'],
  require_open_cash boolean not null default true,
  default_opening_cash numeric(12,2) not null default 0 check (default_opening_cash >= 0),
  sale_types jsonb not null default '[{"id":"mostrador","label":"Mostrador"}]'::jsonb,
  payroll_period text not null default 'mes' check (payroll_period in ('dia', 'semana', 'quincena', 'mes')),
  modules text[] not null default array['pos', 'caja', 'inventario', 'historial', 'reportes', 'dashboard', 'deudas', 'nomina', 'usuarios'],
  next_invoice bigint not null default 1 check (next_invoice >= 1),
  setup_completed boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists businesses_owner_id_idx on public.businesses (owner_id);

create table if not exists public.business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  invited_email text,
  display_name text not null check (char_length(trim(display_name)) > 0),
  role text not null check (role in ('admin', 'vendedor')),
  active boolean not null default true,
  base_salary numeric(12,2) not null default 0 check (base_salary >= 0),
  commission_pct numeric(5,2) not null default 0 check (commission_pct >= 0 and commission_pct <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_members_business_id_idx on public.business_members (business_id);
create index if not exists business_members_user_id_idx on public.business_members (user_id);
create unique index if not exists business_members_unique_user_idx
  on public.business_members (business_id, user_id)
  where user_id is not null;

-- Funciones helper de autorización (en esquema `private`)
create or replace function private.is_business_member(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.business_members bm
    where bm.business_id = p_business_id
      and bm.user_id = (select auth.uid())
      and bm.active = true
  );
$$;

create or replace function private.is_business_admin(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.business_members bm
    where bm.business_id = p_business_id
      and bm.user_id = (select auth.uid())
      and bm.role = 'admin'
      and bm.active = true
  );
$$;

revoke all on function private.is_business_member(uuid) from public, anon;
grant execute on function private.is_business_member(uuid) to authenticated;

revoke all on function private.is_business_admin(uuid) from public, anon;
grant execute on function private.is_business_admin(uuid) to authenticated;

alter table public.businesses enable row level security;
alter table public.businesses force row level security;

create policy businesses_select_member on public.businesses
  for select to authenticated
  using ((select private.is_business_member(id)) or owner_id = (select auth.uid()));

create policy businesses_insert_owner on public.businesses
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy businesses_update_admin on public.businesses
  for update to authenticated
  using ((select private.is_business_admin(id)))
  with check ((select private.is_business_admin(id)));

create policy businesses_delete_owner on public.businesses
  for delete to authenticated
  using (owner_id = (select auth.uid()));

alter table public.business_members enable row level security;
alter table public.business_members force row level security;

create policy business_members_select_member on public.business_members
  for select to authenticated
  using ((select private.is_business_member(business_id)));

create policy business_members_insert_admin on public.business_members
  for insert to authenticated
  with check ((select private.is_business_admin(business_id)));

create policy business_members_update_admin on public.business_members
  for update to authenticated
  using ((select private.is_business_admin(business_id)))
  with check ((select private.is_business_admin(business_id)));

create policy business_members_delete_admin on public.business_members
  for delete to authenticated
  using ((select private.is_business_admin(business_id)) and user_id is distinct from (select auth.uid()));

-- ----------------------------------------------------------------------------
-- 3. Productos / Inventario
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  code text not null default '',
  name text not null check (char_length(trim(name)) > 0),
  emoji text not null default '📦',
  category text not null default 'General',
  price numeric(12,2) not null check (price >= 0),
  cost numeric(12,2) not null default 0 check (cost >= 0),
  stock integer not null default 0 check (stock >= 0),
  min_stock integer not null default 0 check (min_stock >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_business_id_idx on public.products (business_id);
create index if not exists products_business_category_idx on public.products (business_id, category);

alter table public.products enable row level security;
alter table public.products force row level security;

create policy products_select_member on public.products
  for select to authenticated
  using ((select private.is_business_member(business_id)));

create policy products_manage_admin on public.products
  for all to authenticated
  using ((select private.is_business_admin(business_id)))
  with check ((select private.is_business_admin(business_id)));

-- ----------------------------------------------------------------------------
-- 4. Apertura y Cierre de Caja
-- ----------------------------------------------------------------------------
create table if not exists public.cash_sessions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  opened_by uuid references auth.users(id) on delete set null,
  opened_by_name text not null default '',
  opening_cash numeric(12,2) not null default 0 check (opening_cash >= 0),
  closed_at timestamptz,
  closed_by uuid references auth.users(id) on delete set null,
  closed_by_name text,
  counted_cash numeric(12,2) check (counted_cash is null or counted_cash >= 0),
  withdrawals numeric(12,2) not null default 0 check (withdrawals >= 0),
  other_income numeric(12,2) not null default 0 check (other_income >= 0),
  next_opening_cash numeric(12,2) not null default 0 check (next_opening_cash >= 0),
  delivered_cash numeric(12,2),
  difference numeric(12,2),
  receivables_count integer not null default 0,
  receivables_amount numeric(12,2) not null default 0,
  note text not null default '',
  summary jsonb,
  created_at timestamptz not null default now()
);

create index if not exists cash_sessions_business_id_idx on public.cash_sessions (business_id, opened_at desc);
create index if not exists cash_sessions_opened_by_idx on public.cash_sessions (opened_by);
create index if not exists cash_sessions_closed_by_idx on public.cash_sessions (closed_by);
-- Garantiza máximo UNA caja abierta por negocio
create unique index if not exists cash_sessions_one_open_idx
  on public.cash_sessions (business_id)
  where status = 'open';

alter table public.cash_sessions enable row level security;
alter table public.cash_sessions force row level security;

create policy cash_sessions_select_member on public.cash_sessions
  for select to authenticated
  using ((select private.is_business_member(business_id)));

create policy cash_sessions_insert_member on public.cash_sessions
  for insert to authenticated
  with check ((select private.is_business_member(business_id)));

create policy cash_sessions_update_member on public.cash_sessions
  for update to authenticated
  using ((select private.is_business_member(business_id)))
  with check ((select private.is_business_member(business_id)));

create policy cash_sessions_delete_admin on public.cash_sessions
  for delete to authenticated
  using ((select private.is_business_admin(business_id)));

-- ----------------------------------------------------------------------------
-- 5. Ventas e Ítems de Venta
-- ----------------------------------------------------------------------------
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  session_id uuid references public.cash_sessions(id) on delete set null,
  cashier_id uuid references auth.users(id) on delete set null,
  cashier_name text not null default '',
  invoice_number bigint not null check (invoice_number >= 1),
  customer_name text not null default '',
  sale_type text not null default 'mostrador',
  status text not null default 'completada' check (status in ('completada', 'pendiente', 'anulada')),
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_pct numeric(5,2) not null default 0 check (discount_pct >= 0 and discount_pct <= 100),
  total numeric(12,2) not null default 0 check (total >= 0),
  payment_method text,
  received numeric(12,2) check (received is null or received >= 0),
  change_amount numeric(12,2) check (change_amount is null or change_amount >= 0),
  e_invoice jsonb,
  void_reason text,
  pending_since timestamptz,
  paid_at timestamptz,
  annulled_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists sales_business_invoice_uidx on public.sales (business_id, invoice_number);
create index if not exists sales_business_created_idx on public.sales (business_id, created_at desc);
create index if not exists sales_session_id_idx on public.sales (session_id);
create index if not exists sales_cashier_id_idx on public.sales (cashier_id);

alter table public.sales enable row level security;
alter table public.sales force row level security;

create policy sales_select_member on public.sales
  for select to authenticated
  using ((select private.is_business_member(business_id)));

create policy sales_insert_member on public.sales
  for insert to authenticated
  with check ((select private.is_business_member(business_id)));

-- Solo admins pueden anular ventas completadas; miembros pueden cobrar pendientes
create policy sales_update_member on public.sales
  for update to authenticated
  using ((select private.is_business_member(business_id)))
  with check (
    (select private.is_business_admin(business_id))
    or status <> 'anulada'
  );

create policy sales_delete_admin on public.sales
  for delete to authenticated
  using ((select private.is_business_admin(business_id)));

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_code text not null default '',
  product_name text not null,
  emoji text not null default '📦',
  unit_price numeric(12,2) not null check (unit_price >= 0),
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
  qty integer not null check (qty > 0),
  line_total numeric(12,2) generated always as (unit_price * qty) stored
);

create index if not exists sale_items_business_id_idx on public.sale_items (business_id);
create index if not exists sale_items_sale_id_idx on public.sale_items (sale_id);
create index if not exists sale_items_product_id_idx on public.sale_items (product_id);

alter table public.sale_items enable row level security;
alter table public.sale_items force row level security;

create policy sale_items_select_member on public.sale_items
  for select to authenticated
  using ((select private.is_business_member(business_id)));

create policy sale_items_insert_member on public.sale_items
  for insert to authenticated
  with check ((select private.is_business_member(business_id)));

create policy sale_items_manage_admin on public.sale_items
  for all to authenticated
  using ((select private.is_business_admin(business_id)))
  with check ((select private.is_business_admin(business_id)));

-- ----------------------------------------------------------------------------
-- 6. Reabastecimiento (Entradas de mercadería)
-- ----------------------------------------------------------------------------
create table if not exists public.stock_entries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text not null default '',
  note text not null default '',
  total_units integer not null default 0 check (total_units >= 0),
  total_cost numeric(12,2) not null default 0 check (total_cost >= 0),
  created_at timestamptz not null default now()
);

create index if not exists stock_entries_business_id_idx on public.stock_entries (business_id, created_at desc);
create index if not exists stock_entries_created_by_idx on public.stock_entries (created_by);

alter table public.stock_entries enable row level security;
alter table public.stock_entries force row level security;

create policy stock_entries_select_member on public.stock_entries
  for select to authenticated
  using ((select private.is_business_member(business_id)));

create policy stock_entries_manage_admin on public.stock_entries
  for all to authenticated
  using ((select private.is_business_admin(business_id)))
  with check ((select private.is_business_admin(business_id)));

create table if not exists public.stock_entry_lines (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  entry_id uuid not null references public.stock_entries(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  qty integer not null check (qty > 0),
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0)
);

create index if not exists stock_entry_lines_business_id_idx on public.stock_entry_lines (business_id);
create index if not exists stock_entry_lines_entry_id_idx on public.stock_entry_lines (entry_id);
create index if not exists stock_entry_lines_product_id_idx on public.stock_entry_lines (product_id);

alter table public.stock_entry_lines enable row level security;
alter table public.stock_entry_lines force row level security;

create policy stock_entry_lines_select_member on public.stock_entry_lines
  for select to authenticated
  using ((select private.is_business_member(business_id)));

create policy stock_entry_lines_manage_admin on public.stock_entry_lines
  for all to authenticated
  using ((select private.is_business_admin(business_id)))
  with check ((select private.is_business_admin(business_id)));

-- ----------------------------------------------------------------------------
-- 7. Deudas (Cuentas por cobrar / pagar) y Abonos
-- ----------------------------------------------------------------------------
create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  type text not null check (type in ('cobrar', 'pagar')),
  description text not null,
  customer_name text not null default '',
  amount numeric(12,2) not null check (amount > 0),
  due_date date,
  status text not null default 'pendiente' check (status in ('pendiente', 'pagada')),
  source text not null default 'manual',
  closing_id uuid references public.cash_sessions(id) on delete set null,
  sale_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists debts_business_id_idx on public.debts (business_id, status);
create index if not exists debts_closing_id_idx on public.debts (closing_id);

alter table public.debts enable row level security;
alter table public.debts force row level security;

create policy debts_select_member on public.debts
  for select to authenticated
  using ((select private.is_business_member(business_id)));

create policy debts_manage_admin on public.debts
  for all to authenticated
  using ((select private.is_business_admin(business_id)))
  with check ((select private.is_business_admin(business_id)));

create table if not exists public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  debt_id uuid not null references public.debts(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  paid_at timestamptz not null default now(),
  note text not null default '',
  created_by uuid references auth.users(id) on delete set null
);

create index if not exists debt_payments_business_id_idx on public.debt_payments (business_id);
create index if not exists debt_payments_debt_id_idx on public.debt_payments (debt_id);
create index if not exists debt_payments_created_by_idx on public.debt_payments (created_by);

alter table public.debt_payments enable row level security;
alter table public.debt_payments force row level security;

create policy debt_payments_select_member on public.debt_payments
  for select to authenticated
  using ((select private.is_business_member(business_id)));

create policy debt_payments_manage_admin on public.debt_payments
  for all to authenticated
  using ((select private.is_business_admin(business_id)))
  with check ((select private.is_business_admin(business_id)));

-- ----------------------------------------------------------------------------
-- 8. Nómina
-- ----------------------------------------------------------------------------
create table if not exists public.payrolls (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  member_id uuid not null references public.business_members(id) on delete cascade,
  period_key text not null,
  base_salary numeric(12,2) not null default 0 check (base_salary >= 0),
  commission_amount numeric(12,2) not null default 0 check (commission_amount >= 0),
  total_paid numeric(12,2) not null default 0 check (total_paid >= 0),
  paid_at timestamptz not null default now(),
  note text not null default ''
);

create unique index if not exists payrolls_unique_period_idx
  on public.payrolls (business_id, member_id, period_key);
create index if not exists payrolls_member_id_idx on public.payrolls (member_id);

alter table public.payrolls enable row level security;
alter table public.payrolls force row level security;

create policy payrolls_select_member on public.payrolls
  for select to authenticated
  using ((select private.is_business_member(business_id)));

create policy payrolls_manage_admin on public.payrolls
  for all to authenticated
  using ((select private.is_business_admin(business_id)))
  with check ((select private.is_business_admin(business_id)));

-- ----------------------------------------------------------------------------
-- 9. RPCs Atómicas (Crear Negocio y Registrar Venta con Stock Seguro)
-- ----------------------------------------------------------------------------
create or replace function public.create_business(
  p_name text,
  p_business_type text default 'tienda',
  p_tax_id text default '',
  p_address text default '',
  p_phone text default '',
  p_admin_display_name text default 'Administrador'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_business_id uuid;
begin
  if v_uid is null then
    raise exception 'Usuario no autenticado';
  end if;

  insert into public.businesses (owner_id, name, business_type, tax_id, address, phone, setup_completed)
  values (v_uid, trim(p_name), coalesce(p_business_type, 'tienda'), coalesce(p_tax_id, ''), coalesce(p_address, ''), coalesce(p_phone, ''), true)
  returning id into v_business_id;

  insert into public.business_members (business_id, user_id, display_name, role, active)
  values (v_business_id, v_uid, coalesce(nullif(trim(p_admin_display_name), ''), 'Administrador'), 'admin', true);

  return v_business_id;
end;
$$;

revoke all on function public.create_business(text, text, text, text, text, text) from public, anon;
grant execute on function public.create_business(text, text, text, text, text, text) to authenticated;

create or replace function public.create_sale(
  p_business_id uuid,
  p_session_id uuid,
  p_customer_name text,
  p_sale_type text,
  p_status text,
  p_discount_pct numeric,
  p_payment_method text,
  p_received numeric,
  p_items jsonb
)
returns public.sales
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_invoice bigint;
  v_item jsonb;
  v_prod record;
  v_qty integer;
  v_subtotal numeric(12,2) := 0;
  v_discount numeric(5,2) := greatest(0, least(100, coalesce(p_discount_pct, 0)));
  v_total numeric(12,2);
  v_change numeric(12,2);
  v_sale public.sales;
  v_cashier_name text;
begin
  if v_uid is null or not private.is_business_member(p_business_id) then
    raise exception 'No autorizado para facturar en este negocio';
  end if;

  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta debe tener al menos un producto';
  end if;

  select display_name into v_cashier_name
  from public.business_members
  where business_id = p_business_id and user_id = v_uid
  limit 1;

  -- Bloquea el negocio para asignar consecutivo de factura sin colisiones
  select next_invoice into v_invoice
  from public.businesses
  where id = p_business_id
  for update;

  update public.businesses
  set next_invoice = next_invoice + 1, updated_at = now()
  where id = p_business_id;

  -- Valida precios y stock desde BD (nunca confiar en precios enviados por el cliente)
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'qty')::integer;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    select id, price, stock into v_prod
    from public.products
    where id = (v_item->>'product_id')::uuid
      and business_id = p_business_id
    for update;

    if not found then
      raise exception 'Producto no encontrado en este negocio';
    end if;

    if v_prod.stock < v_qty then
      raise exception 'Stock insuficiente para el producto %', v_prod.id;
    end if;

    v_subtotal := v_subtotal + (v_prod.price * v_qty);
  end loop;

  v_total := round(v_subtotal * (100 - v_discount) / 100.0, 2);
  v_change := case
    when p_status = 'completada' and p_received is not null then greatest(0, p_received - v_total)
    else null
  end;

  insert into public.sales (
    business_id, session_id, cashier_id, cashier_name, invoice_number,
    customer_name, sale_type, status, subtotal, discount_pct, total,
    payment_method, received, change_amount,
    pending_since, paid_at
  )
  values (
    p_business_id,
    p_session_id,
    v_uid,
    coalesce(v_cashier_name, ''),
    v_invoice,
    coalesce(trim(p_customer_name), ''),
    coalesce(nullif(trim(p_sale_type), ''), 'mostrador'),
    case when p_status = 'pendiente' then 'pendiente' else 'completada' end,
    v_subtotal,
    v_discount,
    v_total,
    case when p_status = 'pendiente' then null else p_payment_method end,
    case when p_status = 'pendiente' then null else greatest(coalesce(p_received, v_total), v_total) end,
    v_change,
    case when p_status = 'pendiente' then now() else null end,
    case when p_status = 'pendiente' then null else now() end
  )
  returning * into v_sale;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'qty')::integer;
    select id, code, name, emoji, price, cost into v_prod
    from public.products
    where id = (v_item->>'product_id')::uuid
      and business_id = p_business_id;

    insert into public.sale_items (
      business_id, sale_id, product_id, product_code, product_name, emoji, unit_price, unit_cost, qty
    )
    values (
      p_business_id, v_sale.id, v_prod.id, v_prod.code, v_prod.name, v_prod.emoji, v_prod.price, v_prod.cost, v_qty
    );

    update public.products
    set stock = stock - v_qty, updated_at = now()
    where id = v_prod.id;
  end loop;

  return v_sale;
end;
$$;

revoke all on function public.create_sale(uuid, uuid, text, text, text, numeric, text, numeric, jsonb) from public, anon;
grant execute on function public.create_sale(uuid, uuid, text, text, text, numeric, text, numeric, jsonb) to authenticated;
