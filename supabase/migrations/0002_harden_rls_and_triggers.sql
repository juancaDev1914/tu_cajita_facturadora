-- 0002 - Endurecimiento posterior al esquema inicial (aplicada en Supabase)
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- Políticas separadas por acción (evita múltiples políticas permisivas en SELECT)
drop policy if exists products_manage_admin on public.products;
create policy products_insert_admin on public.products for insert to authenticated with check ((select private.is_business_admin(business_id)));
create policy products_update_admin on public.products for update to authenticated using ((select private.is_business_admin(business_id))) with check ((select private.is_business_admin(business_id)));
create policy products_delete_admin on public.products for delete to authenticated using ((select private.is_business_admin(business_id)));

drop policy if exists sale_items_manage_admin on public.sale_items;
create policy sale_items_update_admin on public.sale_items for update to authenticated using ((select private.is_business_admin(business_id))) with check ((select private.is_business_admin(business_id)));
create policy sale_items_delete_admin on public.sale_items for delete to authenticated using ((select private.is_business_admin(business_id)));

drop policy if exists stock_entries_manage_admin on public.stock_entries;
create policy stock_entries_insert_admin on public.stock_entries for insert to authenticated with check ((select private.is_business_admin(business_id)));
create policy stock_entries_update_admin on public.stock_entries for update to authenticated using ((select private.is_business_admin(business_id))) with check ((select private.is_business_admin(business_id)));
create policy stock_entries_delete_admin on public.stock_entries for delete to authenticated using ((select private.is_business_admin(business_id)));

drop policy if exists stock_entry_lines_manage_admin on public.stock_entry_lines;
create policy stock_entry_lines_insert_admin on public.stock_entry_lines for insert to authenticated with check ((select private.is_business_admin(business_id)));
create policy stock_entry_lines_update_admin on public.stock_entry_lines for update to authenticated using ((select private.is_business_admin(business_id))) with check ((select private.is_business_admin(business_id)));
create policy stock_entry_lines_delete_admin on public.stock_entry_lines for delete to authenticated using ((select private.is_business_admin(business_id)));

drop policy if exists debts_manage_admin on public.debts;
create policy debts_insert_admin on public.debts for insert to authenticated with check ((select private.is_business_admin(business_id)));
create policy debts_update_admin on public.debts for update to authenticated using ((select private.is_business_admin(business_id))) with check ((select private.is_business_admin(business_id)));
create policy debts_delete_admin on public.debts for delete to authenticated using ((select private.is_business_admin(business_id)));

drop policy if exists debt_payments_manage_admin on public.debt_payments;
create policy debt_payments_insert_admin on public.debt_payments for insert to authenticated with check ((select private.is_business_admin(business_id)));
create policy debt_payments_update_admin on public.debt_payments for update to authenticated using ((select private.is_business_admin(business_id))) with check ((select private.is_business_admin(business_id)));
create policy debt_payments_delete_admin on public.debt_payments for delete to authenticated using ((select private.is_business_admin(business_id)));

drop policy if exists payrolls_manage_admin on public.payrolls;
create policy payrolls_insert_admin on public.payrolls for insert to authenticated with check ((select private.is_business_admin(business_id)));
create policy payrolls_update_admin on public.payrolls for update to authenticated using ((select private.is_business_admin(business_id))) with check ((select private.is_business_admin(business_id)));
create policy payrolls_delete_admin on public.payrolls for delete to authenticated using ((select private.is_business_admin(business_id)));
