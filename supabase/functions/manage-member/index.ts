// Edge Function: manage-member
// Crea, edita y elimina cuentas de vendedores/administradores de un negocio.
// Crear la cuenta de OTRA persona exige la clave de servicio, que nunca debe
// llegar al navegador: por eso vive aquí, en el servidor.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i
const ROLES = ['admin', 'vendedor']
const num = (v: unknown) => Math.max(0, Number(v) || 0)

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)

  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const authHeader = req.headers.get('Authorization') ?? ''

    // Quién llama (con su propio token, no con la clave de servicio)
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } })
    const { data: userData } = await userClient.auth.getUser()
    const caller = userData?.user
    if (!caller) return json({ error: 'Sesión inválida, vuelve a iniciar sesión' }, 401)

    const body = await req.json().catch(() => ({}))
    const action = String(body.action || '')
    const businessId = String(body.businessId || '')
    if (!businessId) return json({ error: 'Falta el negocio' }, 400)

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

    // Solo un administrador ACTIVO de ese negocio puede gestionar usuarios
    const { data: me } = await admin
      .from('business_members')
      .select('id')
      .eq('business_id', businessId)
      .eq('user_id', caller.id)
      .eq('role', 'admin')
      .eq('active', true)
      .maybeSingle()
    if (!me) return json({ error: 'Solo el administrador puede gestionar usuarios' }, 403)

    const activeAdmins = async () => {
      const { count } = await admin
        .from('business_members')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .eq('role', 'admin')
        .eq('active', true)
      return count ?? 0
    }

    const loadMember = async (memberId: string) => {
      const { data } = await admin
        .from('business_members')
        .select('*')
        .eq('id', memberId)
        .eq('business_id', businessId)
        .maybeSingle()
      return data
    }

    if (action === 'create') {
      const email = String(body.email || '').trim().toLowerCase()
      const password = String(body.password || '')
      const name = String(body.name || '').trim()
      const role = ROLES.includes(body.role) ? body.role : 'vendedor'
      if (!EMAIL_RE.test(email)) return json({ error: 'Correo inválido' }, 400)
      if (!name) return json({ error: 'Escribe el nombre' }, 400)

      // ¿Ya tiene cuenta? (por ejemplo, trabaja en otro negocio)
      const { data: existing } = await admin.from('profiles').select('id').eq('email', email).maybeSingle()
      let userId = existing?.id as string | undefined

      if (!userId) {
        if (password.length < 8) return json({ error: 'La contraseña debe tener al menos 8 caracteres' }, 400)
        const { data: created, error } = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { full_name: name },
        })
        if (error || !created?.user) return json({ error: error?.message || 'No se pudo crear la cuenta' }, 400)
        userId = created.user.id
      }

      const { data: dup } = await admin
        .from('business_members')
        .select('id')
        .eq('business_id', businessId)
        .eq('user_id', userId)
        .maybeSingle()
      if (dup) return json({ error: 'Esa persona ya es usuaria de este negocio' }, 409)

      const username = String(body.username || '').trim()
      const { data: member, error: insErr } = await admin
        .from('business_members')
        .insert({
          business_id: businessId,
          user_id: userId,
          invited_email: email,
          display_name: name,
          role,
          active: body.active !== false,
          base_salary: num(body.baseSalary),
          commission_pct: Math.min(100, num(body.commissionPct)),
          data: username ? { username } : {},
        })
        .select('*')
        .single()
      if (insErr) return json({ error: insErr.message }, 400)
      return json({ member, existingAccount: Boolean(existing) })
    }

    if (action === 'update') {
      const member = await loadMember(String(body.memberId || ''))
      if (!member) return json({ error: 'Usuario no encontrado' }, 404)

      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (typeof body.name === 'string' && body.name.trim()) patch.display_name = body.name.trim()
      if (typeof body.username === 'string' && body.username.trim()) {
        const prevData = member.data && typeof member.data === 'object' ? member.data : {}
        patch.data = { ...prevData, username: body.username.trim() }
      }
      if (ROLES.includes(body.role)) patch.role = body.role
      if (typeof body.active === 'boolean') patch.active = body.active
      if (body.baseSalary !== undefined) patch.base_salary = num(body.baseSalary)
      if (body.commissionPct !== undefined) patch.commission_pct = Math.min(100, num(body.commissionPct))

      const losesAdmin =
        member.role === 'admin' && member.active && (patch.role === 'vendedor' || patch.active === false)
      if (losesAdmin && (await activeAdmins()) <= 1) {
        return json({ error: 'Debe existir al menos un administrador activo' }, 400)
      }
      if (member.user_id === caller.id && patch.active === false) {
        return json({ error: 'No puedes desactivar tu propia cuenta' }, 400)
      }

      if (body.password) {
        const password = String(body.password)
        if (password.length < 8) return json({ error: 'La contraseña debe tener al menos 8 caracteres' }, 400)
        if (!member.user_id) return json({ error: 'Ese usuario no tiene cuenta' }, 400)
        const { error } = await admin.auth.admin.updateUserById(member.user_id, { password })
        if (error) return json({ error: error.message }, 400)
      }

      const { data: updated, error } = await admin
        .from('business_members')
        .update(patch)
        .eq('id', member.id)
        .select('*')
        .single()
      if (error) return json({ error: error.message }, 400)
      return json({ member: updated })
    }

    if (action === 'delete') {
      const member = await loadMember(String(body.memberId || ''))
      if (!member) return json({ error: 'Usuario no encontrado' }, 404)
      if (member.user_id === caller.id) return json({ error: 'No puedes eliminar tu propia cuenta' }, 400)
      if (member.role === 'admin' && member.active && (await activeAdmins()) <= 1) {
        return json({ error: 'Debe existir al menos un administrador activo' }, 400)
      }
      // Se quita del negocio. La cuenta de la persona se conserva (puede
      // pertenecer a otros negocios); simplemente pierde el acceso a este.
      const { error } = await admin.from('business_members').delete().eq('id', member.id)
      if (error) return json({ error: error.message }, 400)
      return json({ ok: true })
    }

    return json({ error: 'Acción desconocida' }, 400)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Error inesperado' }, 500)
  }
})
