import { fireEvent, render, screen } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HelferOrgWeichePage from './HelferOrgWeichePage';
import { HELFER_APP_SEITE, HELFER_TESTFLIGHT_LINK, helferApkLink } from './helferBezug';

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

/** Weiche `/helfer-org` des Org-QR im Browser (LLH-2456). */
describe('HelferOrgWeichePage (Org-QR)', () => {
  it('zeigt Adresse und Org-Code, öffnet die App und fragt den Server nichts', () => {
    const abruf = vi.spyOn(globalThis, 'fetch');
    window.history.replaceState(null, '', '/helfer-org#K7RM4QX2');
    render(<HelferOrgWeichePage />);

    expect(screen.getByRole('heading', { name: 'Zugang der Organisation' })).toBeInTheDocument();
    expect(screen.getByText(window.location.host)).toBeInTheDocument();
    expect(screen.getByText('K7RM-4QX2')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'In Lifeline Helfer öffnen' })).toHaveAttribute(
      'href',
      `lifeline-helfer://heimat?server=${window.location.origin}#K7RM4QX2`,
    );
    expect(screen.getByRole('link', { name: 'iPhone: TestFlight' })).toHaveAttribute(
      'href',
      HELFER_TESTFLIGHT_LINK,
    );
    expect(screen.getByRole('link', { name: 'Android: App laden' })).toHaveAttribute(
      'href',
      helferApkLink(__APP_VERSION__),
    );
    expect(screen.getByRole('link', { name: 'Installationsanleitung' })).toHaveAttribute(
      'href',
      HELFER_APP_SEITE,
    );
    // Kein Abruf, und der Code bleibt im Fragment.
    expect(abruf).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#K7RM4QX2');
  });

  it('kopiert Adresse und Org-Code (den Code ohne Gruppierung)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    window.history.replaceState(null, '', '/helfer-org#K7RM4QX2');
    // Die Meldung „… kopiert“ braucht den antd-Rahmen wie in `main.tsx`.
    render(
      <AntApp>
        <HelferOrgWeichePage />
      </AntApp>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Org-Code kopieren' }));
    fireEvent.click(screen.getByRole('button', { name: 'Adresse kopieren' }));
    expect(writeText).toHaveBeenNthCalledWith(1, 'K7RM4QX2');
    expect(writeText).toHaveBeenNthCalledWith(2, window.location.host);
    expect(await screen.findByText('Org-Code kopiert')).toBeInTheDocument();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('bietet ohne Code weder Zugang noch App-Link an', () => {
    window.history.replaceState(null, '', '/helfer-org');
    render(<HelferOrgWeichePage testflightLink={null} apkLink={null} />);
    expect(screen.queryByRole('link', { name: 'In Lifeline Helfer öffnen' })).toBeNull();
    expect(screen.queryByText('Org-Code')).toBeNull();
    expect(screen.getByText(/Zugang einer Organisation/)).toBeInTheDocument();
    expect(screen.getByText('iPhone: über TestFlight')).toBeInTheDocument();
  });
});
