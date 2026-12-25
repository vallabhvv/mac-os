import { version } from '../package.json';

/**
 * What the app calls itself: "Mac | Playlist name | SolapuriStreams v1.0.3", like the Android app.
 * Headers carry plain ASCII only: accents are dropped, other scripts left out.
 */
export function appUserAgent(playlistName?: string): string {
  const name = (playlistName ?? '').normalize('NFKD').replace(/[^ -~]/g, '').trim();
  return ['Mac', name, `SolapuriStreams v${version}`].filter(Boolean).join(' | ');
}

export const DEFAULT_USER_AGENT = appUserAgent();
