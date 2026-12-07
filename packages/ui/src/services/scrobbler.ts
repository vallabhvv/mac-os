import { AppSettings } from '../types/app';
import i18n from '../i18n';
import { useSettingsStore, type SimklSettings } from '../stores/settingsStore';

// Unified logger helpers
const logInfo = (...args: any[]) => console.log('[Scrobbler]', ...args);
const logWarn = (...args: any[]) => console.warn('[Scrobbler]', ...args);
const logError = (...args: any[]) => console.error('[Scrobbler]', ...args);

// API Endpoints
export const SIMKL_API_URL = 'https://api.simkl.com';
export const DEFAULT_SIMKL_CLIENT_ID = 'cfab28c8449e6a5784705e4ff09d63e155598acb0491b074d246cca91bfe8408';

export interface SimklPinResponse {
  result: string;
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_url: string;
  expires_in: number;
  interval: number;
}

const buildCredentials = {
  simklClientId: import.meta.env.VITE_SIMKL_CLIENT_ID?.trim() || DEFAULT_SIMKL_CLIENT_ID,
};

export interface PlaybackMediaInfo {
  title: string;
  year?: string;
  imdbId?: string; // e.g. "tt1234567"
  tmdbId?: number; // TMDb id (preferred when available)
  type: 'movie' | 'series';
  season?: number;
  episode?: number;
  progressPercent: number; // 0 to 100
  sourceId?: string;
}

// Helper to handle cross-origin Tauri/Browser requests
async function makeRequest(url: string, options: any = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers,
  };

  const bodyStr = options.body ? (typeof options.body === 'object' ? JSON.stringify(options.body) : options.body) : undefined;
  const fetchOptions = {
    ...options,
    headers,
    body: bodyStr,
  };

  if (window.fetchProxy) {
    const res = await window.fetchProxy.fetch(url, fetchOptions);
    if (res.error || !res.data) {
      throw new Error(res.error || `HTTP request failed to ${url}`);
    }
    const text = res.data.text;
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Not JSON
    }
    return {
      ok: res.data.ok,
      status: res.data.status,
      text: () => Promise.resolve(text),
      json: () => Promise.resolve(json || {}),
    };
  } else {
    return await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: bodyStr,
    });
  }
}

class ScrobblerService {
  private lastActiveMedia: PlaybackMediaInfo | null = null;
  private isScrobblingActive = false;
  private scrobbleSessionId = 0;

  private async getSettings(): Promise<AppSettings> {
    return useSettingsStore.getState() as unknown as AppSettings;
  }

  private async updateSettings(settings: Partial<AppSettings>): Promise<void> {
    const store = useSettingsStore.getState();
    const simklPartial: Partial<SimklSettings> = {};
    for (const [k, v] of Object.entries(settings)) {
      if (k.startsWith('simkl')) (simklPartial as Record<string, any>)[k] = v;
    }
    if (Object.keys(simklPartial).length > 0) store.setSimklSettings(simklPartial);
  }

  // --------------------------------------------------------------------------
  // Simkl Authentication / PIN Flow (device auth, no redirect URI required)
  // --------------------------------------------------------------------------
  async generateSimklPinCode(): Promise<SimklPinResponse> {
    const clientId = buildCredentials.simklClientId || DEFAULT_SIMKL_CLIENT_ID;
    logInfo('Requesting Simkl PIN code...');
    const url = `${SIMKL_API_URL}/oauth/pin?client_id=${encodeURIComponent(clientId)}&app-name=SolapuriStreams&app-version=1.0`;
    const response = await makeRequest(url, {
      method: 'GET',
      headers: {
        'User-Agent': 'SolapuriStreams/1.0',
      },
    });

    if (!response.ok) {
      throw new Error(i18n.t('settings:simkl.failedRequestPin', { status: response.status }));
    }

    const data = await response.json();
    if (!data.user_code) {
      throw new Error(i18n.t('settings:simkl.missingUserCode'));
    }
    return data as SimklPinResponse;
  }

  async pollSimklPin(userCode: string): Promise<{ success: boolean; accessToken?: string; error?: string }> {
    const clientId = buildCredentials.simklClientId || DEFAULT_SIMKL_CLIENT_ID;
    try {
      const url = `${SIMKL_API_URL}/oauth/pin/${encodeURIComponent(userCode)}?client_id=${encodeURIComponent(clientId)}&app-name=SolapuriStreams&app-version=1.0`;
      const response = await makeRequest(url, {
        method: 'GET',
        headers: {
          'User-Agent': 'SolapuriStreams/1.0',
        },
      });

      if (!response.ok) {
        return { success: false, error: i18n.t('settings:simkl.pollFailed', { status: response.status }) };
      }

      const data = await response.json();
      if (data.device_code) {
        return { success: false, error: 'The code has expired. Please try again.' };
      }

      if (data.result === 'OK' && data.access_token) {
        await this.updateSettings({
          simklEnabled: true,
          simklAccessToken: data.access_token,
          simklScrobbleEnabled: true,
        });
        logInfo('Simkl linked successfully via PIN flow.');
        return { success: true, accessToken: data.access_token };
      }

      return { success: false };
    } catch (e) {
      logError('Simkl PIN poll error:', e);
      return { success: false, error: 'Simkl PIN poll request failed' };
    }
  }

  async logoutSimkl(): Promise<void> {
    await this.updateSettings({
      simklEnabled: false,
      simklAccessToken: null,
      simklScrobbleEnabled: false,
    });
    logInfo('Simkl unlinked successfully.');
  }

  // --------------------------------------------------------------------------
  // Simkl Real-Time Scrobbling APIs
  // --------------------------------------------------------------------------
  async startScrobble(media: PlaybackMediaInfo): Promise<void> {
    this.scrobbleSessionId += 1;
    this.lastActiveMedia = media;
    this.isScrobblingActive = true;
    logInfo('Start scrobbling media:', media.title, media.type === 'series' ? `S${media.season}E${media.episode}` : '', `(${Math.round(media.progressPercent)}%)`);
    await this.sendSimklScrobble('start', media);
  }

  updateActiveMediaIds(imdbId?: string, tmdbId?: number | string): void {
    if (!this.lastActiveMedia) return;
    if (imdbId && this.lastActiveMedia.imdbId !== imdbId) {
      this.lastActiveMedia.imdbId = imdbId;
    }
    if (tmdbId != null) {
      const cleanTmdb = typeof tmdbId === 'string' ? parseInt(tmdbId.replace(/[^0-9]/g, ''), 10) || undefined : tmdbId;
      if (cleanTmdb != null && this.lastActiveMedia.tmdbId !== cleanTmdb) {
        this.lastActiveMedia.tmdbId = cleanTmdb;
      }
    }
  }

  async updateScrobble(progressPercent: number): Promise<void> {
    if (!this.isScrobblingActive || !this.lastActiveMedia) return;
    this.lastActiveMedia.progressPercent = progressPercent;
  }

  async pauseScrobble(): Promise<void> {
    if (!this.isScrobblingActive || !this.lastActiveMedia) return;
    logInfo('Pausing scrobble:', this.lastActiveMedia.title);
    await this.sendSimklScrobble('pause', this.lastActiveMedia);
  }

  async stopScrobble(progressPercent: number): Promise<void> {
    if (!this.isScrobblingActive || !this.lastActiveMedia) return;

    const stoppedMedia = this.lastActiveMedia;
    const sessionId = this.scrobbleSessionId;
    stoppedMedia.progressPercent = progressPercent;
    this.isScrobblingActive = false;

    logInfo('Stopping scrobble:', stoppedMedia.title, `(${Math.round(progressPercent)}%)`);

    await this.sendSimklScrobble('stop', stoppedMedia);

    if (this.scrobbleSessionId === sessionId && this.lastActiveMedia === stoppedMedia) {
      this.lastActiveMedia = null;
    }
  }

  async markAsWatched(media: PlaybackMediaInfo): Promise<void> {
    await this.sendSimklScrobble('stop', { ...media, progressPercent: 100 });
  }

  async syncPlaybackProgress(): Promise<void> {
    // No-op (Trakt playback sync removed)
  }

  private async sendSimklScrobble(action: 'start' | 'pause' | 'stop', media: PlaybackMediaInfo): Promise<void> {
    const settings = await this.getSettings();
    if (!settings.simklEnabled || !settings.simklScrobbleEnabled || !settings.simklAccessToken) return;

    const clientId = buildCredentials.simklClientId || DEFAULT_SIMKL_CLIENT_ID;
    const imdbClean = media.imdbId && media.imdbId.startsWith('tt') ? media.imdbId : undefined;
    const tmdbClean = media.tmdbId && Number.isFinite(media.tmdbId) && media.tmdbId > 0 ? media.tmdbId : undefined;

    if (!imdbClean && !tmdbClean && (!media.title || media.title === 'Unknown Video')) {
      logWarn('[Simkl] Skipping scrobble: missing valid IMDb/TMDb ID or title metadata.');
      return;
    }

    const progress = Math.round(Math.min(100, Math.max(0, media.progressPercent)) * 100) / 100;
    const ids = imdbClean || tmdbClean ? { imdb: imdbClean, tmdb: tmdbClean } : undefined;

    let payload: any = {};
    if (media.type === 'movie') {
      payload = {
        progress,
        movie: {
          title: media.title,
          year: media.year ? parseInt(String(media.year), 10) : undefined,
          ids,
        },
      };
    } else {
      payload = {
        progress,
        show: {
          title: media.title,
          year: media.year ? parseInt(String(media.year), 10) : undefined,
          ids,
        },
        episode: {
          season: media.season ?? 1,
          number: media.episode ?? 1,
        },
      };
    }

    const headers = {
      'Authorization': `Bearer ${settings.simklAccessToken}`,
      'Content-Type': 'application/json',
      'User-Agent': 'SolapuriStreams/1.0',
    };

    const url = `${SIMKL_API_URL}/scrobble/${action}?client_id=${encodeURIComponent(clientId)}&app-name=SolapuriStreams&app-version=1.0`;
    logInfo(`Sending Simkl Scrobble (${action}) request...`, media.title);

    let response: any = null;
    let responseText = '';
    let attempts = 0;
    while (attempts < 3) {
      try {
        const res = await makeRequest(url, {
          method: 'POST',
          headers,
          body: payload,
        });

        if (res.status === 401) {
          logWarn('[Simkl] 401 Unauthorized during scrobble. Invalidating access token.');
          await this.updateSettings({
            simklEnabled: false,
            simklAccessToken: null,
          });
          return;
        }

        responseText = await res.text().catch(() => '');
        const isRateLimited = res.status === 429
          || (res.status === 400 && responseText.toUpperCase().includes('RATE_LIMIT'));

        if (isRateLimited) {
          attempts++;
          const backoffMs = Math.pow(2, attempts) * 1000;
          logWarn(`[Simkl] Scrobble rate limited (${res.status}). Retrying in ${backoffMs}ms...`);
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }

        response = res;
        break;
      } catch (e) {
        logError('Simkl scrobble request error:', e);
        return;
      }
    }

    if (!response) return;

    let responseBody: any = null;
    if (responseText) {
      try {
        responseBody = JSON.parse(responseText);
      } catch {
        responseBody = responseText;
      }
    }

    if (!response.ok) {
      logWarn('[Simkl] Scrobble failed with status:', response.status, responseBody);
    } else {
      logInfo(`[Simkl] Scrobble (${action}) accepted:`, responseBody);
    }
  }
}

export const scrobbler = new ScrobblerService();
