/**
 * Betreuungsstellen und Evakuierungsbezirke am Handy im neuen Rahmen
 * (`docs/superpowers/plans/2026-12-28-nj8658vv-mobile-oberflaeche-stufe-1.md`, Aufgabe 7): eine Karte
 * je Zeile statt der Tabelle in Rechnerbreite, mit allem, was die Tabelle zeigt und kann.
 */
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Betreuungsstelle, Evakuierungsbezirk } from '../api/types';
import { HandyRahmen } from '../test/HandyRahmen';
import { offenesMenue, warteAufMenueFokus } from '../test/menue';
import { renderMitProviders } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import BezirkTabelle from './BezirkTabelle';
import StellenBlock from './StellenBlock';

vi.mock('./MeldeVerlauf', () => ({ default: () => <div>Meldungen dieser Zeile</div> }));

const stelle = (over: Partial<Betreuungsstelle> & { id: number }): Betreuungsstelle => ({
  einsatz_id: 1,
  belegungsart: 'gezaehlt',
  bezeichnung: `Stelle ${over.id}`,
  art: 'notunterkunft',
  status: 'in_betrieb',
  angelegt_at: '2026-09-23 08:00:00',
  ...over,
});
const meldung = (belegt: number) =>
  ({ id: 1, belegt, zeitpunkt_at: '2026-09-23 10:14:00' }) as Betreuungsstelle['belegung'];

const bezirk = (over: Partial<Evakuierungsbezirk> & { id: number }): Evakuierungsbezirk => ({
  einsatz_id: 1,
  bezeichnung: `Bezirk ${over.id}`,
  plan_personen: 640,
  plan_erhebung: 'geschaetzt',
  raeumung: 'laeuft',
  flaechen: 0,
  angelegt_at: '2026-09-23 08:00:00',
  ...over,
});

const karten = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-lfh="datensicht-karte"]'));
const keineTabelle = () => {
  expect(document.querySelector('.ant-table-body, .ant-table, table')).toBeNull();
};
/** Sechs Angaben und drei Griffe: Etikett neben dem Wert, keine Punkte, eine Reihe Tasten. */
const istNiedrig = (karte: HTMLElement) => {
  expect(karte).not.toHaveTextContent('·');
  expect(within(karte).getByText('Angaben')).toHaveStyle({ position: 'absolute' });
  const felder = karte.querySelectorAll<HTMLElement>('[data-lfh="datensicht-feld"]');
  expect(felder[0]).not.toHaveStyle({ flexDirection: 'column' });
  const reihen = karte.querySelectorAll('ul');
  expect(reihen).toHaveLength(1);
  expect(
    within(reihen[0])
      .getAllByRole('button')
      .map((b) => b.textContent),
  ).toEqual([expect.stringMatching(/melden$/), 'Verlauf', '']);
};

/** Zwischen `beforeprint` und `afterprint` zeichnet die Sicht ihre Druckform. */
const drucke = (pruefe: () => void) => {
  act(() => void window.dispatchEvent(new Event('beforeprint')));
  pruefe();
  act(() => void window.dispatchEvent(new Event('afterprint')));
};

describe('StellenBlock am Handy im neuen Rahmen', () => {
  const zeige = (stellen: Betreuungsstelle[], recht = true, isNeu = true) => {
    setzeViewportBreite(390);
    const onBelegungMelden = vi.fn();
    const block = (
      <StellenBlock
        einsatzId={1}
        stellen={stellen}
        namentlich={[{ stelle_id: 1, anzahl: 12 }]}
        ladend={false}
        darfSchreiben={recht}
        onBelegungMelden={onBelegungMelden}
        onAktion={vi.fn()}
      />
    );
    renderMitProviders(isNeu ? <HandyRahmen titel="Betreuung">{block}</HandyRahmen> : block);
    return { onBelegungMelden };
  };

  it('zeigt je Stelle eine Karte mit Name, Stand, Verlauf, Haupthandlung und Menü', async () => {
    const { onBelegungMelden } = zeige([
      stelle({
        id: 1,
        bezeichnung: 'Turnhalle Nord',
        belegung: meldung(89),
        kapazitaet_personen: 150,
        abschnitt_name: 'Abschnitt Ost',
      }),
    ]);
    keineTabelle();
    expect(karten()).toHaveLength(1);
    const karte = within(karten()[0]);
    expect(karte.getByRole('link', { name: 'Turnhalle Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/1/betreuung/1',
    );
    expect(karte.getByText('in Betrieb')).toBeInTheDocument();
    expect(karten()[0]).toHaveTextContent('89 von 150');
    expect(karten()[0]).toHaveTextContent('davon namentlich 12');
    expect(karten()[0]).toHaveTextContent('Frei61');
    expect(karten()[0]).toHaveTextContent('Notunterkunft');
    expect(karten()[0]).toHaveTextContent('Stand');
    expect(karten()[0]).toHaveTextContent('Abschnitt Ost');
    istNiedrig(karten()[0]);

    await userEvent.click(karte.getByRole('button', { name: /Verlauf zu Stelle Turnhalle Nord/ }));
    expect(await screen.findByText('Meldungen dieser Zeile')).toBeInTheDocument();

    await userEvent.click(
      karte.getByRole('button', { name: 'Belegung melden für Turnhalle Nord' }),
    );
    expect(onBelegungMelden).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));

    await userEvent.click(karte.getByRole('button', { name: 'Aktionen zu Stelle Turnhalle Nord' }));
    await warteAufMenueFokus();
    expect(
      within(offenesMenue())
        .getAllByRole('menuitem')
        .map((e) => e.textContent),
    ).toEqual(['Auf Karte verorten', 'Stornieren']);
  });

  it('eine volle Stelle trägt Zeichen und Wort in der Alarmfläche, keinen Balken am Rand', () => {
    zeige([
      stelle({ id: 1, belegung: meldung(150), kapazitaet_personen: 150 }),
      stelle({ id: 2, belegung: meldung(160), kapazitaet_personen: 150 }),
      stelle({ id: 3, belegung: meldung(20), kapazitaet_personen: 150 }),
    ]);
    const [voll, ueber, frei] = karten();
    for (const wort of [within(voll).getByText('voll'), within(ueber).getByText('überbelegt')]) {
      expect(wort).toHaveAttribute('data-ton', 'alarm');
      expect(wort).toHaveAttribute('data-form', 'dreieck');
    }
    expect(frei.querySelector('[data-ton="alarm"]')).toBeNull();
    for (const karte of [voll, ueber])
      for (const e of [karte, ...karte.querySelectorAll<HTMLElement>('*')])
        expect(`${e.style.borderInlineStart}${e.style.borderLeft}${e.style.boxShadow}`).not.toMatch(
          /[2-9]px/,
        );
  });

  it('ohne Meldung steht das Wort und die Kapazität, eine namentliche Stelle nennt ihren Grund', () => {
    zeige([
      stelle({ id: 2, kapazitaet_personen: 80 }),
      stelle({ id: 3, belegungsart: 'namentlich' }),
    ]);
    expect(karten()[0]).toHaveTextContent('keine Meldung');
    expect(karten()[0]).toHaveTextContent('Kapazität 80');
    expect(karten()[1]).toHaveTextContent('namentlich geführt');
    expect(within(karten()[1]).queryByRole('button', { name: /Belegung melden/ })).toBeNull();
  });

  it('ohne Schreibrecht bleiben Stand und Verlauf, aber keine Taste ohne Wirkung', () => {
    zeige([stelle({ id: 1, belegung: meldung(5) })], false);
    expect(within(karten()[0]).getAllByRole('button')).toHaveLength(1);
    expect(within(karten()[0]).getByRole('button', { name: /Verlauf zu/ })).toBeInTheDocument();
  });

  it('der Name des Blocks bleibt als Überschrift für Vorlesegeräte', () => {
    zeige([stelle({ id: 1 })]);
    expect(screen.getByRole('heading', { level: 2, name: 'Betreuungsstellen' })).toHaveStyle({
      position: 'absolute',
    });
  });

  it('gedruckt bleibt die Tabelle', () => {
    zeige([stelle({ id: 1 })]);
    drucke(() => expect(document.querySelector('.ant-table')).not.toBeNull());
    keineTabelle();
  });

  it('im alten Rahmen bleibt die Tabelle auch am Handschirm', () => {
    zeige([stelle({ id: 1 })], true, false);
    expect(document.querySelector('.ant-table')).not.toBeNull();
    expect(karten()).toHaveLength(0);
  });
});

describe('BezirkTabelle am Handy im neuen Rahmen', () => {
  const zeige = (bezirke: Evakuierungsbezirk[], isNeu = true) => {
    setzeViewportBreite(390);
    const onStandMelden = vi.fn();
    const tabelle = (
      <BezirkTabelle
        einsatzId={1}
        bezirke={bezirke}
        ladend={false}
        darfSchreiben
        onStandMelden={onStandMelden}
        onAktion={vi.fn()}
      />
    );
    renderMitProviders(isNeu ? <HandyRahmen titel="Evakuierung">{tabelle}</HandyRahmen> : tabelle);
    return { onStandMelden };
  };

  it('zeigt je Bezirk eine Karte mit Name, Räumung, Personen, Verlauf, Haupthandlung und Menü', async () => {
    const { onStandMelden } = zeige([
      bezirk({
        id: 5,
        bezeichnung: 'Uferstraße 12–40',
        stand: {
          id: 1,
          evakuiert: 180,
          erhebung: 'gezaehlt',
          zeitpunkt_at: '2026-09-23 10:14:00',
        } as never,
        sammelstelle: 'Marktplatz',
        flaechen: 2,
        abschnitt_name: 'Abschnitt Ost',
      }),
    ]);
    keineTabelle();
    const karte = within(karten()[0]);
    expect(karte.getByRole('link', { name: 'Uferstraße 12–40' })).toBeInTheDocument();
    expect(karte.getByText('läuft')).toBeInTheDocument();
    expect(karten()[0]).toHaveTextContent('180 von ≈ 640 geplant');
    expect(karten()[0]).toHaveTextContent('Sammelstelle Marktplatz');
    expect(karten()[0]).toHaveTextContent('2 Flächen');
    expect(karten()[0]).toHaveTextContent('Abschnitt Ost');
    istNiedrig(karten()[0]);

    await userEvent.click(karte.getByRole('button', { name: /Verlauf zu Bezirk Uferstraße/ }));
    expect(await screen.findByText('Meldungen dieser Zeile')).toBeInTheDocument();
    await userEvent.click(
      karte.getByRole('button', { name: 'Stand melden für Bezirk Uferstraße 12–40' }),
    );
    expect(onStandMelden).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }));
    await userEvent.click(
      karte.getByRole('button', { name: 'Aktionen zu Bezirk Uferstraße 12–40' }),
    );
    await warteAufMenueFokus();
    expect(
      within(offenesMenue())
        .getAllByRole('menuitem')
        .map((e) => e.textContent),
    ).toEqual(['Auf Karte zeigen', 'Weitere Teilfläche zeichnen', 'Räumung setzen', 'Stornieren']);
  });

  it('gedruckt bleibt die Tabelle, im alten Rahmen auch am Schirm', () => {
    zeige([bezirk({ id: 5 })]);
    drucke(() => expect(document.querySelector('.ant-table')).not.toBeNull());
    keineTabelle();
  });

  it('im alten Rahmen bleibt die Tabelle', () => {
    zeige([bezirk({ id: 5 })], false);
    expect(document.querySelector('.ant-table')).not.toBeNull();
  });
});
