export const INITIAL_RELEASE_VERSION = '1.0.0';
export const LAST_SEEN_VERSION_KEY = 'solapuristreams_last_version';
export const LEGACY_LAST_SEEN_VERSION_KEY = 'solapuri_last_version';

/**
 * Extracts only the markdown body for `version` (matching headings like
 * `## v1.0.1` or `## 1.0.1`) up to the next `## ` heading.
 * Returns `null` for the initial `1.0.0` release or when no section matches,
 * ensuring prior versions' release notes are never shown after an update.
 */
export function extractVersionChangelog(
  changelog: string,
  version: string
): string | null {
  const cleanVersion = version.trim().replace(/^v/i, '');
  if (!cleanVersion || cleanVersion === INITIAL_RELEASE_VERSION) {
    return null;
  }

  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const targetHeading = cleanVersion.toLowerCase();
  let collecting = false;
  const collected: string[] = [];

  for (const line of lines) {
    const h2Match = line.match(/^##\s+(.+?)\s*$/);
    if (h2Match) {
      if (collecting) {
        break;
      }
      const headingVersion = h2Match[1].trim().replace(/^v/i, '').toLowerCase();
      if (headingVersion === targetHeading) {
        collecting = true;
      }
      continue;
    }

    if (collecting) {
      collected.push(line);
    }
  }

  const body = collected.join('\n').trim();
  return body.length > 0 ? body : null;
}

/**
 * Determines whether the "What's New" modal should open automatically on launch.
 * Never opens on `1.0.0`, when the current version was already seen, or when
 * the current version has no dedicated changelog section.
 */
export function shouldShowWhatsNew(
  currentVersion: string,
  lastSeenVersion: string | null,
  changelog: string
): boolean {
  if (!currentVersion) {
    return false;
  }
  if (lastSeenVersion === currentVersion) {
    return false;
  }
  return extractVersionChangelog(changelog, currentVersion) !== null;
}
