import { supabase, isSupabaseConfigured } from './supabase.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Convierte cualquier ID local (por ejemplo "p1" o "m3x9a-123") en un UUID
 * determinístico válido para PostgreSQL, conservando sin cambios los UUIDs reales.
 */
export function toUuid(raw) {
  const s = String(raw || '').trim()
  if (UUID_RE.test(s)) return s.toLowerCase()
  // Hash determinístico simple (FNV-1a x 4) -> 32 hex chars con formato UUID v4
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]
  const parts = seeds.map((seed, idx) => {
    let h = seed ^ (idx * 0x45d9f3b)
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 0x01000193)
    }
    return (h >>> 0).toString(16).padStart(8, '0')
  })
  const hex = parts.join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

const num = (v, min = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.max(min, n) : min
}

const isoOrNow = (v) => {
  if (!v) return new Date().toISOString()
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString()
}

const isoOrNull = (v) => {
  if (!v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

// ---------------------------------------------------------------------------
// Mappers: App <-> Supabase
// ---------------------------------------------------------------------------

export function mapProductToRow(product, businessId) {
  const id = toUuid(product.id)
  return {
    id,
    business_id: businessId,
    code: String(product.code || ''),
    name: String(product.name || 'Producto').trim() || 'Producto',
    emoji: String(product.emoji || '📦'),
    category: String(product.category || 'General'),
    price: num(product.price, 0),
    cost: num(product.cost, 0),
    stock: num(product.stock, 0),
    min_stock: num(product.minStock ?? product.min_stock, 0),
    active: product.active !== false,
    data: { ...product, id },
    updated_at: new Date().toISOString(),
  }
}

export function mapRowToProduct(row) {
  const base = row?.data && typeof row.data === 'object' ? row.data : {}
  return {
    ...base,
    id: row.id,
    code: row.code ?? base.code ?? '',
    name: row.name ?? base.name ?? '',
    emoji: row.emoji ?? base.emoji ?? '📦',
    category: row.category ?? base.category ?? 'General',
    price: Number(row.price ?? base.price ?? 0),
    cost: Number(row.cost ?? base.cost ?? 0),
    stock: Number(row.stock ?? base.stock ?? 0),
    minStock: Number(row.min_stock ?? base.minStock ?? 0),
    active: row.active !== false,
  }
}

export function mapCashSessionToRow(session, businessId, status = 'closed') {
  const id = toUuid(session.id)
  return {
    id,
    business_id: businessId,
    status: status === 'open' ? 'open' : 'closed',
    opened_at: isoOrNow(session.openedAt),
    opened_by_name: String(session.openedByName || session.openedBy || ''),
    opening_cash: num(session.openingCash, 0),
    closed_at: status === 'open' ? null : isoOrNull(session.closedAt),
    closed_by_name: session.closedByName || session.closedBy || null,
    counted_cash: session.countedCash != null ? num(session.countedCash, 0) : null,
    withdrawals: num(session.withdrawals, 0),
    other_income: num(session.otherIncome, 0),
    next_opening_cash: num(session.nextOpeningCash, 0),
    delivered_cash: session.deliveredCash != null ? Number(session.deliveredCash) : null,
    difference: session.difference != null ? Number(session.difference) : null,
    note: String(session.note ?? session.notes ?? ''),
    data: { ...session, id },
  }
}

export function mapRowToCashSession(row) {
  const base = row?.data && typeof row.data === 'object' ? row.data : {}
  return {
    ...base,
    id: row.id,
    openedAt: row.opened_at || base.openedAt,
    openedByName: row.opened_by_name ?? base.openedByName ?? '',
    openingCash: Number(row.opening_cash ?? base.openingCash ?? 0),
    closedAt: row.closed_at || base.closedAt || null,
    closedByName: row.closed_by_name ?? base.closedByName ?? null,
    countedCash: row.counted_cash != null ? Number(row.counted_cash) : base.countedCash,
    withdrawals: Number(row.withdrawals ?? base.withdrawals ?? 0),
    otherIncome: Number(row.other_income ?? base.otherIncome ?? 0),
    nextOpeningCash: Number(row.next_opening_cash ?? base.nextOpeningCash ?? 0),
    deliveredCash: row.delivered_cash != null ? Number(row.delivered_cash) : base.deliveredCash,
    difference: row.difference != null ? Number(row.difference) : base.difference,
    notes: row.note ?? base.notes ?? base.note ?? '',
  }
}

const VALID_SALE_STATUS = new Set(['completada', 'pendiente', 'anulada'])

export function mapSaleToRow(sale, businessId) {
  const id = toUuid(sale.id)
  const status = VALID_SALE_STATUS.has(sale.status) ? sale.status : 'completada'
  return {
    id,
    business_id: businessId,
    invoice_number: Math.max(1, Math.floor(Number(sale.number) || 1)),
    status,
    sale_type: String(sale.saleType || 'mostrador'),
    customer_name: String(sale.customer || sale.customerName || ''),
    subtotal: num(sale.subtotal, 0),
    discount_pct: Math.min(100, num(sale.discountPct, 0)),
    total: num(sale.total, 0),
    payment_method: String(sale.paymentMethod || 'efectivo'),
    received: num(sale.received, 0),
    change_amount: num(sale.change, 0),
    cashier_name: String(sale.cashierName || sale.cashier || sale.userName || ''),
    session_id: sale.sessionId ? toUuid(sale.sessionId) : null,
    created_at: isoOrNow(sale.date || sale.createdAt),
    paid_at: status === 'completada' ? isoOrNow(sale.paidAt || sale.date) : null,
    annulled_at: status === 'anulada' ? isoOrNow(sale.annulledAt) : null,
    data: { ...sale, id },
  }
}

export function mapRowToSale(row) {
  const base = row?.data && typeof row.data === 'object' ? row.data : {}
  return {
    ...base,
    id: row.id,
    number: Number(row.invoice_number ?? base.number ?? 1),
    status: row.status ?? base.status ?? 'completada',
    saleType: row.sale_type ?? base.saleType ?? 'mostrador',
    customer: row.customer_name ?? base.customer ?? '',
    subtotal: Number(row.subtotal ?? base.subtotal ?? 0),
    discountPct: Number(row.discount_pct ?? base.discountPct ?? 0),
    discountAmount: Number(base.discountAmount ?? 0),
    total: Number(row.total ?? base.total ?? 0),
    paymentMethod: row.payment_method ?? base.paymentMethod ?? 'efectivo',
    received: Number(row.received ?? base.received ?? 0),
    change: Number(row.change_amount ?? base.change ?? 0),
    date: row.created_at || base.date,
    items: Array.isArray(base.items) ? base.items : [],
  }
}

export function mapStockEntryToRow(entry, businessId) {
  const id = toUuid(entry.id)
  const list = Array.isArray(entry.lines) ? entry.lines : Array.isArray(entry.items) ? entry.items : []
  const totalUnits = Math.max(
    0,
    Math.floor(
      Number(entry.totalUnits ?? entry.units) ||
        list.reduce((sum, item) => sum + (Number(item?.qty) || 0), 0)
    )
  )
  return {
    id,
    business_id: businessId,
    note: String(entry.note ?? entry.notes ?? ''),
    total_units: totalUnits,
    total_cost: num(entry.totalCost ?? entry.cost ?? entry.total, 0),
    created_by_name: String(entry.userName || entry.createdByName || entry.by || ''),
    created_at: isoOrNow(entry.date || entry.createdAt),
    data: { ...entry, id },
  }
}

export function mapRowToStockEntry(row) {
  const base = row?.data && typeof row.data === 'object' ? row.data : {}
  const items = Array.isArray(base.items) ? base.items : Array.isArray(base.lines) ? base.lines : []
  return {
    ...base,
    id: row.id,
    supplier: base.supplier ?? '',
    note: row.note ?? base.note ?? '',
    units: Number(row.total_units ?? base.units ?? 0),
    cost: Number(row.total_cost ?? base.cost ?? base.totalCost ?? 0),
    totalCost: Number(row.total_cost ?? base.totalCost ?? base.cost ?? 0),
    by: row.created_by_name ?? base.by ?? '',
    date: row.created_at || base.date,
    items,
    lines: Array.isArray(base.lines) ? base.lines : items,
  }
}

const VALID_DEBT_TYPE = new Set(['cobrar', 'pagar'])
const VALID_DEBT_STATUS = new Set(['pendiente', 'pagada'])

export function mapDebtToRow(debt, businessId) {
  const id = toUuid(debt.id)
  const type = VALID_DEBT_TYPE.has(debt.type) ? debt.type : 'cobrar'
  const status = VALID_DEBT_STATUS.has(debt.status) ? debt.status : 'pendiente'
  return {
    id,
    business_id: businessId,
    type,
    customer_name: String(debt.person || debt.customerName || debt.name || 'Cliente').trim() || 'Cliente',
    description: String(debt.concept || debt.description || ''),
    amount: Math.max(0.01, num(debt.amount, 0.01)),
    status,
    due_date: debt.dueDate ? String(debt.dueDate).slice(0, 10) : null,
    created_at: isoOrNow(debt.date || debt.createdAt),
    data: { ...debt, id },
  }
}

export function mapRowToDebt(row) {
  const base = row?.data && typeof row.data === 'object' ? row.data : {}
  return {
    ...base,
    id: row.id,
    type: row.type ?? base.type ?? 'cobrar',
    person: row.customer_name ?? base.person ?? '',
    concept: row.description ?? base.concept ?? '',
    amount: Number(row.amount ?? base.amount ?? 0),
    status: row.status ?? base.status ?? 'pendiente',
    dueDate: row.due_date || base.dueDate || '',
    payments: Array.isArray(base.payments) ? base.payments : [],
  }
}

export function mapPayrollToRow(payroll, businessId) {
  const id = toUuid(payroll.id || `${payroll.userId}-${payroll.period || payroll.month}`)
  const memberIdRaw = String(payroll.memberId || '').trim()
  return {
    id,
    business_id: businessId,
    member_id: UUID_RE.test(memberIdRaw) ? memberIdRaw.toLowerCase() : null,
    period_key: String(payroll.period || payroll.periodKey || payroll.month || ''),
    base_salary: num(payroll.baseSalary, 0),
    commission_amount: num(payroll.commission ?? payroll.commissionAmount, 0),
    total_paid: num(payroll.total ?? payroll.totalPaid, 0),
    paid_at: isoOrNow(payroll.paidAt || payroll.date),
    note: String(payroll.note ?? payroll.notes ?? ''),
    data: { ...payroll, id },
  }
}

export function mapRowToPayroll(row) {
  const base = row?.data && typeof row.data === 'object' ? row.data : {}
  return {
    ...base,
    id: row.id,
    period: row.period_key ?? base.period ?? '',
    userName: base.userName ?? base.employeeName ?? '',
    baseSalary: Number(row.base_salary ?? base.baseSalary ?? 0),
    commission: Number(row.commission_amount ?? base.commission ?? 0),
    bonus: Number(base.bonus ?? 0),
    deductions: Number(base.deductions ?? 0),
    total: Number(row.total_paid ?? base.total ?? 0),
    paidAt: row.paid_at || base.paidAt,
    notes: row.note ?? base.notes ?? '',
  }
}

// ---------------------------------------------------------------------------
// Auth & Business lifecycle
// ---------------------------------------------------------------------------

export async function getCloudSession() {
  if (!isSupabaseConfigured || !supabase) return null
  const { data } = await supabase.auth.getSession()
  return data?.session || null
}

export async function getActiveMembership(userId) {
  if (!isSupabaseConfigured || !supabase || !userId) return null
  const { data, error } = await supabase
    .from('business_members')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
  if (error || !data?.length) return null
  return data.find((m) => m.active) || data[0]
}

export async function cloudSignIn(identifier, password) {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase no está configurado' }
  }
  const cleanInput = String(identifier || '').trim()
  if (!cleanInput) {
    return { ok: false, error: 'Ingresa tu correo o usuario' }
  }

  let cleanEmail = cleanInput.toLowerCase()
  if (!cleanEmail.includes('@')) {
    const { data: resolved, error: rpcErr } = await supabase.rpc('resolve_login_email', {
      p_identifier: cleanInput,
    })
    if (rpcErr || !resolved) {
      return { ok: false, error: 'Usuario o contraseña incorrectos' }
    }
    cleanEmail = String(resolved).trim().toLowerCase()
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password,
  })
  if (error || !data?.user) {
    const msg = /invalid login credentials/i.test(error?.message || '')
      ? 'Correo, usuario o contraseña incorrectos'
      : error?.message || 'Correo, usuario o contraseña incorrectos'
    return { ok: false, error: msg }
  }
  const member = await getActiveMembership(data.user.id)
  if (!member) {
    return { ok: false, error: 'Tu cuenta aún no está asociada a ningún negocio' }
  }
  if (!member.active) {
    await supabase.auth.signOut()
    return { ok: false, error: 'Tu cuenta fue desactivada por el administrador' }
  }
  return { ok: true, user: data.user, member, businessId: member.business_id }
}

export async function cloudSignUpAndCreateBusiness({
  email,
  password,
  businessName,
  businessType = 'tienda',
  taxId = '',
  address = '',
  phone = '',
  adminName = 'Administrador',
}) {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase no está configurado' }
  }
  const cleanEmail = String(email || '').trim().toLowerCase()
  let authUser
  let authSession

  const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
    email: cleanEmail,
    password,
    options: { data: { full_name: adminName } },
  })
  if (signUpErr) {
    // Si el correo ya estaba registrado en Supabase Auth, intentamos iniciar sesión
    if (/already registered|already exists/i.test(signUpErr.message || '')) {
      const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      })
      if (signInErr || !signInData?.session) {
        return {
          ok: false,
          error: 'Este correo ya existe en Supabase. Usa la contraseña con la que lo registraste o usa otro correo.',
        }
      }
      authUser = signInData.user
      authSession = signInData.session
    } else {
      return { ok: false, error: signUpErr.message }
    }
  } else {
    authUser = signUpData?.user || null
    authSession = signUpData?.session || null
  }

  if (!authSession) {
    return {
      ok: false,
      needsEmailConfirmation: true,
      error: 'Revisa tu correo para confirmar tu cuenta antes de sincronizar en la nube.',
    }
  }

  // Si el usuario ya tiene un negocio asociado, reutilizarlo; si no, crearlo
  const existingMember = await getActiveMembership(authUser?.id)
  if (existingMember?.business_id) {
    return { ok: true, businessId: existingMember.business_id, user: authUser }
  }

  const { data: businessId, error: rpcErr } = await supabase.rpc('create_business', {
    p_name: businessName.trim(),
    p_business_type: businessType || 'tienda',
    p_tax_id: taxId || '',
    p_address: address || '',
    p_phone: phone || '',
    p_admin_display_name: adminName || 'Administrador',
  })
  if (rpcErr || !businessId) {
    return { ok: false, error: rpcErr?.message || 'No se pudo crear el negocio en Supabase' }
  }
  return { ok: true, businessId, user: authUser }
}

export async function cloudSignOut() {
  if (!isSupabaseConfigured || !supabase) return
  await supabase.auth.signOut()
}

export async function manageCloudMember(payload) {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase no está configurado' }
  }
  const { data, error } = await supabase.functions.invoke('manage-member', { body: payload })
  if (error) return { ok: false, error: error.message }
  if (data?.error) return { ok: false, error: data.error }
  return { ok: true, ...data }
}

// ---------------------------------------------------------------------------
// Pull & Push (Sincronización bidireccional)
// ---------------------------------------------------------------------------

export async function pullBusinessState(businessId) {
  if (!isSupabaseConfigured || !supabase || !businessId) {
    return { ok: false, error: 'Sin conexión a Supabase' }
  }
  const [bizRes, memRes, prodRes, cashRes, salesRes, entriesRes, debtsRes, payRes] = await Promise.all([
    supabase.from('businesses').select('*').eq('id', businessId).single(),
    supabase.from('business_members').select('*').eq('business_id', businessId),
    supabase.from('products').select('*').eq('business_id', businessId),
    supabase.from('cash_sessions').select('*').eq('business_id', businessId).order('opened_at', { ascending: false }),
    supabase.from('sales').select('*').eq('business_id', businessId).order('invoice_number', { ascending: false }),
    supabase.from('stock_entries').select('*').eq('business_id', businessId).order('created_at', { ascending: false }),
    supabase.from('debts').select('*').eq('business_id', businessId).order('created_at', { ascending: false }),
    supabase.from('payrolls').select('*').eq('business_id', businessId).order('paid_at', { ascending: false }),
  ])

  const firstErr =
    bizRes.error ||
    memRes.error ||
    prodRes.error ||
    cashRes.error ||
    salesRes.error ||
    entriesRes.error ||
    debtsRes.error ||
    payRes.error
  if (firstErr) return { ok: false, error: firstErr.message }

  const biz = bizRes.data
  const bizData = biz?.data && typeof biz.data === 'object' ? biz.data : {}
  const settings = {
    ...bizData,
    businessName: biz.name || bizData.businessName || 'Mi negocio',
    businessType: biz.business_type || bizData.businessType || 'tienda',
    taxId: biz.tax_id ?? bizData.taxId ?? '',
    address: biz.address ?? bizData.address ?? '',
    phone: biz.phone ?? bizData.phone ?? '',
    currency: biz.currency || bizData.currency || 'COP',
    ticketFooter: biz.ticket_footer ?? bizData.ticketFooter ?? 'Gracias por su compra!',
    paymentMethods: biz.payment_methods || bizData.paymentMethods,
    cashDrawerIds: biz.cash_drawer_ids || bizData.cashDrawerIds,
    requireOpenCash: biz.require_open_cash ?? bizData.requireOpenCash ?? true,
    defaultOpeningCash: Number(biz.default_opening_cash ?? bizData.defaultOpeningCash ?? 0),
    saleTypes: biz.sale_types || bizData.saleTypes,
    payrollPeriod: biz.payroll_period || bizData.payrollPeriod || 'mes',
    modules: biz.modules || bizData.modules,
    setupCompleted: biz.setup_completed !== false || (memRes.data || []).length > 0,
  }

  const users = (memRes.data || []).map((m) => {
    const d = m.data && typeof m.data === 'object' ? m.data : {}
    return {
      ...d,
      id: m.id,
      userId: m.user_id,
      username: d.username || m.invited_email || m.display_name,
      email: m.invited_email || d.email || '',
      name: m.display_name || d.name || '',
      role: m.role || 'vendedor',
      active: m.active !== false,
      baseSalary: Number(m.base_salary ?? d.baseSalary ?? 0),
      commissionPct: Number(m.commission_pct ?? d.commissionPct ?? 0),
    }
  })

  const sessions = cashRes.data || []
  const openRow = sessions.find((s) => s.status === 'open') || null
  const closedRows = sessions.filter((s) => s.status !== 'open')

  return {
    ok: true,
    state: {
      settings,
      nextInvoice: Number(biz.next_invoice || 1),
      users,
      products: (prodRes.data || []).map(mapRowToProduct),
      cash: {
        open: openRow ? mapRowToCashSession(openRow) : null,
        history: closedRows.map(mapRowToCashSession),
      },
      sales: (salesRes.data || []).map(mapRowToSale),
      stockEntries: (entriesRes.data || []).map(mapRowToStockEntry),
      debts: (debtsRes.data || []).map(mapRowToDebt),
      payrolls: (payRes.data || []).map(mapRowToPayroll),
    },
  }
}

export async function pushBusinessState(businessId, state) {
  if (!isSupabaseConfigured || !supabase || !businessId || !state) {
    return { ok: false, error: 'Sin sesión de Supabase activa' }
  }
  const s = state.settings || {}
  const errors = []

  const bizUpdate = await supabase
    .from('businesses')
    .update({
      name: String(s.businessName || 'Mi negocio').trim() || 'Mi negocio',
      business_type: s.businessType || 'tienda',
      tax_id: s.taxId || '',
      address: s.address || '',
      phone: s.phone || '',
      currency: s.currency || 'COP',
      ticket_footer: s.ticketFooter || 'Gracias por su compra!',
      payment_methods: s.paymentMethods || undefined,
      cash_drawer_ids: s.cashDrawerIds || undefined,
      require_open_cash: typeof s.requireOpenCash === 'boolean' ? s.requireOpenCash : true,
      default_opening_cash: num(s.defaultOpeningCash, 0),
      sale_types: s.saleTypes || undefined,
      payroll_period: s.payrollPeriod || 'mes',
      modules: s.modules || undefined,
      next_invoice: Math.max(1, Math.floor(Number(state.nextInvoice) || 1)),
      setup_completed: s.setupCompleted !== false,
      data: s,
      updated_at: new Date().toISOString(),
    })
    .eq('id', businessId)
  if (bizUpdate.error) errors.push(`businesses: ${bizUpdate.error.message}`)

  const upsertBatch = async (table, rows) => {
    if (!rows.length) return
    const { error } = await supabase.from(table).upsert(rows, { onConflict: 'id' })
    if (error) errors.push(`${table}: ${error.message}`)
  }

  const cashRows = []
  if (state.cash?.open) cashRows.push(mapCashSessionToRow(state.cash.open, businessId, 'open'))
  for (const h of state.cash?.history || []) {
    cashRows.push(mapCashSessionToRow(h, businessId, 'closed'))
  }

  await Promise.all([
    upsertBatch('products', (state.products || []).map((p) => mapProductToRow(p, businessId))),
    upsertBatch('cash_sessions', cashRows),
    upsertBatch('sales', (state.sales || []).map((x) => mapSaleToRow(x, businessId))),
    upsertBatch('stock_entries', (state.stockEntries || []).map((e) => mapStockEntryToRow(e, businessId))),
    upsertBatch('debts', (state.debts || []).map((d) => mapDebtToRow(d, businessId))),
    upsertBatch('payrolls', (state.payrolls || []).map((p) => mapPayrollToRow(p, businessId))),
  ])

  if (errors.length) return { ok: false, error: errors.join(' | ') }
  return { ok: true, syncedAt: new Date().toISOString() }
}

export async function deleteCloudRecord(table, id, businessId) {
  if (!isSupabaseConfigured || !supabase || !businessId || !id) {
    return { ok: false, error: 'Sin sesión de Supabase activa' }
  }
  const { error } = await supabase
    .from(table)
    .delete()
    .eq('id', toUuid(id))
    .eq('business_id', businessId)
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

export async function clearCloudBusinessData(businessId) {
  if (!isSupabaseConfigured || !supabase || !businessId) {
    return { ok: false, error: 'Sin sesión de Supabase activa' }
  }
  const tables = ['sales', 'products', 'stock_entries', 'debts', 'payrolls', 'cash_sessions']
  const results = await Promise.all(
    tables.map((t) => supabase.from(t).delete().eq('business_id', businessId)),
  )
  const resetBiz = await supabase
    .from('businesses')
    .update({ next_invoice: 1, updated_at: new Date().toISOString() })
    .eq('id', businessId)
  const firstErr = results.find((r) => r.error)?.error || resetBiz.error
  if (firstErr) return { ok: false, error: firstErr.message }
  return { ok: true }
}

const REALTIME_TABLES = [
  'business_members',
  'products',
  'cash_sessions',
  'sales',
  'stock_entries',
  'debts',
  'payrolls',
]

/**
 * Suscribe a cambios en tiempo real (Supabase Realtime / postgres_changes)
 * para todas las tablas del negocio. Devuelve una función para desuscribirse.
 */
export function subscribeBusinessChanges(businessId, onChange) {
  if (!isSupabaseConfigured || !supabase || !businessId || typeof onChange !== 'function') {
    return () => {}
  }

  let channel = supabase.channel(`business-sync:${businessId}`)

  channel = channel.on(
    'postgres_changes',
    { event: '*', schema: 'public', table: 'businesses', filter: `id=eq.${businessId}` },
    (payload) => onChange('businesses', payload),
  )

  for (const table of REALTIME_TABLES) {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter: `business_id=eq.${businessId}` },
      (payload) => onChange(table, payload),
    )
  }

  channel.subscribe()

  return () => {
    try {
      supabase.removeChannel(channel)
    } catch {
      /* ignore */
    }
  }
}
