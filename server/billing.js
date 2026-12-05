// Monetisation architecture ONLY. There is deliberately no checkout, no payment provider call
// and no simulated success: RentRight is free to use today. The planned model is a one-time
// $9.99 per audit, recorded on analyses.paid_at / analyses.payment_ref (columns already exist).
//
// To enable later: implement `createCheckout` against a real provider (for example LingCode
// payments or Stripe), verify the provider's signed webhook server-side, and only then set
// paid_at. Never trust a client-side "paid" flag.

export function billingStatus(cfg) {
  return {
    enabled: false,
    plannedPriceCents: cfg.auditPriceCents,
    currency: 'usd',
    model: 'one-time per audit',
    message: 'Payments are not enabled. Audits are free while RentRight is in preview; a $9.99 per-audit price is planned.',
  };
}

export class PaymentsNotEnabled extends Error {
  constructor() {
    super('Payments are not enabled. No charge has been made.');
    this.status = 501;
    this.code = 'payments_not_enabled';
  }
}

export function createCheckout() {
  throw new PaymentsNotEnabled();
}
