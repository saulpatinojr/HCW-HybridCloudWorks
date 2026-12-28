const usd = (minimumFractionDigits, maximumFractionDigits) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits,
    maximumFractionDigits,
  });

/** One line of a design's monthly cost, in dollars. */
export const lineCost = ({ quantity, unitPrice }) => quantity * unitPrice;

/** The whole month, in dollars. */
export const monthlyTotal = (lines) => lines.reduce((sum, line) => sum + lineCost(line), 0);

/** `$1,218.74` */
export const inDollars = (amount) => usd(2, 2).format(amount);

/** A unit price keeps the digits its meter has: `$0.36`, `$0.0144`. */
export const unitPriceInDollars = (price) => usd(2, 4).format(price);

/** `$1,220`: the total to the nearest ten, which is as exact as an estimate gets. */
export const roundedTotal = (lines) => usd(0, 0).format(Math.round(monthlyTotal(lines) / 10) * 10);
