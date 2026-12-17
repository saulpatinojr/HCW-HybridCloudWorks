/**
 * A certification's pass rate, shown only when its source is recorded.
 *
 * The certification data carries a `successRate` on about fifty rows that no
 * source backs: the weekly catalogue refresh never fetches one, and none of
 * the rows says where its figure came from. A figure with nothing behind it
 * is not shown. To show one, give the row `successRateSource` (the web page
 * that states it) beside `successRate`.
 *
 * @param {{ successRate?: string|null, successRateSource?: string|null }|null|undefined} cert
 * @returns {{ rate: string, source: string }|null}
 */
export function sourcedPassRate(cert) {
  const rate = typeof cert?.successRate === 'string' ? cert.successRate.trim() : '';
  const source = typeof cert?.successRateSource === 'string' ? cert.successRateSource.trim() : '';
  if (!rate || !source.startsWith('https://')) return null;
  return { rate, source };
}
