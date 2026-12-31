import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Auftrag } from '../../api/types';
import { akte, renderSeite, resetStand, stand } from './auftraegeUmgebung';
import { ABGENOMMEN, AUFGEHOBEN, auftrag, empfaenger, QUITTIERT } from './auftragFixture';

beforeEach(() => {
  localStorage.clear();
  resetStand();
});

const open = async (teil: Partial<Auftrag> = {}) => {
  stand.auftraege = [auftrag(1, teil)];
  renderSeite('auftraege?auftrag=1');
  const a = await akte('Auftrag 1');
  await within(a).findByText(teil.auftrag_text ?? 'Auftragstext 1', { normalizer: (t) => t });
  return a;
};
const teil = (a: HTMLElement, titel: string) => within(a).getByRole('region', { name: titel });
const verlauf = (a: HTMLElement) =>
  within(within(a).getByRole('list', { name: 'Verlauf' }))
    .getAllByRole('listitem')
    .map((z) => z.textContent);

describe('AuftragAkte', () => {
  it('zeigt den Wortlaut Zeichen für Zeichen, dann was fehlt', async () => {
    const text = 'Deich sichern!!\n  2. Zug zuerst,  dann THW';
    const a = await open({
      auftrag_text: text,
      quittierfrist_ueberschritten: true,
      frist_at: '2026-01-01 10:15:00',
    });
    expect(a.querySelector('.ll-akte-wortlaut')!.textContent).toBe(text);
    expect(a.querySelector('.ll-stand[data-art="handeln"]')).toHaveTextContent(
      /^Quittung fehlt, Trupp 1, bis /,
    );
  });

  it('nennt je Empfänger, was er tat, und führt zu ihm', async () => {
    const a = await open({
      empfaenger: [
        empfaenger(1, QUITTIERT),
        empfaenger(2, {
          abgelehnt_at: '2026-01-01 10:10:00',
          ablehnungsgrund: 'kein  Boot',
        }),
        empfaenger(3, {
          empfaenger_typ: 'extern',
          einheit_id: null,
          snap_anzeige: 'Stadtwerke',
          extern_kategorie: 'andere_bos',
        }),
      ],
    });
    const e = teil(a, 'Empfänger');
    expect(within(e).getByText('1 von 3 quittiert')).toBeInTheDocument();
    // Wer ablehnte, steht vorn.
    const [zwei, eins, drei] = within(e).getAllByRole('listitem');
    expect(eins).toHaveTextContent(/^Trupp 1quittiert \d{4}/);
    expect(zwei).toHaveTextContent(/ohne Quittung, abgelehnt/);
    expect(within(zwei).getByText('kein  Boot', { normalizer: (t) => t })).toBeInTheDocument();
    expect(within(drei).getByText('Andere BOS, ohne Quittung')).toBeInTheDocument();
    expect(within(eins).getByRole('link', { name: 'Trupp 1' })).toBeInTheDocument();
    expect(within(drei).queryByRole('link')).toBeNull();
  });

  it('sagt „ohne Zustellung“ nur, wo der Server zustellen konnte und niemanden erreichte', async () => {
    const a = await open({
      empfaenger: [
        empfaenger(1, { helfer_gesendet: 0 }),
        empfaenger(2, { helfer_gesendet: null }),
        empfaenger(3, { helfer_gesendet: 0, ...QUITTIERT }),
        empfaenger(4, { helfer_gesendet: 2 }),
        empfaenger(5, {
          empfaenger_typ: 'funktion',
          einheit_id: null,
          funktion: null,
          snap_anzeige: 'EA Süd',
        }),
      ],
    });
    const zeilen = within(teil(a, 'Empfänger')).getAllByRole('listitem');
    expect(zeilen.map((z) => z.textContent.includes('ohne Zustellung'))).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(zeilen[3]).toHaveTextContent('an 2 Helfer-Apps gesendet');
  });

  it('nennt den Helfer, der quittierte, einmal', async () => {
    const quittiert = { ...QUITTIERT, quittiert_von_helfer: 'Kim Muster', helfer_gesendet: 2 };
    const a = await open({ empfaenger: [empfaenger(1, quittiert)] });
    expect(teil(a, 'Empfänger')).toHaveTextContent(
      /quittiert \d+ durch Kim Muster \(Helfer-App\)(Zurücknehmen|$)/,
    );
  });

  it('nennt beide Fristen, auch wenn es keine gibt', async () => {
    const f = teil(await open({ erledigungsfrist_at: '2026-01-01 19:30:00' }), 'Fristen');
    expect(within(f).getByText('Quittieren bis').parentElement).toHaveTextContent('ohne Frist');
    expect(within(f).getByText('Erledigen bis').parentElement).toHaveTextContent(/\d{4}$/);
  });

  it('zeigt nur gesetzte Angaben, in der Folge des Befehlsschemas', async () => {
    const a = await open({ sicherheit: 'Strömung', mittel: '2 Boote', lage: '  ' });
    expect(
      [...teil(a, 'Angaben').querySelectorAll('.ll-akte-wert')].map((w) => w.textContent),
    ).toEqual(['Mittel2 Boote', 'Sicherheit / BesonderesStrömung']);
  });

  it('sagt, wer ihn warum aufhob, und nennt nichts mehr fehlend', async () => {
    const a = await open({ ...AUFGEHOBEN, quittierfrist_ueberschritten: true });
    const t = teil(a, 'Aufgehoben');
    expect(within(t).getByText('Lage hat sich geändert')).toBeInTheDocument();
    expect(within(t).getByText(/^M\. Beispiel, /)).toBeInTheDocument();
    expect(a.querySelector('.ll-stand')).toBeNull();
  });

  it('erzählt den Verlauf, das Neueste zuerst, auch bei gleichnamigen Stellen', async () => {
    const a = await open({
      ...ABGENOMMEN,
      vollzugsmeldung: 'Deich hält',
      empfaenger: [
        empfaenger(1, { ...QUITTIERT, snap_anzeige: 'Trupp' }),
        empfaenger(2, { ...QUITTIERT, snap_anzeige: 'Trupp' }),
      ],
    });
    expect(within(teil(a, 'Vollzugsmeldung')).getByText('Deich hält')).toBeInTheDocument();
    expect(verlauf(a).map((z) => z!.replace(/^\d+ |Zurücknehmen$/g, ''))).toEqual([
      'Abgenommen',
      'Vollzogen',
      'Quittiert von Trupp',
      'Quittiert von Trupp',
      'Erteilt',
    ]);
  });

  it('führt zu Meldung, Tagebuch und Karte nur mit deren Freigabe', async () => {
    const herkunft = { meldung_id: 5, meldung_lfd_nr: 105, ort_lat: 53.5, ort_lon: 10 };
    await open(herkunft);
    expect(screen.getByRole('link', { name: 'Aus Meldung Nr. 105' })).toHaveAttribute(
      'href',
      '/einsaetze/7/meldungen?meldung=5',
    );
    expect(screen.getByRole('link', { name: 'Auf der Lagekarte zeigen' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Anordnung im Tagebuch' })).toBeInTheDocument();
  });

  it('führt ohne Freigabe nirgendwohin', async () => {
    stand.freigaben = Object.fromEntries(
      ['meldungen', 'etb', 'lagekarte', 'einheiten'].map((m) => [m, { zugriff: false }]),
    );
    const a = await open({ meldung_id: 5, ort_lat: 53.5, ort_lon: 10 });
    await vi.waitFor(() => expect(within(a).queryAllByRole('link')).toEqual([]));
  });
});
