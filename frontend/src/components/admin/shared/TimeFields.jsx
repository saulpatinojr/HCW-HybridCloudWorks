/**
 * When something starts and ends, and in which zone: the three boxes the talk
 * form and the exam form share. The time is what the organizer sent, in the
 * organizer's zone; the Calendar works out what it is for the reader.
 */
import React from 'react';
import AdminField from './AdminField';
import { DEFAULT_TIME_ZONE, ZONE_CHOICES, zoneLabel } from '@/lib/wallTime';

/**
 * @param {object} props
 * @param {string} props.idPrefix
 * @param {{ startTime: string, endTime: string, timeZone: string }} props.value
 * @param {(key: 'startTime'|'endTime'|'timeZone', value: string) => void} props.onChange
 * @param {string} [props.hint] under the start
 * @param {string} [props.labelClassName] the form's own label look
 */
export default function TimeFields({ idPrefix, value, onChange, hint, labelClassName }) {
  const zone = value.timeZone || DEFAULT_TIME_ZONE;
  const zones = ZONE_CHOICES.some(({ id }) => id === zone)
    ? ZONE_CHOICES
    : [...ZONE_CHOICES, { id: zone, label: zoneLabel(zone) }];
  const field = { className: 'min-w-0 space-y-2', plainLabel: true, labelClassName };
  const time = (key, label) => (
    <AdminField
      {...field}
      id={`${idPrefix}-${key}`}
      label={label}
      hint={key === 'startTime' ? hint : undefined}
    >
      <input
        id={`${idPrefix}-${key}`}
        type="time"
        className="site-field"
        value={value[key] || ''}
        onChange={(event) => onChange(key, event.target.value)}
      />
    </AdminField>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {time('startTime', 'Starts')}
      {time('endTime', 'Ends')}
      <AdminField {...field} id={`${idPrefix}-timeZone`} label="Time zone">
        <select
          id={`${idPrefix}-timeZone`}
          className="site-field"
          value={zone}
          onChange={(event) => onChange('timeZone', event.target.value)}
        >
          {zones.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </AdminField>
    </div>
  );
}
