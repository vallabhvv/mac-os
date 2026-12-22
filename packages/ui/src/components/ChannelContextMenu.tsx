import { useState, useEffect, useRef, useLayoutEffect, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { db, updateChannelAlias } from '../db';
import type { StoredChannel } from '../db';
import { StalkerClient } from '@solapuri/local-adapter';
import { useModal } from './Modal';
import { addChannelsToGroup } from '../services/custom-groups';
import { addChannelToFailoverGroup, createFailoverGroup } from '../services/failover-groups';
import { addToRecentChannels } from '../utils/recentChannels';
import { EpgEditorModal } from './EpgEditorModal';
import { useEpgClockFormat } from '../stores/uiStore';
import { quickProbeChannel, formatProbeResultSummary, activeQuickProbes } from '../services/stream-probe';
import { useToastStore } from '../stores/toastStore';
import { useTranslation } from 'react-i18next';
import i18n, { translateNativeError } from '../i18n';
import './ProgramContextMenu.css'; // Reuse the same styles

type MenuView = 'main' | 'group' | 'failover';

interface ChannelContextMenuProps {
    channel: StoredChannel;
    position: { x: number; y: number };
    onClose: () => void;
    // Multiview props
    currentLayout?: string;
    onSendToSlot?: (slotId: 2 | 3 | 4, channelName: string, channelUrl: string, sourceName?: string | null) => void;
    // Popout props
    onPlayInPopout?: (channel: StoredChannel) => void;
    // External player prop
    onPlayInExternal?: (channel: StoredChannel) => void;
}

// Helper to format date for datetime-local input
function formatDateForInput(date: Date): string {
    return date.toISOString().split('T')[0];
}

function formatTimeForInput(date: Date): string {
    return date.toTimeString().slice(0, 5);
}

function formatDuration(minutes: number): string {
    if (minutes <= 0) return i18n.t('contextMenu.min', { count: 0 });
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hrs === 0) {
        return i18n.t('contextMenu.min', { count: mins });
    }
    if (mins === 0) {
        return i18n.t('contextMenu.hr', { count: hrs });
    }
    return `${hrs}h ${mins}m`;
}

export function ChannelContextMenu({
    channel,
    position,
    onClose,
    currentLayout,
    onSendToSlot,
    onPlayInPopout,
    onPlayInExternal,
}: ChannelContextMenuProps) {
    useTranslation();
    const epgClockFormat = useEpgClockFormat();
    const menuRef = useRef<HTMLDivElement>(null);
    const [currentView, setCurrentView] = useState<MenuView>('main');
    const [durationMinutes, setDurationMinutes] = useState(30);
    const [customHours, setCustomHours] = useState<string>('');
    const [customMinutes, setCustomMinutes] = useState<string>('');
    const [isCustomActive, setIsCustomActive] = useState(false);
    const [quickTitle, setQuickTitle] = useState('');
    const [customTitle, setCustomTitle] = useState('');
    const [scheduling, setScheduling] = useState(false);
    const [adjustedPosition, setAdjustedPosition] = useState(position);
    const [showEpgEditor, setShowEpgEditor] = useState(false);
    const [menuHidden, setMenuHidden] = useState(false);
    const { showSuccess, showError, showPrompt, showConfirm, showModal, ModalComponent } = useModal();

    // Group state
    const [customGroups, setCustomGroups] = useState<{ group_id: string; name: string }[]>([]);
    const [addingToGroup, setAddingToGroup] = useState<string | null>(null);

    // Failover group state
    const [failoverGroups, setFailoverGroups] = useState<{ group_id: string; name: string }[]>([]);
    const [addingToFailoverGroup, setAddingToFailoverGroup] = useState<string | null>(null);
    const [creatingFailoverGroup, setCreatingFailoverGroup] = useState(false);
    const [newFailoverGroupName, setNewFailoverGroupName] = useState('');
    const failoverNameInputRef = useRef<HTMLInputElement>(null);

    // Submenu group search filters
    const [customGroupSearch, setCustomGroupSearch] = useState('');
    const [failoverGroupSearch, setFailoverGroupSearch] = useState('');

    // Reset submenu searches when leaving their views
    useEffect(() => {
        if (currentView !== 'group') setCustomGroupSearch('');
        if (currentView !== 'failover') setFailoverGroupSearch('');
    }, [currentView]);

    // Shared style for the group-submenu search inputs
    const groupSearchInputStyle: CSSProperties = {
        width: '100%',
        boxSizing: 'border-box',
        padding: '5px 8px',
        borderRadius: '4px',
        border: '1px solid rgba(255,255,255,0.2)',
        background: 'rgba(0,0,0,0.3)',
        color: 'var(--text-primary, #fff)',
        fontSize: '0.85rem',
        fontFamily: 'inherit',
        outline: 'none',
    };

    // Custom date/time state
    const now = new Date();
    const defaultEnd = new Date(now.getTime() + 30 * 60 * 1000);
    const [startDate, setStartDate] = useState(formatDateForInput(now));
    const [startTime, setStartTime] = useState(formatTimeForInput(now));
    const [endDate, setEndDate] = useState(formatDateForInput(defaultEnd));
    const [endTime, setEndTime] = useState(formatTimeForInput(defaultEnd));
    const [recurrence, setRecurrence] = useState('once');
    const [recurrenceDays, setRecurrenceDays] = useState(3);

    // Load custom groups when the user opens the group submenu
    useEffect(() => {
        if (currentView !== 'group') return;
        let isMounted = true;
        db.customGroups.toArray().then(groups => {
            if (isMounted) setCustomGroups(groups.sort((a, b) => a.name.localeCompare(b.name)));
        }).catch(() => {
            if (isMounted) setCustomGroups([]);
        });
        return () => { isMounted = false; };
    }, [currentView]);

    // Load failover groups when the user opens the failover group submenu
    useEffect(() => {
        if (currentView !== 'failover') return;
        let isMounted = true;
        db.failoverGroups.toArray().then(groups => {
            if (isMounted) setFailoverGroups(groups.sort((a, b) => a.name.localeCompare(b.name)));
        }).catch(() => {
            if (isMounted) setFailoverGroups([]);
        });
        return () => { isMounted = false; };
    }, [currentView]);

    // Adjust position to keep menu within viewport
    useLayoutEffect(() => {
        if (menuRef.current) {
            const menu = menuRef.current;
            const menuWidth = menu.offsetWidth;
            const menuHeight = menu.offsetHeight;
            const viewportWidth = window.innerWidth;
            const viewportHeight = window.innerHeight;

            let x = position.x;
            let y = position.y;

            // Determine if click was in top or bottom half of the screen
            const isBottomHalf = position.y > viewportHeight / 2;

            if (isBottomHalf) {
                // If bottom half, menu pops UP (bottom left is at cursor)
                y = position.y - menuHeight;
            }

            if (x + menuWidth > viewportWidth) x = viewportWidth - menuWidth - 10;
            if (x < 10) x = 10;

            // Safety bounds for Y-axis
            if (y + menuHeight > viewportHeight) y = viewportHeight - menuHeight - 10;
            if (y < 10) y = 10;

            setAdjustedPosition({ x, y });
        }
    }, [position, currentView, customGroups, failoverGroups, creatingFailoverGroup, scheduling]);

    const getMenuStyle = (extra: React.CSSProperties = {}): React.CSSProperties => ({
        left: `${adjustedPosition.x}px`,
        top: `${adjustedPosition.y}px`,
        display: menuHidden ? 'none' : undefined,
        ...extra,
    });

    // Close on click outside (ignore clicks inside modals since they are rendered in portals)
    useEffect(() => {
        function isInsideModal(target: Node): boolean {
            const el = target as HTMLElement;
            return !!el.closest?.('.modal-overlay') || !!el.closest?.('.modal-container');
        }
        function handleClickOutside(e: MouseEvent) {
            if (menuRef.current && !menuRef.current.contains(e.target as Node) && !isInsideModal(e.target as Node)) {
                onClose();
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [onClose]);

    // Close on escape
    useEffect(() => {
        function handleEscape(e: KeyboardEvent) {
            if (e.key === 'Escape') onClose();
        }
        document.addEventListener('keydown', handleEscape);
        return () => document.removeEventListener('keydown', handleEscape);
    }, [onClose]);

    const handleQuickProbe = async () => {
        onClose();
        const displayName = channel.alias || channel.name;

        if (activeQuickProbes.has(channel.stream_id)) {
            useToastStore.getState().addToast(
                i18n.t('contextMenu.quickProbeAlreadyRunning', {
                    name: displayName,
                    defaultValue: 'Probe already running for {{name}}',
                }),
                'error'
            );
            return;
        }

        activeQuickProbes.add(channel.stream_id);
        useToastStore.getState().addToast(
            i18n.t('contextMenu.quickProbing', {
                name: displayName,
                defaultValue: 'Probing {{name}}…',
            }),
            'success'
        );

        try {
            const result = await quickProbeChannel(channel);
            if (result.status === 'alive') {
                const summary = formatProbeResultSummary(result);
                useToastStore.getState().addToast(
                    i18n.t('contextMenu.quickProbeSuccess', {
                        name: displayName,
                        summary,
                        defaultValue: 'Probed {{name}}: {{summary}}',
                    }),
                    'success'
                );
            } else {
                useToastStore.getState().addToast(
                    i18n.t('contextMenu.quickProbeFailed', {
                        name: displayName,
                        error: result.error_reason || result.status,
                        defaultValue: 'Probe failed for {{name}}: {{error}}',
                    }),
                    'error'
                );
            }
        } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            useToastStore.getState().addToast(
                i18n.t('contextMenu.quickProbeFailed', {
                    name: displayName,
                    error: errMsg,
                    defaultValue: 'Probe failed for {{name}}: {{error}}',
                }),
                'error'
            );
        } finally {
            activeQuickProbes.delete(channel.stream_id);
        }
    };

    async function handleCopyStreamUrl() {
        try {
            let streamUrl = channel.direct_url || '';

            // Resolve the stream URL (crucial for Stalker channels, etc.)
            if (channel.source_id) {
                try {
                    const { resolvePlayUrl } = await import('../services/stream-resolver');
                    const resolved = await resolvePlayUrl(channel.source_id, streamUrl);
                    streamUrl = resolved.url;
                } catch (e) {
                    console.error('[ChannelContextMenu] Failed to resolve stream URL:', e);
                }
            }

            // If it's an Xtream source and direct_url isn't already a full URL, we need to build it
            if (channel.source_id && window.storage && !streamUrl.startsWith('http')) {
                const sourceRes = await window.storage.getSource(channel.source_id);
                if (sourceRes.data?.type === 'xtream' && sourceRes.data.username && sourceRes.data.password) {
                    const baseUrl = sourceRes.data.url.replace(/\/+$/, '');
                    const rawStreamId = channel.stream_id.replace(`${channel.source_id}_`, '');
                    streamUrl = `${baseUrl}/live/${encodeURIComponent(sourceRes.data.username)}/${encodeURIComponent(sourceRes.data.password)}/${rawStreamId}.ts`;
                }
            }

            setMenuHidden(true);
            if (streamUrl) {
                await navigator.clipboard.writeText(streamUrl);
                showModal({
                    title: i18n.t('contextMenu.copied'),
                    message: i18n.t('contextMenu.streamUrlCopied'),
                    type: 'success',
                    confirmText: 'OK',
                    onConfirm: () => onClose(),
                    onCancel: () => onClose(),
                });
            } else {
                showModal({
                    title: i18n.t('contextMenu.error'),
                    message: i18n.t('contextMenu.couldNotResolveUrl'),
                    type: 'error',
                    confirmText: 'OK',
                    onConfirm: () => onClose(),
                    onCancel: () => onClose(),
                });
            }
        } catch (e: any) {
            console.error('Failed to copy stream URL:', e);
            setMenuHidden(true);
            showModal({
                title: i18n.t('contextMenu.error'),
                message: e?.message || i18n.t('contextMenu.failedCopyUrl'),
                type: 'error',
                confirmText: 'OK',
                onConfirm: () => onClose(),
                onCancel: () => onClose(),
            });
        }
    }

    async function handleAddToGroup(groupId: string, groupName: string) {
        if (addingToGroup) return;
        setAddingToGroup(groupId);
        try {
            await addChannelsToGroup(groupId, [channel.stream_id]);
            setMenuHidden(true);
            showModal({
                title: i18n.t('contextMenu.addedToGroup'),
                message: i18n.t('contextMenu.addedToGroupMsg', { name: channel.name, group: groupName }),
                type: 'success',
                confirmText: 'OK',
                onConfirm: () => onClose(),
                onCancel: () => onClose(),
            });
        } catch (e: any) {
            console.error('Failed to add channel to group:', e);
            setMenuHidden(true);
            showModal({
                title: i18n.t('contextMenu.failed'),
                message: e?.message || i18n.t('contextMenu.couldNotAddToGroup'),
                type: 'error',
                confirmText: 'OK',
                onConfirm: () => onClose(),
                onCancel: () => onClose(),
            });
            setAddingToGroup(null);
        }
    }

    async function handleAddToFailoverGroup(groupId: string, groupName: string) {
        if (addingToFailoverGroup) return;
        setAddingToFailoverGroup(groupId);
        try {
            await addChannelToFailoverGroup(groupId, channel.stream_id);
            setMenuHidden(true);
            showModal({
                title: i18n.t('contextMenu.addedToFailoverGroup'),
                message: i18n.t('contextMenu.addedToGroupMsg', { name: channel.name, group: groupName }),
                type: 'success',
                confirmText: 'OK',
                onConfirm: () => onClose(),
                onCancel: () => onClose(),
            });
        } catch (e: any) {
            console.error('Failed to add channel to failover group:', e);
            setMenuHidden(true);
            showModal({
                title: i18n.t('contextMenu.failed'),
                message: e?.message || i18n.t('contextMenu.couldNotAddToFailover'),
                type: 'error',
                confirmText: 'OK',
                onConfirm: () => onClose(),
                onCancel: () => onClose(),
            });
            setAddingToFailoverGroup(null);
        }
    }

    async function handleCreateAndAddToFailoverGroup() {
        const trimmed = newFailoverGroupName.trim();
        if (!trimmed) return;
        try {
            const newGroupId = await createFailoverGroup(trimmed);
            await addChannelToFailoverGroup(newGroupId, channel.stream_id);
            setMenuHidden(true);
            showModal({
                title: i18n.t('contextMenu.createdAndAdded'),
                message: i18n.t('contextMenu.createdAndAddedMsg', { group: trimmed, name: channel.name }),
                type: 'success',
                confirmText: 'OK',
                onConfirm: () => onClose(),
                onCancel: () => onClose(),
            });
        } catch (e: any) {
            console.error('Failed to create failover group:', e);
            setMenuHidden(true);
            showModal({
                title: i18n.t('contextMenu.failed'),
                message: e?.message || i18n.t('contextMenu.couldNotCreateFailover'),
                type: 'error',
                confirmText: 'OK',
                onConfirm: () => onClose(),
                onCancel: () => onClose(),
            });
        }
    }

    async function handleHideChannel() {
        try {
            await db.channels.update(channel.stream_id, { enabled: false });
            setMenuHidden(true);
            showModal({
                title: i18n.t('contextMenu.channelHidden'),
                message: i18n.t('contextMenu.channelHiddenMsg', { name: channel.name }),
                type: 'success',
                confirmText: 'OK',
                onConfirm: () => onClose(),
                onCancel: () => onClose(),
            });
        } catch (e: any) {
            console.error('Failed to hide channel:', e);
            setMenuHidden(true);
            showModal({
                title: i18n.t('contextMenu.failed'),
                message: e?.message || i18n.t('contextMenu.couldNotHideChannel'),
                type: 'error',
                confirmText: 'OK',
                onConfirm: () => onClose(),
                onCancel: () => onClose(),
            });
        }
    }

    function handleRenameChannel() {
        showPrompt(
            i18n.t('contextMenu.renameChannel'),
            i18n.t('contextMenu.renameChannelMsg'),
            async (newName) => {
                const trimmed = newName.trim();
                if (trimmed && trimmed !== (channel.alias || channel.name)) {
                    try {
                        await updateChannelAlias(channel.stream_id, trimmed);
                        setMenuHidden(true);
                        showModal({
                            title: i18n.t('contextMenu.channelRenamed'),
                            message: i18n.t('contextMenu.channelRenamedMsg', { name: channel.name, alias: trimmed }),
                            type: 'success',
                            confirmText: 'OK',
                            onConfirm: () => onClose(),
                            onCancel: () => onClose(),
                        });
                        return;
                    } catch (e: any) {
                        console.error('Failed to rename channel:', e);
                        setMenuHidden(true);
                        showModal({
                            title: i18n.t('contextMenu.failed'),
                            message: e?.message || i18n.t('contextMenu.couldNotRenameChannel'),
                            type: 'error',
                            confirmText: 'OK',
                            onConfirm: () => onClose(),
                            onCancel: () => onClose(),
                        });
                        return;
                    }
                }
                onClose();
            },
            () => onClose(),
            i18n.t('contextMenu.channelNamePlaceholder'),
            channel.alias || channel.name,
            i18n.t('contextMenu.rename'),
            i18n.t('common:cancel'),
            false
        );
    }

    const durationOptions = [5, 15, 30, 60, 90, 120, 180, 240];

    // ── ADD TO GROUP VIEW ──
    if (currentView === 'group') {
        return createPortal(
            <div
                ref={menuRef}
                className="program-context-menu"
                style={getMenuStyle({ minWidth: '200px' })}
            >
                <div className="context-menu-header">
                    {i18n.t('contextMenu.addToGroup')}
                </div>
                <div className="context-menu-separator" />
                <div style={{ padding: '6px 12px' }}>
                    <input
                        type="text"
                        placeholder={i18n.t('contextMenu.searchGroupsPlaceholder')}
                        value={customGroupSearch}
                        onChange={e => setCustomGroupSearch(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Escape') setCustomGroupSearch(''); }}
                        style={groupSearchInputStyle}
                    />
                </div>
                <div className="context-menu-scrollable-container">
                    {customGroups.length === 0 && (
                        <div style={{ padding: '10px 16px', opacity: 0.5, fontSize: '0.85rem' }}>
                            {i18n.t('contextMenu.noCustomGroupsYet')}
                        </div>
                    )}
                    {customGroups.length > 0 && customGroups.filter(g =>
                        g.name.toLowerCase().includes(customGroupSearch.trim().toLowerCase())
                    ).length === 0 && (
                        <div style={{ padding: '10px 16px', opacity: 0.5, fontSize: '0.85rem' }}>
                            {i18n.t('contextMenu.noMatchingGroups')}
                        </div>
                    )}
                    {customGroups.filter(g =>
                        !customGroupSearch.trim() || g.name.toLowerCase().includes(customGroupSearch.trim().toLowerCase())
                    ).map(group => (
                        <div
                            key={group.group_id}
                            className="context-menu-item"
                            onClick={() => handleAddToGroup(group.group_id, group.name)}
                            style={{ opacity: addingToGroup === group.group_id ? 0.5 : 1 }}
                        >
                            {group.name}
                        </div>
                    ))}
                </div>
                <div className="context-menu-separator" />
                <div className="context-menu-item context-menu-item-secondary" onClick={() => setCurrentView('main')}>
                    ← {i18n.t('contextMenu.back')}
                </div>
                <ModalComponent />
            </div>,
            document.body
        );
    }

    // ── ADD TO FAILOVER GROUP VIEW ──
    if (currentView === 'failover') {
        return createPortal(
            <div
                ref={menuRef}
                className="program-context-menu"
                style={getMenuStyle({ minWidth: '200px' })}
            >
                <div className="context-menu-header">
                    {i18n.t('contextMenu.addToFailoverGroup')}
                </div>
                <div className="context-menu-separator" />
                <div style={{ padding: '6px 12px' }}>
                    <input
                        type="text"
                        placeholder={i18n.t('contextMenu.searchGroupsPlaceholder')}
                        value={failoverGroupSearch}
                        onChange={e => setFailoverGroupSearch(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Escape') setFailoverGroupSearch(''); }}
                        style={groupSearchInputStyle}
                    />
                </div>
                <div className="context-menu-scrollable-container">
                    {!creatingFailoverGroup ? (
                        <div
                            className="context-menu-item"
                            onClick={() => {
                                setCreatingFailoverGroup(true);
                                setTimeout(() => failoverNameInputRef.current?.focus(), 50);
                            }}
                        >
                            {i18n.t('contextMenu.createNewFailoverGroup')}
                        </div>
                    ) : (
                        <div style={{ padding: '6px 12px', display: 'flex', gap: '6px', alignItems: 'center' }}>
                            <input
                                ref={failoverNameInputRef}
                                type="text"
                                placeholder={i18n.t('contextMenu.groupNamePlaceholder')}
                                value={newFailoverGroupName}
                                onChange={e => setNewFailoverGroupName(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === 'Enter') handleCreateAndAddToFailoverGroup();
                                    if (e.key === 'Escape') {
                                        setCreatingFailoverGroup(false);
                                        setNewFailoverGroupName('');
                                    }
                                }}
                                style={{
                                    flex: 1,
                                    padding: '5px 8px',
                                    borderRadius: '4px',
                                    border: '1px solid var(--accent-primary, #A48FD8)',
                                    background: 'rgba(0,0,0,0.3)',
                                    color: 'var(--text-primary, #fff)',
                                    fontSize: '0.85rem',
                                    fontFamily: 'inherit',
                                    outline: 'none',
                                }}
                            />
                            <button
                                onClick={handleCreateAndAddToFailoverGroup}
                                style={{
                                    padding: '5px 10px',
                                    borderRadius: '4px',
                                    border: 'none',
                                    background: 'var(--accent-primary, #A48FD8)',
                                    color: '#000',
                                    fontWeight: 600,
                                    fontSize: '0.8rem',
                                    cursor: 'pointer',
                                    fontFamily: 'inherit',
                                }}
                            >
                                {i18n.t('common:create')}
                            </button>
                            <button
                                onClick={() => { setCreatingFailoverGroup(false); setNewFailoverGroupName(''); }}
                                style={{
                                    padding: '5px 10px',
                                    borderRadius: '4px',
                                    border: '1px solid rgba(255,255,255,0.2)',
                                    background: 'rgba(255,255,255,0.06)',
                                    color: 'rgba(255,255,255,0.7)',
                                    fontSize: '0.8rem',
                                    cursor: 'pointer',
                                    fontFamily: 'inherit',
                                }}
                            >
                                {i18n.t('common:cancel')}
                            </button>
                        </div>
                    )}
                    <div className="context-menu-separator" />
                    {failoverGroups.length === 0 && !creatingFailoverGroup && (
                        <div style={{ padding: '10px 16px', opacity: 0.5, fontSize: '0.85rem' }}>
                            {i18n.t('contextMenu.noFailoverGroupsYet')}
                        </div>
                    )}
                    {failoverGroups.length > 0 && !creatingFailoverGroup && failoverGroups.filter(g =>
                        g.name.toLowerCase().includes(failoverGroupSearch.trim().toLowerCase())
                    ).length === 0 && (
                        <div style={{ padding: '10px 16px', opacity: 0.5, fontSize: '0.85rem' }}>
                            {i18n.t('contextMenu.noMatchingGroups')}
                        </div>
                    )}
                    {failoverGroups.filter(g =>
                        !failoverGroupSearch.trim() || g.name.toLowerCase().includes(failoverGroupSearch.trim().toLowerCase())
                    ).map(group => (
                        <div
                            key={group.group_id}
                            className="context-menu-item"
                            onClick={() => handleAddToFailoverGroup(group.group_id, group.name)}
                            style={{ opacity: addingToFailoverGroup === group.group_id ? 0.5 : 1 }}
                        >
                            {group.name}
                        </div>
                    ))}
                </div>
                <div className="context-menu-separator" />
                <div className="context-menu-item context-menu-item-secondary" onClick={() => setCurrentView('main')}>
                    ← {i18n.t('contextMenu.back')}
                </div>
                <ModalComponent />
            </div>,
            document.body
        );
    }

    // ── MAIN MENU VIEW ──
    // Determine which secondary slots are available based on the current layout
    const viewerSlots: Array<2 | 3 | 4> = (() => {
        if (!onSendToSlot || !currentLayout || currentLayout === 'main') return [];
        if (currentLayout === 'pip' || currentLayout === 'sbs') return [2];
        return [2, 3, 4]; // 2x2 and bigbottom have 3 secondary slots
    })();

    const handleSendToSlot = async (slotId: 2 | 3 | 4) => {
        if (!onSendToSlot) return;
        let url = channel.direct_url ?? '';

        // Resolve the stream URL (crucial for Stalker channels)
        if (channel.source_id) {
            try {
                const { resolvePlayUrl } = await import('../services/stream-resolver');
                const resolved = await resolvePlayUrl(channel.source_id, url);
                url = resolved.url;
            } catch (e) {
                console.error('[ChannelContextMenu] Failed to resolve multiview URL:', e);
            }
        }

        // Look up source name
        let sourceName: string | null = null;
        if (channel.source_id && window.storage) {
            const result = await window.storage.getSource(channel.source_id);
            if (result.data) {
                sourceName = result.data.name;
            }
        }
        onSendToSlot(slotId, channel.name, url, sourceName);
        addToRecentChannels(channel);
        onClose();
    };

    // ── EPG Editor: render OUTSIDE the context menu portal.
    // The menu's mousedown-outside listener would otherwise fire on any modal
    // tab click (since the modal portal is outside menuRef) and close everything.
    if (showEpgEditor) {
        return (
            <EpgEditorModal
                channel={channel}
                onClose={() => { setShowEpgEditor(false); onClose(); }}
            />
        );
    }

    return createPortal(
        <div
            ref={menuRef}
            className="program-context-menu"
            style={getMenuStyle()}
        >
            {/* Send to Viewer - only shown when a multiview layout is active */}
            {viewerSlots.length > 0 && (
                <>
                    {viewerSlots.map(slotId => (
                        <div
                            key={slotId}
                            className="context-menu-item"
                            onClick={() => handleSendToSlot(slotId)}
                        >
                            {i18n.t('contextMenu.sendToViewer', { slot: slotId })}
                        </div>
                    ))}
                    <div className="context-menu-separator" />
                </>
            )}
            {/* Play in Popout */}
            {onPlayInPopout && (
                <>
                    <div
                        className="context-menu-item"
                        onClick={() => {
                            onPlayInPopout(channel);
                            onClose();
                        }}
                    >
                        {i18n.t('contextMenu.playInPopout')}
                    </div>
                    <div className="context-menu-separator" />
                </>
            )}
            {onPlayInExternal && (
                <>
                    <div
                        className="context-menu-item"
                        onClick={() => {
                            onPlayInExternal(channel);
                            onClose();
                        }}
                    >
                        {i18n.t('contextMenu.sendToExternalPlayer')}
                    </div>
                    <div className="context-menu-separator" />
                </>
            )}
            <div className="context-menu-item" onClick={() => setCurrentView('group')}>
                {i18n.t('contextMenu.addToGroup')} →
            </div>
            <div className="context-menu-item" onClick={() => setCurrentView('failover')}>
                {i18n.t('contextMenu.addToFailoverGroup')} →
            </div>
            <div className="context-menu-separator" />
            <div className="context-menu-item" onClick={handleCopyStreamUrl}>
                {i18n.t('contextMenu.copyStreamUrl')}
            </div>
            <div className="context-menu-item" onClick={() => { setShowEpgEditor(true); }}>
                {i18n.t('contextMenu.editEpg')}
            </div>
            <div className="context-menu-item" onClick={handleQuickProbe}>
                {i18n.t('contextMenu.quickProbe', { defaultValue: 'Quick Probe' })}
            </div>
            <div className="context-menu-separator" />
            <div className="context-menu-item" onClick={handleRenameChannel}>
                {i18n.t('contextMenu.renameChannel')}
            </div>
            <div className="context-menu-separator" />
            <div className="context-menu-item" onClick={handleHideChannel}>
                {i18n.t('contextMenu.hideChannel')}
            </div>
            <div className="context-menu-separator" />
            <div className="context-menu-item context-menu-item-secondary" onClick={onClose}>
                {i18n.t('common:cancel')}
            </div>
            <ModalComponent />
        </div>,
        document.body
    );
}

