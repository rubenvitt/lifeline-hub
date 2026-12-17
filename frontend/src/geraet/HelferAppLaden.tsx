import { Button } from 'antd';
import { Stapel, Textstufe } from '../components/instrument';
import {
  HELFER_APP_SEITE,
  HELFER_TESTFLIGHT_LINK,
  helferApkLink,
  helferAppStoreLink,
} from './helferBezug';

/** Bezugswege, die eine Weiche anbietet; ohne Angabe die festen aus `helferBezug.ts`. */
export interface HelferBezugswege {
  /** Nur für Tests: sonst die festen Wege aus `helferBezug.ts`. */
  appStoreLink?: string | null;
  testflightLink?: string | null;
  apkLink?: string | null;
}

/**
 * Block „Noch keine App?“ beider Weichen (`/helfer`, `/helfer-org`; LLH-2373, ADR-0150, LLH-2384,
 * ADR-0154, LLH-2456): auf einem stabilen Server der App Store, sonst der TestFlight-Link, dazu die
 * feste APK des Kanals dieses Servers und die Seite „Helfer-App“ der Website (LLH-2385).
 */
export function HelferAppLaden({
  appStoreLink = helferAppStoreLink(__APP_VERSION__),
  testflightLink = HELFER_TESTFLIGHT_LINK,
  apkLink = helferApkLink(__APP_VERSION__),
}: HelferBezugswege) {
  return (
    <Stapel abstand="xs" aria-label="App laden">
      <Textstufe stufe="kartentitel" als="h2">
        Noch keine App?
      </Textstufe>
      {appStoreLink ? (
        <Button block href={appStoreLink}>
          iPhone: App Store
        </Button>
      ) : testflightLink ? (
        <Button block href={testflightLink}>
          iPhone: TestFlight
        </Button>
      ) : (
        <Textstufe ton="gedaempft">iPhone: über TestFlight</Textstufe>
      )}
      {apkLink ? (
        <Button block href={apkLink}>
          Android: App laden
        </Button>
      ) : (
        <Textstufe ton="gedaempft">Android: App von der Einsatzleitung</Textstufe>
      )}
      <Textstufe ton="gedaempft">Danach den QR-Code noch einmal scannen.</Textstufe>
      <Textstufe>
        <a href={HELFER_APP_SEITE}>Installationsanleitung</a>
      </Textstufe>
    </Stapel>
  );
}

/** Code aus dem Fragment der Weiche (`#<CODE>`), dekodiert; leer ohne Fragment. */
export function codeAusFragment(): string {
  const roh = window.location.hash.replace(/^#/, '').trim();
  try {
    return decodeURIComponent(roh);
  } catch {
    return roh;
  }
}
