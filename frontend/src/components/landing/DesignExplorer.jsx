/**
 * A provider's designs as a list beside a view: pick one, see its plan and
 * what it is for, and open it. On a phone the view is above the list, so a
 * press is answered where the eye already is.
 */
import React, { useState } from 'react';
import { Link } from 'react-router';
import PlanDrawing from '@/components/architecture/PlanDrawing';

/**
 * @param {object} props
 * @param {Array<{slug: string, title: string, note: string, description: string, to: string}>} props.designs
 * @param {string} props.first - The slug of the design shown first.
 */
export default function DesignExplorer({ designs, first }) {
  const [picked, setPicked] = useState(first);
  const design = designs.find((entry) => entry.slug === picked) ?? designs[0];
  return (
    <div className="design-explorer">
      <ul className="design-explorer-list">
        {designs.map((entry) => (
          <li key={entry.slug}>
            <button
              type="button"
              aria-pressed={entry.slug === design.slug}
              onClick={() => setPicked(entry.slug)}
            >
              <b>{entry.title}</b>
              <span>{entry.note}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="design-explorer-view" aria-live="polite">
        <PlanDrawing slug={design.slug} title={design.title} />
        <h3 className="type-card-title mt-4">{design.title}</h3>
        <p>{design.description}</p>
        <Link to={design.to} className="hub-button">
          Open this design
        </Link>
      </div>
    </div>
  );
}
