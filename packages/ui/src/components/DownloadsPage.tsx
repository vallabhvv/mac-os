import { useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { useTranslation } from 'react-i18next';
import { useDownloadStore } from '../stores/downloadStore';
import { useSettingsStore } from '../stores/settingsStore';
import { matchesSearch } from '../utils/searchNormalization';
import i18n, { translateNativeError } from '../i18n';
import './DownloadsPage.css';

const POSTERS_PREF_KEY = 'solapuri-downloads-show-posters';

const formatBytes = (bytes: number): string => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const formatSpeed = (bytesPerSec: number): string => {
    if (!bytesPerSec || bytesPerSec === 0) return '0 KB/s';
    const kb = bytesPerSec / 1024;
    if (kb < 1024) {
        return `${kb.toFixed(1)} KB/s`;
    }
    const mb = kb / 1024;
    return `${mb.toFixed(1)} MB/s`;
};

const getExtractionLines = (text?: string | null): { line1: string; line2: string } => {
    if (!text) return { line1: 'Video finished downloading.', line2: 'Extracting subtitles please wait' };

    const countMatch = text.match(/Extracting (\d+) subtitle|(\d+)\s*stream/i);
    const count = countMatch ? (countMatch[1] || countMatch[2]) : null;

    const line1 = 'Video finished downloading.';
    const line2 = count
        ? `Extracting ${count} subtitle${parseInt(count, 10) === 1 ? '' : 's'} please wait`
        : 'Extracting subtitles please wait';

    return { line1, line2 };
};

export interface DownloadedFile {
    path: string;
    title: string;
}

interface DownloadsPageProps {
    onPlay?: (file: DownloadedFile) => void;
    onClose: () => void;
}

type DownloadsPageTab = 'downloads' | 'settings';

export function DownloadsPage({ onPlay, onClose }: DownloadsPageProps) {
    useTranslation();
    const [activeTab, setActiveTab] = useState<DownloadsPageTab>('downloads');
    const downloads = useDownloadStore((s) => s.downloads) || [];
    const activeDownloadsCount = downloads.filter((d) => d.status === 'downloading').length;

    // Escape closes the page (same as the other full-screen views)
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !e.defaultPrevented) onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <div className="dl-dashboard">
            <header className="dl-topbar">
                <div className="dl-topbar-left">
                    <div className="dl-brand">
                        <svg className="dl-brand-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                        <span className="dl-brand-name">{i18n.t('dvr:downloads')}</span>
                    </div>
                </div>

                <div className="dl-topbar-center">
                    <button
                        className={`dl-topbar-item ${activeTab === 'downloads' ? 'active' : ''}`}
                        onClick={() => setActiveTab('downloads')}
                    >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="dl-topbar-icon">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                        <span>{i18n.t('dvr:downloads')}</span>
                        {activeDownloadsCount > 0 ? (
                            <span className="dl-topbar-badge">{activeDownloadsCount}</span>
                        ) : downloads.length > 0 ? (
                            <span className="dl-topbar-badge dl-topbar-badge-inactive">{downloads.length}</span>
                        ) : null}
                    </button>

                    <button
                        className={`dl-topbar-item ${activeTab === 'settings' ? 'active' : ''}`}
                        onClick={() => setActiveTab('settings')}
                    >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="dl-topbar-icon">
                            <circle cx="12" cy="12" r="3" />
                            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                        </svg>
                        <span>{i18n.t('dvr:settingsTab')}</span>
                    </button>
                </div>

                <div className="dl-topbar-right" />
            </header>

            <main className="dl-main">
                <div className="dl-content">
                    {activeTab === 'downloads' ? (
                        <DownloadsList onPlay={onPlay} />
                    ) : (
                        <DownloadSettings />
                    )}
                </div>
            </main>
        </div>
    );
}

function DownloadSettings() {
    useTranslation();
    const downloadsPath = useSettingsStore((s) => s.downloadsPath);
    const setDownloadsPath = useSettingsStore((s) => s.setDownloadsPath);
    const separateDownloadFolders = useSettingsStore((s) => s.separateDownloadFolders);
    const setSeparateDownloadFolders = useSettingsStore((s) => s.setSeparateDownloadFolders);

    async function handleSelectDownloadsPath() {
        try {
            const selected = await open({
                directory: true,
                multiple: false,
                title: i18n.t('settings:dvr.selectDownloadsDir'),
            });
            if (selected && typeof selected === 'string') {
                setDownloadsPath(selected);
            }
        } catch (error) {
            console.error('Failed to select downloads directory:', error);
            alert(i18n.t('settings:dvr.errSelectDownloadsDir'));
        }
    }

    return (
        <div className="settings-tab-content" style={{ maxWidth: '720px' }}>
            <div className="settings-section">
                <div className="section-header">
                    <h3>{i18n.t('settings:dvr.downloadsLocation')}</h3>
                </div>
                <p className="section-description">{i18n.t('settings:dvr.downloadsLocationSub')}</p>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                        type="text"
                        className="dl-path-input"
                        readOnly
                        value={downloadsPath || i18n.t('settings:dvr.askEveryTime')}
                        style={{ flex: 1 }}
                    />
                    <button className="dl-browse-btn" onClick={handleSelectDownloadsPath}>
                        {i18n.t('common:browse')}
                    </button>
                </div>

                <label className="genre-checkbox" style={{ marginTop: '1.25rem', maxWidth: '520px' }}>
                    <input
                        type="checkbox"
                        checked={separateDownloadFolders}
                        onChange={(e) => setSeparateDownloadFolders(e.target.checked)}
                    />
                    <span className="genre-name">{i18n.t('settings:dvr.separateDownloadFolders')}</span>
                </label>
                <p className="form-hint" style={{ marginTop: '0.5rem' }}>
                    {i18n.t('settings:dvr.separateDownloadFoldersSub')}
                </p>
            </div>
        </div>
    );
}

interface DownloadsListProps {
    onPlay?: (file: DownloadedFile) => void;
}

function DownloadsList({ onPlay }: DownloadsListProps) {
    useTranslation();
    const [searchQuery, setSearchQuery] = useState('');
    const [showPosters, setShowPosters] = useState<boolean>(() => {
        try {
            return localStorage.getItem(POSTERS_PREF_KEY) !== 'false';
        } catch {
            return true;
        }
    });
    const downloads = useDownloadStore((s) => s.downloads) || [];
    const cancelDownload = useDownloadStore((s) => s.cancelDownload);
    const pauseDownload = useDownloadStore((s) => s.pauseDownload);
    const resumeDownload = useDownloadStore((s) => s.resumeDownload);
    const removeDownload = useDownloadStore((s) => s.removeDownload);
    const clearCompleted = useDownloadStore((s) => s.clearCompleted);

    const activeDownloads = downloads.filter((d) => d.status === 'downloading');
    const queuedDownloads = downloads.filter((d) => d.status === 'queued');
    const pausedDownloads = downloads.filter((d) => d.status === 'paused');
    const completedDownloads = downloads.filter((d) => d.status === 'completed');
    const otherDownloads = downloads.filter((d) => d.status !== 'downloading' && d.status !== 'queued' && d.status !== 'paused' && d.status !== 'completed');

    const filteredDownloads = downloads.filter((item) =>
        matchesSearch(item.title, searchQuery) || matchesSearch(item.savePath, searchQuery)
    );

    return (
        <div className="dl-downloads">
            <div className="dl-downloads-header" style={{ gap: '16px', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 0 150px', display: 'flex', alignItems: 'center' }}>
                    <div className="dl-downloads-stats-chips">
                        {activeDownloads.length > 0 && (
                            <span className="dl-downloads-stats-chip downloading" title={i18n.t('dvr:downloading')}>
                                <span className="dl-downloads-stats-dot downloading" />
                                {activeDownloads.length} downloading
                            </span>
                        )}
                        {queuedDownloads.length > 0 && (
                            <span className="dl-downloads-stats-chip queued" title={i18n.t('dvr:queued')}>
                                <span className="dl-downloads-stats-dot queued" />
                                {queuedDownloads.length} queued
                            </span>
                        )}
                        {pausedDownloads.length > 0 && (
                            <span className="dl-downloads-stats-chip paused" title={i18n.t('dvr:paused')} style={{ background: 'rgba(230, 126, 34, 0.15)', color: '#e67e22' }}>
                                <span className="dl-downloads-stats-dot paused" style={{ backgroundColor: '#e67e22' }} />
                                {pausedDownloads.length} paused
                            </span>
                        )}
                        {completedDownloads.length > 0 && (
                            <span className="dl-downloads-stats-chip completed" title={i18n.t('dvr:successfullyDownloaded')}>
                                <span className="dl-downloads-stats-dot completed" />
                                {completedDownloads.length} downloaded
                            </span>
                        )}
                        {otherDownloads.length > 0 && (
                            <span className="dl-downloads-stats-chip failed" title={i18n.t('dvr:canceledOrFailed')}>
                                <span className="dl-downloads-stats-dot failed" />
                                {otherDownloads.length} canceled/failed
                            </span>
                        )}
                        {downloads.length === 0 && (
                            <span className="dl-downloads-stats-chip empty">
                                0 downloads
                            </span>
                        )}
                    </div>
                </div>

                <div className="dl-downloads-search-container" style={{ position: 'relative', flex: '0 1 300px', width: '100%', minWidth: '200px', margin: '0 auto' }}>
                    <input
                        type="text"
                        placeholder={i18n.t('dvr:searchDownloads')}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        style={{
                            width: '100%',
                            padding: '8px 12px 8px 34px',
                            background: 'rgba(255,255,255,0.05)',
                            border: '1px solid rgba(255,255,255,0.1)',
                            borderRadius: '8px',
                            color: '#fff',
                            fontSize: '0.85rem',
                            outline: 'none',
                            transition: 'all 0.15s ease',
                        }}
                        className="dl-downloads-search-input"
                    />
                    <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        style={{
                            position: 'absolute',
                            left: '10px',
                            top: '50%',
                            transform: 'translateY(-50%)',
                            width: '16px',
                            height: '16px',
                            color: 'rgba(255,255,255,0.4)',
                        }}
                    >
                        <circle cx="11" cy="11" r="8" />
                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                    {searchQuery && (
                        <button
                            onClick={() => setSearchQuery('')}
                            style={{
                                position: 'absolute',
                                right: '10px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                background: 'none',
                                border: 'none',
                                color: 'rgba(255,255,255,0.4)',
                                cursor: 'pointer',
                                padding: '4px',
                                fontSize: '0.8rem',
                            }}
                        >
                            ✕
                        </button>
                    )}
                </div>

                <div style={{ flex: '1 0 150px', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '12px' }}>
                    <label className="dl-downloads-toggle-posters" title={i18n.t('dvr:togglePosters')}>
                        <input
                            type="checkbox"
                            checked={showPosters}
                            onChange={(e) => {
                                setShowPosters(e.target.checked);
                                try {
                                    localStorage.setItem(POSTERS_PREF_KEY, String(e.target.checked));
                                } catch (err) {
                                    console.error('[Downloads] Failed to save poster preference:', err);
                                }
                            }}
                        />
                        Show Posters
                    </label>

                    {downloads.some((d) => d.status !== 'downloading' && d.status !== 'queued') && (
                        <button className="dl-btn-clear" onClick={clearCompleted}>
                            Clear Completed/Failed
                        </button>
                    )}
                </div>
            </div>

            {downloads.length === 0 ? (
                <div className="dl-empty-state">
                    <div className="dl-empty-icon">
                        <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4m4-5 5 5 5-5m-5 5V3" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </div>
                    <h3>{i18n.t('dvr:noDownloads')}</h3>
                    <p>{i18n.t('dvr:noDownloadsHint')}</p>
                </div>
            ) : filteredDownloads.length === 0 ? (
                <div className="dl-empty-state">
                    <div className="dl-empty-icon">
                        <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <circle cx="11" cy="11" r="8" />
                            <line x1="21" y1="21" x2="16.65" y2="16.65" />
                        </svg>
                    </div>
                    <h3>{i18n.t('dvr:noMatchingDownloads')}</h3>
                    <p>{i18n.t('dvr:noMatchingDownloadsHint')}</p>
                </div>
            ) : (
                <div className={`dl-downloads-list ${showPosters ? 'show-posters' : ''}`}>
                    {filteredDownloads.map((item) => {
                        const isDownloading = item.status === 'downloading';
                        const isQueued = item.status === 'queued';
                        const isPaused = item.status === 'paused';
                        const isCompleted = item.status === 'completed';
                        const isFailed = item.status === 'failed';
                        const isCanceled = item.status === 'canceled';
                        const isDownloadingOrQueued = isDownloading || isQueued;

                        const seriesMatch = item.title.match(/^(.*?) - (S\d+E\d+)(?: - (.*))?$/);
                        const displayTitle = seriesMatch ? seriesMatch[1] : item.title;
                        const subtitle = seriesMatch ? seriesMatch[2] + (seriesMatch[3] ? ` · ${seriesMatch[3]}` : '') : '';

                        return (
                            <div key={item.id} className={`dl-download-card ${item.status} ${showPosters && item.poster ? 'has-poster' : ''}`}>
                                <div className="dl-download-card-header">
                                    {item.status !== 'completed' && (
                                        <span
                                            className={`dl-download-status-badge ${item.status}`}
                                            style={item.status === 'paused'
                                                ? { background: 'rgba(230, 126, 34, 0.15)', color: '#e67e22' }
                                                : (item.statusText ? { background: 'rgba(129, 140, 248, 0.25)', color: '#a5b4fc', border: '1px solid rgba(129, 140, 248, 0.4)' } : undefined)}
                                        >
                                            {item.status === 'downloading'
                                                ? (item.statusText ? (item.statusText.toLowerCase().includes('subtitle') ? 'EXTRACTING SUBTITLES' : 'POST-PROCESSING') : 'DOWNLOADING')
                                                : item.status === 'queued'
                                                ? 'QUEUED'
                                                : item.status === 'paused'
                                                ? 'PAUSED'
                                                : item.status === 'failed'
                                                ? 'FAILED'
                                                : 'CANCELED'}
                                        </span>
                                    )}
                                    <div className="dl-download-actions" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                        {isDownloadingOrQueued && (
                                            <button
                                                className="dl-btn-icon"
                                                style={{
                                                    background: item.statusText ? 'rgba(255, 255, 255, 0.05)' : 'rgba(230, 126, 34, 0.15)',
                                                    color: item.statusText ? 'rgba(255, 255, 255, 0.3)' : '#e67e22',
                                                    border: 'none',
                                                    borderRadius: '4px',
                                                    padding: '4px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    cursor: item.statusText ? 'not-allowed' : 'pointer',
                                                    width: '28px',
                                                    height: '28px',
                                                    opacity: item.statusText ? 0.5 : 1
                                                }}
                                                disabled={!!item.statusText}
                                                onClick={() => pauseDownload(item.id)}
                                                title={item.statusText ? i18n.t('dvr:cannotPausePostProcessing') : i18n.t('dvr:pauseDownload')}
                                            >
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                                                    <rect x="6" y="4" width="4" height="16" />
                                                    <rect x="14" y="4" width="4" height="16" />
                                                </svg>
                                            </button>
                                        )}
                                        {isPaused && (
                                            <button
                                                className="dl-btn-icon play"
                                                onClick={() => resumeDownload(item.id)}
                                                title={i18n.t('dvr:resumeDownload')}
                                            >
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                                                    <polygon points="5 3 19 12 5 21 5 3" />
                                                </svg>
                                            </button>
                                        )}
                                        {isCompleted && onPlay && (
                                            <button
                                                className="dl-btn-icon play"
                                                onClick={() => onPlay({ path: item.savePath, title: item.title })}
                                                title={i18n.t('dvr:playDownloaded')}
                                            >
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                                                    <polygon points="5 3 19 12 5 21 5 3" />
                                                </svg>
                                            </button>
                                        )}
                                        {(isDownloadingOrQueued || isPaused) && (
                                            <button
                                                className="dl-btn-icon danger"
                                                onClick={() => cancelDownload(item.id)}
                                                title={i18n.t('dvr:cancelDownload')}
                                            >
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                    <line x1="18" y1="6" x2="6" y2="18" />
                                                    <line x1="6" y1="6" x2="18" y2="18" />
                                                </svg>
                                            </button>
                                        )}
                                        {(isCompleted || isFailed || isCanceled) && (
                                            <button
                                                className="dl-btn-icon danger"
                                                onClick={() => removeDownload(item.id)}
                                                title={i18n.t('dvr:removeFromList')}
                                            >
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                    <polyline points="3 6 5 6 21 6" />
                                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                                </svg>
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="dl-download-card-content">
                                    {showPosters && item.poster && (
                                        <div className="dl-download-poster" style={{ position: 'relative' }}>
                                            <img
                                                src={item.poster}
                                                alt={item.title}
                                                className="dl-download-poster-img"
                                                onError={(e) => {
                                                    e.currentTarget.style.display = 'none';
                                                }}
                                            />
                                            {item.status === 'completed' && item.watchProgressSeconds && item.durationSecs ? (
                                                <div style={{
                                                    position: 'absolute',
                                                    bottom: 0,
                                                    left: 0,
                                                    width: '100%',
                                                    height: '4px',
                                                    background: 'rgba(255, 255, 255, 0.2)'
                                                }}>
                                                    <div style={{
                                                        width: `${Math.min(100, Math.max(0, (item.watchProgressSeconds / item.durationSecs) * 100))}%`,
                                                        height: '100%',
                                                        background: 'linear-gradient(90deg, #c0392b, #e74c3c)'
                                                    }} />
                                                </div>
                                            ) : null}
                                        </div>
                                    )}
                                    <div className="dl-download-card-body">
                                        <h3 className="dl-download-title" title={item.title}>
                                            {displayTitle}
                                        </h3>
                                        {subtitle && (
                                            <p className="dl-download-subtitle" title={subtitle}>
                                                {subtitle}
                                            </p>
                                        )}
                                        <p className="dl-download-path" title={item.savePath}>
                                            {item.savePath}
                                        </p>

                                        {item.status === 'completed' && item.watchProgressSeconds && item.durationSecs && (!showPosters || !item.poster) ? (
                                            <div style={{ marginTop: '8px' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'rgba(255,255,255,0.5)', marginBottom: '4px' }}>
                                                    <span>Watched: {Math.round((item.watchProgressSeconds / item.durationSecs) * 100)}%</span>
                                                </div>
                                                <div className="dl-progress-bar">
                                                    <div
                                                        className="dl-progress-fill"
                                                        style={{ width: `${Math.min(100, Math.max(0, (item.watchProgressSeconds / item.durationSecs) * 100))}%` }}
                                                    />
                                                </div>
                                            </div>
                                        ) : null}

                                        {(isDownloading || isPaused) && (
                                            <div className="dl-download-progress-section" style={isPaused ? { opacity: 0.7 } : undefined}>
                                                <div className="dl-download-progress-header">
                                                    {item.statusText ? (
                                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 }}>
                                                            {(() => {
                                                                const { line1, line2 } = getExtractionLines(item.statusText);
                                                                return (
                                                                    <>
                                                                        <span style={{ color: 'rgba(255, 255, 255, 0.75)', fontSize: '11px', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={line1}>
                                                                            {line1}
                                                                        </span>
                                                                        <span style={{ color: '#a5b4fc', fontSize: '11.5px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={line2}>
                                                                            {line2}
                                                                        </span>
                                                                    </>
                                                                );
                                                            })()}
                                                        </div>
                                                    ) : (
                                                        <>
                                                            <span className="dl-download-progress-bytes">
                                                                {formatBytes(item.bytesWritten)}
                                                                {item.totalBytes ? ` / ${formatBytes(item.totalBytes)}` : ''}
                                                            </span>
                                                            {!isPaused && (
                                                                <span className="dl-download-progress-speed">
                                                                    {formatSpeed(item.speedBytes)}
                                                                </span>
                                                            )}
                                                        </>
                                                    )}
                                                    {isPaused && (
                                                        <span className="dl-download-progress-speed" style={{ color: '#e67e22' }}>
                                                            PAUSED
                                                        </span>
                                                    )}
                                                    {!item.statusText && (
                                                        <span className="dl-download-progress-percent">
                                                            {Math.round(item.progress)}%
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="dl-progress-bar">
                                                    <div
                                                        className={`dl-progress-fill downloads ${isPaused ? 'paused' : ''} ${item.statusText ? 'extracting' : ''}`}
                                                        style={{
                                                            width: `${Math.min(100, Math.max(0, item.progress))}%`,
                                                            background: isPaused ? '#e67e22' : undefined
                                                        }}
                                                    />
                                                </div>
                                            </div>
                                        )}

                                        {isQueued && (
                                            <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.5)', margin: '8px 0 0 0' }}>
                                                Waiting in queue...
                                            </p>
                                        )}

                                        {isFailed && item.error && (
                                            <p className="dl-download-error">
                                                {i18n.t('common:errorPrefix')}: {translateNativeError(item.error)}
                                            </p>
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
