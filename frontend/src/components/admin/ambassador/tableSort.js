/**
 * Sorting for the hub's lists: pressing a column's name sorts by it, pressing
 * it again turns the order round, and a third press goes back to the list's
 * own order. Pure, so tableSort.test.js can pin it.
 *
 * A sort is `{ id, dir }` (`dir` is 'asc' or 'desc'), or null for the list's
 * own order.
 */

/** The sort after a press on column `id`. */
export function nextSort(sort, id) {
  if (sort?.id !== id) return { id, dir: 'asc' };
  return sort.dir === 'asc' ? { id, dir: 'desc' } : null;
}

const isBlank = (value) => value === null || value === undefined || value === '';

function compare(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * The rows in the order `sort` asks for. `values` holds, by column id, how to
 * read a row's value. A row with no value goes last in both directions, and
 * equal rows keep the order they came in.
 */
export function sortTable(rows, sort, values) {
  const read = sort && values[sort.id];
  if (!read) return rows;
  const turn = sort.dir === 'desc' ? -1 : 1;
  return rows
    .map((row) => ({ row, value: read(row) }))
    .sort((a, b) => {
      if (isBlank(a.value) || isBlank(b.value)) return isBlank(a.value) - isBlank(b.value);
      return turn * compare(a.value, b.value);
    })
    .map(({ row }) => row);
}
