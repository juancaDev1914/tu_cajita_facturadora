import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { saleNumberToString, uid, formatMoney } from '../utils/format.js'
import { hashPassword, isValidEmail } from '../utils/auth.js'
import { idbGet, idbSet } from '../db/db.js'
import { DEFAULT_SETTINGS, settingsFromPreset, withCashModule } from '../data/businessSettings.js'
import { BUSINESS_PRESETS } from '../data/businessPresets.js'
import { setCurrency } from '../utils/format.js'
import { emptyCash, normalizeCash, cashSessionSummary, sessionSales } from '../utils/cash.js'
import { paymentAmounts } from '../utils/payments.js'
import { emitElectronicInvoice } from '../utils/einvoice.js'
import { TOAST_LONG_MS } from '../utils/toast.js'
import { debtRemaining, deductStockForItems, restoreStockForItems, pendingSalesToReceivables, releaseReceivableForSale } from '../utils/debts.js'
import {
  APP_BUILD_ID,
  SCHEMA_VERSION,
  isNewerSchema,
  listSnapshots,
  markBuildSeen,
  readSchemaVersion,
  seenBuild,
  takeSnapshot,
  writeSchemaVersion,
} from '../utils/safety.js'
import { isPeriodId } from '../utils/payroll.js'
import { isSupabaseConfigured } from '../lib/supabase.js'
import {
  getCloudSession,
  getActiveMembership,
  cloudSignIn,
  cloudSignUpAndCreateBusiness,
  cloudSignOut,
  manageCloudMember,
  pullBusinessState,
  pushBusinessState,
  deleteCloudRecord,
  clearCloudBusinessData,
  subscribeBusinessChanges,
} from '../lib/cloudSync.js'

const SESSION_KEY = 'cajita_pos_session'
const BACKUP_KEY = 'cajita_pos_backup_v1'
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100
const StoreContext = createContext(null)

// Estado inicial de PRODUCCION: vacio (sin demo)
function buildEmptyState(settings = DEFAULT_SETTINGS) {
  return {
    products: [],
    sales: [],
    stockEntries: [],
    nextInvoice: 1,
    users: [],
    debts: [],
    payrolls: [],
    cash: emptyCash(),
    settings: { ...DEFAULT_SETTINGS, ...settings },
  }
}

// Une settings guardados con los valores actuales (migraciones suaves:
// moneda COP por defecto, medios de cajon y modulo de caja en installs viejas)
function migrateSettings(raw) {
  const settings = { ...DEFAULT_SETTINGS, ...(raw || {}) }
  settings.modules = withCashModule(settings.modules)
  if (!settings.currency) settings.currency = DEFAULT_SETTINGS.currency
  if (!Array.isArray(settings.cashDrawerIds) || !settings.cashDrawerIds.length) {
    settings.cashDrawerIds = [...DEFAULT_SETTINGS.cashDrawerIds]
  }
  if (typeof settings.requireOpenCash !== 'boolean') settings.requireOpenCash = true
  if (typeof settings.defaultOpeningCash !== 'number') settings.defaultOpeningCash = 0
  if (!isPeriodId(settings.payrollPeriod)) settings.payrollPeriod = DEFAULT_SETTINGS.payrollPeriod
  return settings
}

function normalizeState(data) {
  const settings = migrateSettings(data?.settings)
  return {
    cash: normalizeCash(data?.cash),
    products: Array.isArray(data?.products) ? data.products : [],
    sales: Array.isArray(data?.sales) ? data.sales : [],
    // Historial de entradas de mercadería (reabastecimientos)
    stockEntries: Array.isArray(data?.stockEntries) ? data.stockEntries : [],
    users: Array.isArray(data?.users) ? data.users : [],
    debts: Array.isArray(data?.debts) ? data.debts : [],
    payrolls: Array.isArray(data?.payrolls) ? data.payrolls : [],
    nextInvoice: typeof data?.nextInvoice === 'number' ? data.nextInvoice : 1,
    settings,
  }
}

// Estado recién creado (sin configurar y sin datos): candidato a datos demo en desarrollo
const isFreshState = (s) =>
  !!s && !s.settings?.setupCompleted && !s.users.length && !s.products.length && !s.sales.length

// Lee de IndexedDB, con respaldo en localStorage como segunda capa local
async function loadFromStorage() {
  try {
    const stored = await idbGet('state')
    if (stored) return withSalesGuard(stored)
  } catch {
    // IndexedDB no disponible -> probar localStorage
  }
  try {
    const raw = localStorage.getItem(BACKUP_KEY)
    if (raw) return withSalesGuard(JSON.parse(raw))
  } catch {
    // sin respaldo
  }
  const empty = buildEmptyState()
  try { await idbSet('state', empty) } catch { /* ignore */ }
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify(empty)) } catch { /* ignore */ }
  return empty
}

function saveBackup(state) {
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify(state)) } catch { /* ignore: cuota llena */ }
}

// ---------- Red de seguridad de las ventas ----------
// El historial de ventas es lo más valioso del negocio y no se puede recuperar
// si se borra el navegador. Guardamos una copialigera en localStorage con TODAS
// las ventas; si al arrancar el estado principal viene sin ventas pero esta copia
// si las tiene, se restauran (evita perderlas por un fallo de IndexedDB o por un
// borrado accidental del almacenamiento).
const SALES_KEY = 'cajita_pos_sales_guard'

const salesGuardOf = (sales) => sales.map((s) => ({ ...s }))

function saveSalesGuard(sales) {
  try {
    if (!Array.isArray(sales) || !sales.length) {
      localStorage.removeItem(SALES_KEY)
      return
    }
    localStorage.setItem(SALES_KEY, JSON.stringify(salesGuardOf(sales)))
  } catch {
    // Cuota llena: el respaldo de emergencia no cabe. No es crítico porque
    // IndexedDB sigue siendo la fuente principal.
  }
}

function readSalesGuard() {
  try {
    const raw = localStorage.getItem(SALES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

// Devuelve el estado con las ventas garantizadas: si el estado principal está
// vacío pero la red de seguridad tiene ventas, se restauran.
function withSalesGuard(data) {
  const state = normalizeState(data)
  if (state.sales.length) return state
  const guarded = readSalesGuard()
  if (!guarded.length) return state
  const nextNumber = guarded.reduce((max, s) => Math.max(max, Number(s.number) || 0), 0)
  return {
    ...state,
    sales: guarded,
    nextInvoice: Math.max(Number(state.nextInvoice) || 1, nextNumber + 1),
  }
}

export function StoreProvider({ children }) {
  const [state, setState] = useState(null)
  const [toast, setToast] = useState(null)
  const [userId, setUserId] = useState(() => {
    try { return sessionStorage.getItem(SESSION_KEY) } catch { return null }
  })
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true))
  const [cloudBusinessId, setCloudBusinessId] = useState(null)
  const [syncing, setSyncing] = useState(false)
  const [lastSyncAt, setLastSyncAt] = useState(null)
  const [cloudError, setCloudError] = useState('')
  const skipNextPushRef = useRef(false)
  const cloudHydratedRef = useRef(false)
  const hasPendingPushRef = useRef(false)
  const pushingRef = useRef(false)
  // Estado de los datos ante actualizaciones:
  //  - 'ok'         -> todo normal
  //  - 'new-schema' -> los datos los creó una versión MÁS nueva: se bloquea
  //  - 'updated'    -> hubo un despliegue nuevo al reiniciar
  // El bloqueo se decide al montar: tiene que estar sabendo ANTES de que la
  // app pueda pintar o guardar nada.
  const [safety, setSafety] = useState(() =>
    isNewerSchema(readSchemaVersion()) ? { status: 'new-schema' } : { status: 'ok' },
  )
  const stateRef = useRef(null)

  useEffect(() => {
    stateRef.current = state
  }, [state])

  // La moneda elegida en Configuracion gobierna TODO el dinero de la app (COP por defecto)
  useEffect(() => {
    setCurrency(state?.settings?.currency)
  }, [state?.settings?.currency])

  // El service worker instaló una versión nueva: se avisa para que el usuario
  // recargue cuando quiera (nunca en mitad de una venta). Antes se guarda una
  // copia de seguridad de los datos actuales.
  useEffect(() => {
    const onUpdateReady = () => {
      const snap = takeSnapshot(stateRef.current, 'antes de actualizar')
      setSafety((prev) =>
        prev.status === 'new-schema' ? prev : { status: 'updated', snapshotAt: snap?.at || '' },
      )
    }
    window.addEventListener('cajita:actualizacion-lista', onUpdateReady)
    return () => window.removeEventListener('cajita:actualizacion-lista', onUpdateReady)
  }, [])

  // Detecta despliegues nuevos: al arrancar se compara la build guardada con la
  // actual. Si es distinto, se toma un snapshot de seguridad ANTES de tocar nada
  // y se avisa en el modal (status 'updated'). Los datos nunca se tocan aquí.
  useEffect(() => {
    if (safety.status === 'new-schema') return undefined
    const prev = seenBuild()
    // En desarrollo no hay despliegues que comparar
    if (APP_BUILD_ID === 'dev') {
      markBuildSeen()
      writeSchemaVersion()
      return undefined
    }
    if (prev && prev !== APP_BUILD_ID) {
      // Antes de avisar: copia de seguridad de los datos actuales
      const snap = takeSnapshot(stateRef.current, 'antes de actualizar')
      setSafety({ status: 'updated', prevBuild: prev, snapshotAt: snap?.at || '' })
    }
    markBuildSeen()
    // A partir de aquí esta versión de los datos es la vigente
    writeSchemaVersion()
    return undefined
  }, [safety.status])
  useEffect(() => {
    let cancelled = false
    loadFromStorage().then(async (data) => {
      let next = data
      if (import.meta.env.DEV && isFreshState(data)) {
        try {
          const { applyDevSeed } = await import('../data/devSeed.js')
          next = applyDevSeed(data, { replace: true })
        } catch {
          // Sin datos demo: la app sigue vacía y entra a la pantalla de bienvenida
        }
      }
      if (cancelled || cloudHydratedRef.current) return
      setState(next)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Persistencia automática local (debounce): IndexedDB + localStorage
  useEffect(() => {
    if (!state) return
    const t = setTimeout(() => {
      idbSet('state', state).catch(() => {})
      saveBackup(state)
      // Red de seguridad: copia de las ventas para no perderlas nunca
      saveSalesGuard(state.sales)
    }, 250)
    return () => clearTimeout(t)
  }, [state])

  // Refleja el estado de red y sincroniza con Supabase al reconectar
  useEffect(() => {
    const goOnline = () => setIsOnline(true)
    const goOffline = () => setIsOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  // Al iniciar la app, si hay sesión activa de Supabase, sincroniza desde la nube
  useEffect(() => {
    if (!isSupabaseConfigured) return undefined
    let cancelled = false
    getCloudSession()
      .then(async (session) => {
        if (cancelled || !session?.user) return
        const member = await getActiveMembership(session.user.id)
        if (cancelled || !member?.active) return
        setCloudBusinessId(member.business_id)
        setSyncing(true)
        const pulled = await pullBusinessState(member.business_id)
        if (cancelled) return
        setSyncing(false)
        if (pulled.ok && pulled.state) {
          cloudHydratedRef.current = true
          skipNextPushRef.current = true
          hasPendingPushRef.current = false
          setState(normalizeState(pulled.state))
          setUserId(member.id)
          try { sessionStorage.setItem(SESSION_KEY, member.id) } catch { /* ignore */ }
          setLastSyncAt(new Date().toISOString())
          setCloudError('')
        }
      })
      .catch(() => {
        if (!cancelled) setSyncing(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const syncNow = async (overrideBusinessId = null) => {
    const bizId = overrideBusinessId || cloudBusinessId
    if (!isSupabaseConfigured || !bizId || !stateRef.current) return { ok: false, error: 'Sin sesión en la nube' }
    if (!isOnline) return { ok: false, error: 'Sin conexión a internet' }
    pushingRef.current = true
    setSyncing(true)
    const res = await pushBusinessState(bizId, stateRef.current)
    pushingRef.current = false
    setSyncing(false)
    if (res.ok) {
      hasPendingPushRef.current = false
      setLastSyncAt(res.syncedAt)
      setCloudError('')
    } else {
      setCloudError(res.error || 'Error al sincronizar')
    }
    return res
  }

  // Sincronización automática a Supabase (debounce 800ms) cuando hay cambios locales
  useEffect(() => {
    if (!isSupabaseConfigured || !cloudBusinessId || !state || !isOnline) return undefined
    if (skipNextPushRef.current) {
      skipNextPushRef.current = false
      return undefined
    }
    hasPendingPushRef.current = true
    const t = setTimeout(() => {
      syncNow(cloudBusinessId)
    }, 800)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, cloudBusinessId, isOnline])

  // Traer cambios de otros dispositivos en tiempo real (Supabase Realtime),
  // al volver a la pestaña/app y como respaldo cada 30s.
  useEffect(() => {
    if (!isSupabaseConfigured || !cloudBusinessId || !isOnline) return undefined
    let busy = false
    let realtimeTimer = null

    const pullLatest = async ({ force = false } = {}) => {
      if (busy) return
      if (!force && document.visibilityState === 'hidden') return
      // Nunca pisar cambios locales que están pendientes de subir o subiendo ahora mismo
      if (hasPendingPushRef.current || pushingRef.current) return
      busy = true
      try {
        const pulled = await pullBusinessState(cloudBusinessId)
        if (pulled.ok && pulled.state && !hasPendingPushRef.current && !pushingRef.current) {
          cloudHydratedRef.current = true
          skipNextPushRef.current = true
          setState(normalizeState(pulled.state))
          setLastSyncAt(new Date().toISOString())
          setCloudError('')
        }
      } finally {
        busy = false
      }
    }

    const scheduleRealtimePull = () => {
      if (realtimeTimer) clearTimeout(realtimeTimer)
      realtimeTimer = setTimeout(() => {
        pullLatest({ force: true })
      }, 400)
    }

    const unsubscribeRealtime = subscribeBusinessChanges(cloudBusinessId, scheduleRealtimePull)

    const onVisible = () => {
      if (document.visibilityState === 'visible') pullLatest()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', pullLatest)
    const interval = setInterval(pullLatest, 30000)
    return () => {
      if (realtimeTimer) clearTimeout(realtimeTimer)
      unsubscribeRealtime()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', pullLatest)
      clearInterval(interval)
    }
  }, [cloudBusinessId, isOnline])

  const showToast = (message, type = 'success', duration = null) =>
    setToast({ message, type, id: Date.now(), duration })
  const dismissToast = () => setToast(null)

  // ---------- Sesión ----------
  const currentUser = useMemo(
    () => (state ? state.users.find((u) => u.id === userId) || null : null),
    [state, userId],
  )

  const login = (username, password) => {
    if (!state) return { ok: false, error: 'Cargando datos…' }
    if (!state.users.length) return { ok: false, error: 'Sin usuarios: completa la configuración inicial' }
    const u = state.users.find(
      (x) => x.username.trim().toLowerCase() === String(username).trim().toLowerCase(),
    )
    if (!u || !u.active) return { ok: false, error: 'Usuario o contraseña incorrectos' }
    if (u.passwordHash !== hashPassword(password)) return { ok: false, error: 'Usuario o contraseña incorrectos' }
    setUserId(u.id)
    try { sessionStorage.setItem(SESSION_KEY, u.id) } catch { /* ignore */ }
    showToast(`Bienvenido, ${u.name}`)
    return { ok: true, user: u }
  }

  const loginCloud = async (email, password) => {
    if (!isSupabaseConfigured) return { ok: false, error: 'Supabase no está configurado' }
    setSyncing(true)
    const res = await cloudSignIn(email, password)
    if (!res.ok) {
      setSyncing(false)
      return res
    }
    setCloudBusinessId(res.businessId)
    const pulled = await pullBusinessState(res.businessId)
    setSyncing(false)
    if (pulled.ok && pulled.state) {
      cloudHydratedRef.current = true
      skipNextPushRef.current = true
      hasPendingPushRef.current = false
      setState(normalizeState(pulled.state))
      setUserId(res.member.id)
      try { sessionStorage.setItem(SESSION_KEY, res.member.id) } catch { /* ignore */ }
      setLastSyncAt(new Date().toISOString())
      setCloudError('')
      showToast(`Bienvenido, ${res.member.display_name} (sincronizado con Supabase)`)
      return { ok: true, user: res.member }
    }
    return { ok: false, error: pulled.error || 'No se pudieron cargar los datos de la nube' }
  }

  const registerCloud = async (payload) => {
    if (!isSupabaseConfigured) return { ok: false, error: 'Supabase no está configurado' }
    setSyncing(true)
    const res = await cloudSignUpAndCreateBusiness(payload)
    if (!res.ok) {
      setSyncing(false)
      return res
    }
    setCloudBusinessId(res.businessId)
    if (stateRef.current) {
      await pushBusinessState(res.businessId, stateRef.current)
      setLastSyncAt(new Date().toISOString())
    }
    setSyncing(false)
    return res
  }

  const logout = () => {
    const wasCloud = Boolean(cloudBusinessId)
    setUserId(null)
    setCloudBusinessId(null)
    cloudHydratedRef.current = false
    hasPendingPushRef.current = false
    try { sessionStorage.removeItem(SESSION_KEY) } catch { /* ignore */ }
    if (wasCloud) {
      // Evita que en equipos compartidos las ventas del negocio anterior queden
      // en la red de seguridad local y se mezclen con otra cuenta.
      saveSalesGuard([])
    }
    if (isSupabaseConfigured) cloudSignOut().catch(() => {})
  }

  // ---------- Datos del usuario ----------
  const patchUser = (userId, patch) =>
    setState((prev) => (prev
      ? { ...prev, users: prev.users.map((u) => (u.id === userId ? { ...u, ...patch } : u)) }
      : prev))

  // Guarda el correo del usuario. Es solo un dato informativo: la cuenta NO se
  // confirma por correo ni se bloquea el acceso si no lo tiene.
  const setUserEmail = (userId, email) => {
    const clean = String(email || '').trim().toLowerCase()
    if (!isValidEmail(clean)) return { ok: false, error: 'Correo inválido' }
    patchUser(userId, { email: clean })
    showToast('Correo actualizado')
    return { ok: true }
  }

  // ---------- Ventas (solo local) ----------
  // addSale maneja los 3 estados:
  //  - 'completada' (cobrada ya)  -> se emite la factura electrónica AHORA
  //  - 'pendiente'  (sin cobrar)  -> se emite la FE recién en confirmSalePayment()
  // En ambos casos se descuenta stock y se reserva el N° de factura.
  const addSale = (saleDraft) => {
    const s = stateRef.current
    if (!s) return null
    const invoiceNumber = s.nextInvoice
    const d = new Date()
    const p = (x) => String(x).padStart(2, '0')
    const id = `V-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${saleNumberToString(invoiceNumber)}`
    const status = saleDraft.status === 'pendiente' ? 'pendiente' : 'completada'
    // Traza de caja: cada venta queda ligada a la sesion de caja abierta
    const sale = { ...saleDraft, id, number: invoiceNumber, sessionId: s.cash?.open?.id || null, status }
    if (status === 'pendiente') {
      sale.pendingSince = sale.pendingSince || new Date().toISOString()
      sale.paymentMethod = null
      sale.received = null
      sale.change = null
    } else {
      sale.paidAt = sale.paidAt || new Date().toISOString()
      // Pago confirmado -> factura electrónica
      sale.eInvoice = emitElectronicInvoice(sale, s.settings)
    }
    setState((prev) => {
      if (!prev) return prev
      // El stock se descuenta siempre, también en ventas PENDIENTES: la
      // mercadería queda reservada desde que se registra la factura.
      const products = deductStockForItems(prev.products, sale.items)
      return { ...prev, products, sales: [...prev.sales, sale], nextInvoice: prev.nextInvoice + 1 }
    })
    return sale
  }

  // Confirma el pago de una venta PENDIENTE: pasa a 'completada', registra el
  // cobro y AHÍ SÍ emite la factura electrónica. El dinero se imputa a la caja
  // abierta en este momento (si la hay).
  const confirmSalePayment = (saleId, { paymentMethod = 'efectivo', received } = {}) => {
    const s = stateRef.current
    const target = s?.sales.find((x) => x.id === saleId)
    if (!target) return null
    if (target.status !== 'pendiente') {
      showToast('Esa factura ya no está pendiente', 'warning')
      return null
    }
    const total = Number(target.total) || 0
    // El monto recibido aplica a CUALQUIER medio de pago: si el cliente
    // transfiere (o paga con tarjeta) de más, el sobrante se le devuelve en
    // efectivo y queda registrado como `change`. Nunca se cobra de menos.
    const { received: paidIn, change } = paymentAmounts(total, received)
    // Nunca se registra un cobro menor al total (defensa si llega desde otro punto)
    const receivedNum = Math.max(paidIn, total)
    const paidAt = new Date().toISOString()
    const patch = {
      status: 'completada',
      paidAt,
      paymentMethod,
      received: receivedNum,
      change,
      sessionId: s.cash?.open?.id || target.sessionId || null,
    }
    // Pago confirmado -> comprobante interno
    patch.eInvoice = emitElectronicInvoice({ ...target, ...patch }, s.settings)
    const nextDebts = releaseReceivableForSale(s.debts, saleId, total)
    const removedDebtIds = (s.debts || [])
      .filter((d) => !nextDebts.some((nd) => nd.id === d.id))
      .map((d) => d.id)
    setState((prev) =>
      prev
        ? {
            ...prev,
            // Si esta factura ya era una deuda por cobrar del cierre de caja,
            // se le descuenta: ya no queda nada por cobrar por ella.
            debts: releaseReceivableForSale(prev.debts, saleId, total),
            sales: prev.sales.map((x) => (x.id === saleId ? { ...x, ...patch } : x)),
          }
        : prev,
    )
    if (cloudBusinessId && removedDebtIds.length) {
      removedDebtIds.forEach((did) => deleteCloudRecord('debts', did, cloudBusinessId).catch(() => {}))
    }
    // El cambio a devolver es el aviso más importante del cobro: se queda más tiempo
    if (patch.change > 0) {
      showToast(`Cambio a devolver: ${formatMoney(patch.change)} · Comprobante emitido`, 'success', TOAST_LONG_MS)
    } else {
      showToast(`Pago confirmado · ${formatMoney(total)} · Comprobante emitido`)
    }
    return { ...target, ...patch }
  }

  // Cancela una factura PENDIENTE: devuelve el stock y no se emite FE.
  const cancelPendingSale = (saleId) => {
    const s = stateRef.current
    const target = s?.sales.find((x) => x.id === saleId)
    if (!target || target.status !== 'pendiente') return null
    const nextDebts = releaseReceivableForSale(s.debts, saleId, Number(target.total) || 0)
    const removedDebtIds = (s.debts || [])
      .filter((d) => !nextDebts.some((nd) => nd.id === d.id))
      .map((d) => d.id)
    setState((prev) => {
      if (!prev) return prev
      const sale = prev.sales.find((x) => x.id === saleId)
      if (!sale || sale.status !== 'pendiente') return prev
      // Se devuelve al inventario lo que la factura tenía reservado
      const products = restoreStockForItems(prev.products, sale.items)
      // Una factura anulada ya no se cobra: se saca de la deuda por cobrar del cierre.
      const debts = releaseReceivableForSale(prev.debts, saleId, Number(sale.total) || 0)
      const sales = prev.sales.map((x) =>
        x.id === saleId
          ? { ...x, status: 'anulada', annulledAt: new Date().toISOString(), voidReason: 'pendiente_cancelada' }
          : x,
      )
      return { ...prev, products, sales, debts }
    })
    if (cloudBusinessId && removedDebtIds.length) {
      removedDebtIds.forEach((did) => deleteCloudRecord('debts', did, cloudBusinessId).catch(() => {}))
    }
    showToast('Factura pendiente cancelada · stock devuelto', 'warning')
    return target
  }

  // Edita los productos de una factura PENDIENTE (agregar/quitar/cambiar cantidades
  // y descuento). Devuelve lo quitado al inventario y descuenta lo agregado.
  // Solo aplica a pendientes: las completadas ya tienen FE emitida y no se tocan.
  const updatePendingSaleItems = (saleId, { items, discountPct, customer, cashier } = {}) => {
    const s = stateRef.current
    const target = s?.sales.find((x) => x.id === saleId)
    if (!target) return { ok: false, error: 'Factura no encontrada' }
    if (target.status !== 'pendiente') {
      showToast('Solo se pueden editar facturas pendientes', 'warning')
      return { ok: false, error: 'No está pendiente' }
    }

    // Normaliza contra el inventario actual: conserva el precio ya facturado
    // en los items que existían y usa el de catálogo en los nuevos.
    const clean = []
    for (const it of Array.isArray(items) ? items : []) {
      const qty = Math.floor(Number(it.qty) || 0)
      const prod = s.products.find((p) => p.id === it.productId)
      if (!prod || qty <= 0) continue
      const before = target.items.find((i) => i.productId === prod.id)
      clean.push({
        productId: prod.id,
        name: prod.name,
        code: prod.code,
        emoji: prod.emoji,
        price: Number(before ? before.price : prod.price) || 0,
        // Igual que el precio, el costo se congela por producto en la factura
        cost: Number(before?.cost ?? prod.cost) || 0,
        qty,
      })
    }
    if (!clean.length) {
      showToast('La factura debe tener al menos un producto', 'warning')
      return { ok: false, error: 'Sin productos' }
    }

    // Stock disponible = stock actual + lo que ESTA factura ya tenía reservado
    for (const it of clean) {
      const prod = s.products.find((p) => p.id === it.productId)
      const reserved = target.items.find((i) => i.productId === prod.id)?.qty || 0
      const max = Math.max(0, (Number(prod.stock) || 0) + reserved)
      if (it.qty > max) {
        showToast(`Stock insuficiente para ${prod.name} (disponible ${max})`, 'warning')
        return { ok: false, error: 'Stock insuficiente' }
      }
    }

    const pct = Math.max(0, Math.min(100, Number(discountPct) || 0))
    const subtotal = clean.reduce((sum, i) => sum + i.price * i.qty, 0)
    const total = Math.round((subtotal * (100 - pct)) / 100)
    // Nombre del cliente / cajero: si vienen, se actualizan (sirve para poner
    // el cliente a una factura que se dejó sin nombre).
    const patch = { items: clean, subtotal, discountPct: pct, total }
    if (typeof customer === 'string') patch.customer = customer.trim()
    if (typeof cashier === 'string' && cashier.trim()) patch.cashier = cashier.trim()

    setState((prev) => {
      if (!prev) return prev
      const sale = prev.sales.find((x) => x.id === saleId)
      if (!sale || sale.status !== 'pendiente') return prev
      const oldQty = (id) => sale.items.find((i) => i.productId === id)?.qty || 0
      const newQty = new Map(clean.map((i) => [i.productId, i.qty]))
      const products = prev.products.map((prod) => {
        const next = prod.stock + oldQty(prod.id) - (newQty.get(prod.id) || 0)
        return next === prod.stock ? prod : { ...prod, stock: Math.max(0, next) }
      })
      const sales = prev.sales.map((x) => (x.id === saleId ? { ...x, ...patch } : x))
      return { ...prev, products, sales }
    })
    showToast(`Factura pendiente actualizada · ${formatMoney(total)}`)
    return { ok: true, saleId }
  }

  // Emite la FE de una venta completada que aún no la tenga (ventas antiguas).
  const issueElectronicInvoice = (saleId) => {
    const s = stateRef.current
    const target = s?.sales.find((x) => x.id === saleId)
    if (!target || target.status !== 'completada' || target.eInvoice) return null
    const eInvoice = emitElectronicInvoice(target, s.settings)
    setState((prev) =>
      prev ? { ...prev, sales: prev.sales.map((x) => (x.id === saleId ? { ...x, eInvoice } : x)) } : prev,
    )
    showToast(`Comprobante ${eInvoice.number} emitido`)
    return eInvoice
  }

  const voidSale = (saleId) => {
    const actor = stateRef.current?.users.find((u) => u.id === userId)
    if (!actor || actor.role !== 'admin') {
      showToast('Solo el administrador puede anular ventas', 'warning')
      return
    }
    const target = stateRef.current?.sales.find((s) => s.id === saleId)
    if (!target || target.status === 'anulada') return
    setState((prev) => {
      if (!prev) return prev
      const sale = prev.sales.find((s) => s.id === saleId)
      if (!sale || sale.status === 'anulada') return prev
      const products = prev.products.map((prod) => {
        const item = sale.items.find((i) => i.productId === prod.id)
        return item ? { ...prod, stock: prod.stock + item.qty } : prod
      })
      const sales = prev.sales.map((s) =>
        s.id === saleId ? { ...s, status: 'anulada', annulledAt: new Date().toISOString() } : s,
      )
      return { ...prev, products, sales }
    })
    showToast('Venta anulada y stock restaurado', 'warning')
  }

  // ---------- Apertura y cierre de caja (sesión única de todo el negocio) ----------
  const cashActor = () => {
    const u = stateRef.current?.users.find((x) => x.id === userId) || null
    return { name: u?.name || currentUser?.name || 'Sin sesión', id: u?.id || null }
  }

  // Abre la caja con el efectivo inicial (solo puede existir una sesión abierta)
  const openCash = ({ openingCash = 0, note = '' } = {}) => {
    const s = stateRef.current
    if (!s) return { ok: false }
    if (s.cash?.open) {
      showToast('La caja ya está abierta', 'warning')
      return { ok: false }
    }
    const actor = cashActor()
    const session = {
      id: uid(),
      openedAt: new Date().toISOString(),
      openedBy: actor.name,
      openedById: actor.id,
      openingCash: Math.max(0, Number(openingCash) || 0),
      note: String(note || '').trim(),
    }
    setState((prev) =>
      prev ? { ...prev, cash: { open: session, history: prev.cash?.history || [] } } : prev,
    )
    showToast(`Caja abierta con ${formatMoney(session.openingCash)}`)
    return { ok: true, session }
  }

  // Cierra la caja: arqueo (dinero contado) + retiros/ingresos extra, y anota
  // cuánta base queda en el cajón para el día siguiente. El resumen queda
  // congelado en el historial para poder consultarlo siempre.
  const closeCash = ({ countedCash = 0, withdrawals = 0, otherIncome = 0, nextOpeningCash = 0, note = '' } = {}) => {
    const s = stateRef.current
    const session = s?.cash?.open
    if (!s || !session) {
      showToast('No hay caja abierta para cerrar', 'warning')
      return { ok: false }
    }
    const actor = cashActor()
    const closedAt = new Date().toISOString()
    const counted = Math.max(0, Number(countedCash) || 0)
    // La base no puede superar el dinero contado: si lo hiciera, "lo que se
    // entrega" daría negativo.
    const base = Math.min(Math.max(0, Number(nextOpeningCash) || 0), counted)
    const withMovements = {
      ...session,
      withdrawals: Math.max(0, Number(withdrawals) || 0),
      otherIncome: Math.max(0, Number(otherIncome) || 0),
      nextOpeningCash: base,
    }
    const summary = cashSessionSummary({
      sales: s.sales,
      session: withMovements,
      settings: s.settings,
      products: s.products,
      until: closedAt,
    })
    const difference = Math.round((counted - summary.expectedCash) * 100) / 100

    // ---- Las facturas PENDIENTES de esta caja pasan a DEUDA POR COBRAR ----
    // Al cerrar el día, lo que se vendió fiado deja de ser "pendiente de la
    // caja" y entra a la cartera del cliente: una cuenta por cobrar por cliente
    // con el total de sus facturas del día (grupadas para no saturar Deudas).
    const sessionPending = sessionSales(s.sales, withMovements, { until: closedAt }).filter(
      (x) => x.status === 'pendiente',
    )
    const receivables = pendingSalesToReceivables(sessionPending, s.debts, closedAt).map((d) => ({
      ...d,
      id: uid(),
      closingId: session.id,
    }))

    const closing = {
      ...withMovements,
      closedAt,
      closedBy: actor.name,
      closedById: actor.id,
      note: String(note || '').trim() || session.note || '',
      countedCash: counted,
      // Efectivo que se entrega = lo contado − la base que queda en el cajón
      deliveredCash: counted - base,
      difference,
      // Cuánto quedó por cobrar de esta caja (queda congelado en el historial)
      receivablesCount: receivables.length,
      receivablesAmount: round2(receivables.reduce((a, d) => a + d.amount, 0)),
      summary,
    }
    const saleToDebtId = new Map()
    for (const r of receivables) {
      for (const sid of r.saleIds || []) saleToDebtId.set(sid, r.id)
    }

    setState((prev) =>
      prev
        ? {
            ...prev,
            // Marca las ventas pendientes que pasaron a cartera para evitar duplicados
            // y mantener el vínculo bidireccional con Deudas.
            sales: saleToDebtId.size
              ? prev.sales.map((x) =>
                  saleToDebtId.has(x.id)
                    ? { ...x, debtId: saleToDebtId.get(x.id), movedToDebtAt: closedAt }
                    : x,
                )
              : prev.sales,
            // Las facturas por cobrar nacen junto con el cierre, en el mismo
            // guardado: caja cerrada y cartera actualizada a la vez.
            debts: receivables.length ? [...prev.debts, ...receivables] : prev.debts,
            cash: { open: null, history: [closing, ...(prev.cash?.history || [])] },
          }
        : prev,
    )
    if (Math.abs(difference) < 0.01) showToast('Caja cuadrada · cierre registrado ✅')
    else {
      showToast(
        `Caja cerrada · ${difference < 0 ? 'faltante' : 'sobrante'} de ${formatMoney(Math.abs(difference))}`,
        'warning',
      )
    }
    if (receivables.length) {
      showToast(
        `${receivables.length} cuenta(s) por cobrar por ${formatMoney(closing.receivablesAmount)} pasadas a Deudas 💰`,
        'success',
        TOAST_LONG_MS,
      )
    }
    return { ok: true, closing, difference, receivables }
  }

  const deleteCashSession = (closingId) => {
    const isAdmin = stateRef.current?.users.find((u) => u.id === userId)?.role === 'admin'
    if (!isAdmin) {
      showToast('Solo el administrador puede eliminar cierres de caja', 'warning')
      return
    }
    setState((prev) =>
      prev
        ? {
            ...prev,
            cash: {
              ...emptyCash(),
              ...(prev.cash || {}),
              history: (prev.cash?.history || []).filter((h) => h.id !== closingId),
            },
          }
        : prev,
    )
    if (cloudBusinessId) deleteCloudRecord('cash_sessions', closingId, cloudBusinessId).catch(() => {})
    showToast('Cierre de caja eliminado', 'warning')
  }

  // ---------- Productos (solo local: navegador) ----------
  const isAdminActor = () => stateRef.current?.users.find((u) => u.id === userId)?.role === 'admin'

  const addProduct = (product) => {
    if (!isAdminActor()) { showToast('Solo el administrador puede agregar productos', 'warning'); return }
    setState((prev) => (prev ? { ...prev, products: [...prev.products, product] } : prev))
    showToast('Producto agregado al inventario')
  }
  const updateProduct = (id, updates) => {
    if (!isAdminActor()) { showToast('Solo el administrador puede editar productos', 'warning'); return }
    setState((prev) =>
      prev ? { ...prev, products: prev.products.map((p) => (p.id === id ? { ...p, ...updates } : p)) } : prev,
    )
    showToast('Producto actualizado')
  }
  const deleteProduct = (id) => {
    if (!isAdminActor()) { showToast('Solo el administrador puede eliminar productos', 'warning'); return }
    setState((prev) => (prev ? { ...prev, products: prev.products.filter((p) => p.id !== id) } : prev))
    if (cloudBusinessId) deleteCloudRecord('products', id, cloudBusinessId).catch(() => {})
    showToast('Producto eliminado', 'warning')
  }

  // ---------- Reabastecimiento (entradas de mercadería) ----------
  // Suma unidades a productos que YA existen en el inventario (no crea nuevos).
  // `lines`: [{ productId, qty, cost? }] — `cost` es el nuevo costo de compra
  // unitario; si viene > 0, reemplaza el costo del producto (sirve para subir o
  // bajar el costo cuando el proveedor cambia de precio). Queda registrada la
  // entrada con su costo total para saber en qué se invirtió la plata.
  const restockProducts = (lines, { note = '' } = {}) => {
    const s = stateRef.current
    if (!s) return { ok: false, error: 'Datos no cargados' }

    const clean = []
    for (const l of Array.isArray(lines) ? lines : []) {
      const qty = Math.floor(Number(l?.qty) || 0)
      if (qty <= 0) continue
      const prod = s.products.find((p) => p.id === l.productId)
      if (!prod) continue
      clean.push({
        productId: prod.id,
        name: prod.name,
        emoji: prod.emoji,
        qty,
        cost: Math.max(0, Number(l.cost) || 0),
      })
    }
    if (!clean.length) {
      showToast('Escribe al menos una cantidad mayor a 0', 'warning')
      return { ok: false, error: 'Sin cantidades' }
    }

    const entry = {
      id: uid(),
      date: new Date().toISOString(),
      by: currentUser?.name || '',
      note: String(note || '').trim(),
      lines: clean,
      units: clean.reduce((a, l) => a + l.qty, 0),
      cost: Math.round(clean.reduce((a, l) => a + l.cost * l.qty, 0)),
    }

    setState((prev) => {
      if (!prev) return prev
      const byId = new Map(clean.map((l) => [l.productId, l]))
      const products = prev.products.map((p) => {
        const line = byId.get(p.id)
        if (!line) return p
        const next = { ...p, stock: (Number(p.stock) || 0) + line.qty }
        // El costo solo se actualiza si se recibió uno nuevo (> 0)
        if (line.cost > 0) next.cost = line.cost
        return next
      })
      return { ...prev, products, stockEntries: [entry, ...(prev.stockEntries || [])].slice(0, 100) }
    })

    showToast(`Inventario reabastecido · ${entry.units} unidad(es) agregadas`)
    return { ok: true, entry }
  }

  // ---------- Usuarios ----------
  const addUser = async (user) => {
    if (!isAdminActor()) {
      showToast('Solo el administrador puede crear usuarios', 'warning')
      return { ok: false, error: 'Solo el administrador puede crear usuarios' }
    }
    const { plainPassword, ...safeUser } = user
    let assignedId = safeUser.id || uid()

    if (cloudBusinessId && safeUser.email && plainPassword) {
      const cloudRes = await manageCloudMember({
        action: 'create',
        businessId: cloudBusinessId,
        email: safeUser.email,
        username: safeUser.username || '',
        password: plainPassword,
        name: safeUser.name,
        role: safeUser.role,
        baseSalary: safeUser.baseSalary || 0,
        commissionPct: safeUser.commissionPct || 0,
      })
      if (!cloudRes.ok) {
        return { ok: false, error: cloudRes.error || 'No se pudo crear el usuario en Supabase' }
      }
      if (cloudRes.member?.id) assignedId = cloudRes.member.id
    }

    setState((prev) => (prev ? { ...prev, users: [...prev.users, { ...safeUser, id: assignedId }] } : prev))
    showToast(cloudBusinessId && safeUser.email ? 'Usuario creado y sincronizado en la nube' : 'Usuario creado')
    return { ok: true, id: assignedId }
  }
  const updateUser = async (id, changes) => {
    if (!isAdminActor()) {
      showToast('Solo el administrador puede editar usuarios', 'warning')
      return { ok: false, error: 'Solo el administrador puede editar usuarios' }
    }
    const { plainPassword, ...safeChanges } = changes || {}
    if (cloudBusinessId) {
      const cloudRes = await manageCloudMember({
        action: 'update',
        businessId: cloudBusinessId,
        memberId: id,
        name: safeChanges.name,
        username: safeChanges.username,
        role: safeChanges.role,
        active: safeChanges.active,
        baseSalary: safeChanges.baseSalary,
        commissionPct: safeChanges.commissionPct,
        ...(plainPassword ? { password: plainPassword } : {}),
      })
      if (!cloudRes.ok) {
        showToast(cloudRes.error || 'No se pudo actualizar el usuario en Supabase', 'warning')
        return { ok: false, error: cloudRes.error || 'No se pudo actualizar el usuario en Supabase' }
      }
    }
    setState((prev) =>
      prev ? { ...prev, users: prev.users.map((u) => (u.id === id ? { ...u, ...safeChanges } : u)) } : prev,
    )
    showToast(cloudBusinessId ? 'Usuario actualizado en la nube' : 'Usuario actualizado')
    return { ok: true }
  }
  const deleteUser = async (id) => {
    if (!isAdminActor()) { showToast('Solo el administrador puede eliminar usuarios', 'warning'); return }
    if (id === userId) {
      showToast('No puedes eliminar tu propia cuenta', 'warning')
      return
    }
    const activeAdmins = stateRef.current?.users.filter((u) => u.role === 'admin' && u.active) || []
    const target = stateRef.current?.users.find((u) => u.id === id)
    if (target && target.role === 'admin' && activeAdmins.length <= 1) {
      showToast('Debe existir al menos un administrador activo', 'warning')
      return
    }
    if (cloudBusinessId) {
      const cloudRes = await manageCloudMember({
        action: 'delete',
        businessId: cloudBusinessId,
        memberId: id,
      })
      if (!cloudRes.ok) {
        showToast(cloudRes.error || 'No se pudo eliminar el usuario en Supabase', 'warning')
        return
      }
    }
    setState((prev) => (prev ? { ...prev, users: prev.users.filter((u) => u.id !== id) } : prev))
    showToast('Usuario eliminado', 'warning')
  }

  // ---------- Deudas ----------
  const addDebt = (debt) => {
    setState((prev) => (prev ? { ...prev, debts: [...prev.debts, { ...debt, id: debt.id || uid() }] } : prev))
    showToast('Registro guardado')
  }
  const updateDebt = (id, changes) => {
    const paidAt = new Date().toISOString()
    setState((prev) => {
      if (!prev) return prev
      const target = prev.debts.find((d) => d.id === id)
      const settlingSales =
        changes?.status === 'pagada' && Array.isArray(target?.saleIds) && target.saleIds.length > 0
          ? new Set(target.saleIds)
          : null
      return {
        ...prev,
        debts: prev.debts.map((d) => (d.id === id ? { ...d, ...changes } : d)),
        sales: settlingSales
          ? prev.sales.map((s) =>
              settlingSales.has(s.id) && s.status === 'pendiente'
                ? { ...s, status: 'completada', paidAt, received: s.total, change: 0 }
                : s,
            )
          : prev.sales,
      }
    })
    showToast('Registro actualizado')
  }
  const deleteDebt = (id) => {
    setState((prev) => (prev ? { ...prev, debts: prev.debts.filter((d) => d.id !== id) } : prev))
    if (cloudBusinessId) deleteCloudRecord('debts', id, cloudBusinessId).catch(() => {})
    showToast('Registro eliminado', 'warning')
  }

  // ---------- Abonos a deudas (parciales) ----------
  // Registra un abono sobre una deuda del negocio o una cuenta por cobrar.
  // Al llegar al monto total, la deuda pasa sola a 'pagada' / 'cobrada'.
  const addDebtPayment = (debtId, { amount, date, note = '' } = {}) => {
    const debt = stateRef.current?.debts.find((d) => d.id === debtId)
    if (!debt) return { ok: false, error: 'Registro no encontrado' }
    const value = Math.round(Number(amount) || 0)
    const rest = debtRemaining(debt)
    if (value <= 0) {
      showToast('El abono debe ser mayor a 0', 'warning')
      return { ok: false, error: 'Monto inválido' }
    }
    if (value > rest) {
      showToast(`Solo falta ${formatMoney(rest)} por ${debt.type === 'pagar' ? 'pagar' : 'cobrar'}`, 'warning')
      return { ok: false, error: 'Abono mayor a la deuda' }
    }
    const payment = {
      id: uid(),
      amount: value,
      date: date || new Date().toISOString(),
      note: String(note || '').trim(),
    }
    setState((prev) => {
      if (!prev) return prev
      let settledSaleIds = null
      const nextDebts = prev.debts.map((d) => {
        if (d.id !== debtId) return d
        const payments = [...(Array.isArray(d.payments) ? d.payments : []), payment]
        const totalPaid = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
        const done = d.status === 'pagada' || totalPaid >= (Number(d.amount) || 0)
        if (done && Array.isArray(d.saleIds) && d.saleIds.length > 0) {
          settledSaleIds = new Set(d.saleIds)
        }
        return { ...d, payments, status: done ? 'pagada' : 'pendiente' }
      })
      return {
        ...prev,
        debts: nextDebts,
        sales: settledSaleIds
          ? prev.sales.map((s) =>
              settledSaleIds.has(s.id) && s.status === 'pendiente'
                ? { ...s, status: 'completada', paidAt: payment.date, received: s.total, change: 0 }
                : s,
            )
          : prev.sales,
      }
    })
    showToast(
      rest - value <= 0
        ? `Abono de ${formatMoney(value)} · deuda saldada ✅`
        : `Abono de ${formatMoney(value)} registrado · faltan ${formatMoney(rest - value)}`,
    )
    return { ok: true, payment }
  }

  // Quita un abono registrado (por error de digitación) y revierte el estado
  const removeDebtPayment = (debtId, paymentId) => {
    const debt = stateRef.current?.debts.find((d) => d.id === debtId)
    if (!debt) return { ok: false, error: 'Registro no encontrado' }
    const payments = (Array.isArray(debt.payments) ? debt.payments : []).filter((p) => p.id !== paymentId)
    if (payments.length === (debt.payments || []).length) return { ok: false, error: 'Abono no encontrado' }
    const totalPaid = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    setState((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        debts: prev.debts.map((d) =>
          d.id === debtId
            ? { ...d, payments, status: totalPaid >= (Number(d.amount) || 0) ? 'pagada' : 'pendiente' }
            : d,
        ),
      }
    })
    showToast('Abono eliminado', 'warning')
    return { ok: true }
  }

  // ---------- Nómina ----------
  // El pago se identifica por userId + `period` (llave del período: día, semana,
  // quincena o mes). Los registros antiguos guardaban `month`; se siguen
  // aceptando y se leen igual (ver PayrollView) para no perder lo ya pagado.
  const recordPayroll = (rec) => {
    setState((prev) => {
      if (!prev) return prev
      const exists = prev.payrolls.some((p) => p.userId === rec.userId && (p.period || p.month) === rec.period)
      if (exists) {
        return {
          ...prev,
          payrolls: prev.payrolls.map((p) =>
            p.userId === rec.userId && (p.period || p.month) === rec.period ? { ...p, ...rec } : p,
          ),
        }
      }
      return { ...prev, payrolls: [...prev.payrolls, { ...rec, id: rec.id || uid() }] }
    })
    showToast('Pago de nómina registrado')
  }
  const removePayroll = (userId, period) => {
    const target = stateRef.current?.payrolls.find(
      (p) => p.userId === userId && (p.period || p.month) === period,
    )
    setState((prev) =>
      prev
        ? { ...prev, payrolls: prev.payrolls.filter((p) => !(p.userId === userId && (p.period || p.month) === period)) }
        : prev,
    )
    if (cloudBusinessId && target?.id) {
      deleteCloudRecord('payrolls', target.id, cloudBusinessId).catch(() => {})
    }
    showToast('Registro de pago eliminado', 'warning')
  }

  // ---------- Setup inicial / Configuracion del negocio ----------
  const completeSetup = ({ businessName, businessType, address, phone, adminName, adminUser, adminPass, adminEmail, legalAcceptedAt }) => {
    if (!businessName?.trim()) {
      showToast('Escribe el nombre del negocio', 'warning')
      return { ok: false }
    }
    if (!adminUser?.trim() || !adminPass || adminPass.length < 4) {
      showToast('Crea un admin con clave de minimo 4 caracteres', 'warning')
      return { ok: false }
    }
    const email = String(adminEmail || '').trim().toLowerCase()
    if (email && !isValidEmail(email)) {
      showToast('El correo del administrador no es válido', 'warning')
      return { ok: false }
    }
    const base = stateRef.current || buildEmptyState()
    const settings = settingsFromPreset(businessType, {
      businessName: businessName.trim(),
      address: address?.trim() || '',
      phone: phone?.trim() || '',
      setupCompleted: true,
      ...(legalAcceptedAt ? { legalAcceptedAt, legalVersion: '2026-12' } : {}),
    })
    const admin = {
      id: uid(),
      username: adminUser.trim(),
      name: adminName?.trim() || 'Administrador',
      role: 'admin',
      passwordHash: hashPassword(adminPass),
      // El correo es un dato informativo: no hay nada que confirmar
      email,
      active: true,
      baseSalary: 0,
      commissionPct: 0,
      createdAt: new Date().toISOString(),
    }
    // IMPORTANTE: el setup NUNCA destruye datos que ya existen. Antes este
    // setState ponia products/sales/debts/payrolls/cash en [] y ponia
    // nextInvoice en 1, asi que volver a pasar el asistente (por ejemplo tras
    // restaurar un respaldo sin usuarios) borraba todo el historial de ventas.
    // Aqui solo se crea el admin si no hay ninguno y se conservan ventas,
    // inventario, deudas, nomina, cierres de caja y la numeracion de facturas.
    const nextNumber = (base.sales || []).reduce((max, s) => Math.max(max, Number(s.number) || 0), 0)
    setState({
      ...base,
      settings,
      users: base.users?.length ? base.users : [admin],
      nextInvoice: Math.max(Number(base.nextInvoice) || 1, nextNumber + 1),
    })
    if (!base.users?.length) {
      // Sin verificación por correo: al terminar el setup se entra directo
      setUserId(admin.id)
      try { sessionStorage.setItem(SESSION_KEY, admin.id) } catch { /* ignore */ }
    }
    const preset = BUSINESS_PRESETS[businessType]
    showToast(`¡${settings.businessName} listo!${preset ? ` Plantilla ${preset.label} aplicada.` : ''}`)
    return { ok: true }
  }

  // Salta la configuracion inicial SOLO cuando ya existen usuarios en el
  // dispositivo (por ejemplo al restaurar un respaldo). No crea usuarios ni
  // borra datos: unicamente marca el setup como completado para poder entrar
  // al login con la cuenta que ya existe.
  const skipSetup = () => {
    const base = stateRef.current || buildEmptyState()
    if (!base.users?.length) {
      showToast('Aun no hay ninguna cuenta en este dispositivo', 'warning')
      return { ok: false }
    }
    setState({
      ...base,
      settings: {
        ...base.settings,
        businessName: base.settings?.businessName?.trim() || 'Mi negocio',
        setupCompleted: true,
      },
    })
    // Cierra cualquier sesion: el usuario debe entrar con su cuenta existente.
    setUserId(null)
    try { sessionStorage.removeItem(SESSION_KEY) } catch { /* ignore */ }
    showToast('Configuración saltada. Inicia sesión con tu cuenta.')
    return { ok: true }
  }

  const updateSettings = (patch, { silent = false } = {}) => {
    setState((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev))
    if (!silent) showToast('Configuración guardada en este navegador')
  }

  const applyPreset = (presetId) => {
    const preset = BUSINESS_PRESETS[presetId]
    if (!preset) return
    setState((prev) => {
      if (!prev) return prev
      const settings = settingsFromPreset(presetId, { ...prev.settings, setupCompleted: true })
      return { ...prev, settings }
    })
    showToast(`Plantilla ${preset.label} aplicada: revisa pagos y modulos`)
  }

  // Borra TODO y deja la app en cero (produccion). keepUsers=true conserva el admin.
  // Se pide confirmacion explicita porque las ventas NO se pueden recuperar.
  const clearAllData = (keepUsers = true) => {
    const before = stateRef.current
    if (before?.sales?.length && !window.confirm(
      `Esto borra ${before.sales.length} venta(s) de forma permanente y no se puede deshacer.\n` +
      '¿Seguro que quieres continuar?',
    )) return false
    setState((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        products: [],
        sales: [],
        stockEntries: [],
        nextInvoice: 1,
        debts: [],
        payrolls: [],
        cash: emptyCash(),
        users: keepUsers ? prev.users : [],
      }
    })
    // Se limpia también la red de seguridad y los registros en Supabase
    saveSalesGuard([])
    if (cloudBusinessId) clearCloudBusinessData(cloudBusinessId).catch(() => {})
    showToast('Datos borrados: la app quedo en cero', 'warning')
    return true
  }

  // SOLO DESARROLLO: carga datos de prueba (botón en Configuración > Zona de
  // peligro o consola: __cargarDatosDemo()). En producción el valor es `null`
  // y el import dinámico de devSeed.js desaparece del bundle.
  const loadDevDemoData = useMemo(
    () =>
      import.meta.env.DEV
        ? async ({ replace = true } = {}) => {
            if (!stateRef.current) return false
            try {
              const { applyDevSeed } = await import('../data/devSeed.js')
              setState(applyDevSeed(stateRef.current, { replace }))
              showToast(replace ? 'Datos demo cargados (todo reemplazado)' : 'Datos demo agregados')
              return true
            } catch {
              showToast('No se pudieron cargar los datos demo', 'warning')
              return false
            }
          }
        : null,
    [],
  )

  // Atajo de desarrollo en la consola del navegador
  useEffect(() => {
    if (!import.meta.env.DEV) return undefined
    window.__cargarDatosDemo = (replace = true) => loadDevDemoData?.({ replace })
    return () => {
      try {
        delete window.__cargarDatosDemo
      } catch {
        /* ignore */
      }
    }
  }, [loadDevDemoData])

  // ---------- Datos a salvo ante actualizaciones ----------

  // Copia de seguridad inmediata de los datos actuales (el usuario la puede
  // descargar antes de cerrar). No cambia nada del estado.
  const createSafetySnapshot = () => {
    const s = stateRef.current
    if (!s) return null
    const meta = takeSnapshot(s, 'manual')
    if (meta) showToast('Copia de seguridad guardada en este dispositivo')
    else showToast('No se pudo guardar la copia de seguridad', 'warning')
    return meta
  }

  // Vuelve a una copia guardada. Se usa desde la alerta de actualización si
  // algo salió mal: restaura el estado tal como estaba antes.
  const restoreSafetySnapshot = (at) => {
    const snap = listSnapshots().find((s) => s.at === at) || listSnapshots()[0]
    if (!snap?.state) return false
    setState(normalizeState(snap.state))
    // La red de seguridad de ventas se sincroniza con lo restaurado
    saveSalesGuard(snap.state.sales || [])
    showToast('Datos restaurados desde la copia de seguridad')
    return true
  }

  // Aplica la actualización: activa el service worker nuevo y recarga.
  // NUNCA se recarga solo: se decide aquí, con el usuario viendo la alerta.
  const applyUpdate = () => {
    // Copia de seguridad de los datos actuales antes de cambiar de código
    takeSnapshot(stateRef.current, 'antes de actualizar')
    try {
      navigator.serviceWorker?.getRegistration().then((reg) => {
        reg?.waiting?.postMessage({ type: 'SKIP_WAITING' })
      })
    } catch { /* sin service worker: un reload normal basta */ }
    // Un pequeño retardo deja que el SW se active antes de recargar
    setTimeout(() => window.location.reload(), 150)
  }

  // Cierra la alerta de "se actualizó": el usuario ya revisó que todo sigue bien
  const acknowledgeUpdate = () => setSafety({ status: 'ok' })

  // Exportar respaldo JSON (descarga) e importar respaldo
  const exportBackup = () => {
    const s = stateRef.current
    if (!s) return
    try {
      const sanitizedState = cloudBusinessId
        ? {
            ...s,
            users: (s.users || []).map((u) => {
              const copy = { ...u }
              delete copy.passwordHash
              return copy
            }),
          }
        : s
      const blob = new Blob([JSON.stringify({ app: 'tu-cajita-facturadora', version: 1, exportedAt: new Date().toISOString(), state: sanitizedState }, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `cajita-respaldo-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      showToast('Respaldo descargado')
    } catch {
      showToast('No se pudo crear el respaldo', 'warning')
    }
  }

  const importBackup = (file) => new Promise((resolve) => {
    if (!file) { resolve({ ok: false }); return }
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result)
        const rawState = parsed && typeof parsed === 'object' ? (parsed.state || parsed) : null
        if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) {
          throw new Error('Estructura de respaldo inválida')
        }
        const hasValidShape = ['products', 'sales', 'users', 'debts', 'payrolls'].some((k) =>
          Array.isArray(rawState[k]),
        )
        if (!hasValidShape) {
          throw new Error('El respaldo no contiene tablas válidas')
        }
        const data = normalizeState(rawState)
        setState(data)
        showToast('Respaldo restaurado')
        resolve({ ok: true })
      } catch {
        showToast('Archivo de respaldo inválido', 'warning')
        resolve({ ok: false })
      }
    }
    reader.onerror = () => {
      showToast('No se pudo leer el archivo', 'warning')
      resolve({ ok: false })
    }
    reader.readAsText(file)
  })

  const value = useMemo(
    () => ({
      ready: !!state,
      products: state?.products || [],
      // Estado de los datos ante actualizaciones (lo usa el modal de alerta)
      safety: { ...safety, schemaVersion: SCHEMA_VERSION, buildId: APP_BUILD_ID },
      sales: state?.sales || [],
      // Historial de entradas de mercadería (reabastecimientos)
      stockEntries: state?.stockEntries || [],
      nextInvoice: state?.nextInvoice || 1,
      users: state?.users || [],
      debts: state?.debts || [],
      payrolls: state?.payrolls || [],
      cash: state?.cash || emptyCash(),
      cashOpen: !!state?.cash?.open,
      // Si la caja debe estar abierta para poder cobrar (Configuración)
      requireOpenCash: state?.settings?.requireOpenCash !== false,
      settings: state?.settings || { ...DEFAULT_SETTINGS },
      needsSetup: !!state && !currentUser && (!state.settings?.setupCompleted || !state.users.length),
      currentUser,
      isOnline,
      cloudConfigured: isSupabaseConfigured,
      cloudBusinessId,
      cloudError,
      pendingSync: [],
      syncing,
      lastSyncAt,
      syncNow,
      loginCloud,
      registerCloud,
      toast,
      showToast,
      dismissToast,
      login,
      logout,
      // Ya hay cuentas creadas en este dispositivo -> se puede saltar el setup
      hasExistingUsers: !!(state?.users?.length),
      skipSetup,
      // Datos de contacto del usuario
      setUserEmail,
      completeSetup,
      updateSettings,
      applyPreset,
      clearAllData,
      loadDevDemoData,
      exportBackup,
      importBackup,
      createSafetySnapshot,
      restoreSafetySnapshot,
      acknowledgeUpdate,
      applyUpdate,
      addSale,
      confirmSalePayment,
      cancelPendingSale,
      updatePendingSaleItems,
      issueElectronicInvoice,
      voidSale,
      addProduct,
      updateProduct,
      deleteProduct,
      restockProducts,
      addUser,
      updateUser,
      deleteUser,
      addDebt,
      updateDebt,
      deleteDebt,
      addDebtPayment,
      removeDebtPayment,
      recordPayroll,
      removePayroll,
      openCash,
      closeCash,
      deleteCashSession,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, toast, currentUser, isOnline, cloudBusinessId, syncing, lastSyncAt, cloudError],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useStore() {
  return useContext(StoreContext)
}
