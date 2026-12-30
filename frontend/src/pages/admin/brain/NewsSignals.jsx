/**
 * What the news is about, in the captures window (#2476): for each topic tag,
 * how many stories and sites, and which new areas would have become a tag.
 * It is counting only. There is nothing to press, because nothing is made
 * from it.
 */
import React from 'react';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { areaWords, countWords } from './captureWords';
import { beeTime } from './beeParts';

function Areas({ signals }) {
  const { areas, moreAreas, areaDays, rules } = signals;
  if (!areas.length) {
    return (
      <p className="text-sm text-muted-foreground">
        In the last {areaDays} days, no new area met your rules for a new tag.
      </p>
    );
  }
  return (
    <div className="space-y-2 text-sm">
      <p>These new areas would have become a tag. None was made:</p>
      <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
        {areas.map(({ topic, rule, metAt }) => (
          <li key={`${rule} ${topic}`} className="break-words">
            {areaWords(topic, rule, rules)} Met on {beeTime(metAt)}.
          </li>
        ))}
      </ul>
      {moreAreas && <p className="text-muted-foreground">There are more, met before these.</p>}
    </div>
  );
}

/** `signals` is what the server counted; an older server sends none, and nothing is shown. */
export default function NewsSignals({ signals }) {
  if (!signals) return null;
  const { newsDays, tags, cut } = signals;
  return (
    <section className="space-y-3" aria-label="In the news">
      <SectionHeading as="h3" title="In the news">
        New items in the site&rsquo;s news feeds, by the words of your topic tags. The same title on
        two sites is one story. An item can count for more than one tag. How much news should make a
        new tag is still your decision, so the news is counted and not judged.
      </SectionHeading>
      <div className="space-y-4 rounded-xl border p-4 md:p-6">
        <p className="text-sm">
          The last {newsDays} days. This is only a count: no note, tag or draft is made from it.
        </p>
        {tags.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {tags.map((row) => (
              <li key={row.tag} className="break-words">
                <span className="font-medium">{row.tag}</span>: {countWords(row)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            Nothing was counted in these days. Only news that came in after the server deploy
            counts.
          </p>
        )}
        {cut && (
          <p className="text-sm text-muted-foreground">
            There was too much to read at once, so the oldest were left out.
          </p>
        )}
        <Areas signals={signals} />
      </div>
    </section>
  );
}
