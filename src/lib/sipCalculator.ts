/**
 * Deterministic Indian SIP + Step-Up Wealth & LTCG Calculator (Zero AI)
 * Uses monthly compounding with annual step-up %, inflation-adjusted real value,
 * and India equity LTCG rule (12.5% on gains above ₹1,25,000 exemption).
 */

export interface SipInput {
  monthlySip: number;         // Initial monthly SIP in INR
  annualStepUpPct: number;    // Annual SIP increase % (e.g. 10)
  annualReturnPct: number;    // Expected CAGR % (e.g. 12)
  years: number;              // Investment horizon (1-40)
  inflationPct: number;       // Annual inflation % (e.g. 6)
  ltcgExemption?: number;     // Default ₹1,25,000
  ltcgTaxRatePct?: number;    // Default 12.5%
}

export interface SipYearRow {
  year: number;
  monthlySip: number;
  investedThisYear: number;
  totalInvested: number;
  corpus: number;
  gains: number;
  realValue: number;
}

export interface SipResult {
  totalInvested: number;
  finalCorpus: number;
  totalGains: number;
  realValue: number;
  taxableGain: number;
  estimatedLtcgTax: number;
  postTaxCorpus: number;
  postTaxRealValue: number;
  years: SipYearRow[];
}

export function calculateStepUpSip(input: SipInput): SipResult {
  const initialSip = Math.max(0, Number(input.monthlySip) || 0);
  const stepUpRate = Math.max(0, Number(input.annualStepUpPct) || 0) / 100;
  const annualReturn = Math.max(0, Number(input.annualReturnPct) || 0) / 100;
  const monthlyRate = Math.pow(1 + annualReturn, 1 / 12) - 1;
  const horizonYears = Math.min(40, Math.max(1, Math.round(Number(input.years) || 1)));
  const inflationRate = Math.max(0, Number(input.inflationPct) || 0) / 100;
  const exemption = input.ltcgExemption ?? 125_000;
  const taxRate = (input.ltcgTaxRatePct ?? 12.5) / 100;

  let corpus = 0;
  let totalInvested = 0;
  let currentSip = initialSip;
  const rows: SipYearRow[] = [];

  for (let y = 1; y <= horizonYears; y++) {
    let investedThisYear = 0;
    for (let m = 0; m < 12; m++) {
      corpus = (corpus + currentSip) * (1 + monthlyRate);
      investedThisYear += currentSip;
    }
    totalInvested += investedThisYear;
    const gains = Math.max(0, corpus - totalInvested);
    const realValue = corpus / Math.pow(1 + inflationRate, y);

    rows.push({
      year: y,
      monthlySip: Math.round(currentSip),
      investedThisYear: Math.round(investedThisYear),
      totalInvested: Math.round(totalInvested),
      corpus: Math.round(corpus),
      gains: Math.round(gains),
      realValue: Math.round(realValue),
    });

    currentSip = currentSip * (1 + stepUpRate);
  }

  const finalCorpus = Math.round(corpus);
  const roundedInvested = Math.round(totalInvested);
  const totalGains = Math.max(0, finalCorpus - roundedInvested);
  const taxableGain = Math.max(0, totalGains - exemption);
  const estimatedLtcgTax = Math.round(taxableGain * taxRate);
  const postTaxCorpus = finalCorpus - estimatedLtcgTax;
  const realValue = Math.round(finalCorpus / Math.pow(1 + inflationRate, horizonYears));
  const postTaxRealValue = Math.round(postTaxCorpus / Math.pow(1 + inflationRate, horizonYears));

  return {
    totalInvested: roundedInvested,
    finalCorpus,
    totalGains,
    realValue,
    taxableGain: Math.round(taxableGain),
    estimatedLtcgTax,
    postTaxCorpus,
    postTaxRealValue,
    years: rows,
  };
}
