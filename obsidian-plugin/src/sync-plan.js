// The plugin's settings and the one decision a sync makes about site
// references. Kept apart from main.js, which needs Obsidian, so a test can
// run it.

export const DEFAULTS = {
  baseUrl: "https://api-azure.hybridcloudworks.com/api",
  tenantId: "",
  clientId: "",
  audience: "",
  // On unless the owner turns it off, so an install from before the
  // setting existed keeps downloading references as it did.
  downloadReferences: true,
};

// Saved settings over the defaults. Only `false` turns references off: a
// missing or damaged value keeps the old behaviour.
export function loadSettings(saved) {
  const settings = { ...DEFAULTS, ...saved };
  settings.downloadReferences = saved?.downloadReferences !== false;
  return settings;
}

// References come down only when the owner allows it. When they do, a
// manual sync always includes them, and an automatic one when five minutes
// have passed since the last time.
export const REFERENCE_INTERVAL_MS = 300000;
export function wantsReferences({ settings, manual, lastReferenceSync, now }) {
  if (settings.downloadReferences === false) return false;
  return (
    manual ||
    !lastReferenceSync ||
    now - lastReferenceSync > REFERENCE_INTERVAL_MS
  );
}

// One sync cycle. Answers the time of the last reference sync, taken when
// the cycle finished, or unchanged when this cycle did not fetch references.
export async function runSync(
  engine,
  { settings, manual, lastReferenceSync, clock = Date.now },
) {
  const references = wantsReferences({
    settings,
    manual,
    lastReferenceSync,
    now: clock(),
  });
  await engine.run({ references });
  return references ? clock() : lastReferenceSync;
}
