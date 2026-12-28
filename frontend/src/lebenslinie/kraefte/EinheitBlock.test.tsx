import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it, vi } from 'vitest';
import type { EinheitStatus, Nachforderung } from '../../api/types';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import type { RasterZeile, RueckmeldungAnzeige } from '../../kraefte/meldebildRaster';
import { renderMitProviders } from '../../test/utils';
import { AkteLage } from './AkteLage';
import { EinheitBlock, ErwartetBlock, type BlockLage } from './EinheitBlock';
import { buildKurznamen } from './kraefteText';

dayjs.extend(utc);

const AM_EINSATZORT = {
  quelle: 'fahrzeuge',
  status: {
    status_id: 4,
    label: '4 – Am Einsatzort',
    kategorie: 'gebunden',
    fms_anker: 4,
    sortier: 4,
  },
  kategorie: 'gebunden',
  verteilung: [],
} as unknown as EinheitStatus;

const fahrzeug = (id: number, name: string, code: string | null): RasterZeile =>
  ({
    key: `ef-${id}`,
    art: 'fahrzeug',
    einheitId: null,
    mittelId: id,
    bezeichnung: name,
    status: { ton: 'neutral', wort: 'am Einsatzort', code },
  }) as RasterZeile;

const einheit = (id: number, name: string, teil: Partial<RasterZeile> = {}): RasterZeile =>
  ({
    key: `eh-${id}`,
    art: 'einheit',
    einheitId: id,
    bezeichnung: name,
    abgestelltAus: null,
    staerke: { fuehrer: 1, unterfuehrer: 1, mannschaft: 4, gesamt: 6 },
    einheitStatus: AM_EINSATZORT,
    auftrag: { id: 1, nr: 5, text: 'Erkundung Turnhalle', inArbeit: false, ueberfaellig: false },
    tz: null,
    isNichtUebernommen: false,
    children: [fahrzeug(1, 'Rotkreuz Musterstadt 11-1', 'S4')],
    ...teil,
  }) as RasterZeile;

const rueckmeldung = (zustand: RueckmeldungAnzeige['zustand']): RueckmeldungAnzeige => ({
  zustand,
  seitMin: null,
  letzte: {
    ereigniszeit: '2026-12-26 18:15:00',
    faellig_at: '2026-12-26 20:15:00',
    ruht: false,
    meldeweg: 'funk',
    inhalt: 'Turnhalle belegt',
  } as RueckmeldungAnzeige['letzte'],
});

const KEIN_TREFFER = {
  einheitIds: new Set<number>(),
  personalIds: new Set<number>(),
  nachforderungIds: new Set<number>(),
  mittelKeys: new Set<string>(),
};

const lage = (teil: Partial<BlockLage> = {}): BlockLage => ({
  zeit: (wert) => dayjs.utc(wert).format('HHmm'),
  auftraege: 'daten',
  fahrzeuge: 'daten',
  rueckmeldungen: 'daten',
  isStaerkeBekannt: true,
  rueckmeldung: new Map([['eh-1', rueckmeldung('aktuell')]]),
  fristen: new Map(),
  hinweise: new Map(),
  kurznamen: buildKurznamen([einheit(1, 'San-Zug')]),
  treffer: null,
  gefunden: null,
  gewaehlt: null,
  onOpen: vi.fn(),
  vorbehalt: () => undefined,
  onVorbehaltZu: vi.fn(),
  zielwahl: null,
  ziehbar: new Map(),
  ...teil,
});

const renderBlock = (zeile: RasterZeile, l: BlockLage = lage(), isVoll = false) =>
  renderMitProviders(
    <ul>
      <EinheitBlock zeile={zeile} lage={l} isVoll={isVoll} />
    </ul>,
  );
const block = (name: string) => screen.getByRole('button', { name }).closest('li')!;

describe('EinheitBlock', () => {
  it('sagt in vier Zeilen, wer es ist, was sie tut, womit und wann die Rückmeldung fällig ist', () => {
    renderBlock(einheit(1, 'San-Zug'));
    const zeilen = [...block('San-Zug').querySelectorAll('.ll-einheit-zeilen > *')].map(
      (z) => z.textContent,
    );
    expect(zeilen).toEqual([
      'San-ZugStärke 6',
      'Am EinsatzortNr. 5 Erkundung Turnhalle',
      'S4 11-1',
      '1815, fällig 2015',
    ]);
  });

  it('am Handy steht von der Rückmeldung nur die Fälligkeit, wo niemand wartet nichts', () => {
    const zeileMit = (rueckmeldung: BlockLage['rueckmeldung']) => {
      const { container, unmount } = renderBlock(einheit(1, 'San-Zug'), lage({ rueckmeldung }));
      const weit = container.querySelector('.ll-einheit-rueckmeldung .ll-einheit-weit')!;
      const zeile = weit.closest('.ll-einheit-rueckmeldung')!;
      const ergebnis = [
        weit.textContent,
        zeile.textContent!.slice(weit.textContent!.length),
        zeile.hasAttribute('data-weit'),
      ];
      unmount();
      return ergebnis;
    };
    const { rueckmeldung } = lage();
    expect(zeileMit(rueckmeldung)).toEqual([
      expect.stringMatching(/^\d{4}, $/),
      expect.stringMatching(/^fällig /),
      false,
    ]);
    expect(zeileMit(new Map())).toEqual(['Rückmeldung nicht erwartet', '', true]);
  });

  it('sagt, wo niemand eine Rückmeldung erwartet, und wann die letzte kam', () => {
    const { unmount } = renderBlock(einheit(1, 'San-Zug'), lage({ rueckmeldung: new Map() }));
    expect(screen.getByText('Rückmeldung nicht erwartet')).toBeInTheDocument();
    unmount();
    const ruht = rueckmeldung('aktuell');
    ruht.letzte!.ruht = true;
    renderBlock(einheit(1, 'San-Zug'), lage({ rueckmeldung: new Map([['eh-1', ruht]]) }));
    expect(screen.getByText('Rückmeldung nicht erwartet, zuletzt 1815')).toBeInTheDocument();
  });

  it('hebt einen überfälligen Auftrag mit Zeichen hervor, davor den Text', () => {
    const auftrag = einheit(1, 'San-Zug').auftrag!;
    renderBlock(einheit(1, 'San-Zug', { auftrag: { ...auftrag, ueberfaellig: true } }));
    expect(screen.getByText('überfällig')).toHaveAttribute('data-art', 'handeln');
    expect(block('San-Zug')).toHaveTextContent('überfällig Nr. 5 Erkundung Turnhalle');
  });

  it('öffnet die Akte über den Namen und zeigt, welche Einheit offen ist', async () => {
    const onOpen = vi.fn();
    renderBlock(einheit(1, 'San-Zug'), lage({ onOpen, gewaehlt: 1 }));
    const name = screen.getByRole('button', { name: 'San-Zug' });
    expect(name).toHaveAttribute('aria-current', 'true');
    expect(name).toHaveAttribute('id', 'einheit-1');
    await userEvent.click(name);
    expect(onOpen).toHaveBeenCalledWith(1);
  });

  it('sagt ohne Leserecht „Fahrzeuge: keine Freigabe“, nie „ohne Fahrzeug“', () => {
    renderBlock(einheit(1, 'San-Zug', { children: [] }), lage({ fahrzeuge: 'gesperrt' }));
    expect(block('San-Zug')).toHaveTextContent('Fahrzeuge: keine Freigabe');
    expect(block('San-Zug')).not.toHaveTextContent('ohne Fahrzeug');
  });

  it('sagt „ohne Fahrzeug“ erst, wenn die Fahrzeuge geladen sind', () => {
    const { unmount } = renderBlock(
      einheit(1, 'San-Zug', { children: [] }),
      lage({ fahrzeuge: 'laden' }),
    );
    expect(block('San-Zug')).toHaveTextContent('Fahrzeuge: lädt');
    unmount();
    renderBlock(einheit(1, 'San-Zug', { children: [] }));
    expect(block('San-Zug')).toHaveTextContent('ohne Fahrzeug');
  });

  it('kennt ohne Personal keine Stärke, statt 0 zu zeigen', () => {
    renderBlock(einheit(1, 'San-Zug', { staerke: null }), lage({ isStaerkeBekannt: false }));
    expect(block('San-Zug')).toHaveTextContent('Stärke —');
  });

  it('hebt nur hervor, was jetzt fällig ist', () => {
    renderBlock(
      einheit(1, 'San-Zug'),
      lage({ rueckmeldung: new Map([['eh-1', rueckmeldung('ueberfaellig')]]) }),
    );
    const stand = block('San-Zug').querySelector('[data-art="handeln"]');
    expect(stand).toHaveTextContent('1815, fällig seit 2015');
  });

  it('nennt einen Ausfall in einer eigenen Zeile', () => {
    renderBlock(
      einheit(1, 'San-Zug'),
      lage({
        hinweise: new Map([
          [
            'eh-1',
            [
              {
                art: 'ausfall_fahrzeug',
                rolle: 'alarm',
                text: '11-1 nicht einsatzbereit',
                mittelKey: 'ef-1',
              },
            ],
          ],
        ]),
      }),
    );
    expect(screen.getByText('11-1 nicht einsatzbereit')).toHaveAttribute('data-art', 'beachten');
  });

  it('stellt Untereinheiten unter ihre Einheit', () => {
    renderBlock(einheit(1, 'San-Zug', { children: [einheit(2, 'Rettungsstaffel')] }));
    expect(
      within(block('San-Zug')).getByRole('button', { name: 'Rettungsstaffel' }),
    ).toBeInTheDocument();
  });

  describe('in einer vollen Spalte', () => {
    const zug = einheit(1, 'San-Zug', {
      children: [fahrzeug(1, 'RK 11-1', 'S4'), einheit(2, 'Staffel 1'), einheit(3, 'Staffel 2')],
    });

    it('zeigt sie zwei Zeilen und die Zahl ihrer Untereinheiten', () => {
      renderBlock(zug, lage(), true);
      expect(block('San-Zug').querySelectorAll(':scope > .ll-einheit-zeilen > *')).toHaveLength(2);
      const klappe = screen.getByText(/^Untereinheiten/).closest('details')!;
      expect(klappe).toHaveTextContent('Untereinheiten 2');
      expect(klappe).not.toHaveAttribute('open');
    });

    it('bleibt sie ganz, wenn unter ihr etwas zu tun ist, und die ruhige daneben kurz', () => {
      renderBlock(
        zug,
        lage({
          rueckmeldung: new Map([
            ['eh-1', rueckmeldung('aktuell')],
            ['eh-3', rueckmeldung('ueberfaellig')],
          ]),
        }),
        true,
      );
      expect(screen.queryByText(/^Untereinheiten/)).toBeNull();
      const zeilen = (name: string) =>
        block(name).querySelectorAll(':scope > .ll-einheit-zeilen > *').length;
      expect(zeilen('San-Zug')).toBe(4);
      expect(zeilen('Staffel 1')).toBe(2);
      expect(zeilen('Staffel 2')).toBe(4);
    });

    it('bleibt mit überfälligem Auftrag oder zu langem Dienst ganz und sagt, warum', () => {
      const auftrag = einheit(1, 'San-Zug').auftrag!;
      const { unmount } = renderBlock(
        einheit(1, 'San-Zug', { auftrag: { ...auftrag, ueberfaellig: true } }),
        lage(),
        true,
      );
      expect(block('San-Zug').querySelectorAll('.ll-einheit-zeilen > *')).toHaveLength(4);
      unmount();
      const dienst = {
        art: 'dienst_zu_lang',
        rolle: 'achtung',
        text: 'Dienst zu lang, 13 h',
        mittelKey: null,
      } as const;
      renderBlock(einheit(1, 'San-Zug'), lage({ hinweise: new Map([['eh-1', [dienst]]]) }), true);
      expect(screen.getByText('Dienst zu lang, 13 h')).toHaveAttribute('data-art', 'beachten');
    });

    it('behauptet kurz nichts über die Rückmeldung', () => {
      renderBlock(einheit(1, 'San-Zug'), lage({ rueckmeldung: new Map() }), true);
      expect(block('San-Zug')).not.toHaveTextContent('Rückmeldung');
    });

    const klappe = () => screen.getByText(/^Untereinheiten/).closest('details')!;

    it('klappt auf, was gewählt ist oder die Suche gerade zeigt', () => {
      const { unmount } = renderBlock(zug, lage({ gewaehlt: 3 }), true);
      expect(klappe()).toHaveAttribute('open');
      unmount();
      const namen = new Map([
        ['eh-2', []],
        ['eh-3', []],
      ]);
      const { unmount: weg } = renderBlock(
        zug,
        lage({ gefunden: { namen, aktuell: 'eh-3' } }),
        true,
      );
      expect(klappe()).toHaveAttribute('open');
      weg();
      renderBlock(zug, lage({ gefunden: { namen, aktuell: 'eh-9' } }), true);
      expect(klappe()).not.toHaveAttribute('open');
    });

    it('bleibt bei einer Frage kurz und zu und sagt, wie viele darunter passen', () => {
      const treffer = { ...KEIN_TREFFER, einheitIds: new Set([3]) };
      renderBlock(zug, lage({ treffer }), true);
      expect(block('San-Zug').querySelectorAll(':scope > .ll-einheit-zeilen > *')).toHaveLength(2);
      expect(klappe()).not.toHaveAttribute('open');
      expect(klappe()).toHaveTextContent('Untereinheiten 2, 1 passt');
      expect(klappe().parentElement).not.toHaveAttribute('data-gedaempft');
    });

    it('dämpft auch die Klappe, unter der nichts passt', () => {
      renderBlock(zug, lage({ treffer: KEIN_TREFFER }), true);
      expect(klappe().parentElement).toHaveAttribute('data-gedaempft');
      expect(klappe()).toHaveTextContent('Untereinheiten 2, 0 passen');
    });
  });

  it('rahmt, was die Suche findet, und nennt nur dort jemanden beim Namen', () => {
    const namen = new Map([['eh-1', ['Beispiel, Kim', 'Muster, Alex', 'Probe, Jo', 'Test, Ira']]]);
    renderBlock(
      einheit(1, 'San-Zug', { children: [einheit(2, 'Staffel 1')] }),
      lage({ gefunden: { namen, aktuell: 'eh-1' } }),
    );
    const zeilen = (name: string) => block(name).querySelector(':scope > .ll-einheit-zeilen');
    expect(zeilen('San-Zug')).toHaveAttribute('data-gefunden', 'aktuell');
    expect(zeilen('San-Zug')).toHaveTextContent(
      'Beispiel, Kim; Muster, Alex; Probe, Jo und 1 weitere',
    );
    expect(zeilen('Staffel 1')).not.toHaveAttribute('data-gefunden');
  });

  it('dämpft, was nicht zur Frage passt, und nur das', () => {
    const treffer = { ...KEIN_TREFFER, einheitIds: new Set([2]) };
    renderBlock(einheit(1, 'San-Zug', { children: [einheit(2, 'Staffel 1')] }), lage({ treffer }));
    const zeilen = (name: string) => block(name).querySelector(':scope > .ll-einheit-zeilen');
    expect(zeilen('San-Zug')).toHaveAttribute('data-gedaempft');
    expect(zeilen('Staffel 1')).not.toHaveAttribute('data-gedaempft');
  });

  it('hebt hervor, was zur Frage passt, und ohne Frage nichts', () => {
    const zug = einheit(1, 'San-Zug', { children: [einheit(2, 'Staffel 1')] });
    const hervorgehoben = () =>
      [...document.querySelectorAll('[data-treffer]')].map(
        (e) => e.querySelector('.ll-einheit-name, .ll-klappe-kopf')!.textContent,
      );
    const { unmount } = renderBlock(zug, lage());
    expect(hervorgehoben()).toEqual([]);
    unmount();
    const treffer = { ...KEIN_TREFFER, einheitIds: new Set([2]) };
    const offen = renderBlock(zug, lage({ treffer }));
    expect(hervorgehoben()).toEqual([expect.stringContaining('Staffel 1')]);
    offen.unmount();
    // Zugeklappt trägt es die Klappe, unter der der Treffer steht.
    renderBlock(zug, lage({ treffer }), true);
    expect(hervorgehoben()[0]).toContain('Untereinheiten 1, 1 passt');
  });
});

describe('AkteLage', () => {
  const renderLage = (zeile: RasterZeile, l = lage()) =>
    renderMitProviders(
      <AkteLage
        zeile={zeile}
        lage={l}
        dienst={{ zustand: 'laden', perioden: undefined, grenzwerte: undefined, jetztMs: 0 }}
        isPersonalFrei={false}
      />,
    );

  it('nennt im Hinweis den ganzen Funkrufnamen', () => {
    const f = { ...fahrzeug(1, 'Rotkreuz Musterstadt 11-1', 'S5') };
    f.status = { ton: 'achtung', wort: 'Sprechwunsch', code: 'S5' };
    renderLage(einheit(1, 'San-Zug', { children: [f] }));
    expect(screen.getByText('Rotkreuz Musterstadt 11-1 Sprechwunsch')).toBeInTheDocument();
  });

  it('trägt den überfälligen Auftrag wie die Tafel und die letzte Rückmeldung einer ruhenden', () => {
    const ruht = rueckmeldung('aktuell');
    ruht.letzte!.ruht = true;
    const auftrag = einheit(1, 'San-Zug').auftrag!;
    renderLage(
      einheit(1, 'San-Zug', { auftrag: { ...auftrag, ueberfaellig: true } }),
      lage({ rueckmeldung: new Map([['eh-1', ruht]]) }),
    );
    expect(screen.getByText('überfällig')).toHaveAttribute('data-art', 'handeln');
    expect(screen.getByText('Rückmeldung nicht erwartet, zuletzt 1815')).toBeInTheDocument();
    expect(screen.getByText('über Funk: „Turnhalle belegt“')).toBeInTheDocument();
  });
});

describe('ErwartetBlock', () => {
  const zeile = (teil: Partial<ErwarteteZeile> = {}) =>
    ({
      schluessel: 'nf-4',
      nachforderung: { id: 4 },
      titel: '1× Betreuungsgruppe',
      art: 'Betreuungsgruppe',
      wer: ['Rotkreuz Kreisverband 2/20-1'],
      stufe: 'zugesagt',
      eintreffen: '2026-12-26 19:45:00',
      ueberfaellig: false,
      ...teil,
    }) as ErwarteteZeile<Nachforderung>;

  it('sagt, was wann kommt, und bucht das Eintreffen', async () => {
    const onEintreffen = vi.fn();
    renderMitProviders(
      <ul>
        <ErwartetBlock zeile={zeile()} lage={lage()} onEintreffen={onEintreffen} />
      </ul>,
    );
    const eintrag = screen.getByRole('listitem');
    expect(eintrag).toHaveClass('ll-erwartet');
    expect(eintrag).toHaveTextContent('kommt 1945');
    expect(eintrag).toHaveTextContent('1× Betreuungsgruppe');
    expect(eintrag).toHaveTextContent('Rotkreuz Kreisverband 2/20-1, zugesagt');
    await userEvent.click(screen.getByRole('button', { name: 'Eintreffen eintragen' }));
    expect(onEintreffen).toHaveBeenCalledWith(4);
  });

  it('ist überfällig, sobald die Zeit verstrichen ist', () => {
    renderMitProviders(
      <ul>
        <ErwartetBlock
          zeile={zeile({ ueberfaellig: true })}
          lage={lage()}
          onEintreffen={vi.fn()}
          gesperrt="nur Führung"
        />
      </ul>,
    );
    expect(screen.getByText('erwartet 1945, überfällig')).toHaveAttribute('data-art', 'handeln');
    expect(screen.getByText('nur Führung')).toBeInTheDocument();
  });
});
