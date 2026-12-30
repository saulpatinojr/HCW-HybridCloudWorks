import React from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
import { routes } from '@/lib/routeFactory';
import { useProviderConfig } from '@/context/ProviderContext';
import ProviderLatestContentPanel from '@/components/landing/ProviderLatestContentPanel';
import MoreLink from '@/components/shared/MoreLink';
import PageSection from '@/components/shared/PageSection';
import { linkHasContent } from '@/data/sectionContent';

/**
 * ProviderLandingTemplate: the page every provider hub is built on.
 *
 * The bones are shared: an opening with the provider's own picture, its
 * sections, and what was published last. The character is the provider's:
 * its colors, font and corners come from the theme class around the page
 * (index.css), and its picture and its way of showing designs from
 * styles/hubs.css and components/landing/art/. This component names no
 * color.
 *
 * A section's "more" link that leads to a section with nothing published
 * (data/sectionContent.js) is left out, so it never opens an empty page.
 *
 * @param {object} props
 * @param {string} props.provider - Provider key ('aws' | 'azure' | 'gcp' | ...).
 * @param {object} props.hero
 * @param {React.ReactNode} props.hero.title - The page's heading.
 * @param {string} props.hero.description - What the hub holds; also the page's search description.
 * @param {React.ReactNode} [props.hero.art] - The picture beside the words. It decorates; it says nothing the words do not.
 * @param {React.ReactNode} [props.hero.under] - A band across the foot of the opening.
 * @param {{label: string, to: string}} [props.hero.cta] - The main button; the provider's blog by default.
 * @param {{label: string, to: string}} [props.hero.also] - A second, quieter button beside it.
 * @param {Array<{value: React.ReactNode, suffix?: string, label: string}>} [props.hero.stats] - A few figures under the button.
 * @param {Array<{title: React.ReactNode, action?: {label: string, to: string}, content: React.ReactNode}>} [props.sections]
 * @param {boolean} [props.latestContent=true] - End with the latest published content.
 */
/** The link, or null when it leads to a section with nothing published. */
const offered = (link) => (link && linkHasContent(link.to) ? link : null);

function LandingHero({ hero, displayName, cta }) {
  return (
    <section className="hub-hero">
      <div className="hub-hero-in">
        <div className="hub-words">
          <h1 className="type-page-title">{hero?.title || displayName}</h1>
          {hero?.description && <p>{hero.description}</p>}
          <div className="hub-buttons">
            <Link to={cta.to} className="hub-button">
              {cta.label}
            </Link>
            {hero?.also && (
              <Link to={hero.also.to} className="hub-button hub-button-quiet">
                {hero.also.label}
              </Link>
            )}
          </div>
          {Array.isArray(hero?.stats) && hero.stats.length > 0 && (
            <dl className="hub-facts">
              {hero.stats.map((stat) => (
                <div key={stat.label}>
                  <dt>{stat.label}</dt>
                  <dd>
                    {stat.value}
                    {stat.suffix}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {hero?.art && <div className="hub-art">{hero.art}</div>}
      </div>
      {hero?.under}
    </section>
  );
}

export default function ProviderLandingTemplate({
  provider,
  hero,
  sections = [],
  latestContent = true,
}) {
  const config = useProviderConfig();
  const displayName = config?.displayName || config?.name || provider;
  const cta = hero?.cta || {
    label: `Explore ${config?.name || provider}`,
    to: routes.blog(provider),
  };

  return (
    <>
      <Helmet>
        <title>{`${displayName} Hub | Hybrid Cloud Works`}</title>
        {typeof hero?.description === 'string' && (
          <meta name="description" content={hero.description} />
        )}
      </Helmet>

      <div className="page-shell page-sections text-foreground">
        <LandingHero hero={hero} displayName={displayName} cta={cta} />

        {sections.map((section) => (
          <PageSection
            key={section.title}
            title={section.title}
            actions={
              offered(section.action) ? (
                <MoreLink to={section.action.to}>{section.action.label}</MoreLink>
              ) : null
            }
          >
            {section.content}
          </PageSection>
        ))}

        {/* Live published content */}
        {latestContent && (
          <PageSection title="Latest published content">
            <ProviderLatestContentPanel provider={provider} title="Latest Published Content" />
          </PageSection>
        )}
      </div>
    </>
  );
}
