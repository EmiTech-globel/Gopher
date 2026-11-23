// Paystack Nigeria, local channels: 1.5% + ₦100, capped at ₦2,000.
// The ₦100 flat part is waived for payments under ₦2,500, but the 1.5%
// still applies, so small orders are NOT free of fees.
//
// Gopher passes the fee on to the customer (the dashboard's "pass fees"
// setting), so Paystack adds it on top at checkout and Gopher receives the
// full amount. Paystack works the fee out at checkout from the payment
// method, so this is an ESTIMATE for local cards, bank transfer and USSD:
// the checkout total is the final word. International cards cost more
// (3.9% + ₦100).
const RATE = 0.015;
const FLAT = 100;
const FLAT_WAIVED_BELOW = 2500;
const CAP = 2000;

export function calculateProcessingFee(amount: number): number {
  if (amount <= 0) return 0;
  const flat = amount < FLAT_WAIVED_BELOW ? 0 : FLAT;
  if (RATE * amount + flat >= CAP) return CAP;
  // The fee is a share of what the customer pays, not of the price, so the
  // amount is grossed up until Gopher nets the full price.
  const charged = (amount + flat) / (1 - RATE);
  return Math.ceil((charged - amount) * 100) / 100;
}

export function formatNaira(value: number): string {
  return value.toLocaleString("en-NG", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}
