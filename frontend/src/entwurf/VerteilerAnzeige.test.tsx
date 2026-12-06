import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { VerteilerEintrag } from '../api/types';
import { einheitDetailPfad, einsatzabschnittePfad } from '../routing/deeplinks';
import { freigabenFixture } from '../test/fixtures';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { VerteilerAnzeige } from './VerteilerField';

const VERTEILER: VerteilerEintrag[] = [
  { id: 1, empfaenger_typ: 'abschnitt', abschnitt_id: 3, snap_anzeige: 'EA Süd' },
  { id: 2, empfaenger_typ: 'einheit', einheit_id: 9, snap_anzeige: 'Logistiktrupp' },
  { id: 3, empfaenger_typ: 'funktion', funktion: 's3', snap_anzeige: 'S3 Einsatz' },
  { id: 4, empfaenger_typ: 'einheit', einheit_id: null, snap_anzeige: 'Gelöschte Einheit' },
];

/**
 * Verteiler im Lesezweig von Befehl und Lagebericht (LLH-2437, `frontend/AGENTS.md`, „Eine
 * Verknüpfung steht an beiden Enden“): jeder Name mit eigener Ansicht ist ein Rückverweis.
 */
describe('VerteilerAnzeige', () => {
  it('Abschnitt und Einheit führen auf ihre Ansicht; Funktion und gelöschtes Ziel bleiben Text', async () => {
    renderMitProviders(<VerteilerAnzeige einsatzId={5} verteiler={VERTEILER} />);
    expect(await screen.findByRole('link', { name: 'EA Süd' })).toHaveAttribute(
      'href',
      einsatzabschnittePfad(5, { abschnitt: 3 }),
    );
    expect(screen.getByRole('link', { name: 'Logistiktrupp' })).toHaveAttribute(
      'href',
      einheitDetailPfad(5, 9),
    );
    expect(screen.queryByRole('link', { name: 'S3 Einsatz' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Gelöschte Einheit' })).toBeNull();
    expect(screen.getByText('Verteiler').closest('div')!.parentElement).toHaveTextContent(
      'EA Süd, Logistiktrupp, S3 Einsatz, Gelöschte Einheit',
    );
  });

  it('ohne Freigabe des Moduls bleibt der Name Text', async () => {
    let abgefragt = false;
    server.use(
      http.get('/api/incidents/5/module-access', () => {
        abgefragt = true;
        return HttpResponse.json(
          freigabenFixture({ einsatzabschnitte: { zugriff: false, sichtbar: false } }),
        );
      }),
    );
    renderMitProviders(<VerteilerAnzeige einsatzId={5} verteiler={VERTEILER} />);
    await vi.waitFor(() => expect(abgefragt).toBe(true));
    await vi.waitFor(() => expect(screen.queryByRole('link', { name: 'EA Süd' })).toBeNull());
    expect(screen.getByRole('link', { name: 'Logistiktrupp' })).toBeInTheDocument();
  });

  it('ohne Verteiler nichts', () => {
    renderMitProviders(<VerteilerAnzeige einsatzId={5} verteiler={[]} />);
    expect(screen.queryByText('Verteiler')).toBeNull();
  });
});
