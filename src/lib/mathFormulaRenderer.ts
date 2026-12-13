const LATEX_SYMBOLS: Record<string, string> = {
  '\\alpha': 'α',
  '\\beta': 'β',
  '\\gamma': 'γ',
  '\\delta': 'δ',
  '\\epsilon': 'ε',
  '\\theta': 'θ',
  '\\lambda': 'λ',
  '\\mu': 'μ',
  '\\pi': 'π',
  '\\sigma': 'σ',
  '\\Sigma': 'Σ',
  '\\omega': 'ω',
  '\\Omega': 'Ω',
  '\\Delta': 'Δ',
  '\\Phi': 'Φ',
  '\\sum': '∑',
  '\\prod': '∏',
  '\\int': '∫',
  '\\infty': '∞',
  '\\approx': '≈',
  '\\neq': '≠',
  '\\le': '≤',
  '\\leq': '≤',
  '\\ge': '≥',
  '\\geq': '≥',
  '\\pm': '±',
  '\\times': '×',
  '\\cdot': '·',
  '\\div': '÷',
  '\\in': '∈',
  '\\notin': '∉',
  '\\subset': '⊂',
  '\\cup': '∪',
  '\\cap': '∩',
  '\\forall': '∀',
  '\\exists': '∃',
  '\\rightarrow': '→',
  '\\to': '→',
  '\\implies': '⇒',
  '\\iff': '⇔',
  '\\sqrt': '√',
};

const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', 'n': 'ⁿ', 'i': 'ⁱ',
};

const SUBSCRIPTS: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', 'i': 'ᵢ', 'n': 'ₙ', 'k': 'ₖ',
};

function mapChars(str: string, table: Record<string, string>, fallbackPrefix: string): string {
  const chars = Array.from(str);
  if (chars.every((c) => table[c])) {
    return chars.map((c) => table[c]).join('');
  }
  return `${fallbackPrefix}(${str})`;
}

/**
 * Deterministic, zero-dependency LaTeX math expression formatter (safe plain text / Unicode).
 * Converts inline `$...$`, `$$...$$`, `\frac{a}{b}`, symbols, superscripts, and subscripts.
 */
export function formatLatexMathText(input: string): string {
  let out = input.replace(/\$\$([\s\S]+?)\$\$|\$([^$]+?)\$/g, (_, block, inline) => {
    return (block ?? inline ?? '').trim();
  });

  // \frac{a}{b} -> (a)/(b)
  out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
  // \sqrt{x} -> √(x)
  out = out.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');

  for (const [tex, uni] of Object.entries(LATEX_SYMBOLS)) {
    out = out.split(tex).join(uni);
  }

  out = out.replace(/\^\{([^{}]+)\}/g, (_, g) => mapChars(g, SUPERSCRIPTS, '^'));
  out = out.replace(/_\{([^{}]+)\}/g, (_, g) => mapChars(g, SUBSCRIPTS, '_'));
  out = out.replace(/\^([0-9ni+-])/g, (_, c) => SUPERSCRIPTS[c] || `^${c}`);
  out = out.replace(/_([0-9ink+-])/g, (_, c) => SUBSCRIPTS[c] || `_${c}`);

  return out;
}

export const BUILT_IN_STUDY_FORMULAS: Array<{ topic: string; title: string; latex: string }> = [
  { topic: 'Prob & Stats', title: "Bayes' Theorem", latex: 'P(A|B) = \\frac{P(B|A) \\cdot P(A)}{P(B)}' },
  { topic: 'Prob & Stats', title: 'Variance', latex: '\\sigma^2 = E[X^2] - (E[X])^2' },
  { topic: 'Prob & Stats', title: 'Normal PDF', latex: 'f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}' },
  { topic: 'COA', title: 'Amdahl Speedup', latex: 'S_{latency} = \\frac{1}{(1 - p) + \\frac{p}{s}}' },
  { topic: 'COA', title: 'CPU Time', latex: 'T_{CPU} = IC \\times CPI \\times T_{cycle}' },
  { topic: 'DSA', title: 'Master Theorem (Case 2)', latex: 'T(n) = aT(n/b) + \\Theta(n^{\\log_b a}) \\implies \\Theta(n^{\\log_b a} \\log n)' },
];
