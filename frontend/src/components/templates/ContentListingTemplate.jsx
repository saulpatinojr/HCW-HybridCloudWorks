import React, { useState } from 'react';
import { Helmet } from 'react-helmet-async';

import FilterChips from '@/components/shared/FilterChips';
import NoIndex from '@/components/shared/NoIndex';
import PageIntro from '@/components/shared/PageIntro';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Search, Loader2 } from 'lucide-react';

/**
 * One item. When it opens something, its title is the button and the button
 * reaches over the whole card, so there is one thing to press and one thing
 * to hear. An item marked `opens: false` opens nothing (a tool the page only
 * describes), so its title is plain text and nothing on the card is a button.
 */
function ListingCard({ item, onOpen }) {
  const facts = [item.complexity, item.date, item.author].filter(Boolean);
  return (
    <article className="hub-card hub-card-guide relative">
      {item.category && <p className="m-0 mb-1 font-semibold text-ink-2">{item.category}</p>}
      <h3 className="type-card-title m-0 text-ink">
        {onOpen && item.opens !== false ? (
          <button
            type="button"
            onClick={() => onOpen(item)}
            className="cursor-pointer text-left hub-card-link hover:underline hover:decoration-1 hover:underline-offset-4"
          >
            {item.title}
          </button>
        ) : (
          item.title
        )}
      </h3>
      <p>{item.description || item.excerpt}</p>
      {Array.isArray(item.tags) && item.tags.length > 0 && (
        <span className="hub-card-parts">{item.tags.slice(0, 3).join(', ')}</span>
      )}
      {facts.length > 0 && <span className="mt-2 text-sm text-ink-2">{facts.join(', ')}</span>}
    </article>
  );
}

const NOTICE = 'rounded-xl bg-low px-6 py-12';

// What the grid says when nothing is published at all: the page's own
// sentence when it gave one, the general one otherwise.
function NothingPublished({ emptyMessage, itemType }) {
  return (
    <div className={NOTICE}>
      <p className="type-lead m-0 text-ink">{emptyMessage || `No ${itemType}s published yet.`}</p>
      {!emptyMessage && <p className="mt-2 mb-0 text-ink-2">Check back soon for updates.</p>}
    </div>
  );
}

// The grid area: loading, error, the cards, or why there are none.
function ListingGridState({
  loading,
  error,
  items,
  filteredItems,
  itemType,
  onItemClick,
  onClearFilters,
  emptyMessage,
}) {
  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-tone" />
      </div>
    );
  }

  if (error) {
    return (
      <div className={NOTICE}>
        <p className="type-lead m-0 text-bad">Failed to load content.</p>
        <p className="mt-2 mb-0 text-ink-2">{error}</p>
      </div>
    );
  }

  if (filteredItems.length > 0) {
    return (
      <div className="hub-cards hub-cards-guide" data-columns="3">
        {filteredItems.map((item, index) => (
          <ListingCard key={item.id ?? index} item={item} onOpen={onItemClick} />
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    // Nothing published for this provider and type at all (issue #373).
    // The filter message below would invite the reader to clear filters
    // that are not the reason; say the true thing instead.
    return <NothingPublished emptyMessage={emptyMessage} itemType={itemType} />;
  }

  return (
    <div className={NOTICE}>
      <p className="type-lead m-0 text-ink">No {itemType}s found matching your criteria.</p>
      <Button variant="outline" className="mt-4" onClick={onClearFilters}>
        Clear filters
      </Button>
    </div>
  );
}

/**
 * Enhanced Content Hub Template for Blog/Architecture listings
 * @param {string} title - Page title
 * @param {string} description - Page description
 * @param {Array} items - Content items to display
 * @param {string} itemType - Type of content ('blog', 'architecture', 'framework')
 * @param {string} [emptyMessage] - What to say when the list has been read and
 *   has nothing in it at all. A page that passes this is also marked "do not
 *   index" while it is empty, so search engines skip a list with nothing on it.
 */
export function ContentListingTemplate({
  title,
  description,
  items = [],
  itemType = 'blog',
  loading = false,
  error = null,
  categories = [],
  onItemClick = null,
  emptyMessage = null,
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');

  const filteredItems = items.filter((item) => {
    const matchesSearch =
      item.title?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.description?.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = selectedCategory === 'all' || item.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  // The list was read, and it holds nothing.
  const wasRead = !loading && !error;
  const readAndEmpty = wasRead && items.length === 0;

  return (
    <div className="page-shell flex-grow">
      <Helmet>
        <title>{`${title} | HCW`}</title>
        <meta name="description" content={description} />
      </Helmet>
      {/* Only once the list has been read: the page as built ahead of time is
          the loading state, and that must stay open to search engines. */}
      {emptyMessage && readAndEmpty && <NoIndex />}

      <PageIntro title={title} lead={description} />

      <div className="mb-8 flex flex-col items-start gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full md:w-96">
          <Search
            className="absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-ink-2"
            aria-hidden="true"
          />
          <Input
            placeholder={`Search ${itemType}s...`}
            className="pl-10"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            aria-label={`Search ${itemType}s...`}
          />
        </div>

        {categories.length > 0 && (
          <FilterChips
            label="Category"
            options={[
              { value: 'all', label: 'All' },
              ...categories.map((name) => ({ value: name, label: name })),
            ]}
            value={selectedCategory}
            onChange={setSelectedCategory}
          />
        )}
      </div>

      {/* Content Grid */}
      <ListingGridState
        loading={loading}
        error={error}
        items={items}
        filteredItems={filteredItems}
        itemType={itemType}
        onItemClick={onItemClick}
        emptyMessage={emptyMessage}
        onClearFilters={() => {
          setSearchTerm('');
          setSelectedCategory('all');
        }}
      />
    </div>
  );
}

export default ContentListingTemplate;
