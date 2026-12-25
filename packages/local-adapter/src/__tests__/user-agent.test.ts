import { describe, expect, it } from 'vitest';
import tauriConfig from '../../../app/src-tauri/tauri.conf.json';
import { DEFAULT_USER_AGENT } from '../user-agent';

describe('default user agent', () => {
  it('names the device, the app and the released version', () => {
    expect(DEFAULT_USER_AGENT).toBe(`Mac | SolapuriStreams v${tauriConfig.version}`);
  });
});
