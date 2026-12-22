/**
 * One-time storage key migration.
 *
 * Builds up to v1.0.0 stored some UI preferences (pinned categories, volume,
 * recent channels, logo caches, local library index, ...) under an older key
 * prefix. This module moves those keys to the current `solapuri` prefix so
 * existing installs keep their data after updating.
 *
 * Imported first by main.tsx so it runs before any module reads storage.
 */

/** Prefix used by v1.0.0 and earlier. */
export const LEGACY_KEY_PREFIX = String.fromCharCode(121, 110, 111, 116, 118);
export const CURRENT_KEY_PREFIX = 'solapuri';

/** Map a legacy-prefixed key to its current name (null when not legacy). */
export function currentKeyFor(key: string): string | null {
  return key.startsWith(LEGACY_KEY_PREFIX)
    ? CURRENT_KEY_PREFIX + key.slice(LEGACY_KEY_PREFIX.length)
    : null;
}

/** Move every legacy-prefixed localStorage key to the current prefix. */
export function migrateLegacyLocalStorage(storage: Storage | undefined = (globalThis as any).localStorage): number {
  if (!storage) return 0;
  let moved = 0;
  try {
    const legacyKeys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(LEGACY_KEY_PREFIX)) legacyKeys.push(k);
    }
    for (const oldKey of legacyKeys) {
      const newKey = currentKeyFor(oldKey);
      if (!newKey) continue;
      const value = storage.getItem(oldKey);
      if (value !== null && storage.getItem(newKey) === null) {
        storage.setItem(newKey, value);
      }
      storage.removeItem(oldKey);
      moved++;
    }
  } catch (e) {
    console.warn('[legacyKeys] localStorage migration failed:', e);
  }
  return moved;
}

migrateLegacyLocalStorage();
