// Pruebas de integración multi-negocio y multi-usuario (aislamiento, caja, stock, deudas y Supabase)
import assert from 'node:assert/strict'
import {
  mapProductToRow,
  mapRowToProduct,
  mapSaleToRow,
  mapRowToSale,
  mapCashSessionToRow,
  mapRowToCashSession,
  mapStockEntryToRow,
  mapRowToStockEntry,
  mapDebtToRow,
  mapRowToDebt,
  mapPayrollToRow,
  mapRowToPayroll,
} from '../src/lib/cloudSync.js'
import { deductStockForItems, restoreStockForItems, pendingSalesToReceivables, releaseReceivableForSale } from '../src/utils/debts.js'
import { cashSessionSummary } from '../src/utils/cash.js'
import { paymentAmounts } from '../src/utils/payments.js'
import { emitElectronicInvoice } from '../src/utils/einvoice.js'
import { settingsFromPreset } from '../src/data/businessSettings.js'

const check = (name, fn) => {
  const res = fn()
  console.log(`OK   ${name} -> ${JSON.stringify(res)}`)
}

// Dos negocios independientes con varios usuarios cada uno
const BIZ_A = '11111111-1111-4111-a111-111111111111' // Bocados Café Bar
const BIZ_B = '22222222-2222-4222-a222-222222222222' // Ferretería El Tornillo

const settingsA = settingsFromPreset('cafeteria', { businessName: 'Bocados Café Bar', setupCompleted: true })
const settingsB = settingsFromPreset('tienda', { businessName: 'Ferretería El Tornillo', setupCompleted: true })

const usersA = [
  { id: 'uA1', username: 'juan', name: 'Juan Admin', role: 'admin', active: true },
  { id: 'uA2', username: 'claudia', name: 'Claudia Cajera', role: 'vendedor', active: true },
]
const usersB = [
  { id: 'uB1', username: 'carlos', name: 'Carlos Dueño', role: 'admin', active: true },
  { id: 'uB2', username: 'luisa', name: 'Luisa Vendedora', role: 'vendedor', active: true },
]

let productsA = [
  { id: 'a-cafe', code: 'C01', name: 'Café', price: 2500, cost: 800, stock: 20, minStock: 5, active: true },
  { id: 'a-agua', code: 'B01', name: 'Agua Mía', price: 2000, cost: 700, stock: 50, minStock: 10, active: true },
]
let productsB = [
  { id: 'b-martillo', code: 'F01', name: 'Martillo', price: 18000, cost: 9000, stock: 12, minStock: 2, active: true },
  { id: 'b-clavos', code: 'F02', name: 'Clavos 1lb', price: 4500, cost: 2000, stock: 30, minStock: 5, active: true },
]

// 1. Ventas simultáneas en ambos negocios con distintos vendedores
check('Negocio A: Claudia vende 2 cafés + 1 agua (efectivo) y descuenta stock', () => {
  const items = [
    { productId: 'a-cafe', name: 'Café', price: 2500, cost: 800, qty: 2 },
    { productId: 'a-agua', name: 'Agua Mía', price: 2000, cost: 700, qty: 1 },
  ]
  productsA = deductStockForItems(productsA, items)
  assert.equal(productsA[0].stock, 18)
  assert.equal(productsA[1].stock, 49)
  // Negocio B intacto
  assert.equal(productsB[0].stock, 12)
  const pay = paymentAmounts(7000, 10000)
  assert.equal(pay.change, 3000)
  const doc = emitElectronicInvoice(
    { id: 'V-A-1', number: 1, total: 7000, subtotal: 7000, items, cashier: usersA[1].name, date: '2026-12-05T15:00:00Z' },
    settingsA,
  )
  assert.equal(doc.isOfficialDian, false)
  assert.ok(doc.number.startsWith('DOC-'))
  return { stockCafe: productsA[0].stock, doc: doc.number, change: pay.change }
})

check('Negocio B: Luisa vende 1 martillo fiado (pendiente) y luego se anula devolviendo stock', () => {
  const items = [{ productId: 'b-martillo', name: 'Martillo', price: 18000, cost: 9000, qty: 1 }]
  productsB = deductStockForItems(productsB, items)
  assert.equal(productsB[0].stock, 11)
  productsB = restoreStockForItems(productsB, items)
  assert.equal(productsB[0].stock, 12)
  // Negocio A sigue intacto
  assert.equal(productsA[0].stock, 18)
  return { stockMartillo: productsB[0].stock }
})

// 2. Arqueo de caja y cuentas por cobrar en Negocio A
check('Negocio A: arqueo de caja con efectivo, transferencia con cambio y fiado al cierre', () => {
  const session = {
    id: 'cash-A-1',
    openedAt: '2026-12-05T12:00:00Z',
    openedBy: usersA[0].name,
    openingCash: 50000,
    withdrawals: 5000,
    otherIncome: 0,
  }
  const sales = [
    {
      id: 'V-A-1',
      number: 1,
      status: 'completada',
      total: 7000,
      paymentMethod: 'efectivo',
      received: 10000,
      change: 3000,
      sessionId: session.id,
      date: '2026-12-05T13:00:00Z',
      cashier: usersA[1].name,
      items: [{ productId: 'a-cafe', qty: 2, price: 2500, cost: 800 }],
    },
    {
      id: 'V-A-2',
      number: 2,
      status: 'completada',
      total: 10000,
      paymentMethod: 'transferencia',
      received: 12000,
      change: 2000, // cambio devuelto en efectivo del cajón
      sessionId: session.id,
      date: '2026-12-05T14:00:00Z',
      cashier: usersA[0].name,
      items: [{ productId: 'a-agua', qty: 5, price: 2000, cost: 700 }],
    },
    {
      id: 'V-A-3',
      number: 3,
      status: 'pendiente',
      customer: 'Pedro',
      total: 4500,
      sessionId: session.id,
      date: '2026-12-05T15:00:00Z',
      cashier: usersA[1].name,
      items: [],
    },
  ]
  const summary = cashSessionSummary({ sales, session, settings: settingsA, products: productsA, until: '2026-12-05T18:00:00Z' })
  // 50000 apertura + 7000 efectivo - 2000 cambio de transferencia - 5000 retiro = 50000
  assert.equal(summary.expectedCash, 50000)

  const receivables = pendingSalesToReceivables([sales[2]], [], '2026-12-05T18:00:00Z')
  assert.equal(receivables.length, 1)
  assert.equal(receivables[0].amount, 4500)

  const afterPaid = releaseReceivableForSale(receivables, 'V-A-3', 4500)
  assert.equal(afterPaid.length, 0)
  return { expectedCash: summary.expectedCash, receivablesCreated: receivables.length }
})

// 3. Aislamiento de mappers Supabase entre Negocio A y Negocio B (incluyendo campos nuevos)
check('Mappers Supabase: aislamiento por business_id y campos de reabastecimiento/caja/venta', () => {
  const rowProdA = mapProductToRow(productsA[0], BIZ_A)
  const rowProdB = mapProductToRow(productsB[0], BIZ_B)
  assert.equal(rowProdA.business_id, BIZ_A)
  assert.equal(rowProdB.business_id, BIZ_B)
  assert.notEqual(rowProdA.id, rowProdB.id)
  assert.equal(mapRowToProduct(rowProdA).name, 'Café')
  assert.equal(mapRowToProduct(rowProdB).name, 'Martillo')

  const restockRow = mapStockEntryToRow(
    { id: 'ent-1', by: usersA[0].name, units: 24, cost: 48000, lines: [{ productId: 'a-agua', qty: 24, cost: 2000 }], note: 'Proveedor' },
    BIZ_A,
  )
  assert.equal(restockRow.total_units, 24)
  assert.equal(restockRow.total_cost, 48000)
  assert.equal(restockRow.created_by_name, 'Juan Admin')
  const restockBack = mapRowToStockEntry(restockRow)
  assert.equal(restockBack.units, 24)
  assert.equal(restockBack.cost, 48000)

  const cashRow = mapCashSessionToRow(
    { id: 'cash-A-1', openedAt: '2026-12-05T12:00:00Z', openedBy: 'Juan Admin', closedBy: 'Claudia Cajera', openingCash: 50000, countedCash: 50000 },
    BIZ_A,
    'closed',
  )
  assert.equal(cashRow.opened_by_name, 'Juan Admin')
  assert.equal(cashRow.closed_by_name, 'Claudia Cajera')
  assert.equal(mapRowToCashSession(cashRow).closedByName, 'Claudia Cajera')

  const saleRow = mapSaleToRow(
    { id: 'V-A-1', number: 1, total: 7000, subtotal: 7000, cashier: 'Claudia Cajera', status: 'completada' },
    BIZ_A,
  )
  assert.equal(saleRow.cashier_name, 'Claudia Cajera')
  assert.equal(mapRowToSale(saleRow).number, 1)

  const debtRow = mapDebtToRow({ id: 'd-B-1', type: 'cobrar', person: 'Pedro', amount: 4500, status: 'pendiente' }, BIZ_B)
  assert.equal(debtRow.business_id, BIZ_B)
  assert.equal(mapRowToDebt(debtRow).person, 'Pedro')

  const payRow = mapPayrollToRow({ id: 'p-B-1', period: '2026-12', userName: usersB[1].name, baseSalary: 1400000, total: 1400000 }, BIZ_B)
  assert.equal(payRow.business_id, BIZ_B)
  assert.equal(mapRowToPayroll(payRow).total, 1400000)

  return { bizA: rowProdA.business_id.slice(0, 8), bizB: rowProdB.business_id.slice(0, 8) }
})

console.log('\nRESULT: ALL MULTI-TENANT PASS')
