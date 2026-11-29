export function computeFocusPurityScore(tabSwitches: number): number {
  const safeSwitches = Math.max(0, Math.floor(Number.isFinite(tabSwitches) ? tabSwitches : 0));
  return Math.max(0, Math.min(100, 100 - safeSwitches * 8));
}

export function getPurityTone(score: number): 'success' | 'warning' | 'danger' {
  if (score >= 85) return 'success';
  if (score >= 60) return 'warning';
  return 'danger';
}

