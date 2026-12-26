/**
 * How a certification's status and date line read on the Certifications page, shared
 * by the card and the certification window. Moved out of
 * CertificationCard.jsx unchanged.
 */
const RETIRED_FLAGS = ['certState', 'is_valid', 'isValid', 'cert_state'];

/** A row any of its validity spellings marks false. */
export const isRetiredCert = (cert) =>
  RETIRED_FLAGS.some(
    (key) => Object.prototype.hasOwnProperty.call(cert, key) && cert[key] === false
  );

export const formatDate = (date) =>
  date
    ? date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : 'N/A';

/** The date line: the expiry when there is one, past or future, else the issue date. */
export function certDates(cert) {
  const expDate = cert.exp_date ? new Date(cert.exp_date) : null;
  const issueDate = cert.issue_date ? new Date(cert.issue_date) : null;
  const isExpired = expDate && expDate < new Date();
  if (!expDate) return { isExpired, dateLabel: 'Valid since', dateValue: formatDate(issueDate) };
  return {
    isExpired,
    dateLabel: isExpired ? 'Expired on' : 'Valid until',
    dateValue: formatDate(expDate),
  };
}
