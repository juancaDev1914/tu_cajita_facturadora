-- ============================================================================
-- 0006 - Permitir inicio de sesión en Supabase usando nombre de usuario o correo
-- Resuelve un nombre de usuario (username o display_name) al correo de Auth.
-- ============================================================================

create or replace function public.resolve_login_email(p_identifier text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text := lower(trim(coalesce(p_identifier, '')));
  v_email text;
begin
  if v_clean = '' then
    return null;
  end if;

  if position('@' in v_clean) > 0 then
    return v_clean;
  end if;

  select coalesce(nullif(trim(m.invited_email), ''), u.email)
  into v_email
  from public.business_members m
  left join auth.users u on u.id = m.user_id
  where m.active = true
    and (
      lower(trim(coalesce(m.data->>'username', ''))) = v_clean
      or lower(trim(coalesce(m.display_name, ''))) = v_clean
    )
  order by m.created_at asc
  limit 1;

  return lower(trim(v_email));
end;
$$;

revoke all on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;
