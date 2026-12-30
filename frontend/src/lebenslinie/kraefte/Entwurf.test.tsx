import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { erzeugeQueryClient } from '../../api/queryClient';
import type { NeueMeldung } from '../../api/types';
import { istEingabeOffen } from '../../arbeitsplatz/offeneEingabe';
import { erfasseMeldungOfflineFaehig } from '../../offline/schreiben';
import {
  akte,
  clearStand,
  druecke,
  imRahmen,
  klappe,
  lehneAb,
  quittung,
  renderSeite as renderMitClient,
  resetStand,
  spalte,
  stand,
  stop,
  zeigeAuchAcht,
} from './akteUmgebung';
import { vorlage, vorschau, vorschauFahrzeug } from './vorlageFixture';

/*
 * Der Entwurf eines Formulars im Seitenplatz (LLH-2691): Er übersteht den Weg zu einer anderen Seite
 * desselben Einsatzes und endet mit Senden, „Verwerfen“, Einsatzwechsel und Abmelden.
 */

vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));
vi.mock('../../offline/schreiben', async (importActual) => ({
  ...(await importActual<typeof import('../../offline/schreiben')>()),
  erfasseMeldungOfflineFaehig: vi.fn(),
}));

/** Wer angemeldet ist, wenn es nicht die Person vom Anfang ist. */
const andere = vi.hoisted(() => ({ id: undefined as number | undefined }));
vi.mock('../../auth/AuthContext', async (importActual) => {
  const echt = await importActual<typeof import('../../auth/AuthContext')>();
  return {
    ...echt,
    useAuth: () => {
      const wert = echt.useAuth();
      return andere.id === undefined || !wert.benutzer
        ? wert
        : { ...wert, benutzer: { ...wert.benutzer, id: andere.id } };
    },
  };
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  andere.id = undefined;
  vi.mocked(erfasseMeldungOfflineFaehig).mockReset();
  resetStand();
});
afterEach(clearStand);

const RUECKMELDUNG = '?rueckmeldung=1';
const renderSeite = (suche = RUECKMELDUNG) =>
  renderMitClient(suche, erzeugeQueryClient({ queries: { retry: false } }));
const verlasse = () => act(async () => stand.geh('/weg'));
const kehreZurueck = (suche = RUECKMELDUNG, einsatzId = 7) =>
  act(async () => stand.geh(`/einsaetze/${einsatzId}/kraefteuebersicht${suche}`));

describe('Rückmeldung', () => {
  const formular = () => akte('Rückmeldung San-Zug');
  const wortlaut = async () => within(await formular()).findByRole('textbox', { name: 'Wortlaut' });
  /** Ersetzt, was vorbelegt ist. */
  const schreibe = async (text: string) => {
    await userEvent.clear(await wortlaut());
    await userEvent.type(await wortlaut(), text);
  };
  const sende = async () => fireEvent.keyDown(await wortlaut(), { key: 'Enter', ctrlKey: true });
  const gesendet = () =>
    vi.mocked(erfasseMeldungOfflineFaehig).mock.calls.map(([, , daten]) => daten as NeueMeldung);
  const halteAntwort = () => {
    let gelingt!: () => void;
    let scheitert!: (e: Error) => void;
    vi.mocked(erfasseMeldungOfflineFaehig).mockReturnValueOnce(
      new Promise((ja, nein) => {
        gelingt = () => ja({ zustand: 'gesendet', daten: { lfd_nr: 12 } } as never);
        scheitert = nein;
      }),
    );
    return {
      gelingt: () => act(async () => gelingt()),
      scheitert: (status = 422) =>
        act(async () => scheitert(new ApiError(status, 'Einsatz ist beendet'))),
    };
  };

  it('Text, Weg und Zeit stehen nach dem Weg über eine andere Seite noch da', async () => {
    renderSeite();
    await schreibe('Brauchen Wasser');
    await userEvent.click(within(await formular()).getByRole('radio', { name: 'Telefon' }));
    const zeit = within(await formular()).getByRole('textbox', { name: 'Zeit' });
    await userEvent.clear(zeit);
    await userEvent.type(zeit, '-5');
    await verlasse();
    await kehreZurueck();
    expect(await wortlaut()).toHaveValue('Brauchen Wasser');
    const a = await formular();
    expect(within(a).getByRole('radio', { name: 'Telefon' })).toBeChecked();
    expect(within(a).getByRole('textbox', { name: 'Zeit' })).toHaveValue('-5');
    // Kein Browserspeicher.
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain('Wasser');
  });

  it('hält das Fenster beim Einsatz, solange er dasteht, auch von einer anderen Seite aus', async () => {
    renderSeite();
    await formular();
    expect(istEingabeOffen()).toBe(false);
    await schreibe('Brauchen Wasser');
    expect(istEingabeOffen()).toBe(true);
    await verlasse();
    expect(istEingabeOffen()).toBe(true);
    await kehreZurueck();
    await userEvent.click(within(await formular()).getByRole('button', { name: 'Verwerfen' }));
    expect(istEingabeOffen()).toBe(false);
  });

  it('kommt die Ablehnung erst nach dem Seitenwechsel, zeigt „Öffnen“ den Text und den Grund', async () => {
    const antwort = halteAntwort();
    renderSeite();
    await schreibe('Brauchen Wasser');
    await sende();
    await verlasse();
    await antwort.scheitert();
    expect(imRahmen()).toContain('Rückmeldung San-Zug nicht eingetragen: Einsatz ist beendet');
    await userEvent.click(screen.getByRole('button', { name: /Öffnen/ }));
    expect(await wortlaut()).toHaveValue('Brauchen Wasser');
    expect(within(await formular()).getByRole('alert')).toHaveTextContent(
      'Nicht eingetragen: Einsatz ist beendet',
    );
    // Derselbe Entwurf noch einmal: dieselbe Kennung, damit der Server ihn nicht doppelt annimmt.
    halteAntwort();
    await sende();
    await waitFor(() => expect(gesendet()).toHaveLength(2));
    expect(gesendet()[1].client_id).toBe(gesendet()[0].client_id);
  });

  it('auch der unverändert abgeschickte Satz geht beim zweiten Versuch unter derselben Kennung', async () => {
    const antwort = halteAntwort();
    renderSeite();
    await sende();
    await verlasse();
    await antwort.scheitert();
    await kehreZurueck();
    expect(await formular()).toHaveTextContent('Nicht eingetragen: Einsatz ist beendet');
    halteAntwort();
    await sende();
    await waitFor(() => expect(gesendet()).toHaveLength(2));
    expect(gesendet()[1].client_id).toBe(gesendet()[0].client_id);
  });

  it('nur geöffnet ist nichts angefangen', async () => {
    renderSeite();
    await wortlaut();
    await verlasse();
    await kehreZurueck();
    expect(await wortlaut()).toHaveValue('Lage unverändert');
    expect(await formular()).not.toHaveTextContent('Angefangen');
  });

  it('gehört die Kennung schon einer anderen Meldung, geht der Entwurf unter einer neuen hinaus', async () => {
    const antwort = halteAntwort();
    renderSeite();
    await schreibe('Brauchen Wasser');
    await sende();
    await verlasse();
    await antwort.scheitert(409);
    await kehreZurueck();
    halteAntwort();
    await sende();
    await waitFor(() => expect(gesendet()).toHaveLength(2));
    expect(gesendet()[1].client_id).not.toBe(gesendet()[0].client_id);
  });

  it('gelingt sie, während jemand weg ist, beginnt die nächste leer und mit eigener Kennung', async () => {
    const antwort = halteAntwort();
    renderSeite();
    await schreibe('Brauchen Wasser');
    await sende();
    await verlasse();
    await antwort.gelingt();
    expect(quittung()).toHaveTextContent('Rückmeldung San-Zug eingetragen');
    await kehreZurueck();
    expect(await wortlaut()).toHaveValue('Lage unverändert');
    await schreibe('Wasser ist da');
    halteAntwort();
    await sende();
    await waitFor(() => expect(gesendet()).toHaveLength(2));
    expect(gesendet()[1].inhalt).toBe('Wasser ist da');
    expect(gesendet()[1].client_id).not.toBe(gesendet()[0].client_id);
  });

  it('ist sie bei der Rückkehr noch unterwegs, steht sie gesperrt da und geht mit der Antwort zu', async () => {
    const antwort = halteAntwort();
    renderSeite();
    await schreibe('Brauchen Wasser');
    await sende();
    await verlasse();
    await kehreZurueck();
    expect(await wortlaut()).toHaveValue('Brauchen Wasser');
    await userEvent.type(await wortlaut(), ' sofort');
    expect(await wortlaut()).toHaveValue('Brauchen Wasser');
    await sende();
    await antwort.gelingt();
    await waitFor(() => expect(stand.ort()).toBe('/einsaetze/7/kraefteuebersicht'));
    expect(gesendet()).toHaveLength(1);
    await kehreZurueck();
    expect(await wortlaut()).toHaveValue('Lage unverändert');
  });

  it('steht der Entwurf schon beim Öffnen da, sagt es eine Zeile, und „Verwerfen“ beginnt leer', async () => {
    renderSeite();
    await schreibe('Brauchen Wasser');
    expect(within(await formular()).queryByRole('button', { name: 'Verwerfen' })).toBeNull();
    await verlasse();
    await kehreZurueck();
    expect(await formular()).toHaveTextContent(/Angefangen \d\d:?\d\d/);
    await druecke('Verwerfen', await formular());
    await waitFor(() => expect(stand.ort()).toBe('/einsaetze/7/kraefteuebersicht'));
    await kehreZurueck();
    expect(await wortlaut()).toHaveValue('Lage unverändert');
    expect(await formular()).not.toHaveTextContent('Angefangen');
  });

  it('jede Einheit hat ihren eigenen', async () => {
    renderSeite();
    await schreibe('Brauchen Wasser');
    await verlasse();
    await kehreZurueck('?rueckmeldung=2');
    const a = await akte('Rückmeldung Betreuungsgruppe');
    expect(within(a).getByRole('textbox', { name: 'Wortlaut' })).toHaveValue('Lage unverändert');
  });

  it('der Einsatzwechsel löscht ihn, auch für dieselbe Nummer', async () => {
    zeigeAuchAcht();
    renderSeite();
    await schreibe('Brauchen Wasser');
    await kehreZurueck(RUECKMELDUNG, 8);
    expect(await wortlaut()).toHaveValue('Lage unverändert');
    await kehreZurueck(RUECKMELDUNG, 7);
    expect(await wortlaut()).toHaveValue('Lage unverändert');
  });

  it('eine andere Person am selben Gerät sieht ihn nicht', async () => {
    renderSeite();
    await schreibe('Brauchen Wasser');
    await verlasse();
    andere.id = 99;
    await kehreZurueck();
    expect(await wortlaut()).toHaveValue('Lage unverändert');
  });
});

describe('Einheit bilden', () => {
  const NEU = '?bilden=neu';
  const formular = () => akte('Einheit bilden');
  const name = async () => within(await formular()).findByRole('textbox', { name: 'Name' });
  const haupt = async () =>
    (await formular()).querySelector<HTMLElement>('.ll-akte-fuss .ll-taste-haupt')!;
  const gebildete = () => stand.gesendet.filter(([was]) => was.startsWith('POST units'));
  const mitVorlage = async () => {
    stand.vorlagen = [vorlage(1, 'Sanitätszug')];
    stand.vorschauen = [vorschau()];
    renderSeite(NEU);
    const a = await formular();
    await within(a).findByRole('radio', { name: 'ohne Vorlage', hidden: true });
    await klappe('Vorlage', a);
    await userEvent.click(await within(a).findByRole('radio', { name: 'Sanitätszug' }));
    await within(a).findByRole('checkbox', { name: '83-1' });
  };
  const kasten = async (welcher: string) =>
    within(await formular()).findByRole('checkbox', { name: welcher });

  it('Name, Vorlage und Auswahl stehen nach dem Weg über eine andere Seite noch da', async () => {
    await mitVorlage();
    await userEvent.clear(await name());
    await userEvent.type(await name(), 'Zug Nord');
    await userEvent.click(await kasten('83-1'));
    await verlasse();
    await kehreZurueck(NEU);
    expect(await name()).toHaveValue('Zug Nord');
    expect(await kasten('83-1')).not.toBeChecked();
  });

  it('kommt die Ablehnung erst nach dem Seitenwechsel, zeigt „Öffnen“ Eingaben und Grund', async () => {
    await mitVorlage();
    stand.vorschauen = [vorschau()];
    stand.vorschauen[0].knoten[1].fahrzeuge[0] = vorschauFahrzeug(102, '83-1', {
      zustand: 'gebunden',
      einheit_id: 3,
      einheit_name: 'Logistiktrupp',
    });
    lehneAb('units/from-template', '1 Kraft lässt sich nicht mitnehmen', 'post', {
      zeilen: [{ art: 'fahrzeug', id: 102, grund: 'in «Logistiktrupp»' }],
    });
    const weiter = stop();
    await userEvent.click(await haupt());
    await waitFor(() => expect(gebildete()).toHaveLength(1));
    await verlasse();
    weiter();
    await waitFor(() => expect(imRahmen()).toContain('nicht gebildet'));
    await userEvent.click(screen.getByRole('button', { name: /Öffnen/ }));
    expect(await kasten('83-1')).toBeInvalid();
    expect(within(await formular()).getByRole('alert')).toHaveTextContent(
      'Nichts gebildet: 1 Kraft lässt sich nicht mitnehmen',
    );
  });

  it('gebildet beginnt die nächste leer', async () => {
    renderSeite(NEU);
    await userEvent.type(await name(), 'Zug Nord');
    const weiter = stop();
    await userEvent.click(await haupt());
    await waitFor(() => expect(gebildete()).toHaveLength(1));
    await verlasse();
    weiter();
    await waitFor(() => expect(quittung()).toHaveTextContent('Zug Nord gebildet'));
    await kehreZurueck(NEU);
    expect(await name()).toHaveValue('');
    expect(spalte('Neu / ohne Abschnitt')).toBeInTheDocument();
  });
});
