/**
 * Deterministic UPI Deep-Link Builder (NPCI UPI Linking Spec)
 * Generates standard `upi://pay?...` URLs that open directly in GPay, PhonePe,
 * Paytm, BHIM, or any installed Indian UPI app.
 */

export interface UpiPayParams {
  vpa: string; // e.g. name@okaxis
  payeeName: string;
  amountRupees: number;
  note?: string;
}

export function buildUpiPayUri(params: UpiPayParams): string {
  const vpa = params.vpa.trim();
  const pn = params.payeeName.trim() || 'Friend';
  const am = Math.max(0.01, Math.round(params.amountRupees * 100) / 100).toFixed(2);
  const tn = (params.note || 'FocusFlow Split Settlement').trim().slice(0, 60);

  const search = new URLSearchParams({
    pa: vpa,
    pn,
    am,
    cu: 'INR',
    tn,
  });
  return `upi://pay?${search.toString()}`;
}

export function isValidUpiVpa(vpa: string): boolean {
  return /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/.test(vpa.trim());
}
