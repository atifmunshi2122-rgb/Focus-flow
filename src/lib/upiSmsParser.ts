/**
 * 100% Deterministic Bank & UPI SMS Parser (Zero-AI)
 * Parses Indian Bank / UPI / Card SMS alerts (HDFC, SBI, ICICI, Axis, Kotak,
 * GPay, PhonePe, Paytm, BHIM) into structured Expense or Income entries.
 */

export interface ParsedUpiSms {
  type: 'expense' | 'income';
  amount: number;
  merchant: string;
  category: string;
  paymentMethod: 'upi_bank' | 'credit_card' | 'debit_card' | 'cash';
  date: string | null; // YYYY-MM-DD if detected
  referenceId: string | null;
  confidence: 'high' | 'medium';
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  sept: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

const CATEGORY_RULES: Array<{ pattern: RegExp; category: string }> = [
  {
    pattern: /zomato|swiggy|dominos|kfc|mcdonald|starbucks|chai|cafe|coffee|bakery|restaurant|dhaba|biryani|pizza|burger|canteen|mess|food/i,
    category: 'Food & Dining',
  },
  {
    pattern: /uber|ola|rapido|irctc|metro|rail|petrol|fuel|hpcl|bpcl|iocl|indianoil|fastag|toll|auto|cab|bus|flight|indigo|airindia/i,
    category: 'Transportation',
  },
  {
    pattern: /blinkit|zepto|instamart|bigbasket|dmart|grocery|supermarket|kirana|milk|sabzi|fresh/i,
    category: 'Groceries',
  },
  {
    pattern: /amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance digital|decathlon|mall|store/i,
    category: 'Shopping',
  },
  {
    pattern: /jio|airtel|vi\b|vodafone|bsnl|electricity|cesc|bescom|mseb|tata power|gas|broadband|wifi|act fibernet|recharge|netflix|spotify|youtube|prime|hotstar|icloud|apple/i,
    category: 'Bills & Utilities',
  },
  {
    pattern: /apollo|pharmeasy|1mg|medplus|hospital|clinic|pharmacy|doctor|lab|diagnostic|gym|cult/i,
    category: 'Health & Fitness',
  },
  {
    pattern: /udemy|coursera|book|stationery|xerox|print|tuition|college|university|exam|fee|gate|leetcode/i,
    category: 'Education',
  },
  {
    pattern: /bookmyshow|pvr|inox|cinema|movie|steam|playstation|gaming/i,
    category: 'Entertainment',
  },
  {
    pattern: /rent|pg\b|hostel|maintenance|broker/i,
    category: 'Housing',
  },
];

function inferCategory(merchant: string, rawText: string, type: 'expense' | 'income'): string {
  if (type === 'income') {
    if (/salary|payroll|stipend/i.test(rawText)) return 'Salary';
    if (/refund|reversal|cashback/i.test(rawText)) return 'Refund / Cashback';
    if (/dividend|interest/i.test(rawText)) return 'Investments';
    return 'Freelance / Transfer';
  }
  const haystack = `${merchant} ${rawText}`;
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(haystack)) return rule.category;
  }
  return 'General';
}

function parseDateFromSms(text: string): string | null {
  // Format 1: 29-Nov-26 or 29 Nov 2026
  const alphaMatch = text.match(/\b(\d{1,2})[-\s/](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[-\s/](\d{2,4})\b/i);
  if (alphaMatch) {
    const dd = alphaMatch[1].padStart(2, '0');
    const mm = MONTH_MAP[alphaMatch[2].toLowerCase().slice(0, 3)] || '01';
    const yy = alphaMatch[3].length === 2 ? `20${alphaMatch[3]}` : alphaMatch[3];
    return `${yy}-${mm}-${dd}`;
  }

  // Format 2: 29/11/2026 or 29-11-26
  const numMatch = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/);
  if (numMatch) {
    const a = Number(numMatch[1]);
    const b = Number(numMatch[2]);
    if (a >= 1 && a <= 31 && b >= 1 && b <= 12) {
      const dd = String(a).padStart(2, '0');
      const mm = String(b).padStart(2, '0');
      const yy = numMatch[3].length === 2 ? `20${numMatch[3]}` : numMatch[3];
      return `${yy}-${mm}-${dd}`;
    }
  }

  // Format 3: YYYY-MM-DD
  const isoMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  return null;
}

function cleanMerchant(raw: string): string {
  return raw
    .replace(/\b(via|using|on|ref|utr|upi|txn|avl|bal|balance|info|a\/c|acct|ac)\b.*$/i, '')
    .replace(/[@._-]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s&'()-]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 48);
}

export function parseUpiOrBankSms(smsText: string): ParsedUpiSms | null {
  const text = smsText.trim();
  if (!text) return null;

  // 1. Extract Amount (supports Rs. 240, Rs.240.50, INR 1,200, ₹499, etc.)
  const amountRegex = /(?:rs\.?|inr|₹)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i;
  const fallbackAmountRegex = /(?:debited|credited|paid|spent|sent|received)\s+(?:by\s+|with\s+)?(?:rs\.?|inr|₹)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i;
  const amtMatch = text.match(amountRegex) || text.match(fallbackAmountRegex);
  if (!amtMatch) return null;

  const amount = Number(amtMatch[1].replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;

  // 2. Determine Expense vs Income
  const isCredit =
    /\b(credited|received|refunded|refund|cashback|deposited|cr\b)\b/i.test(text) &&
    !/\b(debited|spent|paid|withdrawn|sent|dr\b)\b/i.test(text);
  const type: 'expense' | 'income' = isCredit ? 'income' : 'expense';

  // 3. Payment Method
  let paymentMethod: ParsedUpiSms['paymentMethod'] = 'upi_bank';
  if (/credit\s*card|\bcc\b/i.test(text)) {
    paymentMethod = 'credit_card';
  } else if (/debit\s*card|\bdc\b|atm\s*wdl/i.test(text)) {
    paymentMethod = 'debit_card';
  } else if (/cash\b/i.test(text)) {
    paymentMethod = 'cash';
  }

  // 4. Merchant / Payer Extraction
  const merchantPatterns = [
    /\b(?:at|to|paid to|sent to|towards|merchant)\s+([A-Za-z0-9][A-Za-z0-9\s&.'@_-]{1,42})/i,
    /\b(?:vpa|upi\/p2[am]\/[0-9]+\/|info[:\s]+)\s*([A-Za-z0-9][A-Za-z0-9\s&.'@_-]{1,42})/i,
    /\b(?:from|by)\s+([A-Za-z0-9][A-Za-z0-9\s&.'@_-]{1,42})/i,
  ];

  let merchant = '';
  for (const pat of merchantPatterns) {
    const m = text.match(pat);
    if (m?.[1]) {
      const cleaned = cleanMerchant(m[1]);
      if (cleaned.length >= 2 && !/^(a\/c|account|your|bank|xx\d+)/i.test(cleaned)) {
        merchant = cleaned;
        break;
      }
    }
  }

  if (!merchant) {
    merchant = type === 'income' ? 'Bank / UPI Credit' : 'UPI / Card Payment';
  }

  // Title-case all-caps merchants like ZOMATO -> Zomato
  if (merchant === merchant.toUpperCase() && merchant.length > 3) {
    merchant = merchant
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  // 5. Reference / UTR ID
  const refMatch = text.match(/\b(?:utr|ref(?:\s*no\.?)?|txn(?:\s*id)?)\s*[:#-]?\s*([A-Za-z0-9]{6,20})\b/i);
  const referenceId = refMatch ? refMatch[1] : null;

  const date = parseDateFromSms(text);
  const category = inferCategory(merchant, text, type);

  return {
    type,
    amount,
    merchant,
    category,
    paymentMethod,
    date,
    referenceId,
    confidence: merchant !== 'UPI / Card Payment' && merchant !== 'Bank / UPI Credit' ? 'high' : 'medium',
  };
}
