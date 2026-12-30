/** US dollars from whole millionths of a dollar. */
export function formatAmount(millionths: number): string {
  if (millionths > 0 && millionths < 10_000) return 'under $0.01';
  const cents = Math.round(millionths / 10_000);
  const dollars = (cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return '$' + dollars;
}

export function formatCost({ low, high }: { low: number; high: number }): string {
  const from = formatAmount(low);
  const to = formatAmount(high);
  return from === to ? from : from + ' to ' + to;
}
