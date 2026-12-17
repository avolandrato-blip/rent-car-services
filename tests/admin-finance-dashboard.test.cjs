const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const dashboardSource = fs.readFileSync(path.join(root, 'admin-finance-dashboard.js'), 'utf8');
const adminHtml = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
const context = { window: {} };
vm.runInNewContext(dashboardSource, context);
const calculate = context.window.RentCarAdminFinance.calculateDashboardTotals;

test('le dashboard reconnaît facturé = encaissé à la fin et ignore les contrats annulés', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  const reservations = [
    { id: 'ended-reserved', status: 'reserved', total_amount: 100000, end_at: '2026-12-16T12:00:00Z' },
    { id: 'ended-completed', status: 'completed', total_amount: 250000, end_at: '2026-12-17T11:00:00Z' },
    { id: 'future-paid', status: 'reserved', total_amount: 300000, end_at: '2026-12-20T12:00:00Z' },
    { id: 'future-partial', status: 'reserved', total_amount: 150000, deposit_amount: 50000, end_at: '2026-12-21T12:00:00Z' },
    { id: 'cancelled', status: 'cancelled', total_amount: 900000, end_at: '2026-12-15T12:00:00Z' },
    { id: 'pending', status: 'pre_reserved', total_amount: 400000, end_at: '2026-12-15T12:00:00Z' }
  ];
  const payments = [
    { reservation_id: 'ended-reserved', amount: 80000 },
    { reservation_id: 'future-paid', amount: 100000 },
    { reservation_id: 'future-paid', amount: 200000 },
    { reservation_id: 'future-partial', amount: 20000 },
    { reservation_id: 'cancelled', amount: 500000 }
  ];
  const totals = calculate(reservations, payments, now);
  assert.equal(totals.revenue, 350000);
  assert.equal(totals.collected, totals.revenue);
  assert.equal(totals.balance, 100000);
  assert.equal(totals.recognizedContracts, 2);
  assert.equal(totals.confirmedContracts, 4);
});

test('le dashboard charge le module de calcul et décrit la reconnaissance à l’échéance', () => {
  assert.match(adminHtml, /admin-finance-dashboard\.js\?v=/);
  assert.match(adminHtml, /calculateDashboardTotals\(reservations,payments\)/);
  assert.match(adminHtml, /Contrats échus — facturé = encaissé/);
  assert.match(adminHtml, /Sur les contrats confirmés non échus/);
});

test('les exports utilisent un point comme séparateur des milliers', () => {
  const financialSource = fs.readFileSync(path.join(root, 'financial.js'), 'utf8');
  const start = financialSource.indexOf('const groupedInteger =');
  const end = financialSource.indexOf('  const localDate', start);
  assert.ok(start >= 0 && end > start);
  const formatContext = {};
  vm.runInNewContext(`${financialSource.slice(start, end)}; globalThis.formatters = { money, excelMoney };`, formatContext);
  assert.equal(formatContext.formatters.money(1234567), '1.234.567 Ar');
  assert.equal(formatContext.formatters.excelMoney(1234567), '1.234.567');
  assert.match(financialSource, /\['Facturé \(Ar\)', excelMoney\(report\.totals\.billed\)\]/);
  assert.match(financialSource, /billed: excelMoney\(row\.billed\), cash: excelMoney\(row\.cash\)/);
  assert.doesNotMatch(financialSource, /function moneyCell/);
});

test('le formateur monétaire partagé garantit des points dans les montants administratifs', () => {
  const supabase = fs.readFileSync(path.join(root, 'supabase.js'), 'utf8');
  const formatContext = { window: {}, supabase: { createClient: () => ({}) } };
  vm.runInNewContext(supabase, formatContext);
  assert.equal(formatContext.window.formatMGA(1234567), '1.234.567 Ar');
  assert.equal(formatContext.window.formatMGA(0), '0 Ar');
});
