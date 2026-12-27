/** What a featured certification covers, as a list with a tick for each topic. */
import React from 'react';

export default function FeaturedTopicList({ topics }) {
  return (
    <>
      <h3 className="m-0 mb-3 text-base font-semibold text-ink">Topics covered</h3>
      <ul className="m-0 grid list-none gap-x-6 gap-y-2 p-0 sm:grid-cols-2">
        {topics.map((topic) => (
          <li key={topic} className="flex items-start gap-2 text-ink-2">
            <span className="material-symbols-outlined icon-20 mt-0.5 text-tone" aria-hidden="true">
              check
            </span>
            {topic}
          </li>
        ))}
      </ul>
    </>
  );
}
