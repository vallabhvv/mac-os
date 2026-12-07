import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import changelogContent from '@root/CHANGELOG.md?raw';
import { extractVersionChangelog } from '../../utils/changelog';
import './WhatsNewModal.css';

interface WhatsNewModalProps {
  isOpen: boolean;
  onClose: () => void;
  version: string;
}

export function WhatsNewModal({ isOpen, onClose, version }: WhatsNewModalProps) {
  const { t } = useTranslation('updates');
  const versionNotes = useMemo(
    () => extractVersionChangelog(changelogContent, version),
    [version]
  );

  useEffect(() => {
    if (!isOpen) return;

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  if (!isOpen || !versionNotes) return null;

  return (
    <div className="whats-new-overlay" onClick={onClose}>
      <div className="whats-new-panel" onClick={(e) => e.stopPropagation()}>
        <div className="whats-new-header">
          <div className="whats-new-title-area">
            <span className="whats-new-sparkle" role="img" aria-label={t('sparkles')}>✨</span>
            <h2>{t('whatsNew')}</h2>
          </div>
          {version && <span className="whats-new-badge">v{version}</span>}
          <button className="whats-new-close" onClick={onClose} aria-label={t('close')}>
            ✕
          </button>
        </div>

        <div className="whats-new-content">
          <div className="whats-new-intro">
            <p>{t('welcome')}</p>
          </div>
          <div className="whats-new-changelog">
            <ReactMarkdown>{versionNotes}</ReactMarkdown>
          </div>
        </div>

        <div className="whats-new-footer">
          <button className="whats-new-btn-primary" onClick={onClose}>
            {t('getStarted')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default WhatsNewModal;
