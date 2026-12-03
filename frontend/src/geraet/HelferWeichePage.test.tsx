import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HelferWeichePage from './HelferWeichePage';
import { HELFER_APP_SEITE, HELFER_TESTFLIGHT_LINK, helferApkLink } from './helferBezug';

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

/** Weiche `/helfer` im Browser (Helfer-App, Spec „Oberfläche“). */
describe('HelferWeichePage (Helfer-App)', () => {
  it('öffnet die App mit dem Code aus dem Fragment und löst ihn nicht ein', () => {
    const abruf = vi.spyOn(globalThis, 'fetch');
    window.history.replaceState(null, '', '/helfer#ABCD2345');
    render(<HelferWeichePage />);

    const link = screen.getByRole('link', { name: 'In Lifeline Helfer öffnen' });
    expect(link).toHaveAttribute(
      'href',
      `lifeline-helfer://anmelden?server=${window.location.origin}#ABCD2345`,
    );
    expect(screen.getByText('ABCD-2345')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'iPhone: TestFlight' })).toHaveAttribute(
      'href',
      HELFER_TESTFLIGHT_LINK,
    );
    expect(screen.getByRole('link', { name: 'Android: App laden' })).toHaveAttribute(
      'href',
      helferApkLink(__APP_VERSION__),
    );
    // Kein Abruf, und der Code bleibt im Fragment.
    expect(abruf).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#ABCD2345');
  });

  it('verlinkt TestFlight und die APK, ohne Link bleibt es Text (LLH-2373)', () => {
    window.history.replaceState(null, '', '/helfer#ABCD2345');
    const { unmount } = render(
      <HelferWeichePage
        testflightLink="https://testflight.apple.com/join/TEST"
        apkLink="https://github.com/rubenvitt/lifeline-hub/releases/download/android-helfer-beta/lifeline-helfer.apk"
      />,
    );
    expect(screen.getByRole('link', { name: 'iPhone: TestFlight' })).toHaveAttribute(
      'href',
      'https://testflight.apple.com/join/TEST',
    );
    expect(screen.getByRole('link', { name: 'Android: App laden' })).toHaveAttribute(
      'href',
      'https://github.com/rubenvitt/lifeline-hub/releases/download/android-helfer-beta/lifeline-helfer.apk',
    );
    unmount();

    render(<HelferWeichePage testflightLink={null} apkLink={null} />);
    expect(screen.queryByRole('link', { name: /iPhone|Android/ })).toBeNull();
    expect(screen.getByText('iPhone: über TestFlight')).toBeInTheDocument();
    expect(screen.getByText('Android: App von der Einsatzleitung')).toBeInTheDocument();
    expect(screen.getByText('Danach den QR-Code noch einmal scannen.')).toBeInTheDocument();
    // Die Anleitung der Website steht auch ohne Links da (LLH-2385).
    expect(screen.getByRole('link', { name: 'Installationsanleitung' })).toHaveAttribute(
      'href',
      HELFER_APP_SEITE,
    );
  });

  it('zeigt auf einem stabilen Server den App Store statt TestFlight (LLH-2384)', () => {
    window.history.replaceState(null, '', '/helfer#ABCD2345');
    render(
      <HelferWeichePage
        appStoreLink="https://apps.apple.com/app/id6838950939"
        testflightLink="https://testflight.apple.com/join/TEST"
        apkLink={null}
      />,
    );
    expect(screen.getByRole('link', { name: 'iPhone: App Store' })).toHaveAttribute(
      'href',
      'https://apps.apple.com/app/id6838950939',
    );
    expect(screen.queryByRole('link', { name: 'iPhone: TestFlight' })).toBeNull();
  });

  it('bietet ohne Code keinen App-Link an', () => {
    window.history.replaceState(null, '', '/helfer');
    render(<HelferWeichePage />);
    expect(screen.queryByRole('link', { name: 'In Lifeline Helfer öffnen' })).toBeNull();
    expect(screen.getByText(/QR-Code erneut scannen/)).toBeInTheDocument();
  });
});
