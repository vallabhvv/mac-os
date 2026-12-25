import { appUserAgent } from '@solapuri/local-adapter';
import { useSettingsStore } from '../stores/settingsStore';

const host = (url?: string) => {
  try {
    return new URL(url ?? '').hostname;
  } catch {
    return '';
  }
};

/**
 * The User-Agent for a request to `url` on behalf of a playlist. The playlist's own setting wins,
 * then the global one, then the app's name. Only the playlist's own server gets the playlist's name.
 */
export function userAgentFor(source: { name?: string; url: string; user_agent?: string } | null | undefined, url = source?.url): string {
  const chosen = source?.user_agent?.trim() || useSettingsStore.getState().globalLiveTvUserAgent?.trim();
  if (chosen) return chosen;
  return appUserAgent(host(url) && host(url) === host(source?.url) ? source?.name : undefined);
}
