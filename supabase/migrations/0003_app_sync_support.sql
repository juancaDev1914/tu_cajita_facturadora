-- ============================================================================
-- 0003 - Soporte para la sincronización de la app (offline-first -> Supabase)
--  * Columna `data jsonb` en cada tabla: copia fiel del objeto de la app, para
--    que nada se pierda al ir y volver de la nube. Las columnas normales siguen
--    sirviendo para consultas, reportes y restricciones.
--  * Stock: se ajusta con deltas atómicos (apply_stock_deltas) para que dos
--    cajeros vendiendo a la vez no se pisen el inventario.
--  * Consecutivo de factura: lo mantiene un trigger en el servidor.
--  * Vendedores: pueden registrar ventas, cobrar, abrir/cerrar caja y generar
--    cuentas por cobrar; NO pueden anular ventas ya cobradas.
-- ============================================================================

-- 1. Copia fiel de los objetos de la app
alter table public.businesses       add column if not exists data jsonb not null default '{}'::jsonb;
alter table public.business_members add column if not exists data jsonb not null default '{}'::jsonb;
alter table public.products         add column if not exists data jsonb not null default '{}'::jsonb;
alter table public.cash_sessions    add column if not exists data jsonb not null default '{}'::jsonb;
alter table public.sales            add column if not exists data jsonb not null default '{}'::jsonb;
alter table public.stock_entries    add column if not exists data jsonb not null default '{}'::jsonb;
alter table public.debts            add column if not exists data jsonb not null default '{}'::jsonb;
alter table public.payrolls         add column if not exists data jsonb not null default '{}'::jsonb;

-- Stock con decimales (productos a granel) sin romper la restricción >= 0
alter table public.products alter column stock type numeric(12,3);
alter table public.products alter column min_stock type numeric(12,3);

-- 2. Ajuste atómico de stock (deltas), seguro con varios cajeros a la vez
create or replace function public.apply_stock_deltas(p_business_id uuid, p_deltas jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
begin
  if (select auth.uid()) is null or not private.is_business_member(p_business_id) then
    raise exception 'No autorizado';
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_deltas, '[]'::jsonb))
  loop
    update public.products
    set stock = greatest(0, stock + coalesce((v_item->>'delta')::numeric, 0)),
        updated_at = now()
    where id = (v_item->>'id')::uuid
      and business_id = p_business_id;
  end loop;
end;
$$;

revoke all on function public.apply_stock_deltas(uuid, jsonb) from public, anon;
grant execute on function public.apply_stock_deltas(uuid, jsonb) to authenticated;

-- Reserva atómica de un número de factura (se usa si dos equipos chocan)
create or replace function public.reserve_invoice_number(p_business_id uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number bigint;
begin
  if (select auth.uid()) is null or not private.is_business_member(p_business_id) then
    raise exception 'No autorizado';
  end if;
  update public.businesses
  set next_invoice = greatest(
        next_invoice,
        coalesce((select max(invoice_number) + 1 from public.sales where business_id = p_business_id), 1)
      ) + 1,
      updated_at = now()
  where id = p_business_id
  returning next_invoice - 1 into v_number;
  return v_number;
end;
$$;

revoke all on function public.reserve_invoice_number(uuid) from public, anon;
grant execute on function public.reserve_invoice_number(uuid) to authenticated;

-- 3. El consecutivo de factura lo mantiene el servidor
create or replace function private.bump_next_invoice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.businesses
  set next_invoice = greatest(next_invoice, new.invoice_number + 1)
  where id = new.business_id;
  return new;
end;
$$;

drop trigger if exists sales_bump_next_invoice on public.sales;
create trigger sales_bump_next_invoice
  after insert or update of invoice_number on public.sales
  for each row execute function private.bump_next_invoice();

-- 4. Un vendedor no puede anular una venta ya cobrada (solo el admin)
create or replace function private.guard_sale_annul()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'anulada'
     and old.status = 'completada'
     and not private.is_business_admin(new.business_id) then
    raise exception 'Solo el administrador puede anular ventas cobradas';
  end if;
  return new;
end;
$$;

drop trigger if exists sales_guard_annul on public.sales;
create trigger sales_guard_annul
  before update on public.sales
  for each row execute function private.guard_sale_annul();

drop policy if exists sales_update_member on public.sales;
create policy sales_update_member on public.sales
  for update to authenticated
  using ((select private.is_business_member(business_id)))
  with check ((select private.is_business_member(business_id)));

-- 5. Ítems de venta: el cajero que edita una factura pendiente los reemplaza
drop policy if exists sale_items_insert_member on public.sale_items;
drop policy if exists sale_items_update_admin on public.sale_items;
drop policy if exists sale_items_delete_admin on public.sale_items;
create policy sale_items_insert_member on public.sale_items
  for insert to authenticated with check ((select private.is_business_member(business_id)));
create policy sale_items_update_member on public.sale_items
  for update to authenticated
  using ((select private.is_business_member(business_id)))
  with check ((select private.is_business_member(business_id)));
create policy sale_items_delete_member on public.sale_items
  for delete to authenticated using ((select private.is_business_member(business_id)));

-- 6. Cuentas por cobrar: el cierre de caja (también del vendedor) las crea y
--    el cobro de una factura fiada las descuenta o elimina.
drop policy if exists debts_insert_admin on public.debts;
drop policy if exists debts_update_admin on public.debts;
drop policy if exists debts_delete_admin on public.debts;
create policy debts_insert_member on public.debts
  for insert to authenticated with check ((select private.is_business_member(business_id)));
create policy debts_update_member on public.debts
  for update to authenticated
  using ((select private.is_business_member(business_id)))
  with check ((select private.is_business_member(business_id)));
create policy debts_delete_member on public.debts
  for delete to authenticated using ((select private.is_business_member(business_id)));

drop policy if exists debt_payments_insert_admin on public.debt_payments;
drop policy if exists debt_payments_update_admin on public.debt_payments;
drop policy if exists debt_payments_delete_admin on public.debt_payments;
create policy debt_payments_insert_member on public.debt_payments
  for insert to authenticated with check ((select private.is_business_member(business_id)));
create policy debt_payments_update_member on public.debt_payments
  for update to authenticated
  using ((select private.is_business_member(business_id)))
  with check ((select private.is_business_member(business_id)));
create policy debt_payments_delete_member on public.debt_payments
  for delete to authenticated using ((select private.is_business_member(business_id)));

-- 7. Los miembros ven su propia membresía aunque esté inactiva (para mostrar
--    "cuenta desactivada" en vez de "no tienes negocio")
drop policy if exists business_members_select_member on public.business_members;
create policy business_members_select_member on public.business_members
  for select to authenticated
  using ((select private.is_business_member(business_id)) or user_id = (select auth.uid()));
