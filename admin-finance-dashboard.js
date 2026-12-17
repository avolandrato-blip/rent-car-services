(() => {
  'use strict';

  function calculateDashboardTotals(reservations = [], payments = [], now = Date.now()) {
    const eligible = reservations.filter(row => ['reserved', 'completed'].includes(row.status));
    const paymentTotals = new Map();
    for (const payment of payments) {
      const id = payment.reservation_id;
      paymentTotals.set(id, (paymentTotals.get(id) || 0) + Number(payment.amount || 0));
    }

    let revenue = 0;
    let collected = 0;
    let balance = 0;
    let recognizedContracts = 0;
    for (const reservation of eligible) {
      const total = Math.max(0, Number(reservation.total_amount || 0));
      const paid = Math.max(Number(reservation.deposit_amount || 0), paymentTotals.get(reservation.id) || 0);
      const endTime = reservation.end_at ? new Date(reservation.end_at).getTime() : NaN;
      if (Number.isFinite(endTime) && endTime <= now) {
        // À l’échéance, le livre financier reconnaît la totalité du contrat comme encaissée.
        revenue += total;
        collected += total;
        recognizedContracts += 1;
      } else {
        // Un contrat non échu n’est pas encore reconnu en chiffre d’affaires.
        balance += Math.max(0, total - paid);
      }
    }

    return { revenue, collected, balance, recognizedContracts, confirmedContracts: eligible.length };
  }

  window.RentCarAdminFinance = { calculateDashboardTotals };
})();
