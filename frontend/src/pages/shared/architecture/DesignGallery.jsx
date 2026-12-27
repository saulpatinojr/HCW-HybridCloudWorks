/**
 * The designs page of a provider hub (AWS, Azure, Google Cloud, FinOps): the
 * first design large, with what it is made of drawn where there is a drawing,
 * and every other one as a card in the provider's own style. Each page keeps
 * its words and how a published design is read; the page itself lives here.
 */
import React, { useState } from 'react';
import { Link } from 'react-router';
import { Helmet } from 'react-helmet-async';
import FilterChips from '@/components/shared/FilterChips';
import PageIntro from '@/components/shared/PageIntro';
import PageSection from '@/components/shared/PageSection';
import PlanDrawing, { hasPlan } from '@/components/architecture/PlanDrawing';
import { routes } from '@/lib/routeFactory';

const ALL = 'All';

/** What a design states about itself, leaving out what nobody has filled in. */
function designFacts(design) {
  return [
    ['Recovery point', design.rpo],
    ['Recovery time', design.rto],
    ['Cost', design.cost],
    ['Level', design.level],
  ].filter(([, value]) => value && value !== 'N/A' && value !== 'TBD');
}

function Facts({ design, className = '' }) {
  const facts = designFacts(design);
  if (facts.length === 0) return null;
  return (
    <dl className={`grid grid-cols-2 gap-x-6 gap-y-3 text-sm ${className}`}>
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt className="text-ink-2">{name}</dt>
          <dd className="m-0 font-semibold text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function FeaturedDesign({ design, to }) {
  const drawn = hasPlan(design.slug);
  return (
    <article className="mb-12 grid overflow-hidden rounded-xl border bg-card lg:grid-cols-2">
      <div className="p-6 md:p-8">
        <p className="m-0 font-semibold text-ink-2">{design.category}</p>
        <h2 className="type-section-title mt-1 mb-0 text-ink">{design.title}</h2>
        <p className="mt-3 mb-0 text-ink-2">{design.description}</p>
        <Facts design={design} className="mt-6" />
        {to && (
          <Link
            to={to}
            className="mt-8 inline-flex min-h-12 items-center rounded-btn bg-primary px-6 font-semibold text-primary-foreground no-underline hover:bg-primary/90"
          >
            Open this design
          </Link>
        )}
      </div>
      <div className="flex items-center justify-center bg-soft p-6 text-on-soft md:p-8">
        {drawn ? (
          <PlanDrawing slug={design.slug} title={design.title} smallOnly />
        ) : (
          <span className="material-symbols-outlined icon-96" aria-hidden="true">
            {design.icon || 'schema'}
          </span>
        )}
      </div>
    </article>
  );
}

function DesignCard({ design, to }) {
  const body = (
    <>
      {hasPlan(design.slug) && (
        <span className="mb-4 block rounded-lg bg-low p-3">
          <PlanDrawing slug={design.slug} title={design.title} smallOnly />
        </span>
      )}
      <h3 className="type-card-title">{design.title}</h3>
      <p className="mb-4">{design.description}</p>
      <Facts design={design} className="mt-auto" />
    </>
  );
  if (!to) return <div className="hub-card hub-card-designs">{body}</div>;
  return (
    <Link to={to} className="hub-card hub-card-designs">
      {body}
    </Link>
  );
}

/**
 * @param {object} props
 * @param {string} props.provider - The hub these designs belong to.
 * @param {string} props.title - The page's <h1>.
 * @param {string} props.lead - The sentence under it.
 * @param {{title: string, description: string}} props.meta - What a search engine is told.
 * @param {Array<object>} props.designs - Every design, published ones first.
 * @param {string[]} [props.categories] - The filter's choices, in order. Left out, they come from the designs.
 */
export default function DesignGallery({ provider, title, lead, meta, designs, categories }) {
  const [category, setCategory] = useState(ALL);
  const present = new Set(designs.map((design) => design.category).filter(Boolean));
  const choices = (categories ?? [...present]).filter((name) => present.has(name));
  const shown = category === ALL ? designs : designs.filter((d) => d.category === category);
  const featured = shown.find((design) => design.featured) ?? shown[0];
  const rest = shown.filter((design) => design !== featured);
  const linkFor = (design) =>
    design.slug ? `${routes.architectureDesigns(provider)}/${design.slug}` : null;

  return (
    <div className="page-shell flex-grow">
      <Helmet>
        <title>{meta.title}</title>
        <meta name="description" content={meta.description} />
      </Helmet>
      <PageIntro title={title} lead={lead} />
      {choices.length > 1 && (
        <FilterChips
          label="Kind of design"
          options={[ALL, ...choices]}
          value={category}
          onChange={setCategory}
          className="mb-8"
        />
      )}
      {featured && <FeaturedDesign design={featured} to={linkFor(featured)} />}
      {rest.length > 0 && (
        <PageSection title="More designs">
          <div className="hub-cards hub-cards-designs" data-columns="3">
            {rest.map((design) => (
              <DesignCard
                key={design.slug || design.id || design.title}
                design={design}
                to={linkFor(design)}
              />
            ))}
          </div>
        </PageSection>
      )}
    </div>
  );
}
