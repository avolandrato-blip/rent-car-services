(function (root) {
  function calculateRental(rate12h, rate24h, hours) {
    const rate12 = Number(rate12h || 0);
    const parsedRate24 = rate24h === null || rate24h === undefined || rate24h === ''
      ? null
      : Number(rate24h);
    const rate24 = Number.isFinite(parsedRate24) && parsedRate24 > 0 ? parsedRate24 : null;
    const durationHours = Number(hours);
    const days = Math.max(1, Math.ceil(durationHours / 24));
    const billedHours = Math.max(1, Math.ceil(durationHours));
    if (!Number.isFinite(durationHours) || durationHours <= 0 || rate12 <= 0) {
      return { requiresQuote: true, rate12, rate24, days, billedHours, rentalAmount: null };
    }

    if (billedHours <= 12) {
      return { requiresQuote: false, rate12, rate24, days, billedHours, rentalAmount: rate12 };
    }
    if (billedHours > 48) {
      const discountRate = days >= 10 ? 0.10 : days >= 5 ? 0.03 : 0;
      return { requiresQuote: false, rate12, rate24, days, billedHours, rentalAmount: Math.round(rate12 * days * (1 - discountRate)) };
    }
    if (rate24 === null) {
      return { requiresQuote: true, rate12, rate24, days, billedHours, rentalAmount: null };
    }

    let rentalAmount;
    if (billedHours <= 24) rentalAmount = rate24;
    else if (billedHours <= 36) rentalAmount = rate24 + rate12;
    else if (billedHours <= 48) rentalAmount = rate24 * 2;

    rentalAmount = Math.round(rentalAmount);
    return { requiresQuote: false, rate12, rate24, days, billedHours, rentalAmount };
  }

  const api = { calculateRental };
  root.RentCarPricing = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
