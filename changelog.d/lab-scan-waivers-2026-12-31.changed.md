- **Lab image scan: the reviewed waivers are renewed to 2027-01-30, and kubectl gets one.** A waiver sets a known finding
  aside for a month while its fix waits on the software's maker. No maker has a newer release than the version the lab
  uses, so 200 waivers stay. The 13 for CVE-2026-97047 are gone, because it is now rated medium and the scan looks at high
  and critical only. CVE-2026-97044 in kubectl 1.38.0 is new: that is the newest kubectl, and it was built before the fix.
  The tool that writes the file now knows this case (#2246). ADR 0044 now says that immutable releases, GitHub's setting
  that locks a published release, are on in all four App repositories.
