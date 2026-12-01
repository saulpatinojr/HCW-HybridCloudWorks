/**
 * The frame an issue's email is shown in: the preview on an issue, and the
 * sent issue on the Published tab (#1951).
 *
 * WHITE IN BOTH THEMES, ON PURPOSE. The email carries its own colours and is
 * written for the white page a mail program gives it, so the frame is white
 * whatever the portal's theme. This is the one newsletter file the colour
 * guard allows a colour in (ALLOWED_VALUES in admin-colour.test.js).
 *
 * `sandbox=""` is the empty sandbox: the email's HTML can run no script,
 * submit no form and open no window. Do not add a permission to it.
 */
import React from 'react';

/**
 * @param {object} props
 * @param {string} props.title  what the frame holds, for a screen reader
 * @param {string} props.html   the email's HTML, as the server built it
 */
export default function EmailFrame({ title, html }) {
  return (
    <iframe
      title={title}
      sandbox=""
      srcDoc={html}
      className="w-full rounded-lg border bg-white"
      style={{ height: 720 }}
    />
  );
}
