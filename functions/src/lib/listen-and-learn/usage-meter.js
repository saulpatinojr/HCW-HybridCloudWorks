/**
 * usage-meter.js — the usage rows of one run, and what they come to.
 *
 * A row is written as soon as the work it stands for has been paid for, and
 * before anything is saved: the provider charges for a script or a reading
 * whether or not the episode is then kept (it may have been deleted, or the
 * save may fail), and the Usage tab has to show what was spent.
 */
import { totalCostUsd } from '../ai/usage.js';

/**
 * @param {(records: object[]) => Promise<object[]>} recordUsage never throws (ai/usage.js)
 * @returns {{ costUsd: number, record: (records: object[]) => Promise<object[]> }}
 */
export function meteredUsage(recordUsage) {
  const meter = { costUsd: 0 };
  meter.record = async (records) => {
    if (records.length === 0) return [];
    const rows = await recordUsage(records);
    meter.costUsd = totalCostUsd([{ estimatedCostUsd: meter.costUsd }, ...rows]);
    return rows;
  };
  return meter;
}
