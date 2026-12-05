-- ============================================================================
-- 0005 - Habilitar Supabase Realtime (postgres_changes) en tablas del negocio
-- Permite que PC y teléfono reciban cambios en tiempo real al instante.
-- ============================================================================

do $$
declare
  tbl text;
  tables text[] := array[
    'businesses',
    'business_members',
    'products',
    'cash_sessions',
    'sales',
    'stock_entries',
    'debts',
    'payrolls'
  ];
begin
  foreach tbl in array tables
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;
