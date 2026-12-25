import { describe, expect, it } from 'vitest';
import tauriConfig from '../../../app/src-tauri/tauri.conf.json';
import { appUserAgent, DEFAULT_USER_AGENT } from '../user-agent';

describe('default user agent', () => {
  it('names the device, the app and the released version', () => {
    expect(DEFAULT_USER_AGENT).toBe(`Mac | SolapuriStreams v${tauriConfig.version}`);
  });

  it('adds the playlist name as plain text', () => {
    const app = `SolapuriStreams v${tauriConfig.version}`;
    expect(appUserAgent('Home')).toBe(`Mac | Home | ${app}`);
    expect(appUserAgent('Café सोलापूर\r\n')).toBe(`Mac | Cafe | ${app}`);
    expect(appUserAgent('सोलापूर')).toBe(`Mac | ${app}`);
  });
});
