import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { addToWatchlist, db } from '../db';
import type { StoredProgram, WatchlistOptions } from '../db';
import { useModal } from './Modal';
import { WatchlistOptionsModal } from './WatchlistOptionsModal';
import { TVMazeSearchModal } from './TVMazeSearchModal';
import { useTranslation } from 'react-i18next';
import './ProgramContextMenu.css';

interface ProgramContextMenuProps {
    program: StoredProgram;
    sourceId: string;
    channelId: string;
    channelName: string;
    position: { x: number; y: number };
    onClose: () => void;
    isCatchupAvailable?: boolean;
}

export function ProgramContextMenu({
    program,
    sourceId: _sourceId,
    channelId,
    channelName,
    position,
    onClose,
    isCatchupAvailable: _isCatchupAvailable = false,
}: ProgramContextMenuProps) {
    useTranslation();
    const menuRef = useRef<HTMLDivElement>(null);
    const [addingToWatchlist, setAddingToWatchlist] = useState(false);
    const [showWatchlistModal, setShowWatchlistModal] = useState(false);
    const [showTVMazeModal, setShowTVMazeModal] = useState(false);
    const [channelForWatchlist, setChannelForWatchlist] = useState<import('../db').StoredChannel | null>(null);
    const [adjustedPosition, setAdjustedPosition] = useState(position);
    const [menuHidden, setMenuHidden] = useState(false);
    const { showError, showModal, ModalComponent } = useModal();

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

            // Prevent menu from going off right edge
            if (x + menuWidth > viewportWidth) {
                x = viewportWidth - menuWidth - 10;
            }

            // Prevent menu from going off left edge
            if (x < 10) x = 10;

            // Safety bounds for Y-axis (in case menu is extremely tall)
            if (y + menuHeight > viewportHeight) y = viewportHeight - menuHeight - 10;
            if (y < 10) y = 10;

            setAdjustedPosition({ x, y });
        }
    }, [position]);

    // Close on click outside (but not when modal is open)
    useEffect(() => {
        function handleClickOutside(e: MouseEvent) {
            if (showWatchlistModal) return; // Don't close if watchlist modal is open
            if (showTVMazeModal) return; // Don't close if TVMaze modal is open
            if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
                onClose();
            }
        }

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [onClose, showWatchlistModal, showTVMazeModal]);

    // Close on escape (but not when modal is open)
    useEffect(() => {
        function handleEscape(e: KeyboardEvent) {
            if (showWatchlistModal) return; // Don't close if watchlist modal is open
            if (showTVMazeModal) return; // Don't close if TVMaze modal is open
            if (e.key === 'Escape') {
                onClose();
            }
        }

        document.addEventListener('keydown', handleEscape);
        return () => document.removeEventListener('keydown', handleEscape);
    }, [onClose, showWatchlistModal, showTVMazeModal]);

    async function handleAddToWatchlistClick() {
        const channel = await db.channels.get(channelId);
        if (channel) {
            setChannelForWatchlist(channel);
            setShowWatchlistModal(true);
        } else {
            showError('Error', 'Channel not found');
            onClose();
        }
    }

    async function handleWatchlistConfirm(options: WatchlistOptions) {
        setShowWatchlistModal(false);
        setAddingToWatchlist(true);

        try {
            if (!channelForWatchlist) {
                setMenuHidden(true);
                showModal({
                    title: 'Error',
                    message: 'Channel not found',
                    type: 'error',
                    confirmText: 'OK',
                    onConfirm: () => onClose(),
                    onCancel: () => onClose(),
                });
                return;
            }

            const added = await addToWatchlist(program, channelForWatchlist, options);
            setMenuHidden(true);
            if (added) {
                const reminderText = options.reminder_enabled
                    ? options.reminder_minutes > 0
                        ? ` (Reminder: ${options.reminder_minutes} min before)`
                        : ' (Reminder at start time)'
                    : '';
                showModal({
                    title: 'Added to Watchlist',
                    message: `${program.title}${reminderText}`,
                    type: 'success',
                    confirmText: 'OK',
                    onConfirm: () => onClose(),
                    onCancel: () => onClose(),
                });
                // Dispatch event to refresh watchlist UI
                window.dispatchEvent(new CustomEvent('watchlist-updated'));
            } else {
                showModal({
                    title: 'Already in Watchlist',
                    message: `${program.title} is already in your watchlist`,
                    type: 'info',
                    confirmText: 'OK',
                    onConfirm: () => onClose(),
                    onCancel: () => onClose(),
                });
            }
        } catch (error: any) {
            console.error('Failed to add to watchlist:', error);
            setMenuHidden(true);
            showModal({
                title: 'Failed to Add',
                message: error?.message || 'Failed to add to watchlist',
                type: 'error',
                confirmText: 'OK',
                onConfirm: () => onClose(),
                onCancel: () => onClose(),
            });
        } finally {
            setAddingToWatchlist(false);
        }
    }

    return createPortal(
        <>
            <div
                ref={menuRef}
                className="program-context-menu"
                style={{
                    left: `${adjustedPosition.x}px`,
                    top: `${adjustedPosition.y}px`,
                    display: menuHidden ? 'none' : undefined,
                }}
            >
                <div className="context-menu-item" onClick={handleAddToWatchlistClick}>
                    {addingToWatchlist ? '⏳ Adding...' : '⭐ Add to Watchlist'}
                </div>
                <div className="context-menu-separator" />
                <div className="context-menu-item" onClick={() => {
                    console.log('[ProgramContextMenu] Opening TVMaze modal for:', program.title);
                    setShowTVMazeModal(true);
                }}>
                    📺 Track Show
                </div>
                <div className="context-menu-separator" />
                <div className="context-menu-item context-menu-item-secondary" onClick={onClose}>
                    Cancel
                </div>
                <ModalComponent />
            </div>
            <WatchlistOptionsModal
                isOpen={showWatchlistModal}
                program={program}
                channel={channelForWatchlist}
                onConfirm={handleWatchlistConfirm}
                onCancel={() => setShowWatchlistModal(false)}
            />
            {showTVMazeModal && (
                <TVMazeSearchModal
                    programTitle={program.title}
                    channelName={channelName}
                    channelId={channelId}
                    onClose={() => setShowTVMazeModal(false)}
                />
            )}
        </>,
        document.body
    );
}
