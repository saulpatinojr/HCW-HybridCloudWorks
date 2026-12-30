/**
 * The About page's Contact section: the ways to get in touch and the message
 * form. Until 2026-12-26 this was a page of its own at `/contact`; it moved
 * here unchanged when the menu became About, Speaking and Certifications.
 * `/contact` now sends a visitor to `/about#contact` (App.jsx for a link
 * inside the site, staticwebapp.config.json for one typed or followed from
 * outside).
 */
import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { hardAssign } from '@/lib/hardNavigate';
import BookTimeButton from '../BookTimeButton';

/**
 * The topic a link can ask the form to start on: `/about?topic=speaking#contact`
 * (the Speaking page's "Invite me to speak" button) starts it on "Speaking
 * Engagement". Any other value, or none, leaves the list as it was.
 */
const SPEAKING_TOPIC = 'Speaking Engagement';

/** The address the page's own mail link uses. */
export const CONTACT_ADDRESS = 'contact@hybridcloudworks.com';

/**
 * The address that opens the visitor's own email app with their message
 * already written: the topic as the subject, the message and their name as
 * the text. The site has no route that sends mail, so the form hands the
 * message to the visitor's email app, and they press send there. The form's
 * button used to do nothing at all.
 */
export function mailLinkFor({ name, topic, message }) {
  const lines = [String(message || '').trim(), String(name || '').trim()].filter(Boolean);
  const subject = encodeURIComponent(String(topic || '').trim() || 'General Inquiry');
  // A mail link's line breaks are CR LF (RFC 6068, section 5).
  const body = encodeURIComponent(lines.join('\n\n').replace(/\r?\n/g, '\r\n'));
  return `mailto:${CONTACT_ADDRESS}?subject=${subject}&body=${body}`;
}

/**
 * The longest mail link the form will hand to an email app. Several desktop
 * email apps cut or refuse a longer one, and the visitor would see an empty
 * or cut draft with no word of why. Past this the form asks them to copy
 * the message instead.
 */
export const LONGEST_MAIL_LINK = 1900;

/** What the form holds, read when the button is pressed. */
function readForm(form) {
  const data = new FormData(form);
  return { name: data.get('name'), topic: data.get('topic'), message: data.get('message') };
}

/** Copy text to the clipboard; false when the browser will not allow it. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Where else to find the owner. */
const CHANNELS = [
  { name: 'Email', href: 'mailto:contact@hybridcloudworks.com', logo: '/icons/logos/mail.png' },
  {
    name: 'Sessionize',
    href: 'https://sessionize.com/saulpatinojr/',
    logo: '/icons/logos/sessionize.png',
  },
  {
    name: 'Popl',
    href: 'https://popl.co/profile/saulpatino',
    logo: '/icons/logos/popl.png',
  },
  {
    name: 'LinkedIn',
    href: 'https://www.linkedin.com/in/saulpatino/',
    logo: '/icons/logos/linkedin.png',
  },
  { name: 'GitHub', href: 'https://github.com/saulpatinojr', logo: '/icons/logos/github.png' },
  { name: 'Twitter', href: 'https://x.com/HCW_Architect', logo: '/icons/logos/twitter.png' },
];

/** The `id` the section is linked by: `/about#contact`. */
export const CONTACT_SECTION_ID = 'contact';

export default function ContactSection() {
  const [searchParams] = useSearchParams();
  const linkedTopic = searchParams.get('topic') === 'speaking' ? SPEAKING_TOPIC : undefined;
  // 'long' once a message was too long for a mail link, then 'copied' or
  // 'not-copied' after the Copy button.
  const [longMessage, setLongMessage] = useState('');
  // The About page is built ahead of time with no topic chosen, and a
  // `defaultValue` is not applied again when the browser picks that page up.
  // So the topic a link asks for is set here, once, after the first draw.
  const topicRef = useRef(null);
  useEffect(() => {
    if (linkedTopic && topicRef.current) topicRef.current.value = linkedTopic;
  }, [linkedTopic]);

  // The button is not a submit button on purpose. This page is built ahead
  // of time, and until its script has loaded a submit button would send the
  // form the browser's own way: the message would land in the address bar
  // and the page would reload without it.
  function openEmailApp(event) {
    const { form } = event.currentTarget;
    const { message } = form.elements;
    message.setCustomValidity(message.value.trim() ? '' : 'Please write a message first.');
    if (!form.reportValidity()) return;
    const link = mailLinkFor(readForm(form));
    if (link.length > LONGEST_MAIL_LINK) {
      setLongMessage('long');
      return;
    }
    setLongMessage('');
    hardAssign(link);
  }

  async function copyMessage(event) {
    const { message } = readForm(event.currentTarget.form);
    setLongMessage((await copyText(String(message || '').trim())) ? 'copied' : 'not-copied');
  }

  return (
    <section
      id={CONTACT_SECTION_ID}
      aria-labelledby="contact-heading"
      // Focusable from code only, so a link to `/about#contact` can put a
      // keyboard or screen-reader user here (AboutPage.jsx).
      tabIndex={-1}
      className="scroll-mt-24 outline-none"
    >
      <div className="page-split">
        <div className="flex flex-col">
          <h2 id="contact-heading" className="type-section-title text-ink">
            Let&apos;s connect
          </h2>
          <p className="type-lead mt-3 text-ink-2">
            Open to speaking engagements, collaborative projects, or general technical questions.
            Let&apos;s discuss how we can build resilient systems together.
          </p>
          <BookTimeButton className="mt-6 self-start" />
          <h3 className="type-card-title mt-8 text-ink">Where to find me</h3>
          <p className="mt-2 text-ink-2">
            Reach out through any of these channels for quick inquiries or to follow my latest work.
          </p>
          {/* The six share what height the form leaves, so both columns end together. */}
          <ul className="m-0 mt-6 grid grow list-none auto-rows-fr grid-cols-2 gap-3 p-0">
            {CHANNELS.map((channel) => (
              <li key={channel.name} className="flex">
                <a
                  className="flex min-h-14 w-full items-center gap-3 rounded-lg border border-border bg-card px-4 md:px-6 font-semibold text-ink transition-colors hover:bg-mid"
                  href={channel.href}
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white">
                    <img src={channel.logo} alt="" className="size-5 object-contain" />
                  </span>
                  {channel.name}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <div className="rounded-xl bg-low p-6 md:p-8">
            <form className="space-y-6" onSubmit={(event) => event.preventDefault()}>
              <div className="grid grid-cols-1 gap-6">
                <div className="space-y-2">
                  <label className="font-semibold text-ink" htmlFor="contact-full-name">
                    Full Name
                  </label>
                  <input
                    className="site-field"
                    id="contact-full-name"
                    name="name"
                    placeholder="e.g. Alex Rivera"
                    type="text"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="font-semibold text-ink" htmlFor="contact-topic">
                  Inquiry Topic
                </label>
                <select
                  className="site-field"
                  id="contact-topic"
                  name="topic"
                  ref={topicRef}
                  defaultValue={linkedTopic}
                >
                  <option>{SPEAKING_TOPIC}</option>
                  <option>Collaborative Project</option>
                  <option>Technical Question</option>
                  <option>General Inquiry</option>
                </select>
              </div>
              <div className="space-y-2">
                <label className="font-semibold text-ink" htmlFor="contact-message">
                  Your Message
                </label>
                <textarea
                  className="site-field resize-none"
                  id="contact-message"
                  name="message"
                  required
                  onInput={(event) => event.currentTarget.setCustomValidity('')}
                  placeholder="How can I help you today?"
                  rows="5"
                ></textarea>
              </div>
              <Button
                className="w-full gap-2"
                type="button"
                onClick={openEmailApp}
                aria-describedby="contact-how-it-sends"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  send
                </span>
                Open in my email app
              </Button>
              <p id="contact-how-it-sends" className="text-sm text-ink-2">
                This opens your email app with your message filled in. Nothing is sent from this
                page until you press send there, and your reply address is the one you send from. If
                no email app opens, write to{' '}
                <a className="underline" href={`mailto:${CONTACT_ADDRESS}`}>
                  {CONTACT_ADDRESS}
                </a>
                .
              </p>
              {longMessage && (
                <div role="status" className="space-y-3 rounded-lg bg-card p-4 text-ink-2">
                  <p>
                    This message is too long for some email apps to open ready-filled. Copy it, then
                    paste it into an email to {CONTACT_ADDRESS}.
                  </p>
                  <Button type="button" variant="outline" onClick={copyMessage}>
                    Copy my message
                  </Button>
                  {longMessage === 'copied' && <p>Copied.</p>}
                  {longMessage === 'not-copied' && (
                    <p>It could not be copied from here. Select the text in the box and copy it.</p>
                  )}
                </div>
              )}
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
