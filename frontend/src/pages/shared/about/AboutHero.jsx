/**
 * The About page's hero: portrait on the left; name, role and the
 * experience text on the right (#842).
 */
import React from 'react';
import { OWNER_NAME, OWNER_ROLE } from './aboutProfile';

export default function AboutHero() {
  return (
    <section className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-16">
      <img
        alt="Professional headshot of Saul Patino"
        width="1000"
        height="1000"
        fetchPriority="high"
        decoding="async"
        className="aspect-square w-48 rounded-xl bg-soft object-cover lg:w-full"
        src="/icons/hcw/portrait_1000x1000.png"
      />
      <div>
        <h1 className="type-page-title text-ink">{OWNER_NAME}</h1>
        <p className="type-lead mt-2 text-ink-2">{OWNER_ROLE}</p>
        <div className="mt-8 max-w-prose space-y-4 text-lg text-ink-2">
          <p>
            With many years of experience spanning key areas of cloud computing, I have built a deep
            understanding of what drives successful digital transformation. My career has been
            dedicated to mastering the complexities of infrastructure, security, and scalability,
            allowing me to deliver solutions that are not just effective, but foundational to
            business growth.
          </p>
          <p>
            In recent years, I have focused on strengthening my position as a{' '}
            <strong>Well-Architected Architect</strong>. By dialing in on the core pillars of cloud
            architecture, I strive to go beyond simply discussing Well-Architected principles: I aim
            to excel in their implementation. My goal is to dive deeper into these frameworks to
            ensure every solution is secure, reliable, efficient, and cost-effective.
          </p>
          <p>
            Beyond technical architecture, I am passionate about using my skills to give back. I
            actively engage with local communities and the Education field, mentoring the next
            generation of cloud professionals and sharing knowledge to foster growth and innovation.
          </p>
        </div>
      </div>
    </section>
  );
}
