/**
 * Shared article typography classes. BlogDetailTemplate renders published
 * articles with these; PreviewPanel uses the same constants so the editor
 * preview matches the published page instead of approximating it.
 */

const HEADINGS =
  'prose-headings:text-ink prose-headings:font-(--head) prose-headings:scroll-mt-6 ' +
  'prose-h1:text-3xl prose-h2:text-2xl prose-h3:text-xl prose-h2:mt-12 prose-h2:mb-4 prose-h3:mt-8 prose-h3:mb-3';

export const ARTICLE_PROSE_CLASS =
  'prose dark:prose-invert prose-lg max-w-none ' +
  `${HEADINGS} ` +
  'prose-p:text-ink prose-p:my-6 prose-li:text-ink prose-li:my-2 prose-ul:my-6 prose-ol:my-6 ' +
  'prose-a:text-link prose-a:underline prose-a:underline-offset-4 prose-a:decoration-1 ' +
  'prose-strong:text-ink prose-em:text-ink ' +
  'prose-code:bg-mid prose-code:text-ink prose-code:font-normal prose-code:px-2 prose-code:py-0.5 prose-code:rounded prose-code:text-base prose-code:before:content-none prose-code:after:content-none ' +
  'prose-pre:bg-low prose-pre:text-ink prose-pre:border prose-pre:border-border prose-pre:rounded-lg ' +
  'prose-blockquote:border-l-4 prose-blockquote:border-tone prose-blockquote:bg-soft prose-blockquote:text-on-soft prose-blockquote:py-1 prose-blockquote:px-6 prose-blockquote:rounded-r-lg prose-blockquote:not-italic prose-blockquote:font-normal ' +
  'prose-img:rounded-lg prose-hr:border-border ' +
  'prose-table:text-base prose-thead:text-ink prose-th:border-b prose-th:border-border prose-th:p-3 prose-td:border-b prose-td:border-border prose-td:p-3';

export const HEADING_PROSE_CLASS = `prose dark:prose-invert prose-lg max-w-none ${HEADINGS}`;
