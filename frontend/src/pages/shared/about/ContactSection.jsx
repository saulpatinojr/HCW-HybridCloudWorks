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
import { hardAssign } from '@/lib/hardNavigate';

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
      className="relative scroll-mt-24 outline-none"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-16 items-start">
        {/* Left Column */}
        <div className="lg:col-span-5 space-y-12">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-3 px-4 py-1.5 rounded-full bg-secondary/15 border border-secondary/40 w-fit">
              <span className="w-1.5 h-1.5 rounded-full bg-muted"></span>
              <span className="text-[10px] uppercase font-bold tracking-[0.28em] text-[color:var(--dark-gray)] dark:text-[color:var(--light-gray)] font-mono">
                Contact Signals
              </span>
            </div>
            <h2
              id="contact-heading"
              className="text-3xl sm:text-5xl md:text-6xl font-bold leading-[1.1] tracking-tight text-slate-900 dark:text-white font-display"
            >
              Let&apos;s{' '}
              <span className="text-accent-foreground dark:text-[color:var(--popover-foreground)]">
                Connect
              </span>
            </h2>
            <p className="text-base sm:text-lg text-slate-700 dark:text-[color:var(--subtitle-gray)] leading-relaxed max-w-md">
              Open to speaking engagements, collaborative projects, or general technical questions.
              Let&apos;s discuss how we can build resilient systems together.
            </p>
          </div>
          <div className="space-y-8">
            <div className="glass-panel p-6 rounded-xl border-l-4 border-l-secondary flex flex-col gap-4">
              <h3 className="text-slate-900 dark:text-white font-semibold flex items-center gap-2">
                <span className="material-symbols-outlined text-muted">
                  connect_without_contact
                </span>
                Digital Presence
              </h3>
              <p className="text-sm text-slate-700 dark:text-[color:var(--subtitle-gray)]">
                Reach out through any of these channels for quick inquiries or to follow my latest
                work.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <a
                className="glass-panel hover:bg-surface-dark/50 transition-all p-4 rounded-xl flex flex-col items-center justify-center gap-2 group"
                href="mailto:contact@hybridcloudworks.com"
              >
                <div className="size-10 rounded-full bg-white/80 dark:bg-slate-800 flex items-center justify-center group-hover:scale-110 transition-transform ring-1 ring-secondary/60 overflow-hidden">
                  <img src="/icons/logos/mail.png" alt="Email" className="w-6 h-6 object-contain" />
                </div>
                <span className="text-xs font-medium text-slate-600 dark:text-muted-foreground group-hover:text-slate-900 dark:group-hover:text-white">
                  Email
                </span>
              </a>
              <a
                className="glass-panel hover:bg-surface-dark/50 transition-all p-4 rounded-xl flex flex-col items-center justify-center gap-2 group"
                href="https://sessionize.com/"
              >
                <div className="size-10 rounded-full bg-white/80 dark:bg-slate-800 flex items-center justify-center group-hover:scale-110 transition-transform ring-1 ring-secondary/60 overflow-hidden">
                  <img
                    src="/icons/logos/sessionize.png"
                    alt="Sessionize"
                    className="w-6 h-6 object-contain"
                  />
                </div>
                <span className="text-xs font-medium text-slate-600 dark:text-muted-foreground group-hover:text-slate-900 dark:group-hover:text-white">
                  Sessionize
                </span>
              </a>
              <a
                className="glass-panel hover:bg-surface-dark/50 transition-all p-4 rounded-xl flex flex-col items-center justify-center gap-2 group"
                href="https://popl.co/"
              >
                <div className="size-10 rounded-full bg-white/80 dark:bg-slate-800 flex items-center justify-center group-hover:scale-110 transition-transform ring-1 ring-secondary/60 overflow-hidden">
                  <img src="/icons/logos/popl.png" alt="Popl" className="w-6 h-6 object-contain" />
                </div>
                <span className="text-xs font-medium text-slate-600 dark:text-muted-foreground group-hover:text-slate-900 dark:group-hover:text-white">
                  Popl
                </span>
              </a>
              <a
                className="glass-panel hover:bg-surface-dark/50 transition-all p-4 rounded-xl flex flex-col items-center justify-center gap-2 group"
                href="https://www.linkedin.com/"
              >
                <div className="size-10 rounded-full bg-white/80 dark:bg-slate-800 flex items-center justify-center group-hover:scale-110 transition-transform ring-1 ring-secondary/60 overflow-hidden">
                  <img
                    src="/icons/logos/linkedin.png"
                    alt="LinkedIn"
                    className="w-6 h-6 object-contain"
                  />
                </div>
                <span className="text-xs font-medium text-slate-600 dark:text-muted-foreground group-hover:text-slate-900 dark:group-hover:text-white">
                  LinkedIn
                </span>
              </a>
              <a
                className="glass-panel hover:bg-surface-dark/50 transition-all p-4 rounded-xl flex flex-col items-center justify-center gap-2 group"
                href="https://github.com/"
              >
                <div className="size-10 rounded-full bg-white/80 dark:bg-slate-800 flex items-center justify-center group-hover:scale-110 transition-transform ring-1 ring-secondary/60 overflow-hidden">
                  <img
                    src="/icons/logos/github.png"
                    alt="GitHub"
                    className="w-6 h-6 object-contain"
                  />
                </div>
                <span className="text-xs font-medium text-slate-600 dark:text-muted-foreground group-hover:text-slate-900 dark:group-hover:text-white">
                  GitHub
                </span>
              </a>
              <a
                className="glass-panel hover:bg-surface-dark/50 transition-all p-4 rounded-xl flex flex-col items-center justify-center gap-2 group"
                href="https://twitter.com/"
              >
                <div className="size-10 rounded-full bg-white/80 dark:bg-slate-800 flex items-center justify-center group-hover:scale-110 transition-transform ring-1 ring-secondary/60 overflow-hidden">
                  <img
                    src="/icons/logos/twitter.png"
                    alt="Twitter"
                    className="w-6 h-6 object-contain"
                  />
                </div>
                <span className="text-xs font-medium text-slate-600 dark:text-muted-foreground group-hover:text-slate-900 dark:group-hover:text-white">
                  Twitter
                </span>
              </a>
            </div>
          </div>
        </div>

        {/* Right Column - Form */}
        <div className="lg:col-span-7">
          <div className="glass-panel p-8 md:p-10 rounded-2xl relative overflow-hidden">
            <div className="absolute -top-10 -right-10 w-40 h-40 bg-slate-500/10 blur-[50px] rounded-full"></div>
            <form className="space-y-6 relative z-10" onSubmit={(event) => event.preventDefault()}>
              <div className="grid grid-cols-1 gap-6">
                <div className="space-y-2">
                  <label
                    className="text-sm font-medium text-slate-700 dark:text-slate-300 ml-1"
                    htmlFor="contact-full-name"
                  >
                    Full Name
                  </label>
                  <input
                    className="w-full bg-white/80 dark:bg-slate-800/50 border border-slate-300 dark:border-slate-600/30 focus:border-slate-500 dark:focus:border-slate-400 focus:ring-4 focus:ring-slate-400/20 dark:focus:ring-slate-500/10 rounded-xl px-5 py-4 text-slate-900 dark:text-white placeholder:text-slate-500 outline-none transition-all"
                    id="contact-full-name"
                    name="name"
                    placeholder="e.g. Alex Rivera"
                    type="text"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700 dark:text-slate-300 ml-1"
                  htmlFor="contact-topic"
                >
                  Inquiry Topic
                </label>
                <select
                  className="w-full bg-white/80 dark:bg-slate-800/50 border border-slate-300 dark:border-slate-600/30 focus:border-slate-500 dark:focus:border-slate-400 focus:ring-4 focus:ring-slate-400/20 dark:focus:ring-slate-500/10 rounded-xl px-5 py-4 text-slate-900 dark:text-white outline-none transition-all appearance-none cursor-pointer"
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
                <label
                  className="text-sm font-medium text-slate-700 dark:text-slate-300 ml-1"
                  htmlFor="contact-message"
                >
                  Your Message
                </label>
                <textarea
                  className="w-full bg-white/80 dark:bg-slate-800/50 border border-slate-300 dark:border-slate-600/30 focus:border-slate-500 dark:focus:border-slate-400 focus:ring-4 focus:ring-slate-400/20 dark:focus:ring-slate-500/10 rounded-xl px-5 py-4 text-slate-900 dark:text-white placeholder:text-slate-500 outline-none transition-all resize-none"
                  id="contact-message"
                  name="message"
                  required
                  onInput={(event) => event.currentTarget.setCustomValidity('')}
                  placeholder="How can I help you today?"
                  rows="5"
                ></textarea>
              </div>
              <button
                className="w-full bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-white font-bold py-4 rounded-xl shadow-xl shadow-slate-900/20 transition-all transform active:scale-[0.98] flex items-center justify-center gap-2 border border-slate-900/80 dark:border-slate-600/50"
                type="button"
                onClick={openEmailApp}
                aria-describedby="contact-how-it-sends"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  send
                </span>
                Open in my email app
              </button>
              <p id="contact-how-it-sends" className="text-sm text-slate-600 dark:text-slate-400">
                This opens your email app with your message filled in. Nothing is sent from this
                page until you press send there, and your reply address is the one you send from. If
                no email app opens, write to{' '}
                <a className="underline" href={`mailto:${CONTACT_ADDRESS}`}>
                  {CONTACT_ADDRESS}
                </a>
                .
              </p>
              {longMessage && (
                <div
                  role="status"
                  className="rounded-xl border border-slate-300 dark:border-slate-600/50 p-4 space-y-3 text-sm text-slate-700 dark:text-slate-300"
                >
                  <p>
                    This message is too long for some email apps to open ready-filled. Copy it, then
                    paste it into an email to {CONTACT_ADDRESS}.
                  </p>
                  <button
                    type="button"
                    onClick={copyMessage}
                    className="px-4 py-2 rounded-lg border border-slate-400 dark:border-slate-500 font-semibold"
                  >
                    Copy my message
                  </button>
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
