import { describe, expect, it } from 'vitest';
import {
  HELFER_TESTFLIGHT_LINK,
  helferApkLink,
  helferAppStoreLink,
  helferKanal,
} from './helferBezug';

/** Bezugswege der Helfer-App (LLH-2373, ADR-0150; App Store LLH-2384, ADR-0154). */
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

  it('nennt den öffentlichen TestFlight-Link der Gruppe „Extern“ (LLH-2400)', () => {
    // Ein öffentlicher Link hat immer diese Form; ein Tippfehler darf nicht auf die Weiche.
    expect(HELFER_TESTFLIGHT_LINK).toMatch(
      /^https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]+$/,
    );
  });

  it('nennt den App Store nur einem stabilen Server und nur mit Link', () => {
    const store = 'https://apps.apple.com/app/id6838950939';
    expect(helferAppStoreLink('1.0.0', store)).toBe(store);
    expect(helferAppStoreLink('1.2.0', store)).toBe(store);
    expect(helferAppStoreLink('1.0.0-beta.3', store)).toBeNull();
    expect(helferAppStoreLink('1.0.0-alpha.211', store)).toBeNull();
    expect(helferAppStoreLink('0.0.0-dev', store)).toBeNull();
    expect(helferAppStoreLink('1.0.0', null)).toBeNull();
  });
});
