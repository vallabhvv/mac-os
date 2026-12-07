import { describe, expect, it } from 'vitest';
import { extractVersionChangelog, shouldShowWhatsNew } from './changelog';
import { searchSettings } from '../components/settings/SettingsSearchIndex';

const SAMPLE_CHANGELOG = `# Changelog

## v1.0.2

### Fixed

- Fixed EPG scrolling smoothness.

## v1.0.1

### Added

- Added custom channel grouping.

## v1.0.0

- Initial release.
`;

describe('extractVersionChangelog', () => {
  it('suppresses changelog on initial 1.0.0 launch', () => {
    expect(extractVersionChangelog(SAMPLE_CHANGELOG, '1.0.0')).toBeNull();
    expect(extractVersionChangelog(SAMPLE_CHANGELOG, 'v1.0.0')).toBeNull();
  });

  it('extracts only the requested version section for 1.0.1', () => {
    const notes = extractVersionChangelog(SAMPLE_CHANGELOG, '1.0.1');
    expect(notes).toContain('Added custom channel grouping.');
    expect(notes).not.toContain('Fixed EPG scrolling smoothness.');
    expect(notes).not.toContain('Initial release.');
  });

  it('extracts only 1.0.2 notes without including 1.0.1 details', () => {
    const notes = extractVersionChangelog(SAMPLE_CHANGELOG, '1.0.2');
    expect(notes).toContain('Fixed EPG scrolling smoothness.');
    expect(notes).not.toContain('1.0.1');
    expect(notes).not.toContain('Added custom channel grouping.');
  });

  it('returns null when no matching section exists', () => {
    expect(extractVersionChangelog('# Changelog\n', '1.0.1')).toBeNull();
    expect(extractVersionChangelog(SAMPLE_CHANGELOG, '1.0.9')).toBeNull();
  });
});

describe('shouldShowWhatsNew', () => {
  it('never shows What\'s New after installing 1.0.0', () => {
    expect(shouldShowWhatsNew('1.0.0', null, SAMPLE_CHANGELOG)).toBe(false);
    expect(shouldShowWhatsNew('1.0.0', '0.9.0', SAMPLE_CHANGELOG)).toBe(false);
  });

  it('shows What\'s New on update to 1.0.1+ when changelog section exists and version changed', () => {
    expect(shouldShowWhatsNew('1.0.1', '1.0.0', SAMPLE_CHANGELOG)).toBe(true);
    expect(shouldShowWhatsNew('1.0.2', '1.0.1', SAMPLE_CHANGELOG)).toBe(true);
    expect(shouldShowWhatsNew('1.0.1', '1.0.1', SAMPLE_CHANGELOG)).toBe(false);
  });

  it('does not show What\'s New if the target version has no notes yet', () => {
    expect(shouldShowWhatsNew('1.0.1', '1.0.0', '# Changelog\n')).toBe(false);
  });
});

describe('searchSettings changelog gating', () => {
  it('hides changelog search entry when includeChangelog is false', () => {
    expect(searchSettings('Changelog', false).some((r) => r.id === 'about-changelog')).toBe(false);
    expect(searchSettings('Changelog', true).some((r) => r.id === 'about-changelog')).toBe(true);
  });
});
