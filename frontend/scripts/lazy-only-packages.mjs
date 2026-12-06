/**
 * The packages that load only on demand: docx and jsPDF, which the Doc
 * Vault's Download .docx and Download .pdf load on the button, and what they
 * use. One list, read by vite.config.js (which keeps these out of the named
 * vendor chunks) and by scripts/check-bundle.mjs (which fails the build when
 * one reaches a page that loads at once), so the two cannot drift apart.
 */
export const LAZY_ONLY_PACKAGES = [
  'docx',
  'jspdf',
  'fast-png',
  'iobuffer',
  'pako',
  'html2canvas',
  'canvg',
  'core-js',
  'raf',
  'performance-now',
  'rgbcolor',
  'svg-pathdata',
  'stackblur-canvas',
  'css-line-break',
  'text-segmentation',
  'utrie',
  'base64-arraybuffer',
];
