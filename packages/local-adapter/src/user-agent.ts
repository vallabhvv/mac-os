import { version } from '../package.json';

/** What the app calls itself to a provider: device, name, version. A playlist's or the user's own setting wins. */
export const DEFAULT_USER_AGENT = `Mac | SolapuriStreams v${version}`;
