import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { Abloesung } from '../api/types';
import { renderMitProviders } from '../test/utils';
import { farbenHell } from '../theme/tokens';
import AbloesungKarte from './AbloesungKarte';
import type { AbloeserStand } from './abloeserStand';
import { offenesMenue, warteAufMenueFokus } from '../test/menue';
import userEvent from '@testing-library/user-event';

dayjs.extend(utc);

const jetzt = dayjs.utc('2026-10-17 12:00:00');

// `ZeitAnzeige` misst „heute“ an der Systemuhr: ohne sie stünde ab dem 18.10. `DDHHmm` statt `HHmm`
// (LLH-1323). Nur `Date` fälschen, `findBy*` hängt an echten Timern.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(jetzt.toDate());
});
afterEach(() => {
  vi.useRealTimers();
});

const schicht = (over: Partial<Abloesung> = {}): Abloesung => ({
  id: 1,
  einsatz_id: 1,
  einheit_id: 11,
  einheit_name: 'Zug 1',
  abschnitt_id: 7,
  abschnitt_name: 'Deich',
  beginn_at: '2026-10-17 06:00:00',
  rhythmus_minuten: 360,
  vorwarnung_minuten: 30,
  rhythmus_quelle: 'einsatz',
  faellig_at: '2026-10-17 15:00:00',
  status: 'laufend',
  ruecknehmbar: false,
  erbende_einheiten: [],
  abloeser: [],
  folgeschichten: [],
  uebernommen_bei_vollzug: false,
  art: 'einheit',
  besatzung: [],
  besatzung_plan: [],
  nach_besatzungswechsel: [],
  abschnitt_uebergeben: false,
  verbleib: 'ruhe',
  beginn_quelle: 'hand',
  planung_warnungen: [],
  faellig_laut_plan: false,
  angelegt_at: '2026-10-17 06:00:00',
  ...over,
});

const zeige = (s: Abloesung, darfSchreiben = true) =>
  renderMitProviders(
    <AbloesungKarte
      schicht={s}
      jetzt={jetzt}
      darfSchreiben={darfSchreiben}
      onVollziehen={() => {}}
      onZuruecknehmen={() => {}}
    />,
  );

const zeitspalte = () => {
  const zeit = document.querySelector<HTMLElement>('[data-lfh="abloesung-zeit"]')!;
  return { zeit: zeit.textContent, wort: zeit.nextElementSibling?.textContent };
};

describe('AbloesungKarte — Ende und Vererbung (LLH-1128)', () => {
  it('eine mit der Entlassung beendete Schicht heißt „beendet · entlassen“ mit Uhrzeit, nicht „abgelöst“', () => {
    zeige(
      schicht({
        status: 'beendet',
        beendet_grund: 'entlassung',
        beendet_at: '2026-10-17 10:12:00',
      }),
    );
    const karte = screen.getByRole('article', { name: 'Schicht Zug 1' });
    expect(zeitspalte().wort).toBe('beendet');
    const ende = karte.querySelector<HTMLElement>('[data-lfh="abloesung-ende"]');
    expect(ende).toHaveTextContent(/^beendet · entlassen \d{4}$/);
    expect(within(karte).queryByText(/abgelöst/i)).toBeNull();
    // Beendet ist nicht laufend: keine Fälligkeit, keine Aktionen, keine Rücknahme.
    expect(karte.querySelector('[data-lfh="abloesung-abstand"]')).toBeNull();
    expect(within(karte).queryByRole('button')).toBeNull();
  });

  it('eine beim Auflösen beendete Schicht heißt „beendet · aufgelöst“', () => {
    zeige(
      schicht({
        status: 'beendet',
        beendet_grund: 'aufloesung',
        beendet_at: '2026-10-17 10:12:00',
      }),
    );
    expect(document.querySelector('[data-lfh="abloesung-ende"]')).toHaveTextContent(
      /^beendet · aufgelöst$/,
    );
  });

  it('die Zeitspalte einer beendeten Schicht zeigt das Ende, die einer abgelösten den Vollzug', () => {
    const { unmount } = zeige(
      schicht({
        status: 'beendet',
        beendet_grund: 'entlassung',
        beendet_at: '2026-10-17 10:12:00',
      }),
    );
    const beendet = zeitspalte().zeit;
    unmount();
    zeige(schicht({ status: 'abgeloest', vollzogen_at: '2026-10-17 10:12:00' }));
    expect(zeitspalte()).toEqual({ zeit: beendet, wort: 'abgelöst' });
    expect(document.querySelector('[data-lfh="abloesung-ende"]')).toBeNull();
  });

  it('die tragende Schicht nennt ihre erbenden Untereinheiten in einer Zeile', () => {
    zeige(
      schicht({
        erbende_einheiten: [
          { einheit_id: 12, einheit_name: '1. Trupp' },
          { einheit_id: 13, einheit_name: '2. Trupp' },
        ],
      }),
    );
    const erben = document.querySelector<HTMLElement>('[data-lfh="abloesung-erben"]');
    expect(erben).toHaveTextContent(/^gilt auch für: 1\. Trupp, 2\. Trupp$/);
    // Einzeilig, der ganze Text im Titel: ein neuer Erbe ändert die Kartenhöhe nicht.
    expect(erben).toHaveAttribute('title', 'gilt auch für: 1. Trupp, 2. Trupp');
    expect(erben!.style.whiteSpace).toBe('nowrap');
  });

  it('ohne Erben keine Zeile', () => {
    zeige(schicht());
    expect(document.querySelector('[data-lfh="abloesung-erben"]')).toBeNull();
  });
});

describe('AbloesungKarte — Herkunft des Beginns (LLH-1312)', () => {
  const beginnZeile = () =>
    document.querySelector<HTMLElement>('[data-lfh="abloesung-beginn"]')!.parentElement!;

  it.each([
    ['hand', 'im Einsatz seit'],
    ['eintreffen', 'seit Eintreffen'],
    ['vollzug', 'Folgeschicht seit'],
  ] as const)('%s: „%s“ vor der Zeit, in derselben Zeile wie der Abschnitt', (quelle, wort) => {
    zeige(schicht({ beginn_quelle: quelle }));
    expect(beginnZeile()).toHaveTextContent(new RegExp(`^Deich · ${wort} \\d{4,6}$`));
  });

  it('auch eine abgelöste Folgeschicht nennt ihre Herkunft', () => {
    zeige(
      schicht({
        beginn_quelle: 'vollzug',
        status: 'abgeloest',
        vollzogen_at: '2026-10-17 11:00:00',
      }),
    );
    expect(beginnZeile()).toHaveTextContent(/^Deich · Folgeschicht seit \d{4,6}$/);
  });
});

describe('AbloesungKarte — Besatzungswechsel (LLH-1150)', () => {
  it('die abgelöste Schicht nennt „Besatzungswechsel“ und die neue Besatzung, ohne „Abgelöst durch“', () => {
    zeige(
      schicht({
        status: 'abgeloest',
        vollzogen_at: '2026-10-17 11:40:00',
        art: 'besatzung',
        besatzung: [
          { personal_id: 1, name: 'Anna Alt', rolle: 'alt' },
          { personal_id: 2, name: 'Cora Neu', rolle: 'neu' },
          { personal_id: 3, name: 'Dirk Neu', rolle: 'neu' },
        ],
      }),
    );
    const zeile = document.querySelector<HTMLElement>('[data-lfh="abloesung-besatzung"]')!;
    expect(zeile).toHaveTextContent('Besatzungswechsel · neu: Cora Neu, Dirk Neu');
    expect(zeile.title).toContain('Bisherige: Anna Alt');
    expect(document.querySelector('[data-lfh="abloesung-abloeser"]')).toBeNull();
  });

  it('eine laufende oder als ganze Einheit abgelöste Schicht hat keine solche Zeile', () => {
    zeige(schicht());
    expect(document.querySelector('[data-lfh="abloesung-besatzung"]')).toBeNull();
  });
});

describe('AbloesungKarte — geplanter Besatzungswechsel und Folgeschicht (LLH-1319)', () => {
  it('die laufende Schicht nennt den geplanten Wechsel einzeilig, die Verteilung im Titel', () => {
    zeige(
      schicht({
        besatzung_plan: [
          {
            personal_id: 2,
            name: 'Cora Neu',
            einheit_id: 12,
            einheit_name: 'Gruppe 1',
            fahrzeug_id: 44,
            funkrufname: 'Florian 1-44',
          },
          { personal_id: 3, name: 'Dirk Neu' },
        ],
      }),
    );
    const zeile = document.querySelector<HTMLElement>('[data-lfh="abloesung-besatzung-plan"]')!;
    expect(zeile).toHaveTextContent('Besatzungswechsel geplant · neu: Cora Neu, Dirk Neu');
    expect(zeile.title).toBe(
      'Besatzungswechsel geplant · neu: Cora Neu (Gruppe 1, Florian 1-44), Dirk Neu',
    );
    expect(zeile.style.whiteSpace).toBe('nowrap');
    expect(document.querySelector('[data-lfh="abloesung-abloeser"]')).toBeNull();
  });

  it('die Folgeschicht eines Wechsels nennt ihre Besatzung, ohne Einstufung zu ändern', () => {
    const ohne = zeige(schicht());
    const kanteOhne = ohne.container.querySelector<HTMLElement>('[data-lfh="abloesung-karte"]')!
      .style.cssText;
    ohne.unmount();
    zeige(
      schicht({
        nach_besatzungswechsel: [
          { personal_id: 2, name: 'Cora Neu', rolle: 'neu' },
          { personal_id: 3, name: 'Dirk Neu', rolle: 'neu' },
        ],
      }),
    );
    const zeile = document.querySelector<HTMLElement>(
      '[data-lfh="abloesung-nach-besatzungswechsel"]',
    )!;
    expect(zeile).toHaveTextContent('nach Besatzungswechsel · Besatzung: Cora Neu, Dirk Neu');
    expect(zeile.title).toBe('nach Besatzungswechsel · Besatzung: Cora Neu, Dirk Neu');
    expect(document.querySelector<HTMLElement>('[data-lfh="abloesung-karte"]')!.style.cssText).toBe(
      kanteOhne,
    );
  });

  it('ohne Planung und ohne Wechsel keine solchen Zeilen; abgelöst zählt der Plan nicht', () => {
    zeige(
      schicht({
        status: 'abgeloest',
        vollzogen_at: '2026-10-17 11:40:00',
        besatzung_plan: [{ personal_id: 2, name: 'Cora Neu' }],
      }),
    );
    expect(document.querySelector('[data-lfh="abloesung-besatzung-plan"]')).toBeNull();
    expect(document.querySelector('[data-lfh="abloesung-nach-besatzungswechsel"]')).toBeNull();
  });
});

/** Ein Wert so, wie jsdom ihn im `style` ablegt (Muster `kommunikation/KommKarte.test.tsx`). */
function wieGesetzt(eigenschaft: 'boxShadow' | 'background' | 'color', wert: string) {
  const probe = document.createElement('div');
  probe.style[eigenschaft] = wert;
  return probe.style[eigenschaft];
}

const geplant = schicht({
  abloeser: [{ einheit_id: 21, einheit_name: '2. Rettungsstaffel', untereinheiten: [] }],
});

const stand = (over: Partial<AbloeserStand> = {}): AbloeserStand => ({
  einheit_id: 21,
  einheit_name: '2. Rettungsstaffel',
  alarmiert_at: '2026-10-17 11:40:00',
  eingetroffen_at: '2026-10-17 12:12:00',
  abgerufen_at: null,
  br_name: 'BR Sportplatz',
  ...over,
});

const abloeserZeile = () => document.querySelector<HTMLElement>('[data-lfh="abloesung-abloeser"]')!;

describe('AbloesungKarte — Stand der ablösenden Einheit (LLH-1131 Teil II)', () => {
  it('ohne Stand bleibt „Ablösung geplant durch …“', () => {
    renderMitProviders(<AbloesungKarte schicht={geplant} jetzt={jetzt} darfSchreiben={false} />);
    expect(abloeserZeile()).toHaveTextContent(/^Ablösung geplant durch 2\. Rettungsstaffel$/);
  });

  it('mit Stand nennt dieselbe Zeile Alarmierung, Eintreffen und Raum, Zeiten in Mono', () => {
    renderMitProviders(
      <AbloesungKarte
        schicht={geplant}
        jetzt={jetzt}
        darfSchreiben={false}
        abloeserStand={[stand()]}
      />,
    );
    const zeile = abloeserZeile();
    expect(zeile).toHaveTextContent(
      /^Ablösung: 2\. Rettungsstaffel · alarmiert \d{4} · eingetroffen \d{4} \(BR Sportplatz\)$/,
    );
    expect(zeile.title).toBe(zeile.textContent);
    // Einzeilig: ein neues Ereignis ändert die Kartenhöhe nicht (LFH-708).
    expect(zeile.style.whiteSpace).toBe('nowrap');
    expect(zeile.style.textOverflow).toBe('ellipsis');
    const zeiten = zeile.querySelectorAll<HTMLElement>('[data-lfh="abloesung-abloeser-zeit"]');
    expect(zeiten).toHaveLength(2);
    for (const z of zeiten) expect(z.style.fontVariantNumeric).toBe('tabular-nums');
    // Eine Zeile, nicht zwei: „geplant durch“ fällt weg.
    expect(document.body).not.toHaveTextContent(/geplant durch/);
  });

  it('mehrere Ablöser bleiben in einer Zeile, der volle Text steht im Titel', () => {
    renderMitProviders(
      <AbloesungKarte
        schicht={schicht({
          abloeser: [
            { einheit_id: 21, einheit_name: '2. Rettungsstaffel', untereinheiten: [] },
            { einheit_id: 22, einheit_name: 'Florian 3', untereinheiten: [] },
          ],
        })}
        jetzt={jetzt}
        darfSchreiben={false}
        abloeserStand={[
          stand({ br_name: null, eingetroffen_at: null }),
          stand({
            einheit_id: 22,
            einheit_name: 'Florian 3',
            alarmiert_at: null,
            eingetroffen_at: null,
            br_name: null,
          }),
        ]}
      />,
    );
    const zeile = abloeserZeile();
    expect(zeile).toHaveTextContent(/^Ablösung: 2\. Rettungsstaffel · alarmiert \d{4}; Florian 3$/);
    expect(zeile.title).toBe(zeile.textContent);
    expect(zeile.style.whiteSpace).toBe('nowrap');
  });

  it('abgerufen (LLH-1309) steht nach dem Eintreffen und vor dem Raum, Zeit in Mono', () => {
    renderMitProviders(
      <AbloesungKarte
        schicht={geplant}
        jetzt={jetzt}
        darfSchreiben={false}
        abloeserStand={[stand({ abgerufen_at: '2026-10-17 12:25:00' })]}
      />,
    );
    const zeile = abloeserZeile();
    expect(zeile).toHaveTextContent(
      /^Ablösung: 2\. Rettungsstaffel · alarmiert \d{4} · eingetroffen \d{4} · abgerufen \d{4} \(BR Sportplatz\)$/,
    );
    expect(zeile.title).toBe(zeile.textContent);
    expect(zeile.querySelectorAll('[data-lfh="abloesung-abloeser-zeit"]')).toHaveLength(3);
  });

  it('eine abgelöste Schicht zeigt keinen Stand, sondern „Abgelöst durch …“', () => {
    renderMitProviders(
      <AbloesungKarte
        schicht={schicht({
          status: 'abgeloest',
          vollzogen_at: '2026-10-17 11:00:00',
          abloeser: [{ einheit_id: 21, einheit_name: '2. Rettungsstaffel', untereinheiten: [] }],
        })}
        jetzt={jetzt}
        darfSchreiben={false}
        abloeserStand={[stand()]}
      />,
    );
    expect(abloeserZeile()).toHaveTextContent(/^Abgelöst durch 2\. Rettungsstaffel$/);
  });
});

describe('AbloesungKarte — Warnungen zur Planung (LLH-1131 Teil II)', () => {
  const mitWarnungen = schicht({
    abloeser: [{ einheit_id: 21, einheit_name: '2. Rettungsstaffel', untereinheiten: [] }],
    planung_warnungen: [
      {
        art: 'schon_geplant',
        einheit_id: 21,
        einheit_name: '2. Rettungsstaffel',
        abloesung_id: 9,
        abloesung_einheit_name: 'Florian 1',
      },
      {
        art: 'im_einsatz',
        einheit_id: 21,
        einheit_name: '2. Rettungsstaffel',
        seit_at: '2026-10-17 06:40:00',
      },
    ],
  });

  it('stehen im Wortlaut der Meldung in einer Zeile in der Rolle Achtung, nicht in Rot', () => {
    renderMitProviders(
      <AbloesungKarte schicht={mitWarnungen} jetzt={jetzt} darfSchreiben={false} />,
    );
    const zeile = document.querySelector<HTMLElement>('[data-lfh="abloesung-planung-warnung"]')!;
    expect(zeile).toHaveTextContent(
      /^2\. Rettungsstaffel schon für Schicht Florian 1 geplant · 2\. Rettungsstaffel steht selbst im Einsatz seit \d{4}$/,
    );
    expect(zeile.title).toBe(zeile.textContent);
    expect(zeile.style.whiteSpace).toBe('nowrap');
    // Die Uhrzeit in Mono mit festen Ziffern wie jede Zeit der Karte.
    const zeit = zeile.querySelector<HTMLElement>('[data-lfh="abloesung-warnung-zeit"]');
    expect(zeit).toHaveTextContent(/^\d{4}$/);
    expect(zeit!.style.fontVariantNumeric).toBe('tabular-nums');
    expect(zeile.style.color).toBe(wieGesetzt('color', farbenHell.achtungText));
    expect(zeile.style.color).not.toBe(wieGesetzt('color', farbenHell.alarmText));
    // Die Warnung ist keine Einstufung: die Kante bleibt neutral, nichts wird alarmiert.
    const karte = screen.getByRole('article', { name: 'Schicht Zug 1' });
    expect(karte).toHaveAttribute('data-einstufung', 'planmaessig');
    expect(karte).not.toHaveAttribute('data-alarm');
  });

  it('ohne Warnung keine Zeile', () => {
    renderMitProviders(<AbloesungKarte schicht={geplant} jetzt={jetzt} darfSchreiben={false} />);
    expect(document.querySelector('[data-lfh="abloesung-planung-warnung"]')).toBeNull();
  });

  it('eine abgelöste Schicht zeigt keine Warnung', () => {
    renderMitProviders(
      <AbloesungKarte
        schicht={{ ...mitWarnungen, status: 'abgeloest', vollzogen_at: '2026-10-17 11:00:00' }}
        jetzt={jetzt}
        darfSchreiben={false}
      />,
    );
    expect(document.querySelector('[data-lfh="abloesung-planung-warnung"]')).toBeNull();
  });
});

describe('AbloesungKarte — Planung entfallen (LLH-1309)', () => {
  const entfallen = schicht({
    planung_entfallen: {
      at: '2026-10-17 11:30:00',
      grund: 'aufloesung',
      einheit_name: '2. Rettungsstaffel',
    },
  });
  const zeile = () =>
    document.querySelector<HTMLElement>('[data-lfh="abloesung-planung-entfallen"]');

  it('nennt Einheit und Grund in einer Zeile in der Rolle Achtung, ohne Einstufung', () => {
    renderMitProviders(<AbloesungKarte schicht={entfallen} jetzt={jetzt} darfSchreiben={false} />);
    const z = zeile()!;
    expect(z).toHaveTextContent(/^Planung entfallen · 2\. Rettungsstaffel aufgelöst$/);
    expect(z.title).toBe(z.textContent);
    expect(z.style.whiteSpace).toBe('nowrap');
    expect(z.style.color).toBe(wieGesetzt('color', farbenHell.achtungText));
    const karte = screen.getByRole('article', { name: 'Schicht Zug 1' });
    expect(karte).toHaveAttribute('data-einstufung', 'planmaessig');
    expect(karte).not.toHaveAttribute('data-alarm');
  });

  it('entlassen heißt „entlassen“', () => {
    renderMitProviders(
      <AbloesungKarte
        schicht={schicht({
          planung_entfallen: {
            at: '2026-10-17 11:30:00',
            grund: 'entlassung',
            einheit_name: 'Florian 3',
          },
        })}
        jetzt={jetzt}
        darfSchreiben={false}
      />,
    );
    expect(zeile()).toHaveTextContent(/^Planung entfallen · Florian 3 entlassen$/);
  });

  it('ohne Vermerk keine Zeile', () => {
    renderMitProviders(<AbloesungKarte schicht={geplant} jetzt={jetzt} darfSchreiben={false} />);
    expect(zeile()).toBeNull();
  });
});

describe('AbloesungKarte — Deeplink-Hervorhebung (LLH-1131 Teil II, Spec `deeplink-hervorhebung`)', () => {
  const LINIEN = `inset 0 2px 0 ${farbenHell.bedien}, inset 0 -2px 0 ${farbenHell.bedien}`;
  const karte = () => screen.getByRole('article', { name: 'Schicht Zug 1' });

  it('trägt angesprungen Bedienfläche und Ober-/Unterlinie, keinen Ring, und ihre Kennung', () => {
    renderMitProviders(
      <AbloesungKarte schicht={schicht()} jetzt={jetzt} darfSchreiben={false} hervorgehoben />,
    );
    expect(karte()).toHaveAttribute('data-hervorgehoben', 'true');
    expect(karte()).toHaveAttribute('data-schicht-id', '1');
    expect(karte().style.boxShadow).toBe(wieGesetzt('boxShadow', LINIEN));
    expect(karte().style.background).toBe(wieGesetzt('background', farbenHell.bedienFlaeche));
  });

  it('eine überfällige Karte behält angesprungen die Alarmfläche (Gefahr gewinnt)', () => {
    renderMitProviders(
      <AbloesungKarte
        schicht={schicht({ faellig_at: '2026-10-17 11:00:00' })}
        jetzt={jetzt}
        darfSchreiben={false}
        hervorgehoben
      />,
    );
    expect(karte()).toHaveAttribute('data-alarm', 'true');
    expect(karte().style.background).toBe(wieGesetzt('background', farbenHell.alarmFlaeche));
    expect(karte().style.boxShadow).toBe(wieGesetzt('boxShadow', LINIEN));
  });

  it('ohne Sprung keine Linie', () => {
    renderMitProviders(<AbloesungKarte schicht={schicht()} jetzt={jetzt} darfSchreiben={false} />);
    expect(karte()).not.toHaveAttribute('data-hervorgehoben');
    expect(karte().style.boxShadow).toBe('');
  });
});

describe('AbloesungKarte — Verbleib nach dem Vollzug (LLH-1308)', () => {
  const abgeloest = { status: 'abgeloest' as const, vollzogen_at: '2026-10-17 14:40:00' };

  it('nennt den Raum, in den die abgelöste Einheit trat', () => {
    zeige(
      schicht({
        ...abgeloest,
        verbleib: 'bereitstellungsraum',
        verbleib_br_bezeichnung: 'Schule',
      }),
    );
    expect(document.querySelector('[data-lfh="abloesung-verbleib"]')).toHaveTextContent(
      'danach Bereitstellungsraum Schule',
    );
  });

  it('nennt die Entlassung', () => {
    zeige(schicht({ ...abgeloest, verbleib: 'entlassen' }));
    expect(document.querySelector('[data-lfh="abloesung-verbleib"]')).toHaveTextContent(
      'danach entlassen',
    );
  });

  it('in Ruhe keine Zeile', () => {
    zeige(schicht(abgeloest));
    expect(document.querySelector('[data-lfh="abloesung-verbleib"]')).toBeNull();
  });
});

/**
 * LLH-1555 (Spec `kraefte-abloesung`, „Fälligkeit laut Plan“): Folgt die Schicht dem Schichtplan,
 * nennt die Rhythmuszeile den Folgeblock statt des Rhythmus, und „Rhythmus ändern“ fehlt.
 */
describe('AbloesungKarte — laut Schichtplan (LLH-1555)', () => {
  const zeigeMitMenue = (s: Abloesung) =>
    renderMitProviders(
      <AbloesungKarte
        schicht={s}
        jetzt={jetzt}
        darfSchreiben
        onVollziehen={() => {}}
        onAbloeserPlanen={() => {}}
        onRhythmusAendern={() => {}}
      />,
    );
  const zeile = () => document.querySelector<HTMLElement>('[data-lfh="abloesung-takt"]')!;
  const menue = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Aktionen zu Zug 1' }));
    await warteAufMenueFokus();
    return within(offenesMenue())
      .getAllByRole('menuitem')
      .map((m) => m.textContent);
  };

  it('nennt den Folgeblock in der einen Zeile und bietet keine Schichtlänge an', async () => {
    zeigeMitMenue(
      schicht({
        faellig_laut_plan: true,
        plan_folgeblock: {
          id: 40,
          von: '2026-10-17 14:00:00',
          bis: '2026-10-17 16:00:00',
          personen: 3,
        },
      }),
    );
    expect(zeile()).toHaveTextContent(/^Laut Plan · danach \d{4}–\d{4} · 3 Personen$/);
    expect(zeile()).toHaveAttribute('title', zeile().textContent);
    expect(zeile().querySelector('[data-lfh="abloesung-takt-wert"]')).toBeNull();
    expect(await menue()).toEqual(['Ablösung vollziehen', 'Ablösung planen']);
  });

  it('ohne Folgeblock: „Posten endet“', () => {
    zeigeMitMenue(schicht({ faellig_laut_plan: true, plan_folgeblock: null }));
    expect(zeile()).toHaveTextContent(/^Laut Plan · Posten endet$/);
  });

  it('ohne Plan: Schichtlänge und „Schichtlänge ändern“; planmäßig steht der Vollzug im ⋮ (LLH-2418)', async () => {
    zeigeMitMenue(schicht());
    expect(zeile().querySelector('[data-lfh="abloesung-takt-wert"]')).not.toBeNull();
    expect(await menue()).toEqual([
      'Ablösung vollziehen',
      'Ablösung planen',
      'Schichtlänge ändern',
    ]);
  });
});

describe('AbloesungKarte — Kontextmenü (LLH-1598)', () => {
  const kontextMenue = async () => {
    await warteAufMenueFokus();
    return within(offenesMenue()).getByRole('menu');
  };
  const rechtsklick = () =>
    fireEvent.contextMenu(screen.getByText('Zug 1'), { clientX: 20, clientY: 20, button: 2 });

  it('laufende Schicht: „Ablösung vollziehen“ vor den Einträgen des ⋮', async () => {
    renderMitProviders(
      <AbloesungKarte
        schicht={schicht()}
        jetzt={jetzt}
        darfSchreiben
        onVollziehen={() => {}}
        onAbloeserPlanen={() => {}}
        onRhythmusAendern={() => {}}
      />,
    );
    expect(rechtsklick()).toBe(false);
    const menue = await kontextMenue();
    expect(menue).toHaveAttribute('aria-label', 'Aktionen zu Zug 1');
    expect(
      within(menue)
        .getAllByRole('menuitem')
        .map((e) => e.textContent),
    ).toEqual(['Ablösung vollziehen', 'Ablösung planen', 'Schichtlänge ändern']);
  });

  it('abgelöste Schicht mit Rücknahme: nur „Vollzug zurücknehmen“, die Wahl löst sie aus', async () => {
    const onZuruecknehmen = vi.fn();
    renderMitProviders(
      <AbloesungKarte
        schicht={schicht({ status: 'abgeloest', ruecknehmbar: true })}
        jetzt={jetzt}
        darfSchreiben
        onZuruecknehmen={onZuruecknehmen}
      />,
    );
    rechtsklick();
    const menue = await kontextMenue();
    expect(
      within(menue)
        .getAllByRole('menuitem')
        .map((e) => e.textContent),
    ).toEqual(['Vollzug zurücknehmen']);
    await userEvent.click(within(menue).getByRole('menuitem', { name: 'Vollzug zurücknehmen' }));
    expect(onZuruecknehmen).toHaveBeenCalledTimes(1);
  });

  it('ohne Schreibrecht bleibt das Browsermenü', () => {
    zeige(schicht(), false);
    expect(rechtsklick()).toBe(true);
  });
});

/**
 * LLH-2418 (E1 Variante A, A1, A3, A6): ein Taktgeber je Schicht, die Einstufung nur wenn sie etwas
 * sagt, der Knopf nur wenn die Ablösung ansteht.
 */
describe('AbloesungKarte — ein Taktgeber (LLH-2418)', () => {
  const takt = () => document.querySelectorAll('[data-lfh="abloesung-takt"]');
  const plan = {
    faellig_laut_plan: true,
    plan_folgeblock: {
      id: 40,
      von: '2026-10-17 15:00:00',
      bis: '2026-10-17 21:00:00',
      personen: 2,
    },
  } as Partial<Abloesung>;
  const geplant = {
    abloeser: [{ einheit_id: 12, einheit_name: 'Zug 2', untereinheiten: [] }],
  } as Partial<Abloesung>;

  it('ohne Planung: genau eine Zeile „Schichtlänge … (Herkunft)“', () => {
    zeige(schicht({ rhythmus_quelle: 'abschnitt' }));
    expect(takt()).toHaveLength(1);
    expect(takt()[0]).toHaveTextContent(/^Schichtlänge 6 h \(Deich\)$/);
  });

  it('feste Wechselzeit des Einsatzes erscheint als Uhrzeit, nie als Dauer (A3)', () => {
    renderMitProviders(
      <AbloesungKarte
        schicht={schicht({ rhythmus_minuten: 266 })}
        jetzt={jetzt}
        darfSchreiben
        einsatzWechselzeiten
      />,
    );
    expect(takt()[0]).toHaveTextContent(/^Wechselzeit 1700 \(Einsatz\)$/);
  });

  it('A1: die geplante Ablösung führt, der Plan steht als Abweichung mit „Planung aufheben“', async () => {
    const onPlanungAufheben = vi.fn();
    const s = schicht({ ...plan, ...geplant });
    renderMitProviders(
      <AbloesungKarte
        schicht={s}
        jetzt={jetzt}
        darfSchreiben
        onPlanungAufheben={onPlanungAufheben}
      />,
    );
    expect(takt()).toHaveLength(0);
    expect(document.querySelector('[data-lfh="abloesung-laut-plan"]')).toBeNull();
    expect(document.querySelector('[data-lfh="abloesung-abloeser"]')).toHaveTextContent('Zug 2');
    const abweichung = document.querySelector<HTMLElement>(
      '[data-lfh="abloesung-plan-abweichung"]',
    )!;
    expect(abweichung).toHaveTextContent('Plan sieht ab 1700 2 Personen vor');
    await userEvent.click(within(abweichung).getByRole('button', { name: 'Planung aufheben' }));
    expect(onPlanungAufheben).toHaveBeenCalledWith(s);
  });

  it('A1: ohne Schreibrecht keine Ausweg-Knöpfe, die Abweichung bleibt sichtbar', () => {
    renderMitProviders(
      <AbloesungKarte
        schicht={schicht({ ...plan, ...geplant })}
        jetzt={jetzt}
        darfSchreiben={false}
        onPlanungAufheben={() => {}}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Planung aufheben' })).toBeNull();
    expect(document.querySelector('[data-lfh="abloesung-plan-abweichung"]')).not.toBeNull();
  });

  it('A6: planmäßig ohne Marke und ohne Knopf, der Vollzug liegt im ⋮', () => {
    zeige(schicht({ faellig_at: '2026-10-17 18:00:00' }));
    const karte = screen.getByRole('article');
    expect(karte).toHaveAttribute('data-einstufung', 'planmaessig');
    expect(within(karte).queryByText('planmäßig')).toBeNull();
    expect(within(karte).queryByRole('button', { name: 'Ablösung vollziehen' })).toBeNull();
  });

  it('A6: steht die Ablösung an, trägt die Karte Marke und Knopf', () => {
    zeige(schicht({ faellig_at: '2026-10-17 12:10:00' }));
    const karte = screen.getByRole('article');
    expect(karte).toHaveAttribute('data-einstufung', 'vorwarnung');
    expect(within(karte).getByText('Ablösung bald fällig')).toBeInTheDocument();
    expect(within(karte).getByRole('button', { name: 'Ablösung vollziehen' })).toBeInTheDocument();
  });

  it('A6: eine eingetroffene ablösende Einheit holt den Knopf auch vor der Vorwarnung', () => {
    renderMitProviders(
      <AbloesungKarte
        schicht={schicht({ ...geplant, faellig_at: '2026-10-17 18:00:00' })}
        jetzt={jetzt}
        darfSchreiben
        onVollziehen={() => {}}
        abloeserStand={[
          {
            einheit_id: 12,
            einheit_name: 'Zug 2',
            eingetroffen_at: '2026-10-17 11:50:00',
          } as unknown as AbloeserStand,
        ]}
      />,
    );
    expect(screen.getByRole('button', { name: 'Ablösung vollziehen' })).toBeInTheDocument();
  });
});
