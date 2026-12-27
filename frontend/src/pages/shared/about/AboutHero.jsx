/**
 * The About page's hero: portrait on the left; name, role and the
 * experience text on the right (#842). It stands on the same two columns as
 * the Contact section under it, and the portrait is as tall as the words.
 */
import React from 'react';
import { OWNER_NAME, OWNER_ROLE } from './aboutProfile';

export default function AboutHero() {
  return (
    <section className="page-split">
      <div className="relative aspect-square w-48 overflow-hidden rounded-xl bg-soft lg:w-full lg:self-stretch">
        <img
          alt="Professional headshot of Saul Patino"
          width="1000"
          height="1000"
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-top"
          src="/icons/hcw/portrait_1000x1000.png"
        />
      </div>
      <div>
        <h1 className="type-page-title text-ink">{OWNER_NAME}</h1>
        <p className="type-lead mt-2 text-ink-2">{OWNER_ROLE}</p>
        <div className="mt-6 space-y-4 text-lg text-ink-2">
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
