// Pruebas unitarias de mapeo y conectividad con Supabase
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'
import {
  toUuid,
  mapProductToRow,
  mapRowToProduct,
  mapSaleToRow,
  mapRowToSale,
  mapCashSessionToRow,
  mapRowToCashSession,
  mapDebtToRow,
  mapRowToDebt,
  mapPayrollToRow,
  mapRowToPayroll,
  mapStockEntryToRow,
  mapRowToStockEntry,
} from '../src/lib/cloudSync.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BIZ_ID = '11111111-1111-4111-a111-111111111111'

const check = (name, fn) => {
  const res = fn()
  console.log(`OK   ${name} -> ${JSON.stringify(res)}`)
}

// 1. UUID determinístico
check('toUuid convierte ID local a UUID válido', () => {
  const u1 = toUuid('prod-1')
  const u2 = toUuid('prod-1')
  assert.match(u1, UUID_RE)
  assert.equal(u1, u2)
  return u1
})

check('toUuid respeta UUIDs reales sin modificarlos', () => {
  const real = '550e8400-e29b-41d4-a716-446655440000'
  assert.equal(toUuid(real), real)
  return real
})

// 2. Round-trip de productos
check('mapProductToRow <-> mapRowToProduct', () => {
  const p = { id: 'p1', code: 'A01', name: 'Café', emoji: '☕', category: 'Bebidas', price: 3500, cost: 1200, stock: 12.5, minStock: 3, active: true }
  const row = mapProductToRow(p, BIZ_ID)
  assert.equal(row.business_id, BIZ_ID)
  assert.equal(row.stock, 12.5)
  const back = mapRowToProduct(row)
  assert.equal(back.name, 'Café')
  assert.equal(back.stock, 12.5)
  assert.equal(back.minStock, 3)
  return { id: back.id, stock: back.stock }
})

// 3. Round-trip de ventas
check('mapSaleToRow <-> mapRowToSale', () => {
  const s = { id: 'v1', number: 42, status: 'completada', saleType: 'mostrador', customer: 'Ana', subtotal: 10000, discountPct: 10, discountAmount: 1000, total: 9000, paymentMethod: 'efectivo', received: 10000, change: 1000, items: [{ productId: 'p1', qty: 2 }] }
  const row = mapSaleToRow(s, BIZ_ID)
  assert.equal(row.invoice_number, 42)
  assert.equal(row.total, 9000)
  const back = mapRowToSale(row)
  assert.equal(back.number, 42)
  assert.equal(back.items.length, 1)
  return { number: back.number, total: back.total }
})

// 4. Round-trip de caja, deudas, nómina y entradas de stock
check('mapCashSessionToRow <-> mapRowToCashSession', () => {
  const c = { id: 'c1', openedAt: '2026-12-04T08:00:00Z', openedByName: 'Admin', openingCash: 50000 }
  const row = mapCashSessionToRow(c, BIZ_ID, 'open')
  assert.equal(row.status, 'open')
  const back = mapRowToCashSession(row)
  assert.equal(back.openingCash, 50000)
  return back.openingCash
})

check('mapDebtToRow <-> mapRowToDebt', () => {
  const d = { id: 'd1', type: 'cobrar', person: 'Carlos', concept: 'Fiado', amount: 15000, status: 'pendiente', payments: [] }
  const row = mapDebtToRow(d, BIZ_ID)
  const back = mapRowToDebt(row)
  assert.equal(back.person, 'Carlos')
  assert.equal(back.amount, 15000)
  return back.amount
})

check('mapPayrollToRow <-> mapRowToPayroll', () => {
  const p = { id: 'pay1', period: '2026-12', userName: 'Luis', baseSalary: 1300000, commission: 50000, total: 1350000 }
  const row = mapPayrollToRow(p, BIZ_ID)
  const back = mapRowToPayroll(row)
  assert.equal(back.total, 1350000)
  return back.total
})

check('mapStockEntryToRow <-> mapRowToStockEntry', () => {
  const e = { id: 'e1', supplier: 'Distribuidora', totalCost: 80000, items: [{ productId: 'p1', qty: 10 }] }
  const row = mapStockEntryToRow(e, BIZ_ID)
  const back = mapRowToStockEntry(row)
  assert.equal(back.totalCost, 80000)
  assert.equal(back.items.length, 1)
  return back.totalCost
})

// 5. Prueba de conectividad real con Supabase (.env.local) y verificación de RLS
const envPath = path.resolve(process.cwd(), '.env.local')
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, 'utf8')
  const url = envText.match(/^VITE_SUPABASE_URL=(.+)$/m)?.[1]?.trim()
  const key = envText.match(/^VITE_SUPABASE_ANON_KEY=(.+)$/m)?.[1]?.trim()
  if (url && key) {
    const client = createClient(url, key, { auth: { persistSession: false } })
    const { data, error } = await client.from('businesses').select('id').limit(1)
    assert.equal(error, null, `Error conectando a Supabase: ${error?.message}`)
    assert.deepEqual(data, [], 'RLS debe impedir lectura anónima de businesses')
    console.log('OK   conexión real a Supabase + RLS anónimo verificado -> []')
  }
}

console.log('\nRESULT: ALL PASS')
