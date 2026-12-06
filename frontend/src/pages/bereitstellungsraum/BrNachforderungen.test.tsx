import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Nachforderung } from '../../api/types';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { freigabenFixture } from '../../test/fixtures';
import { mitProzessZone } from '../../test/prozessZone';
import BrNachforderungen from './BrNachforderungen';

const api = vi.hoisted(() => ({ listeNachforderungen: vi.fn() }));
vi.mock('../../api/nachforderungen', () => api);

const TITEL = 'Erwartet aus Nachforderungen';

const nf = (over: Partial<Nachforderung> & { id: number }): Nachforderung => ({
  einsatz_id: 1,
  art: 'RTW',
  bezeichnung: null,
  anzahl: 3,
  adressat_kategorie: 'leitstelle',
  adressat_bezeichnung: null,
  begruendung: null,
  prioritaet: 'normal',
  status: 'angefordert',
  zugesagt_at: null,
  unterwegs_at: null,
  eingetroffen_at: null,
  abgelehnt_at: null,
  abgelehnt_grund: null,
  angefordert_at: '2026-12-05 08:00:00',
  etb_nachforderung_id: 7,
  erstellt_von_id: 1,
  erstellt_at: '2026-12-05 08:00:00',
  erstellt_von_name: null,
  ist_offen: true,
  material_ids: [],
  einheit_ids: [],
  einheit_ids_am_raum: [],
  zusage_rufnamen: [],
  ziel_br_id: 4,
  ...over,
});

const RTW = nf({ id: 1 });
const SEG = nf({
  id: 2,
  art: 'SEG',
  anzahl: null,
  prioritaet: 'dringend',
  status: 'zugesagt',
  zugesagt_at: '2026-12-05 08:10:00',
  eintreffen_erwartet_at: '2026-12-05 09:30:00',
});
const DA = nf({ id: 3, art: 'KTW', status: 'eingetroffen', ist_offen: false });
const ANDERER_RAUM = nf({ id: 4, art: 'NEF', ziel_br_id: 5 });
const OHNE_ZIEL = nf({ id: 5, art: 'Sandsäcke', ziel_br_id: null });

function zeige(
  props: Partial<{
    freigaben: ReturnType<typeof freigabenFixture>;
    darfAnfordern: boolean;
  }> = {},
) {
  return renderMitProviders(
    <BrNachforderungen
      einsatzId={1}
      brId={4}
      freigaben={'freigaben' in props ? props.freigaben : freigabenFixture()}
      darfAnfordern={props.darfAnfordern ?? true}
    />,
  );
}

describe('BrNachforderungen — erwartete Nachforderungen am Raum (LLH-2412)', () => {
  mitProzessZone('Europe/Berlin');

  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    api.listeNachforderungen.mockReset();
    api.listeNachforderungen.mockResolvedValue([RTW, SEG, DA, ANDERER_RAUM, OHNE_ZIEL]);
  });

  it('nennt die offenen Nachforderungen für diesen Raum mit Stufe und Sprung in die Nachforderung', async () => {
    // Am selben Tag wie das erwartete Eintreffen: die Uhrzeit steht kurz, ohne Tag davor.
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-05T09:00:00Z'));
    zeige();
    const sektion = await screen.findByRole('region', { name: TITEL });
    const seg = await within(sektion).findByRole('link', { name: 'SEG' });
    expect(seg).toHaveAttribute('href', '/einsaetze/1/nachforderungen?nachforderung=2');
    expect(within(sektion).getByRole('link', { name: '3× RTW' })).toHaveAttribute(
      'href',
      '/einsaetze/1/nachforderungen?nachforderung=1',
    );
    // Dringend vor normal: die SEG steht oben.
    const links = within(sektion).getAllByRole('link', { name: /RTW|SEG/ });
    expect(links.map((l) => l.textContent)).toEqual(['SEG', '3× RTW']);
    expect(within(sektion).getByText('Zugesagt')).toBeInTheDocument();
    expect(within(sektion).getByText('Angefordert')).toBeInTheDocument();
    // Zugesagt mit erwartetem Eintreffen: die Uhrzeit steht dabei (Server-UTC, gezeigt in Berlin).
    expect(within(sektion).getByText(/erwartet/)).toHaveTextContent('erwartet 1030');
    expect(within(sektion).getByText('2 offen')).toBeInTheDocument();
    // Eingetroffen, anderer Raum und ohne Ziel stehen nicht da.
    expect(within(sektion).queryByText(/KTW|NEF|Sandsäcke/)).toBeNull();
  });

  it('„Nachforderung für diesen BR“ führt in die Erfassung mit vorbelegtem Ziel', async () => {
    zeige();
    const sektion = await screen.findByRole('region', { name: TITEL });
    expect(
      within(sektion).getByRole('link', { name: /Nachforderung für diesen BR/ }),
    ).toHaveAttribute('href', '/einsaetze/1/nachforderungen?neu=1&ziel_br=4');
  });

  it('ohne Recht zum Anfordern kein Sprung in die Erfassung, die Liste bleibt', async () => {
    zeige({ darfAnfordern: false });
    const sektion = await screen.findByRole('region', { name: TITEL });
    await within(sektion).findByRole('link', { name: 'SEG' });
    expect(within(sektion).queryByRole('link', { name: /Nachforderung für diesen BR/ })).toBeNull();
  });

  it('ohne offene Nachforderung für den Raum: benannter Leerzustand', async () => {
    api.listeNachforderungen.mockResolvedValue([DA, ANDERER_RAUM]);
    zeige();
    const sektion = await screen.findByRole('region', { name: TITEL });
    expect(
      await within(sektion).findByText('Keine Nachforderung für diesen Raum offen'),
    ).toBeInTheDocument();
  });

  it('ohne Freigabe Nachforderungen: keine Abfrage, der Grund steht als Zeile', async () => {
    zeige({ freigaben: freigabenFixture({ nachforderungen: { zugriff: false } }) });
    expect(await screen.findByText(`${TITEL} · Keine Berechtigung`)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: TITEL })).toBeNull();
    expect(api.listeNachforderungen).not.toHaveBeenCalled();
  });

  it('solange die Freigaben laden, Ladezustand und keine Abfrage', async () => {
    zeige({ freigaben: undefined });
    const sektion = await screen.findByRole('region', { name: TITEL });
    expect(within(sektion).getByLabelText(`${TITEL} wird geladen`)).toBeInTheDocument();
    await waitFor(() => expect(api.listeNachforderungen).not.toHaveBeenCalled());
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('ohne Netz, ohne Stand: Fehlerzustand statt Leerzustand', async () => {
      setzeOnline(false);
      zeige();
      const sektion = await screen.findByRole('region', { name: TITEL });
      expect(await within(sektion).findByRole('alert')).toBeInTheDocument();
      expect(within(sektion).queryByText('Keine Nachforderung für diesen Raum offen')).toBeNull();
    });
  });
});
