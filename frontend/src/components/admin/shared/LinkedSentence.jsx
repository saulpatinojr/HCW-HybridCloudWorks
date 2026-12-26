/**
 * One sentence from the server, with the web address in it as a link. The AI
 * errors name the page that fixes them (add Claude credit, switch web search
 * on, change a key's permissions), and an address that cannot be pressed is
 * only half an answer.
 *
 * Only the hosts below become links. A sentence can also quote an address
 * somebody typed, and that stays plain text.
 */
import React from 'react';

const LINKED_HOSTS = new Set(['platform.claude.com', 'elevenlabs.io', 'hybridcloudworks.com']);

const ADDRESS = /(https:\/\/[^\s<>"'()]+)/;

/** The address without the full stop or comma that ends the sentence. */
const trimmed = (text) => text.replace(/[.,;:!?]+$/, '');

function isLinked(text) {
  if (!text.startsWith('https://')) return false;
  try {
    return LINKED_HOSTS.has(new URL(text).hostname);
  } catch {
    return false;
  }
}

export default function LinkedSentence({ children }) {
  if (typeof children !== 'string') return children ?? null;
  return children.split(ADDRESS).map((part, index) => {
    const address = trimmed(part);
    if (!isLinked(address)) return part;
    return (
      <React.Fragment key={`${index}-${address}`}>
        <a
          href={address}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all underline underline-offset-2"
        >
          {address}
        </a>
        {part.slice(address.length)}
      </React.Fragment>
    );
  });
}
