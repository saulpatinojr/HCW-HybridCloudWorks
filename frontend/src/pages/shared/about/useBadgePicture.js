/**
 * Which picture to draw for a certification's badge, and what to do when it does not load.
 *
 * Many badges are drawn from the issuer's own server, and an issuer can take a picture down at any
 * time: on 2026-12-29, 47 badges on the page had gone that way. The site has its own copy of the
 * older ones, so the picture on the certification is tried first and the site's copy second. When
 * neither loads, `src` is undefined and the caller draws what it draws for a certification with no
 * picture.
 *
 * Failures are kept by address, so a different certification, or a list that arrives later with a
 * copy the first one lacked, is tried afresh.
 */
import { useState } from 'react';
import { resolveMediaUrl } from '@/lib/functionsBase';

export function useBadgePicture(cert) {
  const [failed, setFailed] = useState([]);
  const src = [cert.image_url, cert.image_copy_url]
    .filter(Boolean)
    .map(resolveMediaUrl)
    .find((address) => !failed.includes(address));
  return { src, onError: () => setFailed((addresses) => [...addresses, src]) };
}
