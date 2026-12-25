import { afterEach, describe, expect, it } from 'vitest';
import { appUserAgent } from '@solapuri/local-adapter';
import { useSettingsStore } from '../../stores/settingsStore';
import { userAgentFor } from '../user-agent';

const home = { name: 'Home', url: 'http://tv.example:8080' };

describe('userAgentFor', () => {
  afterEach(() => useSettingsStore.setState({ globalLiveTvUserAgent: '' }));

  it('gives the playlist name to its own server only', () => {
    expect(userAgentFor(home)).toBe(appUserAgent('Home'));
    expect(userAgentFor(home, 'https://tv.example/live/u/p/1.ts')).toBe(appUserAgent('Home'));
    expect(userAgentFor(home, 'http://epg.example/guide.xml')).toBe(appUserAgent());
    expect(userAgentFor({ name: 'File', url: '/Users/a/list.m3u' }, '/Users/a/list.m3u')).toBe(appUserAgent());
    expect(userAgentFor(undefined, 'http://tv.example/1.ts')).toBe(appUserAgent());
  });

  it('lets a User-Agent set by the user win', () => {
    useSettingsStore.setState({ globalLiveTvUserAgent: 'Global/1' });
    expect(userAgentFor(home)).toBe('Global/1');
    expect(userAgentFor({ ...home, user_agent: 'Own/1' })).toBe('Own/1');
  });
});
