// When a sync also downloads the site's references (#2281).
//
// The owner can turn reference downloading off in the settings tab
// ("Download site references"). Off means off for every sync, the automatic
// one and "Sync now" alike: the engine runs with `references: false`, so the
// reference API is not called and no reference file is created, updated or
// removed. Enrolled notes keep syncing either way. On (the default, and what
// an install saved before this setting existed gets) behaves as before:
// "Sync now" always includes references, and the automatic sync includes
// them once five minutes have passed since the last reference sync.
//
// Kept apart from main.js, which imports the Obsidian host API, so the tests
// can run it under plain Node.

/** How long the automatic sync waits between two reference downloads. */
export const REFERENCE_INTERVAL_MS = 300000;

/**
 * The plugin's settings from what was saved: every default filled in, and
 * `downloadReferences` true unless it was saved as exactly `false`.
 */
export function loadSettings(defaults, saved) {
  const settings = { ...defaults, ...saved };
  settings.downloadReferences = saved?.downloadReferences !== false;
  return settings;
}

/** True when this sync should also download the site's references. */
export function wantsReferences({ enabled, manual, lastReferenceSync, now }) {
  if (enabled === false) return false;
  return (
    Boolean(manual) ||
    !lastReferenceSync ||
    now - lastReferenceSync > REFERENCE_INTERVAL_MS
  );
}

/**
 * One engine run. Answers the time of the last reference sync after it: the
 * time the run finished when it downloaded references (as before #2281),
 * otherwise the time it was given, so a sync with references off never moves
 * it. While the setting is off nothing reads that time to download anyway;
 * once it is on again, the usual five-minute rule applies.
 */
export async function runSync({
  engine,
  settings,
  manual,
  lastReferenceSync,
  clock = Date.now,
}) {
  const references = wantsReferences({
    enabled: settings.downloadReferences,
    manual,
    lastReferenceSync,
    now: clock(),
  });
  await engine.run({ references });
  return references ? clock() : lastReferenceSync;
}
