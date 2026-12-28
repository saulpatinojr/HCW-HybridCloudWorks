/**
 * What a design costs in a month, line by line: how many, at what price, and
 * where and when the price was read. The total is added up here from those
 * lines, so it cannot drift from them.
 */
import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatIsoDay } from '@/lib/designDetails/isoDay';
import {
  inDollars,
  lineCost,
  monthlyTotal,
  unitPriceInDollars,
} from '@/lib/designDetails/monthlyCost';

const COUNT = new Intl.NumberFormat('en-US');
const NUMBER_CELL = 'px-3 py-2 text-right whitespace-nowrap tabular-nums';

function CostRow({ line }) {
  return (
    <tr className="border-t border-border align-top">
      <th scope="row" className="py-2 pr-3 text-left font-normal text-ink">
        {line.label}
        {line.note && <span className="block text-sm text-ink-2">{line.note}</span>}
      </th>
      <td className={`${NUMBER_CELL} text-ink-2`}>
        {COUNT.format(line.quantity)} {line.unit}
      </td>
      <td className={`${NUMBER_CELL} text-ink-2`}>{unitPriceInDollars(line.unitPrice)}</td>
      <td className={`${NUMBER_CELL} pr-0 font-semibold text-ink`}>{inDollars(lineCost(line))}</td>
    </tr>
  );
}

export default function MonthlyCost({ cost }) {
  const { lines, assumptions = [], region, checkedOn, source } = cost;
  return (
    <Card className="col-span-full bg-card" data-testid="monthly-cost">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">What it costs in a month</CardTitle>
        <p className="m-0 text-ink-2">
          {region}, 730 hours. Prices read on {formatIsoDay(checkedOn)} from{' '}
          <a
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-link underline-offset-2 hover:underline"
          >
            {source.label}
          </a>
          .
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Wider than a phone, so it takes Tab and scrolls sideways there. */}
        <div role="region" aria-label="Monthly cost" tabIndex={0} className="overflow-x-auto">
          <table className="w-full min-w-xl border-collapse">
            <thead>
              <tr className="text-left text-sm text-ink-2">
                <th scope="col" className="py-2 pr-3 font-semibold">
                  What
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  How many
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Price each
                </th>
                <th scope="col" className="py-2 pl-3 text-right font-semibold">
                  A month
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <CostRow key={line.label} line={line} />
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border text-lg font-semibold text-ink">
                <th scope="row" colSpan={3} className="py-3 text-left">
                  Total
                </th>
                <td className="py-3 text-right tabular-nums" data-testid="monthly-total">
                  {inDollars(monthlyTotal(lines))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {assumptions.length > 0 && (
          <div>
            <h3 className="m-0 mb-2 font-semibold text-ink">What the numbers assume</h3>
            <ul className="m-0 list-disc space-y-2 pl-6 text-ink-2">
              {assumptions.map((assumption) => (
                <li key={assumption}>{assumption}</li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
