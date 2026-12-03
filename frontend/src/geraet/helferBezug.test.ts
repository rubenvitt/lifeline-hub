import { describe, expect, it } from 'vitest';
import { helferApkLink, helferKanal } from './helferBezug';

/** Bezugswege der Helfer-App (LLH-2373, ADR-0150). */
describe('helferBezug', () => {
  it('ordnet die Version des Servers ihrem Kanal zu', () => {
    expect(helferKanal('1.0.0-alpha.211')).toBe('alpha');
    expect(helferKanal('1.0.0-beta.3')).toBe('beta');
    expect(helferKanal('1.0.0')).toBe('stabil');
    expect(helferKanal('1.0.0-rc.1')).toBeNull();
    expect(helferKanal('0.0.0-dev')).toBeNull();
  });

  it('nennt die feste APK des Kanal-Releases', () => {
    expect(helferApkLink('1.0.0-alpha.211')).toBe(
      'https://github.com/rubenvitt/lifeline-hub/releases/download/android-helfer-alpha/lifeline-helfer.apk',
    );
    expect(helferApkLink('1.2.0')).toBe(
      'https://github.com/rubenvitt/lifeline-hub/releases/download/android-helfer-stabil/lifeline-helfer.apk',
    );
    expect(helferApkLink('1.0.0-rc.1')).toBeNull();
  });
});
