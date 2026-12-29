/**
 * "Coming up" on the Speaking page: the talks as cards, soonest first, with
 * three small months beside them, or one month at a time. The list is what
 * the page is built with, so a reader without scripts and a search engine
 * have every talk; the month is a second way to look at the same ones.
 *
 * Each talk can be added to the visitor's own calendar as a file made in
 * their browser (lib/talkIcs.js). Hours are said in the organizer's zone.
 */
import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { downloadTalk } from '@/lib/talkIcs';

const utc = (options) => new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
const SHORT_MONTH = utc({ month: 'short' });
const MONTH_NAME = utc({ month: 'long' });
const MONTH_YEAR = utc({ month: 'long', year: 'numeric' });
const LONG_DAY = utc({ weekday: 'long', month: 'long', day: 'numeric' });
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const VIEWS = [
  { id: 'list', label: 'List' },
  { id: 'month', label: 'Month' },
];

const dateOf = (day) => new Date(`${day}T00:00:00.000Z`);
const keyOf = (date) => date.toISOString().slice(0, 10);
const cardId = (talk) => `talk-${talk.id.replace(/[^\w-]/g, '-')}`;

/** The first day of the month `add` months from the one `day` is in. */
function monthFrom(day, add) {
  const date = dateOf(day);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + add, 1));
}

/** Every day of a month as `YYYY-MM-DD`. */
function daysOf(month) {
  const days = [];
  for (let at = new Date(month); at.getUTCMonth() === month.getUTCMonth();) {
    days.push(keyOf(at));
    at = new Date(at.getTime() + 86_400_000);
  }
  return days;
}

const talksOn = (talks, day) => talks.filter((talk) => talk.day === day);

/** What the talk is called, and the event it is given at when that is another name. */
function namesOf(talk) {
  const title = talk.sessions[0]?.title || talk.name;
  return { title, event: title === talk.name ? '' : talk.name };
}

function TalkCard({ talk, first }) {
  const { title, event } = namesOf(talk);
  const slidesUrl = talk.slidesUrl || talk.sessions.find((session) => session.slidesUrl)?.slidesUrl;
  const when = [talk.dayLabel, talk.hoursLabel, talk.location].filter(Boolean).join(', ');
  return (
    <article
      id={cardId(talk)}
      className={`cal-talk rounded-xl border ${first ? 'bg-low' : 'bg-card'}`}
    >
      <time
        dateTime={talk.day}
        className="cal-tile cal-tile-big"
        data-next={first ? '' : undefined}
      >
        {SHORT_MONTH.format(dateOf(talk.day))} <b>{dateOf(talk.day).getUTCDate()}</b>
      </time>
      <div className="min-w-0">
        {first && <p className="m-0 text-sm text-ink-2">Next talk</p>}
        <h3
          className={`m-0 break-words text-ink ${first ? 'type-section-title' : 'type-card-title'}`}
        >
          {title}
        </h3>
        {event && <p className="m-0 mt-1 font-semibold text-ink">{event}</p>}
        {talk.sessions.slice(1).map((session, index) => (
          <p key={`${index}-${session.title}`} className="m-0 text-ink">
            Also: {session.title}
          </p>
        ))}
        <p className="m-0 mt-1 text-ink-2">{when}</p>
      </div>
      <div className="cal-talk-actions flex flex-wrap gap-2">
        {talk.eventUrl && (
          <a
            href={talk.eventUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Event page for ${talk.name}`}
            className={buttonVariants({ variant: first ? 'default' : 'outline' })}
          >
            Event page
          </a>
        )}
        {slidesUrl && (
          <a
            href={slidesUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Slides for ${talk.name}`}
            className={buttonVariants({ variant: 'outline' })}
          >
            Slides
          </a>
        )}
        <Button
          variant="outline"
          onClick={() => downloadTalk(talk)}
          aria-label={`Add ${talk.name} to my calendar`}
        >
          Add to my calendar
        </Button>
      </div>
    </article>
  );
}

/** One small month: a day with a talk is a link to its card. */
function SmallMonth({ month, talks, today }) {
  return (
    <section>
      <h3 className="type-card-title m-0 mb-2 text-ink">{MONTH_NAME.format(month)}</h3>
      <div className="cal-mini">
        {WEEKDAYS.map((name) => (
          <span key={name} aria-hidden="true" className="font-semibold">
            {name[0]}
          </span>
        ))}
        {daysOf(month).map((day, index) => {
          const [talk] = talksOn(talks, day);
          const place = {
            style: index === 0 ? { gridColumnStart: month.getUTCDay() + 1 } : undefined,
            'data-today': day === today ? '' : undefined,
          };
          return talk ? (
            <a
              key={day}
              href={`#${cardId(talk)}`}
              aria-label={`${LONG_DAY.format(dateOf(day))}, ${talk.name}`}
              {...place}
            >
              {index + 1}
            </a>
          ) : (
            <span key={day} {...place}>
              {index + 1}
            </span>
          );
        })}
      </div>
    </section>
  );
}

function ListView({ talks, today }) {
  return (
    <div className="cal-with-side">
      <div className="min-w-0 space-y-4">
        {talks.map((talk, index) => (
          <TalkCard key={talk.id} talk={talk} first={index === 0} />
        ))}
      </div>
      <aside aria-label="The next three months" className="space-y-8 rounded-xl border bg-card p-6">
        {[0, 1, 2].map((add) => (
          <SmallMonth key={add} month={monthFrom(today, add)} talks={talks} today={today} />
        ))}
      </aside>
    </div>
  );
}

/** The weeks of a month, Sunday first, each day a `YYYY-MM-DD`. */
function weeksOf(month) {
  const start = month.getTime() - month.getUTCDay() * 86_400_000;
  const last = dateOf(daysOf(month).at(-1)).getTime();
  const weeks = [];
  for (let at = start; at <= last; at += 7 * 86_400_000) {
    weeks.push(Array.from({ length: 7 }, (_, i) => keyOf(new Date(at + i * 86_400_000))));
  }
  return weeks;
}

function MonthDay({ day, month, talks, today, picked, onPick }) {
  const outside = dateOf(day).getUTCMonth() !== month.getUTCMonth();
  return (
    <div role="cell" className="cal-day" data-outside-month={outside ? '' : undefined}>
      <span className="cal-number" data-today={day === today ? '' : undefined}>
        {dateOf(day).getUTCDate()}
      </span>
      {talksOn(talks, day).map((talk) => (
        <button
          key={talk.id}
          type="button"
          aria-pressed={picked?.id === talk.id}
          onClick={() => onPick(talk)}
          className="cal-item cal-k-talk cal-s-busy mt-1"
        >
          <span className="cal-item-words">{talk.name}</span>
        </button>
      ))}
    </div>
  );
}

function MonthView({ talks, today }) {
  const [add, setAdd] = useState(0);
  const [picked, setPicked] = useState(null);
  const month = monthFrom(today, add);
  const inMonth = talks.filter((talk) => talk.day.slice(0, 7) === keyOf(month).slice(0, 7));
  const shown = picked && inMonth.includes(picked) ? picked : inMonth[0];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="type-card-title m-0 min-w-40 text-ink" aria-live="polite">
          {MONTH_YEAR.format(month)}
        </h3>
        <Button
          variant="secondary"
          size="icon"
          aria-label="Previous month"
          disabled={add === 0}
          onClick={() => setAdd(add - 1)}
        >
          <ChevronLeft className="h-6 w-6" aria-hidden="true" />
        </Button>
        <Button
          variant="secondary"
          size="icon"
          aria-label="Next month"
          onClick={() => setAdd(add + 1)}
        >
          <ChevronRight className="h-6 w-6" aria-hidden="true" />
        </Button>
      </div>
      <div role="table" aria-label={MONTH_YEAR.format(month)} className="cal-sheet">
        <div role="row" className="cal-week">
          {WEEKDAYS.map((name) => (
            <div key={name} role="columnheader" className="cal-dayname">
              {name.slice(0, 3)}
            </div>
          ))}
        </div>
        {weeksOf(month).map((week) => (
          <div key={week[0]} role="row" className="cal-week">
            {week.map((day) => (
              <MonthDay
                key={day}
                day={day}
                month={month}
                talks={inMonth}
                today={today}
                picked={shown}
                onPick={setPicked}
              />
            ))}
          </div>
        ))}
      </div>
      <div aria-live="polite">
        {shown ? (
          <TalkCard talk={shown} first={shown.id === talks[0].id} />
        ) : (
          <p className="m-0 rounded-xl bg-low p-6 text-ink-2">No talks this month.</p>
        )}
      </div>
    </div>
  );
}

/**
 * @param {object} props
 * @param {object[]} props.talks the talks coming up, soonest first (speakingPage.js)
 * @param {string} props.today `YYYY-MM-DD`
 */
export default function UpcomingTalks({ talks, today }) {
  const [view, setView] = useState('list');
  const Shown = view === 'list' ? ListView : MonthView;
  return (
    <section aria-labelledby="speaking-coming-up">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h2 id="speaking-coming-up" className="type-section-title m-0 text-ink">
          Coming up
        </h2>
        <div role="group" aria-label="View" className="flex rounded-btn bg-mid p-1">
          {VIEWS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className={`min-h-10 rounded-btn px-6 font-medium ${
                view === id ? 'bg-card font-semibold text-ink shadow-sm' : 'text-ink-2'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <Shown talks={talks} today={today} />
    </section>
  );
}
