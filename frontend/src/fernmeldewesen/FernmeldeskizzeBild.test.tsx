import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import { ConfigProvider } from 'antd';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { DEFAULT_KONVENTIONEN } from '../anzeige/format';
import type { SkizzenLage } from '../api/fernmeldeskizzeVertrag';
import {
  abschnitt,
  daten,
  einheit,
  fahrzeug,
  fs,
  quellen,
  sg,
  stelle,
  verbindung,
} from '../test/fernmeldenetz';
import { renderMitProviders } from '../test/utils';
import { setzeViewportBreite, setzeZeigerGrob } from '../test/viewport';
import { baueFernmeldenetz, type Fernmeldenetz, type NetzRechte } from './fernmeldeskizze';
import {
  EINHEIT_BREITE,
  NAME_SCHRIFT,
  RASTER,
  layoutFernmeldenetz,
  schienenLinieY,
} from './fernmeldeskizzeLayout';
import FernmeldeskizzeBild from './FernmeldeskizzeBild';
import { HandlungVerfallen, type SkizzenAktionen } from './skizzenAktionen';
import { OFFEN_LASSEN } from '../components/InlineAngabe';
import { STRICH_HERVORGEHOBEN, schaetzeTextbreite } from './skizzenZeichen';
import { eingepasst } from './skizze/ansicht';
import { ZURUECK_DECKKRAFT } from './skizze/SkizzenElemente';
import { VERSCHOBEN_MELDUNG } from './skizze/useSkizzenHandlungen';
import { tippeZeit } from '../test/zeitEingabe';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import type { SprechgruppenZeile } from './sprechgruppenplan';
import type { EingabeAmOrt } from './eingabeAmOrt/EingabeAmOrt';

/**
 * Die Eingabe am Ort (LLH-2600) ohne ihren Bereich: ein Test setzt `amOrt.aktiv`, um zu sehen, was
 * die Lückenfelder der Skizze öffnen (LLH-2603). Ohne Wert gilt der echte Hook (nichts öffnet).
 */
const amOrt = vi.hoisted(() => ({ aktiv: null as EingabeAmOrt | null }));
vi.mock('./eingabeAmOrt/EingabeAmOrt', async (original) => {
  const echt = await original<typeof import('./eingabeAmOrt/EingabeAmOrt')>();
  return {
    ...echt,
    useEingabeAmOrt: () => {
      const ohne = echt.useEingabeAmOrt();
      return amOrt.aktiv ?? ohne;
    },
  };
});

/**
 * Die Zeichenfläche als Ganzes (LFH-893, Spec-Szenarien aus `stab-fernmeldeskizze` und
 * `stab-fernmeldeskizze-bearbeitung`). Die Rechnungen dahinter prüfen die reinen Module in
 * `fernmeldewesen/skizze/*.test.ts`; hier geht es um das Zusammenspiel: Wahl, Tasten, Ziehen, Dialoge,
 * Rechte und Druck, gegen gefälschte `SkizzenAktionen` (die Fläche ruft nie selbst das API).
 */

const BN_BOS = sg(1, 'TMO', 'BN_BOS');
const F314 = sg(2, 'DMO', '314_F*');
const SL_AS = sg(3, 'TMO', 'SL AS');
/** Im Katalog, aber an keiner Stelle: steht nur in der Palette. */
const DMO505 = sg(4, 'DMO', '505');

const ALLE: NetzRechte = {
  einsatzabschnitte: true,
  einheiten: true,
  verwaltung: true,
  fernmeldewesen: true,
};

function netz(
  rechte: NetzRechte = ALLE,
  p: { ohneZug?: boolean; mitKomponente?: boolean } = {},
): Fernmeldenetz {
  return baueFernmeldenetz({
    ...quellen({
      fuehrungsstelle: fs({ sprechgruppen: [BN_BOS] }),
      sprechgruppen: daten([BN_BOS, F314, SL_AS, DMO505]),
      abschnitte: daten([
        abschnitt(1, { name: 'EA 1', sprechgruppen: [BN_BOS] }),
        abschnitt(2, { name: 'EA 2', sprechgruppen: [BN_BOS] }),
      ]),
      einheiten: daten(
        p.ohneZug
          ? []
          : [einheit(10, { name: '1. Zug', abschnitt_id: 1, funkrufname: 'Florian 1/1' })],
      ),
      stellen: daten([
        stelle(5, 'leitstelle', { bezeichnung: 'ILS Musterhausen', kanaele: [[SL_AS, 'geplant']] }),
        stelle(6, 'sonstige', {
          bezeichnung: 'Einheit auf dem Marsch',
          kanaele: [[F314, 'bestehend']],
        }),
      ]),
      skizze: {
        komponenten: p.mitKomponente
          ? [{ id: 3, art: 'repeater', bezeichnung: 'Repeater Nord', sprechgruppen: [F314] }]
          : [],
        verbindungen: [
          verbindung(
            8,
            { art: 'fuehrungsstelle', id: null },
            { art: 'stelle', id: 5 },
            {
              art: 'daten',
              medium: 'leitung',
              status: 'geplant',
            },
          ),
        ],
      },
    }),
    rechte,
  });
}

function aktionenAttrappe() {
  let version = 0;
  const a = {
    verschiebe: vi.fn(
      async (element: string, lage: { x: number; y: number }): Promise<SkizzenLage> => ({
        element,
        x: lage.x,
        y: lage.y,
        breite: null,
        version: ++version,
      }),
    ),
    entferneLage: vi.fn(async () => {}),
    neuAnordnen: vi.fn(async () => {}),
    ordneZu: vi.fn(async () => {}),
    loese: vi.fn(async () => {}),
    legeSprechgruppeAn: vi.fn(),
    aendereSprechgruppe: vi.fn(),
    entferneSprechgruppe: vi.fn(async () => {}),
    legeVerbindungAn: vi.fn(async (von, nach, felder) => ({
      id: 99,
      von,
      nach,
      verkehr: null,
      hinweis: null,
      ...felder,
    })),
    aendereVerbindung: vi.fn(),
    entferneVerbindung: vi.fn(async () => {}),
    legeKomponenteAn: vi.fn(),
    aendereKomponente: vi.fn(),
    entferneKomponente: vi.fn(),
    legeExterneStelleAn: vi.fn(),
    entferneExterneStelle: vi.fn(async () => {}),
    legeBereichAn: vi.fn(),
    aendereBereich: vi.fn(),
    entferneBereich: vi.fn(),
    setzeSchriftfeld: vi.fn(),
    setzeRufname: vi.fn(async (): Promise<string | null> => null),
    setzeVerbindungen: vi.fn(async () => {}),
  } satisfies SkizzenAktionen;
  return a;
}

function bild(
  n: Fernmeldenetz = netz(),
  aktionen: SkizzenAktionen | null = aktionenAttrappe(),
  extra = {},
) {
  const props = { netz: n, aktionen, einsatzbezeichnung: 'Großbrand Musterhausen', ...extra };
  const utils = renderMitProviders(<FernmeldeskizzeBild {...props} />);
  return {
    ...utils,
    aktionen,
    neu: (m: Fernmeldenetz) => utils.rerender(<FernmeldeskizzeBild {...props} netz={m} />),
  };
}

const element = (key: string) =>
  document.querySelector<SVGGElement>(`[data-lfh="skizze-element"][data-key="${key}"]`);
const svg = () => document.querySelector<SVGSVGElement>('[data-lfh="skizze-flaeche"] svg')!;

describe('FernmeldeskizzeBild · Bezeichnung der Führungsstelle (LFH-1181)', () => {
  it('steht im Kasten „Einsatzleitung“ zwischen Überschrift und Rufname', () => {
    const n = netz();
    const fsStelle = n.stellen.find((s) => s.key === 'fs')!;
    bild({
      ...n,
      stellen: n.stellen.map((s) =>
        s.key === 'fs'
          ? ({ ...fsStelle, zusatz: 'TEL Rathaus', rufname: 'Florian 10/1' } as typeof s)
          : s,
      ),
    });
    const texte = [...element('fs')!.querySelectorAll('text')].map((t) => t.textContent);
    const i = (t: string) => texte.findIndex((x) => x?.includes(t));
    expect(i('Einsatzleitung')).toBeGreaterThanOrEqual(0);
    expect(i('TEL Rathaus')).toBeGreaterThan(i('Einsatzleitung'));
    expect(i('Florian 10/1')).toBeGreaterThan(i('TEL Rathaus'));
  });
});
/** Tritt das Element zurück? Die Deckkraft trägt sein Bild, die Gruppe nur die Marke. */
const zurueck = (key: string) => element(key)?.hasAttribute('data-zurueck') ?? false;
/** Deckkraft, mit der ein Teil der Skizze steht: Produkt der `opacity` bis zum `svg`. */
function deckkraft(teil: Element): number {
  let d = 1;
  for (let e: Element | null = teil; e && e.tagName !== 'svg'; e = e.parentElement) {
    const o = e.getAttribute('opacity');
    if (o != null) d *= Number(o);
  }
  return d;
}
const status = () => document.querySelector<HTMLElement>('[data-lfh="skizze-status"]')!;
const paneel = () => document.querySelector<HTMLElement>('[data-lfh="skizze-paneel"]')!;

/** Fokus über Tab bis zum Element, wie eine Person ohne Zeiger. */
async function tabBis(user: ReturnType<typeof userEvent.setup>, key: string) {
  act(() => element('fs')!.focus());
  for (let i = 0; i < 30 && document.activeElement !== element(key); i += 1) {
    await user.keyboard('{Tab}');
  }
  expect(document.activeElement).toBe(element(key));
}

// ── Zeiger in Skizzeneinheiten ───────────────────────────────────────────────────────────────

const FLAECHE = { left: 0, top: 0, right: 960, bottom: 540, width: 960, height: 540, x: 0, y: 0 };
let altesRechteck: PropertyDescriptor | undefined;
beforeEach(() => {
  altesRechteck = Object.getOwnPropertyDescriptor(SVGSVGElement.prototype, 'getBoundingClientRect');
  Object.defineProperty(SVGSVGElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ ...FLAECHE, toJSON: () => FLAECHE }),
  });
});
afterEach(() => {
  if (altesRechteck)
    Object.defineProperty(SVGSVGElement.prototype, 'getBoundingClientRect', altesRechteck);
  else
    delete (SVGSVGElement.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
});

/** Skizzenpunkt → Bildschirmpunkt über die gezeigte `viewBox`. */
function amSchirm(p: { x: number; y: number }) {
  const [x, y, w] = svg().getAttribute('viewBox')!.split(' ').map(Number);
  const skala = FLAECHE.width / w;
  return { clientX: (p.x - x) * skala, clientY: (p.y - y) * skala };
}

const ZEIGER = { isPrimary: true, button: 0, pointerId: 1, pointerType: 'mouse' };

function ziehe(ziel: Element, von: { x: number; y: number }, nach: { x: number; y: number }) {
  fireEvent.pointerDown(ziel, { ...ZEIGER, ...amSchirm(von) });
  act(() => {
    fireEvent.pointerMove(document, { ...ZEIGER, ...amSchirm({ x: von.x + 20, y: von.y + 20 }) });
  });
  act(() => {
    fireEvent.pointerMove(document, { ...ZEIGER, ...amSchirm(nach) });
  });
  act(() => {
    fireEvent.pointerUp(document, { ...ZEIGER, ...amSchirm(nach) });
  });
}

function plaetze(n: Fernmeldenetz) {
  return layoutFernmeldenetz(n).plaetze;
}

// ── Darstellung ──────────────────────────────────────────────────────────────────────────────

describe('Fernmeldeskizze — Darstellung (2.5, 4.2)', () => {
  it('Schriftfeld ohne Angaben: Titel, kein VS-Vermerk, „—“ bei Gültig ab und gez.', () => {
    bild();
    const sf = element('schriftfeld')!;
    const text = sf.textContent ?? '';
    expect(text.replace(/\s+/g, '')).toContain(
      'TaktischeFernmeldeskizzefürdenEinsatz‚GroßbrandMusterhausen‘',
    );
    expect(text).not.toContain('VS');
    expect(text).toMatch(/Gültig ab\s*—/);
    expect(text).toMatch(/gez\.\s*—/);
  });

  it('Gültig ab setzen: das Schriftfeld zeigt die DTG am Bildschirm wie im Druck', () => {
    const mitGueltig = () => {
      const n = netz();
      return { ...n, schriftfeld: { ...n.schriftfeld!, gueltig_ab: '2026-10-04T16:00:00Z' } };
    };
    const erwartet = zeitpunkt('2026-10-04T16:00:00Z', DEFAULT_KONVENTIONEN);
    const { unmount } = bild(mitGueltig());
    expect(element('schriftfeld')!.textContent).toContain(erwartet);
    unmount();
    bild(mitGueltig(), aktionenAttrappe(), { druckt: true });
    expect(document.querySelector('[data-teil="schriftfeld"]')!.textContent).toContain(erwartet);
  });

  it('Schriftfeld im Paneel: Herausgeber ändern schreibt nur dieses Feld', async () => {
    const user = userEvent.setup();
    const aktionen = aktionenAttrappe();
    aktionen.setzeSchriftfeld.mockResolvedValue({ ...netz().schriftfeld!, herausgeber: 'S6' });
    bild(netz(), aktionen);
    await user.click(element('schriftfeld')!);
    expect(within(paneel()).getByText('Vorgabe: Großbrand Musterhausen')).toBeInTheDocument();
    await user.click(within(paneel()).getByRole('button', { name: 'Herausgeber eintragen' }));
    await user.type(within(paneel()).getByRole('textbox', { name: 'Herausgeber' }), 'S6{Enter}');
    await waitFor(() =>
      expect(aktionen.setzeSchriftfeld).toHaveBeenCalledWith({ herausgeber: 'S6' }),
    );
  });

  it('LLH-1077: „gez. DTG“ ist eine Ereigniszeit — „1430“ + Enter am Mittag gilt gestern', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    // 12:00 Ortszeit (Anzeigezone = Prozesszone): gezeichnet wird nie in der Zukunft, 14:30 war
    // also gestern; ohne Feldart fiele es auf heute.
    vi.setSystemTime(dayjs('2026-10-04 12:00').toDate());
    try {
      const user = userEvent.setup();
      const aktionen = aktionenAttrappe();
      aktionen.setzeSchriftfeld.mockResolvedValue({ ...netz().schriftfeld! });
      bild(netz(), aktionen);
      await user.click(element('schriftfeld')!);
      await user.click(within(paneel()).getByRole('button', { name: 'gez. DTG eintragen' }));
      await tippeZeit(user, within(paneel()).getByRole('textbox', { name: 'gez. DTG' }), '1430');
      await waitFor(() =>
        expect(aktionen.setzeSchriftfeld).toHaveBeenCalledWith({
          gez_at: dayjs('2026-10-03 14:30').utc().format('YYYY-MM-DD HH:mm:ss'),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('„gez. DTG“ in der Zukunft fragt einmal nach und speichert beim zweiten Druck (LLH-2468)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(dayjs('2026-10-04 12:00').toDate());
    try {
      const user = userEvent.setup();
      const aktionen = aktionenAttrappe();
      aktionen.setzeSchriftfeld.mockResolvedValue({ ...netz().schriftfeld! });
      bild(netz(), aktionen);
      await user.click(element('schriftfeld')!);
      await user.click(within(paneel()).getByRole('button', { name: 'gez. DTG eintragen' }));
      const feld = within(paneel()).getByRole('textbox', { name: 'gez. DTG' });
      const spaeter = dayjs().add(30, 'minute');
      await user.type(feld, `${spaeter.format('YYYY-MM-DD HH:mm')}{Tab}`);
      expect(
        await within(paneel()).findByText('„gez. DTG“ liegt 30 min in der Zukunft'),
      ).toBeInTheDocument();
      expect(within(paneel()).queryByText('in 30 min')).not.toBeInTheDocument();
      await user.click(within(paneel()).getByRole('button', { name: 'gez. DTG speichern' }));
      const trotzdem = await within(paneel()).findByRole('button', {
        name: 'gez. DTG trotzdem speichern',
      });
      expect(aktionen.setzeSchriftfeld).not.toHaveBeenCalled();
      await user.click(trotzdem);
      await waitFor(() =>
        expect(aktionen.setzeSchriftfeld).toHaveBeenCalledWith({
          gez_at: spaeter.second(0).utc().format('YYYY-MM-DD HH:mm:ss'),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('„Gültig ab“ in der Zukunft ist eine Planungszeit: keine Rückfrage (LLH-2468)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(dayjs('2026-10-04 12:00').toDate());
    try {
      const user = userEvent.setup();
      const aktionen = aktionenAttrappe();
      aktionen.setzeSchriftfeld.mockResolvedValue({ ...netz().schriftfeld! });
      bild(netz(), aktionen);
      await user.click(element('schriftfeld')!);
      await user.click(within(paneel()).getByRole('button', { name: 'Gültig ab eintragen' }));
      const spaeter = dayjs().add(1, 'day');
      await user.type(
        within(paneel()).getByRole('textbox', { name: 'Gültig ab' }),
        `${spaeter.format('YYYY-MM-DD HH:mm')}{Tab}`,
      );
      await user.click(within(paneel()).getByRole('button', { name: 'Gültig ab speichern' }));
      await waitFor(() =>
        expect(aktionen.setzeSchriftfeld).toHaveBeenCalledWith({
          gueltig_ab: spaeter.second(0).utc().format('YYYY-MM-DD HH:mm:ss'),
        }),
      );
      expect(within(paneel()).queryByText(/liegt .* in der Zukunft/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Rufname im Paneel: im Datensatz der Stelle gespeichert', async () => {
    const user = userEvent.setup();
    const { aktionen } = bild();
    await user.click(element('eh-10')!);
    await user.click(within(paneel()).getByRole('button', { name: 'Rufname bearbeiten' }));
    const feld = within(paneel()).getByRole('textbox', { name: 'Rufname' });
    await user.clear(feld);
    await user.type(feld, 'Florian Musterstadt 1/1{Enter}');
    await waitFor(() =>
      // Der Wert beim Öffnen geht als Altwert mit (Feld-CAS, LLH-1945).
      expect(aktionen!.setzeRufname).toHaveBeenCalledWith(
        'eh-10',
        'Florian Musterstadt 1/1',
        'Florian 1/1',
      ),
    );
  });

  // Feld-CAS (LLH-1945): Escape in der Rückfrage „Zwischenzeitlich geändert“ lässt die Eingabe
  // offen; nichts ist gescheitert, nichts steht am Element, nichts liegt auf dem Rückgängig-Stapel.
  it('Rufname: verfällt die Handlung in der Rückfrage, bleibt die Eingabe offen', async () => {
    const user = userEvent.setup();
    const aktionen = aktionenAttrappe();
    vi.mocked(aktionen.setzeRufname).mockRejectedValueOnce(new HandlungVerfallen(OFFEN_LASSEN));
    bild(netz(), aktionen);
    await user.click(element('eh-10')!);
    await user.click(within(paneel()).getByRole('button', { name: 'Rufname bearbeiten' }));
    const feld = within(paneel()).getByRole('textbox', { name: 'Rufname' });
    await user.clear(feld);
    await user.type(feld, 'Florian Musterstadt 1/1{Enter}');
    await waitFor(() => expect(aktionen.setzeRufname).toHaveBeenCalledTimes(1));
    expect(within(paneel()).getByRole('textbox', { name: 'Rufname' })).toHaveValue(
      'Florian Musterstadt 1/1',
    );
    expect(within(paneel()).queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Rückgängig/ })).toBeDisabled();
  });

  it('Geplante Datenverbindung: glatt, gestrichelt, mit Zeichen für Daten und dem Wort „geplant“', () => {
    bild();
    const vb = element('vb-8')!;
    // Gestrichelt: die Linie besteht aus einzelnen Strichen (`commsLink` des Pakets).
    expect(vb.querySelectorAll('[data-teil="linie"] polyline').length).toBeGreaterThan(1);
    expect(vb.querySelector('[data-teil="funk"]')).toBeNull();
    expect(vb.querySelector('[data-teil="art"]')).not.toBeNull();
    expect(within(vb as unknown as HTMLElement).getAllByText('geplant').length).toBeGreaterThan(0);
  });

  it('Langer Rufname bricht im Platz der Einheit um und wird nicht gekürzt (Messung 1.1)', () => {
    const lang = 'Florian Musterstadt-Nord 12/34';
    const n = netz();
    bild({
      ...n,
      stellen: n.stellen.map((s) => (s.key === 'eh-10' ? { ...s, rufname: lang } : s)),
    });
    const ruf = [...element('eh-10')!.querySelectorAll('text')].find(
      (t) => t.textContent?.replace(/\s+/g, '') === lang.replace(/\s+/g, ''),
    );
    expect(ruf, 'Rufname-Text').toBeDefined();
    const zeilen = [...ruf!.querySelectorAll('tspan')].map((t) => t.textContent ?? '');
    expect(zeilen.length).toBeGreaterThan(1);
    expect(zeilen.join(' ')).toBe(lang);
    for (const z of zeilen)
      expect(schaetzeTextbreite(z, NAME_SCHRIFT)).toBeLessThanOrEqual(EINHEIT_BREITE);
  });

  // Prüfliste Kriterium 5 (e2e `fernmeldeskizze.spec.ts`): zurückgenommen (Deckkraft 0,6) hielt
  // „kein Rufname“ in `gedaempft` nur 3,35 : 1. Das Wort trägt die Unterscheidung, die Farbe ist
  // die des Textes, der mit der Deckkraft das Ziel der Textstufen hält (`zurueckKontrast.test.ts`).
  it('„kein Rufname“ steht in Textfarbe, damit es zurückgenommen lesbar bleibt', () => {
    const n = netz();
    bild({
      ...n,
      stellen: n.stellen.map((s) => (s.key === 'eh-10' ? { ...s, rufname: null } : s)),
    });
    const ohne = [...element('eh-10')!.querySelectorAll('text')].find(
      (t) => t.textContent === 'kein Rufname',
    );
    expect(ohne, '„kein Rufname“ steht da').toBeDefined();
    expect(ohne!.getAttribute('fill')).toBe('currentColor');
  });

  it('Lücke am Element als Wort: die Einheit ohne Sprechgruppe trägt „keine Sprechgruppe“', () => {
    bild();
    expect(element('eh-10')!.textContent).toContain('keine Sprechgruppe');
    expect(element('eh-10')!.getAttribute('aria-label')).toContain('keine Sprechgruppe');
  });

  it('Einheit (LLH-2603): „kein Rufname“ im Feld des Rufnamens, Sprechgruppe und Telefon je eine Zeile', () => {
    const n = baueFernmeldenetz({
      ...quellen({
        abschnitte: daten([abschnitt(1, { name: 'EA 1', sprechgruppen: [BN_BOS] })]),
        einheiten: daten([einheit(10, { name: '1. Zug', abschnitt_id: 1 })]),
      }),
      rechte: ALLE,
    });
    bild(n);
    const zug = element('eh-10')!;
    const feld = zug.querySelector('[data-teil="luecke-feld"] > text');
    expect(feld?.textContent).toBe('kein Rufname');
    expect(zug.querySelector('[data-teil="luecke-feld"]')).toHaveAttribute(
      'data-luecke',
      'eh-10:ohne-funkrufname',
    );
    // Je Lücke ein Feld mit gestricheltem Rahmen, übereinander.
    const felder = [...zug.querySelectorAll<SVGGElement>('[data-teil="luecke"]')];
    expect(felder.map((f) => f.querySelector(':scope > text')?.textContent)).toEqual([
      'keine Sprechgruppe',
      'kein Telefon',
    ]);
    expect(felder.map((f) => f.dataset.luecke)).toEqual([
      'eh-10:ohne-sprechgruppe',
      'eh-10:ohne-telefon',
    ]);
    const ys = felder.map((f) => Number(f.querySelector(':scope > text')!.getAttribute('y')));
    expect(ys[1]).toBeGreaterThan(ys[0]);
    for (const f of felder) {
      expect(f.querySelector('[data-teil="lueckenrahmen"]')).toHaveAttribute(
        'stroke-dasharray',
        '3 2',
      );
    }
    // Das Wort steht einmal: keine neutrale Rufnamen-Zeile daneben.
    const texte = [...zug.querySelectorAll('[data-teil="stelle"] text')].map((t) => t.textContent);
    expect(texte).not.toContain('kein Rufname');
  });

  it('Wer hört mit? Ein Klick auf die Schiene hebt sie und ihre Teilnehmer hervor, der Rest tritt zurück', async () => {
    const user = userEvent.setup();
    bild();
    await user.click(element('sg-1')!);
    expect(element('sg-1')!.getAttribute('aria-pressed')).toBe('true');
    expect(zurueck('sg-1')).toBe(false);
    expect(zurueck('ab-1')).toBe(false);
    expect(zurueck('fs')).toBe(false);
    expect(zurueck('eh-10')).toBe(true);
    expect(zurueck('ks-6')).toBe(true);
    // Hervorgehoben über die Strichstärke, nicht nur über Farbe.
    const linie = element('sg-1')!.querySelector('[data-teil="schiene"]')!;
    expect(Number(linie.getAttribute('stroke-width'))).toBe(STRICH_HERVORGEHOBEN);
  });

  // Prüfliste O1: mit der Deckkraft 0,6 hielt das Lückenwort in `achtungText` im hellen Modus nur
  // 3,20 : 1. Lücke und Meldung sind die kritische Anzeige des Elements (Kriterium 9) und treten
  // nicht mit zurück; der Kontrast ist in `zurueckKontrast.test.ts` gerechnet.
  it('zurückgenommen: Name und Zeichen treten zurück, Lückenwort und Marke nicht', async () => {
    const user = userEvent.setup();
    bild();
    await user.click(element('sg-1')!);
    expect(zurueck('eh-10')).toBe(true);
    const texte = [...element('eh-10')!.querySelectorAll('text')];
    const name = texte.find((t) => t.textContent === '1. Zug');
    const wort = texte.find((t) => t.textContent?.includes('keine Sprechgruppe'));
    expect(name, 'Name steht').toBeDefined();
    expect(wort, 'Lückenwort steht').toBeDefined();
    expect(deckkraft(name!)).toBe(ZURUECK_DECKKRAFT);
    expect(deckkraft(wort!)).toBe(1);
    const marke = wort!.closest('[data-teil="luecke"]')!.querySelector('polygon')!;
    expect(deckkraft(marke)).toBe(1);
  });

  it('Nur Lücken (aus dem Kopf der Pläne): Elemente mit Lücke voll, die übrigen zurückgenommen', () => {
    bild(undefined, undefined, { nurLuecken: true });
    // Der Schalter steht im gemeinsamen Kopf (LLH-2603), nicht mehr in der Ebenenleiste.
    expect(screen.queryByRole('radio', { name: 'Nur Lücken' })).toBeNull();
    expect(zurueck('eh-10')).toBe(false);
    // „DMO 314_F*“ hat nur einen Teilnehmer: Schiene und Stelle bleiben voll.
    expect(zurueck('sg-2')).toBe(false);
    expect(zurueck('ks-6')).toBe(false);
    expect(zurueck('ab-2')).toBe(true);
    expect(zurueck('schriftfeld')).toBe(false);
  });

  it('Ausschnitt (LLH-2603): Elemente außerhalb treten zurück', () => {
    bild(undefined, undefined, {
      ausschnitt: new Set(['fs', 'ab-1', 'eh-10', 'sg-1', 'ks-5', 'ks-6']),
    });
    expect(zurueck('ab-1')).toBe(false);
    expect(zurueck('eh-10')).toBe(false);
    expect(zurueck('ab-2')).toBe(true);
    expect(zurueck('schriftfeld')).toBe(false);
  });

  it('Zoomen ohne Ziehen: zweimal „+“ vergrößert, „Einpassen“ passt wieder ein', async () => {
    const user = userEvent.setup();
    bild();
    const breite = () => Number(svg().getAttribute('viewBox')!.split(' ')[2]);
    const eingepasst = breite();
    await user.click(screen.getByRole('button', { name: 'Vergrößern' }));
    await user.click(screen.getByRole('button', { name: 'Vergrößern' }));
    expect(breite()).toBeCloseTo(eingepasst / 1.25 ** 2, 1);
    await user.click(screen.getByRole('button', { name: /Einpassen/ }));
    expect(breite()).toBeCloseTo(eingepasst, 5);
  });

  it('Fokus nie verdeckt: gezoomt holt der Fokus das Element in den sichtbaren Ausschnitt', async () => {
    const user = userEvent.setup();
    bild();
    for (let i = 0; i < 4; i += 1) {
      await user.click(screen.getByRole('button', { name: 'Vergrößern' }));
    }
    const vorher = svg().getAttribute('viewBox');
    act(() => element('schriftfeld')!.focus());
    expect(svg().getAttribute('viewBox')).not.toBe(vorher);
  });

  it('Trefferflächen: dünne Linien und Schienen treffen am Schirm mindestens 24 px breit', () => {
    bild();
    // Die viewBox ist auf zwei Stellen gerundet: 24 px kommen als 23,99996 an.
    const [, , w] = svg().getAttribute('viewBox')!.split(' ').map(Number);
    const skala = FLAECHE.width / w;
    const vb = element('vb-8')!.querySelector('line[stroke="transparent"]')!;
    const stich = element('sg-2~ks-6')!.querySelector('polyline[stroke="transparent"]')!;
    const schiene = element('sg-1')!.querySelector('rect[fill="transparent"]')!;
    expect(Number(vb.getAttribute('stroke-width')) * skala).toBeGreaterThan(23.99);
    expect(Number(stich.getAttribute('stroke-width')) * skala).toBeGreaterThan(23.99);
    expect(Number(schiene.getAttribute('height')) * skala).toBeGreaterThan(23.99);
  });

  it('Wahl von außen (Sprung im Kopf der Pläne) wählt das Element in der Skizze', () => {
    bild(netz(), aktionenAttrappe(), { gewaehlt: 'eh-10' });
    expect(element('eh-10')!.getAttribute('aria-pressed')).toBe('true');
    expect(element('eh-10')!.getAttribute('tabindex')).toBe('0');
    expect(within(paneel()).getByRole('heading', { name: '1. Zug' })).toBeInTheDocument();
  });

  it('Druck: ohne Bedienung, Hervorhebung und Filter; die viewBox umfasst die ganze Skizze', () => {
    bild(netz(), aktionenAttrappe(), { druckt: true, gewaehlt: 'sg-1' });
    expect(document.querySelector('[data-lfh="skizze-werkzeugleiste"]')).toBeNull();
    expect(document.querySelector('[data-lfh="skizze-paneel"]')).toBeNull();
    expect(svg().getAttribute('viewBox')).toMatch(/^0 0 \d+(\.\d+)? \d+(\.\d+)?$/);
    expect(document.querySelectorAll('[opacity]').length).toBe(0);
    expect(document.querySelectorAll('[data-lfh="skizze-element"]').length).toBe(0);
    // Unsichtbare Trefferflächen gehören nicht in den Druck: Firefox zählt den Strich in die
    // Box eines Elements, eine breite Trefferlinie ragte so aus dem Blatt.
    expect(svg().querySelectorAll('[stroke="transparent"], [fill="transparent"]').length).toBe(0);
  });

  // LFH-1029: Führungsmittel und Funktionen stehen im Kasten, mit Wort und Titel, am Schirm wie
  // im Druck, und der Kasten fasst sie.
  const mitAusstattung = () =>
    baueFernmeldenetz({
      ...quellen({
        abschnitte: daten([abschnitt(1, { name: 'EA 1', leiter_id: 5, leiter_name: 'Erika' })]),
        einheiten: daten([einheit(10, { name: '1. Zug', abschnitt_id: 1 })]),
        fahrzeuge: daten([fahrzeug(100, { einheit_id: 10, fahrzeugtyp: 'ELW 1' })]),
      }),
      rechte: ALLE,
    });

  it('Ausstattung im Kasten: Zeichen mit Wort und Titel, innerhalb des Kastens, ohne Namen', () => {
    bild(mitAusstattung());
    const kasten = element('ab-1')!.querySelector('[data-teil="kasten"]')!;
    const unten = Number(kasten.getAttribute('y')) + Number(kasten.getAttribute('height'));
    for (const [schluessel, wort, titel] of [
      ['eal', 'EAL', 'Einsatzabschnittsleitung'],
      ['fz-100', 'ELW 1', 'ELW 1 · Fahrzeug 100'],
    ]) {
      const g = element('ab-1')!.querySelector(`[data-ausstattung="${schluessel}"]`)!;
      expect(g, schluessel).not.toBeNull();
      expect(g.querySelector('title')?.textContent).toBe(titel);
      const text = g.querySelector(':scope > text')!;
      expect(text.textContent).toBe(wort);
      expect(Number(text.getAttribute('y'))).toBeLessThan(unten);
      expect(g.querySelector('svg'), `${schluessel}: Zeichen`).not.toBeNull();
    }
    expect(element('ab-1')!.textContent).not.toContain('Erika');
  });

  it('Ausstattung im Druck: dieselben Zeichen ohne Bedienung', () => {
    bild(mitAusstattung(), aktionenAttrappe(), { druckt: true });
    expect(document.querySelector('[data-ausstattung="eal"]')).not.toBeNull();
    expect(document.querySelector('[data-ausstattung="fz-100"]')?.textContent).toContain('ELW 1');
  });

  it('ohne Abschnitte keine Fläche, nur der Grund', () => {
    const n = baueFernmeldenetz({
      ...quellen({ abschnitte: { zustand: 'gesperrt', daten: [] } }),
      rechte: ALLE,
    });
    bild(n);
    expect(
      screen.getByText(/Keine Skizze darstellbar — Abschnitte: nicht freigegeben/),
    ).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="skizze-flaeche"]')).toBeNull();
  });
});

// ── Bearbeiten ───────────────────────────────────────────────────────────────────────────────

describe('Fernmeldeskizze — Bearbeiten ohne Zeiger (5.3, 6.3, 6.4)', () => {
  it('Zuordnen mit der Tastatur: Tab bis „1. Zug“, V, „314“ suchen, Enter', async () => {
    const user = userEvent.setup();
    const { aktionen } = bild();
    await tabBis(user, 'eh-10');
    await user.keyboard('v');
    const suche = await screen.findByRole('combobox', { name: 'Sprechgruppe oder Stelle suchen' });
    await user.type(suche, '314');
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('DMO 314_F*');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(aktionen!.ordneZu).toHaveBeenCalledWith('eh-10', 2, undefined));
  });

  it('Verschieben mit Pfeiltasten: zweimal Pfeil rechts, zwei Rasterfelder, mit der Version der ersten Antwort', async () => {
    const user = userEvent.setup();
    const n = netz();
    const p = plaetze(n).get('ab-1')!;
    const { aktionen } = bild(n);
    act(() => element('ab-1')!.focus());
    await user.keyboard('{ArrowRight}{ArrowRight}');
    await waitFor(() => expect(aktionen!.verschiebe).toHaveBeenCalledTimes(2));
    expect(aktionen!.verschiebe).toHaveBeenNthCalledWith(
      1,
      'ab-1',
      { x: p.x + RASTER, y: p.y },
      null,
    );
    expect(aktionen!.verschiebe).toHaveBeenNthCalledWith(
      2,
      'ab-1',
      { x: p.x + 2 * RASTER, y: p.y },
      1,
    );
    expect(document.activeElement).toBe(element('ab-1'));
  });

  it('ein zweiter Pfeil wartet auf die Antwort des ersten, statt mit altem Stand ein 409 zu holen', async () => {
    const user = userEvent.setup();
    const n = netz();
    const p = plaetze(n).get('ab-1')!;
    const aktionen = aktionenAttrappe();
    let antworte: (l: SkizzenLage) => void = () => {};
    aktionen.verschiebe.mockImplementationOnce(
      () => new Promise<SkizzenLage>((r) => (antworte = r)),
    );
    bild(n, aktionen);
    act(() => element('ab-1')!.focus());
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(aktionen.verschiebe).toHaveBeenCalledTimes(1);
    expect(status()).toHaveTextContent('Verschieben von EA 1 …');
    // Die neue Lage steht schon im Bild, bevor der Server antwortet.
    expect(element('ab-1')!.querySelector('rect')!.getAttribute('x')).toBe(
      String(p.x + 2 * RASTER),
    );
    await act(async () =>
      antworte({ element: 'ab-1', x: p.x + RASTER, y: p.y, breite: null, version: 7 }),
    );
    await waitFor(() => expect(aktionen.verschiebe).toHaveBeenCalledTimes(2));
    expect(aktionen.verschiebe).toHaveBeenLastCalledWith(
      'ab-1',
      { x: p.x + 2 * RASTER, y: p.y },
      7,
    );
  });

  it('Enter öffnet das Eigenschaftspaneel des Elements, mit „zum Datensatz“', async () => {
    const user = userEvent.setup();
    bild();
    act(() => element('ab-1')!.focus());
    await user.keyboard('{Enter}');
    const titel = within(paneel()).getByRole('heading', { name: 'EA 1' });
    await waitFor(() => expect(document.activeElement).toBe(titel));
    expect(within(paneel()).getByRole('link', { name: /zum Datensatz/ })).toHaveAttribute(
      'data-lfh',
      'inspector-sprung',
    );
  });

  it('externe Stelle: der Weg zum Pflegeort ist ein Sprung, kein Hinweissatz', async () => {
    const user = userEvent.setup();
    bild();
    act(() => element('ks-6')!.focus());
    await user.keyboard('{Enter}');
    expect(within(paneel()).getByRole('link', { name: /zum Kommunikationsplan/ })).toHaveAttribute(
      'data-lfh',
      'inspector-sprung',
    );
    expect(paneel().textContent).not.toContain('gepflegt im');
  });

  it('externe Stelle: das Kontextmenü nennt denselben Sprung wie das Paneel', async () => {
    bild();
    fireEvent.contextMenu(element('ks-6')!, { clientX: 100, clientY: 100 });
    expect(
      await screen.findByRole('menuitem', { name: /zum Kommunikationsplan/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /zum Datensatz/ })).toBeNull();
  });

  it('die Fläche nennt Hilfstechnik ihre Tasten, auch Pfeile und Rückgängig', () => {
    bild();
    const kuerzel = document
      .querySelector('[aria-roledescription="Zeichenfläche"]')!
      .getAttribute('aria-keyshortcuts')!
      .split(' ');
    for (const k of ['Enter', 'V', 'Delete', 'ArrowUp', 'Shift+F10', 'Control+Z', '0']) {
      expect(kuerzel).toContain(k);
    }
  });

  it('ohne Wahl: „Kein Element gewählt“ und ein Knopf zum Schriftfeld statt einer Anleitung', async () => {
    const user = userEvent.setup();
    bild();
    const leer = paneel().querySelector<HTMLElement>('[data-lfh="skizze-paneel-leer"]')!;
    expect(leer).toHaveTextContent(/^Kein Element gewählt/);
    expect(leer.textContent).not.toMatch(/Klick|Tippen|Tab/);
    await user.click(within(paneel()).getByRole('button', { name: 'Schriftfeld wählen' }));
    expect(within(paneel()).getByRole('heading', { name: 'Schriftfeld' })).toBeInTheDocument();
  });

  it('„zum Datensatz“ trägt die Trefffläche der Stab-Ziele (Gate 3: sonst 15 px hoch)', async () => {
    const user = userEvent.setup();
    bild();
    act(() => element('ab-1')!.focus());
    await user.keyboard('{Enter}');
    const sprung = within(paneel()).getByRole('link', { name: /zum Datensatz/ });
    expect(sprung.style.display).toBe('inline-flex');
    expect(parseFloat(sprung.style.minHeight)).toBeGreaterThanOrEqual(24);
  });

  it('Zuordnung zurücknehmen: Strg+Z löst die eben gesetzte Zuordnung, Strg+Y setzt sie wieder', async () => {
    const user = userEvent.setup();
    const { aktionen } = bild();
    await tabBis(user, 'eh-10');
    await user.keyboard('v');
    await user.type(await screen.findByRole('combobox'), '314{Enter}');
    await waitFor(() => expect(aktionen!.ordneZu).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(document.activeElement).toBe(element('eh-10')));
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(aktionen!.loese).toHaveBeenCalledWith('eh-10', 2));
    await user.keyboard('{Control>}y{/Control}');
    await waitFor(() => expect(aktionen!.ordneZu).toHaveBeenCalledTimes(2));
  });

  it('„Verbinden mit …“ legt an: erst die Betriebsart, dann anlegen und zuordnen; Strg+Z löst nur die Zuordnung', async () => {
    const user = userEvent.setup();
    const aktionen = aktionenAttrappe();
    aktionen.legeSprechgruppeAn.mockResolvedValue(sg(9, 'DMO', '606', true));
    bild(netz(), aktionen);
    await tabBis(user, 'eh-10');
    await user.keyboard('v');
    await user.type(await screen.findByRole('combobox'), '606{Enter}');
    const dialog = await screen.findByRole('dialog');
    // Der Betriebsart-Schritt: noch nichts angelegt, das Feld hat den Fokus, TMO ist vorgewählt.
    expect(within(dialog).getByRole('combobox', { name: 'Betriebsart' })).toHaveFocus();
    expect(within(dialog).getByRole('option', { name: 'TMO' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(aktionen.legeSprechgruppeAn).not.toHaveBeenCalled();
    await user.keyboard('{ArrowDown}');
    expect(within(dialog).getByRole('option', { name: 'DMO' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('{Enter}');
    await waitFor(() => expect(aktionen.legeSprechgruppeAn).toHaveBeenCalledWith('606', 'DMO'));
    await waitFor(() => expect(aktionen.ordneZu).toHaveBeenCalledWith('eh-10', 9, undefined));
    expect(aktionen.legeSprechgruppeAn.mock.invocationCallOrder[0]).toBeLessThan(
      aktionen.ordneZu.mock.invocationCallOrder[0],
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(element('eh-10')));
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(aktionen.loese).toHaveBeenCalledWith('eh-10', 9));
    expect(aktionen.entferneSprechgruppe).not.toHaveBeenCalled();
  });

  it('„Verbinden mit …“ legt an: ein Scheitern des Anlegens steht im Dialog und ordnet nichts zu', async () => {
    const user = userEvent.setup();
    const aktionen = aktionenAttrappe();
    aktionen.legeSprechgruppeAn.mockRejectedValue(new ApiError(409, 'Gibt es schon', {}));
    bild(netz(), aktionen);
    await tabBis(user, 'eh-10');
    await user.keyboard('v');
    await user.type(await screen.findByRole('combobox'), '606{Enter}');
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('option', { name: 'TMO' }),
    );
    await waitFor(() => expect(aktionen.legeSprechgruppeAn).toHaveBeenCalledWith('606', 'TMO'));
    expect(aktionen.ordneZu).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Datensatz inzwischen gelöscht: Rückgängig meldet, dass er nicht mehr besteht', async () => {
    const user = userEvent.setup();
    const { aktionen, neu } = bild();
    await tabBis(user, 'eh-10');
    await user.keyboard('v');
    await user.type(await screen.findByRole('combobox'), '314{Enter}');
    await waitFor(() => expect(aktionen!.ordneZu).toHaveBeenCalledTimes(1));
    (aktionen!.loese as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new ApiError(404, 'weg'));
    neu(netz(ALLE, { ohneZug: true }));
    await user.click(screen.getByRole('button', { name: /Rückgängig/ }));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'Rückgängig nicht möglich: Zuordnung DMO 314_F* an 1. Zug — besteht nicht mehr',
      ),
    );
    expect(aktionen!.ordneZu).toHaveBeenCalledTimes(1);
  });

  // Prüfliste O4 (Kriterium 11): eine Meldung am Element lässt sich quittieren und kommt nicht
  // aufs Blatt.
  async function meldungAnEa1() {
    const user = userEvent.setup();
    const aktionen = aktionenAttrappe();
    aktionen.verschiebe.mockRejectedValueOnce(new ApiError(409, 'Versionskonflikt'));
    const props = { netz: netz(), aktionen, einsatzbezeichnung: 'Großbrand Musterhausen' };
    const utils = renderMitProviders(<FernmeldeskizzeBild {...props} />);
    act(() => element('ab-1')!.focus());
    await user.keyboard('{ArrowRight}');
    await waitFor(() => expect(element('ab-1')!.textContent).toContain(VERSCHOBEN_MELDUNG));
    expect(element('ab-1')!.querySelector('[data-teil="meldung"]')).not.toBeNull();
    expect(within(paneel()).getByText(VERSCHOBEN_MELDUNG)).toBeInTheDocument();
    return { user, props, ...utils };
  }

  it('Meldung am Element: Escape quittiert sie, ein zweites Escape wählt ab', async () => {
    const { user } = await meldungAnEa1();
    expect(document.activeElement).toBe(element('ab-1'));
    await user.keyboard('{Escape}');
    expect(element('ab-1')!.textContent).not.toContain(VERSCHOBEN_MELDUNG);
    expect(element('ab-1')!.getAttribute('aria-label')).not.toContain(VERSCHOBEN_MELDUNG);
    expect(document.querySelector('[data-lfh="skizze-meldung"]')).toBeNull();
    expect(status()).not.toHaveTextContent(VERSCHOBEN_MELDUNG);
    expect(element('ab-1')!.getAttribute('aria-pressed')).toBe('true');
    await user.keyboard('{Escape}');
    expect(element('ab-1')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('Meldung am Element: „Quittieren“ im Paneel nimmt sie von Fläche und Paneel', async () => {
    const { user } = await meldungAnEa1();
    await user.click(within(paneel()).getByRole('button', { name: 'Meldung quittieren' }));
    expect(element('ab-1')!.textContent).not.toContain(VERSCHOBEN_MELDUNG);
    expect(document.querySelector('[data-lfh="skizze-meldung"]')).toBeNull();
    expect(element('ab-1')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('Meldung am Element kommt nicht aufs Blatt', async () => {
    const { props, rerender } = await meldungAnEa1();
    rerender(<FernmeldeskizzeBild {...props} druckt />);
    expect(svg().textContent).not.toContain(VERSCHOBEN_MELDUNG);
    expect(svg().querySelector('[data-teil="meldung"]')).toBeNull();
  });

  // Prüfliste O6 (Kriterium 4): Unumkehrbares fragt nach; Rückgängig legt die Verbindungen einer
  // Komponente nicht neu an.
  it('„‹Komponente› entfernen?“: Entf fragt nach, entfernt wird erst mit „Entfernen“', async () => {
    const user = userEvent.setup();
    const { aktionen } = bild(netz(ALLE, { mitKomponente: true }));
    act(() => element('ko-3')!.focus());
    await user.keyboard('{Delete}');
    const frage = await screen.findByRole('dialog', { name: 'Repeater Nord entfernen?' });
    expect(within(frage).getByText(/Verbindungen sind endgültig weg/)).toBeInTheDocument();
    expect(aktionen!.entferneKomponente).not.toHaveBeenCalled();
    await user.click(within(frage).getByRole('button', { name: 'Entfernen' }));
    await waitFor(() => expect(aktionen!.entferneKomponente).toHaveBeenCalledWith(3));
    expect(aktionen!.entferneKomponente).toHaveBeenCalledTimes(1);
  });

  it('„‹Komponente› entfernen?“: Abbrechen entfernt nichts', async () => {
    const user = userEvent.setup();
    const { aktionen } = bild(netz(ALLE, { mitKomponente: true }));
    act(() => element('ko-3')!.focus());
    await user.keyboard('{Delete}');
    const frage = await screen.findByRole('dialog', { name: 'Repeater Nord entfernen?' });
    await user.click(within(frage).getByRole('button', { name: 'Abbrechen' }));
    expect(aktionen!.entferneKomponente).not.toHaveBeenCalled();
    expect(element('ko-3')).not.toBeNull();
  });

  it('Stichleitung lösen: Entf an der gewählten Stichleitung löst ohne Rückfrage', async () => {
    const user = userEvent.setup();
    const { aktionen } = bild();
    act(() => element('sg-2~ks-6')!.focus());
    await user.keyboard('{Delete}');
    await waitFor(() => expect(aktionen!.loese).toHaveBeenCalledWith('ks-6', 2));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Melder als Übergang über „Verbinden mit …“: EA 2 → „Einheit auf dem Marsch“, Art Melder', async () => {
    const user = userEvent.setup();
    const { aktionen } = bild();
    await user.click(element('ab-2')!);
    await user.click(within(paneel()).getByRole('button', { name: /Verbinden mit/ }));
    await user.type(await screen.findByRole('combobox'), 'Marsch{Enter}');
    await user.click(await screen.findByRole('option', { name: 'Melder' }));
    await waitFor(() =>
      expect(aktionen!.legeVerbindungAn).toHaveBeenCalledWith(
        { art: 'abschnitt', id: 2 },
        { art: 'stelle', id: 6 },
        { art: 'melder', medium: 'leitung', status: 'bestehend' },
      ),
    );
  });

  it('„Verbinden mit …“ nur mit der Tastatur, auch die Art: tippen filtert, Enter übernimmt (LLH-2310)', async () => {
    const user = userEvent.setup();
    const { aktionen } = bild();
    await tabBis(user, 'ab-2');
    await user.keyboard('v');
    await user.keyboard('Marsch{Enter}');
    const dialog = await screen.findByRole('dialog');
    const art = within(dialog).getByRole('combobox', { name: 'Art der Verbindung' });
    // Der Fokus steht nach dem ersten Schritt sofort im Feld der Art.
    await waitFor(() => expect(art).toHaveFocus());
    expect(within(dialog).getAllByRole('option')).toHaveLength(9);
    await user.keyboard('funk');
    expect(
      within(dialog)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Richtfunk']);
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(aktionen!.legeVerbindungAn).toHaveBeenCalledWith(
        { art: 'abschnitt', id: 2 },
        { art: 'stelle', id: 6 },
        { art: 'richtfunk', medium: 'funk', status: 'bestehend' },
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('Artwahl: Pfeile wählen, ohne Treffer tut Enter nichts, Escape geht mit stehender Suche zurück (LLH-2310)', async () => {
    const user = userEvent.setup();
    const { aktionen } = bild();
    await tabBis(user, 'ab-2');
    await user.keyboard('v');
    await user.keyboard('Marsch{Enter}');
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(within(dialog).getByRole('combobox', { name: 'Art der Verbindung' })).toHaveFocus(),
    );
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(within(dialog).getByRole('option', { name: 'Daten' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
    expect(within(dialog).getByRole('option', { name: 'Sonstige' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('xyz');
    expect(within(dialog).queryAllByRole('option')).toHaveLength(0);
    expect(within(dialog).getByText('Keine Art gefunden.')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(aktionen!.legeVerbindungAn).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    const suche = within(screen.getByRole('dialog')).getByRole('combobox', {
      name: 'Sprechgruppe oder Stelle suchen',
    });
    await waitFor(() => expect(suche).toHaveFocus());
    expect(suche).toHaveValue('Marsch');
  });

  it('Kontextmenü über die rechte Maustaste bzw. Langdruck: „Verbinden mit …“ und „zum Datensatz“', async () => {
    bild();
    fireEvent.contextMenu(element('eh-10')!, { clientX: 100, clientY: 100 });
    expect(await screen.findByRole('menuitem', { name: /Verbinden mit/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /zum Datensatz/ })).toBeInTheDocument();
  });

  it('Tastenkürzel stehen am Menüeintrag, nicht als Legende unter dem Bild', async () => {
    const { container } = bild();
    expect(container.querySelector('[data-lfh="skizze-tasten"]')).toBeNull();
    expect(container.textContent).not.toMatch(/Tab wählt|verschieben ·/);
    fireEvent.contextMenu(element('eh-10')!, { clientX: 100, clientY: 100 });
    const verbinden = await screen.findByRole('menuitem', { name: /Verbinden mit/ });
    expect(verbinden).toHaveTextContent('V');
    expect(screen.getByRole('menuitem', { name: /Eigenschaften/ })).toHaveTextContent('Enter');
  });

  it('Langdruck am Tablet öffnet das Kontextmenü', async () => {
    vi.useFakeTimers();
    try {
      bild();
      fireEvent.pointerDown(element('eh-10')!, {
        ...ZEIGER,
        pointerType: 'touch',
        clientX: 50,
        clientY: 50,
      });
      act(() => {
        vi.advanceTimersByTime(600);
      });
      fireEvent.pointerUp(element('eh-10')!, { ...ZEIGER, pointerType: 'touch' });
    } finally {
      vi.useRealTimers();
    }
    expect(await screen.findByRole('menuitem', { name: /Verbinden mit/ })).toBeInTheDocument();
  });
});

describe('Fernmeldeskizze — Ziehen (5.2, 6.2, 7.3)', () => {
  it('Einheit auf die Schiene: Ziehen von „1. Zug“ auf „DMO 314_F*“ ordnet zu', async () => {
    const n = netz();
    const pl = plaetze(n);
    const { aktionen } = bild(n);
    const zug = pl.get('eh-10')!;
    const schiene = pl.get('sg-2')!;
    ziehe(
      element('eh-10')!,
      { x: zug.x + 10, y: zug.y + 10 },
      { x: schiene.x + schiene.breite / 2, y: schienenLinieY(schiene) },
    );
    await waitFor(() => expect(aktionen!.ordneZu).toHaveBeenCalledWith('eh-10', 2, undefined));
    expect(aktionen!.verschiebe).not.toHaveBeenCalled();
  });

  it('frei abgelegt: verschoben auf das Raster', async () => {
    const n = netz();
    const p = plaetze(n).get('ab-1')!;
    const { aktionen } = bild(n);
    ziehe(
      element('ab-1')!,
      { x: p.x + 4, y: p.y + 4 },
      { x: p.x + 4 + 3 * RASTER + 1, y: p.y + 4 },
    );
    await waitFor(() =>
      expect(aktionen!.verschiebe).toHaveBeenCalledWith(
        'ab-1',
        { x: p.x + 3 * RASTER, y: p.y },
        null,
      ),
    );
  });

  it('Melder als Übergang per Ziehen: vom Anschluss von EA 2 auf die Stelle, Art aus dem Menü', async () => {
    const user = userEvent.setup();
    const n = netz();
    const pl = plaetze(n);
    const { aktionen } = bild(n);
    await user.click(element('ab-2')!);
    const griff = document.querySelector('[data-lfh="skizze-griff"][data-griff="kreis"] > g')!;
    const ab = pl.get('ab-2')!;
    const ziel = pl.get('ks-6')!;
    ziehe(griff, { x: ab.x + ab.breite / 2, y: ab.y + ab.hoehe }, { x: ziel.x + 8, y: ziel.y + 8 });
    await user.click(await screen.findByRole('menuitem', { name: 'Melder' }));
    await waitFor(() =>
      expect(aktionen!.legeVerbindungAn).toHaveBeenCalledWith(
        { art: 'abschnitt', id: 2 },
        { art: 'stelle', id: 6 },
        { art: 'melder', medium: 'leitung', status: 'bestehend' },
      ),
    );
  });
});

// ── „Neu anordnen“ und die ruhige Fläche (LLH-2524) ─────────────────────────────────────────

describe('Fernmeldeskizze — „Neu anordnen“ gilt sofort (LLH-2524)', () => {
  const rechteckX = (key: string) =>
    Number(element(key)!.querySelector(':scope > rect')!.getAttribute('x'));

  it('ein Halten, das vor dem nachgezogenen Netz beginnt, hält nicht die verworfene Lage', async () => {
    const user = userEvent.setup();
    const auto = plaetze(netz()).get('ab-1')!;
    const n = netz();
    const verschoben: Fernmeldenetz = {
      ...n,
      lage: new Map([
        ['ab-1', { element: 'ab-1', x: auto.x + 16, y: auto.y, breite: null, version: 1 }],
      ]),
    };
    const { aktionen, neu } = bild(verschoben);
    expect(rechteckX('ab-1')).toBe(auto.x + 16);

    await user.click(screen.getByRole('button', { name: 'Neu anordnen' }));
    const frage = await screen.findByRole('dialog', { name: 'Neu anordnen?' });
    await user.click(within(frage).getByRole('button', { name: 'Neu anordnen' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Neu anordnen?' })).toBeNull());
    expect(aktionen!.neuAnordnen).toHaveBeenCalledTimes(1);

    // Der Cache trägt schon den verworfenen Stand, das Netz der Seite zieht erst mit dem nächsten
    // Takt nach (TanStack Query meldet `setQueryData` per setTimeout). Kommt der Zeiger in dieser
    // Lücke auf die Fläche (im Browser: der Dialog verschwindet unter dem stehenden Zeiger), hält
    // sie an.
    const flaeche = document.querySelector('[data-lfh="skizze-flaeche"]')!;
    fireEvent.pointerEnter(flaeche, { pointerType: 'mouse' });
    expect(rechteckX('ab-1'), 'schon vor dem Nachziehen im Auto-Layout').toBe(auto.x);

    neu({ ...n, lage: new Map() });
    expect(rechteckX('ab-1'), 'nach dem Nachziehen im Auto-Layout').toBe(auto.x);
  });
});

// ── Rechte und Geräte ────────────────────────────────────────────────────────────────────────

describe('Fernmeldeskizze — Übersicht unter dem Mindestmaßstab (LFH-1038 D3, D4)', () => {
  /** Stufe Handschuh über das Token, wie `ThemeModeProvider` sie setzt. */
  function handschuh(n: Fernmeldenetz = netz()) {
    const props = { netz: n, aktionen: aktionenAttrappe(), einsatzbezeichnung: 'Übung' };
    return renderMitProviders(
      <ConfigProvider theme={{ token: { controlHeight: 72 } }}>
        <FernmeldeskizzeBild {...props} />
      </ConfigProvider>,
    );
  }
  const skalaAmSchirm = () => FLAECHE.width / Number(svg().getAttribute('viewBox')!.split(' ')[2]);
  const ohneZeiger = (el: Element) => el.closest('[pointer-events="none"]') !== null;
  const tippe = (p: { clientX: number; clientY: number }) => {
    const grund = document.querySelector('[data-teil="grund"]')!;
    const touch = { ...ZEIGER, pointerType: 'touch' };
    fireEvent.pointerDown(grund, { ...touch, ...p });
    fireEvent.pointerUp(svg(), { ...touch, ...p });
  };

  it('Handschuh eingepasst: ganze Skizze, kein Element ist Zeigerziel, Tippen zoomt statt zu wählen', () => {
    const n = netz();
    handschuh(n);
    const vorher = skalaAmSchirm();
    expect(svg()).toHaveAttribute('data-uebersicht', 'true');
    expect(ohneZeiger(element('eh-10')!)).toBe(true);
    expect(ohneZeiger(element('sg-1')!)).toBe(true);
    // Die eingepasste Ansicht bleibt: die ganze Skizze steht in der Fläche.
    const ausdehnung = layoutFernmeldenetz(n);
    expect(vorher).toBeLessThanOrEqual(
      eingepasst(ausdehnung, { breite: FLAECHE.width, hoehe: FLAECHE.height }).skala + 1e-6,
    );

    const ziel = plaetze(n).get('eh-10')!;
    const punkt = amSchirm({ x: ziel.x + ziel.breite / 2, y: ziel.y + ziel.hoehe / 2 });
    tippe(punkt);

    expect(skalaAmSchirm()).toBeGreaterThan(vorher);
    expect(svg()).not.toHaveAttribute('data-uebersicht');
    expect(ohneZeiger(element('eh-10')!)).toBe(false);
    expect(element('eh-10')).toHaveAttribute('aria-pressed', 'false');
    // Der getippte Punkt bleibt unter dem Finger: dort liegt jetzt „1. Zug“.
    const nachher = amSchirm({ x: ziel.x + ziel.breite / 2, y: ziel.y + ziel.hoehe / 2 });
    expect(nachher.clientX).toBeCloseTo(punkt.clientX, 0);
    expect(nachher.clientY).toBeCloseTo(punkt.clientY, 0);
    // Über dem Mindestmaßstab hält „1. Zug“ 72 px in der kurzen Achse.
    expect(Math.min(ziel.breite, ziel.hoehe) * skalaAmSchirm()).toBeGreaterThanOrEqual(72 - 1e-6);
  });

  it('Handschuh in der Übersicht: die Tastatur wählt weiter, ohne zu zoomen', async () => {
    const user = userEvent.setup();
    handschuh();
    const vorher = skalaAmSchirm();
    act(() => element('ab-1')!.focus());
    await user.keyboard('{Enter}');
    expect(within(paneel()).getByRole('heading', { name: 'EA 1' })).toBeInTheDocument();
    expect(skalaAmSchirm()).toBeCloseTo(vorher);
  });

  it('Handschuh: Linien treffen 72 px breit, kompakt 24 px', () => {
    const breite = () =>
      Number(
        element('vb-8')!.querySelector('line[stroke="transparent"]')!.getAttribute('stroke-width'),
      ) * skalaAmSchirm();
    const { unmount } = handschuh();
    expect(breite()).toBeCloseTo(72);
    unmount();
    bild();
    expect(svg()).not.toHaveAttribute('data-uebersicht');
    expect(breite()).toBeCloseTo(24);
  });
});

describe('Fernmeldeskizze — Rechte und Geräte (6.5)', () => {
  it('Nur Leserecht: nichts verschieben, zuordnen oder anlegen, aber hervorheben und zoomen', async () => {
    const user = userEvent.setup();
    bild(netz(), null);
    expect(screen.queryByRole('button', { name: /Rückgängig/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Palette' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Neu anordnen' })).toBeNull();
    await user.click(element('ab-1')!);
    expect(document.querySelector('[data-lfh="skizze-griff"]')).toBeNull();
    expect(within(paneel()).getByText('Kein Schreibrecht im Einsatz')).toBeInTheDocument();
    expect(within(paneel()).queryByRole('button', { name: /Verbinden mit/ })).toBeNull();
    await user.keyboard('{ArrowRight}');
    expect(status()).toHaveTextContent('Kein Schreibrecht im Einsatz');
    // Hervorheben und Zoom gehen weiter.
    await user.click(element('sg-1')!);
    expect(zurueck('eh-10')).toBe(true);
    const vorher = svg().getAttribute('viewBox');
    await user.click(screen.getByRole('button', { name: 'Vergrößern' }));
    expect(svg().getAttribute('viewBox')).not.toBe(vorher);
  });

  it('Recht auf Stab, nicht auf Einheiten: „1. Zug“ ohne Griff, das Paneel nennt den Grund', async () => {
    const user = userEvent.setup();
    bild(netz({ fernmeldewesen: true, einsatzabschnitte: true, verwaltung: true }));
    await user.click(element('eh-10')!);
    expect(document.querySelector('[data-lfh="skizze-griff"]')).toBeNull();
    expect(within(paneel()).getByText('Einheiten: kein Schreibrecht')).toBeInTheDocument();
    await user.click(element('ab-1')!);
    expect(document.querySelector('[data-lfh="skizze-griff"]')).not.toBeNull();
  });

  it('Mobil: keine Griffe, keine Palette, kein Rückgängig; Zoom und Hervorheben bleiben', async () => {
    setzeViewportBreite(390);
    const user = userEvent.setup();
    bild();
    expect(screen.queryByRole('button', { name: 'Palette' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Rückgängig/ })).toBeNull();
    await user.click(element('ab-1')!);
    expect(document.querySelector('[data-lfh="skizze-griff"]')).toBeNull();
    expect(within(paneel()).getByText('Am schmalen Bildschirm nur lesen')).toBeInTheDocument();
    expect(zurueck('eh-10')).toBe(true);
    expect(screen.getByRole('button', { name: 'Vergrößern' })).toBeInTheDocument();
  });

  it('Palette mit Recht auf den Stab: Schiene per Knopf auf die Fläche, ohne Zeiger', async () => {
    const user = userEvent.setup();
    const { aktionen } = bild();
    await user.click(screen.getByRole('button', { name: 'Palette' }));
    const palette = screen.getByRole('navigation', { name: 'Palette' });
    expect(within(palette).getByRole('button', { name: 'TMO BN_BOS zeigen' })).toBeInTheDocument();
    await user.click(within(palette).getByRole('button', { name: 'DMO 505 auf die Fläche' }));
    await waitFor(() =>
      expect(aktionen!.verschiebe).toHaveBeenCalledWith(
        'sg-4',
        { x: expect.any(Number), y: expect.any(Number) },
        null,
      ),
    );
  });

  it('Leitstelle anlegen: über die Palette, als Stelle des Kommunikationsplans', async () => {
    const user = userEvent.setup();
    const aktionen = aktionenAttrappe();
    aktionen.legeExterneStelleAn.mockResolvedValue({
      id: 9,
      stellenart: 'leitstelle',
      bezeichnung: 'ILS Nord',
      verbindungen: [],
      sprechgruppen: [],
    });
    bild(netz(), aktionen);
    await user.click(screen.getByRole('button', { name: 'Palette' }));
    await user.click(screen.getByRole('button', { name: 'Externe Stelle' }));
    const dialog = await screen.findByRole('dialog', { name: 'Externe Stelle anlegen' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Bezeichnung' }), 'ILS Nord');
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(aktionen.legeExterneStelleAn).toHaveBeenCalledWith('leitstelle', 'ILS Nord'),
    );
    expect(aktionen.legeKomponenteAn).not.toHaveBeenCalled();
  });

  it('Sprechgruppe anlegen: Palette, Dialog verlangt Bezeichnung und Betriebsart, danach steht die Schiene', async () => {
    const user = userEvent.setup();
    const aktionen = aktionenAttrappe();
    aktionen.legeSprechgruppeAn.mockResolvedValue(sg(9, 'DMO', '606', true));
    bild(netz(), aktionen);
    await user.click(screen.getByRole('button', { name: 'Palette' }));
    await user.click(screen.getByRole('button', { name: 'Sprechgruppe' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sprechgruppe anlegen' });
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    expect(await within(dialog).findByText('Bezeichnung fehlt')).toBeInTheDocument();
    expect(within(dialog).getByText('Betriebsart fehlt')).toBeInTheDocument();
    expect(aktionen.legeSprechgruppeAn).not.toHaveBeenCalled();
    await user.type(within(dialog).getByRole('textbox', { name: 'Bezeichnung' }), ' 606 ');
    await user.click(within(dialog).getByRole('radio', { name: /DMO/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(aktionen.legeSprechgruppeAn).toHaveBeenCalledWith('606', 'DMO'));
    // Die Schiene kommt auf die Fläche (Lage geschrieben).
    await waitFor(() =>
      expect(aktionen.verschiebe).toHaveBeenCalledWith('sg-9', expect.any(Object), null),
    );
  });

  it('Bereich anlegen: Vorgabe „Rückwärtiger Bereich“, im sichtbaren Ausschnitt', async () => {
    const user = userEvent.setup();
    const aktionen = aktionenAttrappe();
    aktionen.legeBereichAn.mockImplementation(async (f) => ({
      id: 4,
      version: 1,
      bezeichnung: 'x',
      ...f,
    }));
    bild(netz(), aktionen);
    await user.click(screen.getByRole('button', { name: 'Palette' }));
    await user.click(screen.getByRole('button', { name: 'Bereich' }));
    const dialog = await screen.findByRole('dialog', { name: 'Bereich anlegen' });
    expect(within(dialog).getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue(
      'Rückwärtiger Bereich',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(aktionen.legeBereichAn).toHaveBeenCalledWith(
        expect.objectContaining({ bezeichnung: 'Rückwärtiger Bereich', breite: 320, hoehe: 192 }),
      ),
    );
    const { x, y } = aktionen.legeBereichAn.mock.calls[0][0];
    expect(x % RASTER).toBe(0);
    expect(y % RASTER).toBe(0);
  });

  it('Bereich aufziehen: die Ecke ziehen ändert die Größe mit der Version', async () => {
    const user = userEvent.setup();
    const n = netz();
    const mitBereich: Fernmeldenetz = {
      ...n,
      bereiche: [
        {
          key: 'be-4',
          id: 4,
          bezeichnung: 'Rückwärtiger Bereich',
          x: 64,
          y: 64,
          breite: 160,
          hoehe: 96,
          version: 3,
        },
      ],
    };
    const aktionen = aktionenAttrappe();
    aktionen.aendereBereich.mockImplementation(async (id, f, version) => ({
      id,
      bezeichnung: 'Rückwärtiger Bereich',
      x: 64,
      y: 64,
      breite: 160,
      hoehe: 96,
      ...f,
      version: version + 1,
    }));
    bild(mitBereich, aktionen);
    await user.click(screen.getByRole('button', { name: 'Bereich Rückwärtiger Bereich' }));
    const ecke = document.querySelector('[data-lfh="skizze-griff"][data-griff="ecke"] > g')!;
    ziehe(ecke, { x: 224, y: 160 }, { x: 224 + 80, y: 160 + 40 });
    await waitFor(() =>
      expect(aktionen.aendereBereich).toHaveBeenCalledWith(4, { breite: 240, hoehe: 136 }, 3),
    );
  });

  it('Artwahl am Tablet radial', async () => {
    setzeZeigerGrob(true);
    const user = userEvent.setup();
    bild();
    await user.click(element('ab-2')!);
    await user.click(within(paneel()).getByRole('button', { name: /Verbinden mit/ }));
    await user.type(await screen.findByRole('combobox'), 'Marsch{Enter}');
    const menue = await screen.findByRole('menu', { name: 'Art der Verbindung' });
    expect(menue).toHaveAttribute('data-radial', 'true');
    // Ohne Feld (keine Bildschirmtastatur); eine angesteckte Tastatur blättert mit den Pfeilen.
    expect(within(menue).queryByRole('combobox')).toBeNull();
    await waitFor(() =>
      expect(within(menue).getByRole('menuitem', { name: 'Telefon' })).toHaveFocus(),
    );
    await user.keyboard('{ArrowRight}');
    expect(within(menue).getByRole('menuitem', { name: 'Fax' })).toHaveFocus();
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(within(menue).getByRole('menuitem', { name: 'Sonstige' })).toHaveFocus();
  });
});

describe('Fernmeldeskizze — Sammelschiene als Ende der Sprechgruppe (LLH-2413)', () => {
  /** Einsatzlokal, vom Abschnitt „EA 1“ getragen. */
  const LOKAL = sg(5, 'DMO', '505', true);

  function netzLokal(rechte: NetzRechte = ALLE): Fernmeldenetz {
    return baueFernmeldenetz({
      ...quellen({
        sprechgruppen: daten([BN_BOS, LOKAL]),
        abschnitte: daten([
          abschnitt(1, { name: 'EA 1', sprechgruppen: [BN_BOS, LOKAL] }),
          abschnitt(2, { name: 'EA 2', sprechgruppen: [BN_BOS] }),
        ]),
        einheiten: daten([]),
      }),
      rechte,
    });
  }

  /** Die Kanalbelegung dazu: nur auf die Vollständigkeit der Teilnehmer kommt es an. */
  const PLAN: readonly SprechgruppenZeile[] = [
    {
      key: 'sg-5',
      id: 5,
      bezeichnung: '505',
      betriebsart: 'DMO',
      bedingung: 'DMO',
      hinweis: null,
      herkunft: 'einsatzlokal',
      teilnehmer: { art: 'vollstaendig', teilnehmer: [] },
    },
  ];

  function lokalBild(extra: object = { sprechgruppenplan: PLAN }) {
    const aktionen = aktionenAttrappe();
    vi.mocked(aktionen.aendereSprechgruppe).mockImplementation(async (id, felder) => ({
      ...LOKAL,
      id,
      ...felder,
    }));
    return bild(netzLokal(), aktionen, extra);
  }

  it('„Teilnehmer hinzufügen …“ öffnet den Zuordnen-Dialog, auch an der Katalog-Schiene', async () => {
    const user = userEvent.setup();
    bild(netzLokal());
    await user.click(element('sg-1')!);
    await user.click(within(paneel()).getByRole('button', { name: /^Teilnehmer hinzufügen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'TMO BN_BOS zuordnen' });
    expect(within(dialog).getByRole('button', { name: 'Zuordnen' })).toBeInTheDocument();
  });

  it('Katalog-Schiene: die Angaben stehen lesend da, ohne „Entfernen“', async () => {
    const user = userEvent.setup();
    bild(netzLokal());
    await user.click(element('sg-1')!);
    expect(within(paneel()).queryByRole('button', { name: /bearbeiten$/ })).toBeNull();
    expect(within(paneel()).queryByRole('button', { name: 'Entfernen' })).toBeNull();
  });

  it('einsatzlokal: die Bezeichnung ändern ruft den PATCH-Weg, Strg+Z mit dem alten Wert', async () => {
    const user = userEvent.setup();
    const { aktionen } = lokalBild();
    await user.click(element('sg-5')!);
    await user.click(within(paneel()).getByRole('button', { name: 'Bezeichnung bearbeiten' }));
    const feld = within(paneel()).getByRole('textbox', { name: 'Bezeichnung' });
    await user.clear(feld);
    await user.type(feld, '506{Enter}');
    await waitFor(() =>
      expect(aktionen!.aendereSprechgruppe).toHaveBeenCalledWith(5, { bezeichnung: '506' }),
    );
    act(() => element('sg-5')!.focus());
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() =>
      expect(aktionen!.aendereSprechgruppe).toHaveBeenLastCalledWith(5, { bezeichnung: '505' }),
    );
  });

  it('einsatzlokal: die Betriebsart wechseln sendet nur sie', async () => {
    const user = userEvent.setup();
    const { aktionen } = lokalBild();
    await user.click(element('sg-5')!);
    await user.click(within(paneel()).getByRole('radio', { name: /TMO/ }));
    await waitFor(() =>
      expect(aktionen!.aendereSprechgruppe).toHaveBeenCalledWith(5, { betriebsart: 'TMO' }),
    );
  });

  it('einsatzlokal: „Entfernen“ fragt zurück und entfernt erst mit „Lösen und entfernen“', async () => {
    const user = userEvent.setup();
    const { aktionen } = lokalBild();
    await user.click(element('sg-5')!);
    await user.click(within(paneel()).getByRole('button', { name: 'Entfernen' }));
    const frage = await screen.findByRole('dialog', { name: 'DMO 505 entfernen?' });
    expect(frage).toHaveTextContent('DMO 505 ist 1 Stelle zugeordnet: EA 1.');
    expect(aktionen!.entferneSprechgruppe).not.toHaveBeenCalled();
    await user.click(within(frage).getByRole('button', { name: 'Lösen und entfernen' }));
    await waitFor(() => expect(aktionen!.entferneSprechgruppe).toHaveBeenCalledWith(5));
    expect(aktionen!.loese).toHaveBeenCalledWith('ab-1', 5);
  });

  it('„Abbrechen“ der Entfernen-Rückfrage lässt die Schiene gewählt', async () => {
    const user = userEvent.setup();
    const { aktionen } = lokalBild();
    await user.click(element('sg-5')!);
    await user.click(within(paneel()).getByRole('button', { name: 'Entfernen' }));
    const frage = await screen.findByRole('dialog', { name: 'DMO 505 entfernen?' });
    await user.click(within(frage).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'DMO 505 entfernen?' })).toBeNull(),
    );
    expect(aktionen!.entferneSprechgruppe).not.toHaveBeenCalled();
    expect(within(paneel()).getByRole('button', { name: 'Entfernen' })).toBeInTheDocument();
  });

  it('nach dem Entfernen ist die Schiene abgewählt', async () => {
    const user = userEvent.setup();
    lokalBild();
    await user.click(element('sg-5')!);
    await user.click(within(paneel()).getByRole('button', { name: 'Entfernen' }));
    const frage = await screen.findByRole('dialog', { name: 'DMO 505 entfernen?' });
    await user.click(within(frage).getByRole('button', { name: 'Lösen und entfernen' }));
    await waitFor(() =>
      expect(within(paneel()).queryByRole('button', { name: 'Entfernen' })).toBeNull(),
    );
  });

  it('ohne Recht Fernmeldewesen, aber mit Schreibweg: hinzufügen und entfernen bleiben bedienbar', async () => {
    const user = userEvent.setup();
    bild(netzLokal({ ...ALLE, fernmeldewesen: false }), aktionenAttrappe(), {
      sprechgruppenplan: PLAN,
    });
    await user.click(element('sg-5')!);
    expect(within(paneel()).getByRole('button', { name: /^Teilnehmer hinzufügen/ })).toBeEnabled();
    expect(within(paneel()).getByRole('button', { name: 'Entfernen' })).toBeEnabled();
    expect(within(paneel()).queryByText(/Fernmeldewesen: kein Schreibrecht/)).toBeNull();
    await user.click(within(paneel()).getByRole('button', { name: 'Bezeichnung bearbeiten' }));
    expect(within(paneel()).getByRole('textbox', { name: 'Bezeichnung' })).toBeInTheDocument();
  });

  it('fällt der Schreibweg bei offenem Dialog weg, nennt er den Grund der Seite', async () => {
    const user = userEvent.setup();
    const n = netzLokal();
    const aktionen = aktionenAttrappe();
    const props = {
      netz: n,
      einsatzbezeichnung: 'Großbrand Musterhausen',
      sprechgruppenplan: PLAN,
    };
    const { rerender } = renderMitProviders(<FernmeldeskizzeBild {...props} aktionen={aktionen} />);
    await user.click(element('sg-5')!);
    await user.click(within(paneel()).getByRole('button', { name: 'Entfernen' }));
    await screen.findByRole('dialog', { name: 'DMO 505 entfernen?' });
    rerender(
      <FernmeldeskizzeBild
        {...props}
        aktionen={null}
        schreibGrund="Ohne Verbindung nicht änderbar"
      />,
    );
    const frage = await screen.findByRole('dialog', { name: 'DMO 505 entfernen?' });
    expect(within(frage).getByText('Ohne Verbindung nicht änderbar')).toBeInTheDocument();
    expect(within(frage).queryByText('Kein Schreibrecht im Einsatz')).toBeNull();
  });

  it('ohne bekannte Teilnehmerliste ist „Entfernen“ gesperrt, mit dem Grund', async () => {
    const user = userEvent.setup();
    lokalBild({});
    await user.click(element('sg-5')!);
    expect(within(paneel()).getByRole('button', { name: 'Entfernen' })).toBeDisabled();
    expect(within(paneel()).getByText(/Teilnehmer nicht vollständig bekannt/)).toBeInTheDocument();
  });

  it('ohne Schreibweg: Knöpfe gesperrt mit dem Grund, die Angaben lesend', async () => {
    const user = userEvent.setup();
    bild(netzLokal(), null, { sprechgruppenplan: PLAN });
    await user.click(element('sg-5')!);
    expect(within(paneel()).getByRole('button', { name: /^Teilnehmer hinzufügen/ })).toBeDisabled();
    expect(within(paneel()).getByRole('button', { name: 'Entfernen' })).toBeDisabled();
    expect(within(paneel()).getByText('Kein Schreibrecht im Einsatz')).toBeInTheDocument();
    expect(within(paneel()).queryByRole('button', { name: /bearbeiten$/ })).toBeNull();
  });
});

describe('Fernmeldeskizze — Lückenfelder am Element (LLH-2603)', () => {
  function amOrtAttrappe(): EingabeAmOrt & { oeffne: ReturnType<typeof vi.fn> } {
    return { oeffne: vi.fn(() => true), recht: () => ({ darf: true }), offen: null };
  }
  const feld = (kennung: string) =>
    document.querySelector<SVGGElement>(`[data-lfh="skizze-flaeche"] [data-luecke="${kennung}"]`);

  afterEach(() => {
    amOrt.aktiv = null;
  });

  it('ein Klick aufs Feld öffnet die Eingabe am Ort auf genau dieser Angabe und wählt das Element mit', async () => {
    const user = userEvent.setup();
    const eingabe = amOrtAttrappe();
    amOrt.aktiv = eingabe;
    bild();
    const telefon = feld('eh-10:ohne-telefon')!;
    expect(telefon).toHaveAttribute('role', 'button');
    expect(telefon).toHaveAttribute('tabindex', '-1');
    await user.click(telefon);
    expect(eingabe.oeffne).toHaveBeenCalledWith(
      expect.objectContaining({ stelle: 'eh-10', feld: 'telefon', anker: telefon }),
    );
    // Der Fokus im Feld ist Fokus im Element: das Paneel zeigt, wessen Angabe offen ist.
    expect(element('eh-10')!.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(telefon);
  });

  it('Enter auf dem fokussierten Feld öffnet ebenso; der Fokus zeigt einen Rahmen in Bedienblau', async () => {
    const eingabe = amOrtAttrappe();
    amOrt.aktiv = eingabe;
    bild();
    const sg = feld('eh-10:ohne-sprechgruppe')!;
    act(() => sg.focus());
    expect(sg.querySelector('[data-teil="lueckenfokus"]')).not.toBeNull();
    fireEvent.keyDown(sg, { key: 'Enter' });
    expect(eingabe.oeffne).toHaveBeenCalledWith(
      expect.objectContaining({ stelle: 'eh-10', feld: 'sprechgruppe' }),
    );
  });

  it('die Sprechgruppe mit nur einem Teilnehmer öffnet „zuordnen“', async () => {
    const user = userEvent.setup();
    bild();
    await user.click(feld('sg-2:ein-teilnehmer')!);
    expect(await screen.findByRole('dialog', { name: 'DMO 314_F* zuordnen' })).toBeInTheDocument();
  });

  it('ohne Leitstelle öffnet die Lücke am Kasten Einsatzleitung „Externe Stelle anlegen“', async () => {
    const user = userEvent.setup();
    const n = baueFernmeldenetz({
      ...quellen({
        fuehrungsstelle: fs({ sprechgruppen: [BN_BOS] }),
        sprechgruppen: daten([BN_BOS]),
        abschnitte: daten([abschnitt(1, { name: 'EA 1', sprechgruppen: [BN_BOS] })]),
        stellen: daten([]),
      }),
      rechte: ALLE,
    });
    bild(n);
    const l = feld('fs:leitstelle')!;
    expect(element('fs')).toContainElement(l);
    await user.click(l);
    const dialog = await screen.findByRole('dialog', { name: 'Externe Stelle anlegen' });
    expect(within(dialog).getAllByText('Leitstelle').length).toBeGreaterThan(0);
  });

  it('ohne Recht ist das Feld kein Knopf: es nennt den Grund, ein Klick wählt das Element', async () => {
    const user = userEvent.setup();
    bild();
    const telefon = feld('eh-10:ohne-telefon')!;
    expect(telefon).not.toHaveAttribute('role');
    expect(telefon.querySelector('title')).toHaveTextContent('Kein Schreibrecht im Einsatz');
    await user.click(telefon);
    expect(element('eh-10')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('das Eigenschaftspaneel führt die Lücken als Knöpfe, die dieselbe Eingabe öffnen', async () => {
    const user = userEvent.setup();
    const eingabe = amOrtAttrappe();
    amOrt.aktiv = eingabe;
    bild(netz(), aktionenAttrappe(), { gewaehlt: 'eh-10' });
    const knoepfe = [
      ...paneel().querySelectorAll<HTMLButtonElement>('[data-lfh="skizze-paneel-luecke"]'),
    ];
    expect(knoepfe.map((k) => k.textContent)).toEqual(['keine Sprechgruppe', 'kein Telefon']);
    await user.click(knoepfe[1]);
    expect(eingabe.oeffne).toHaveBeenCalledWith(
      expect.objectContaining({ stelle: 'eh-10', feld: 'telefon', anker: knoepfe[1] }),
    );
  });

  it('im Druck ist das Feld nur gestrichelt, ohne Bedienung', () => {
    amOrt.aktiv = amOrtAttrappe();
    bild(netz(), aktionenAttrappe(), { druckt: true });
    const telefon = feld('eh-10:ohne-telefon')!;
    expect(telefon).not.toHaveAttribute('tabindex');
    expect(telefon).not.toHaveAttribute('role');
    expect(telefon.querySelector('[data-teil="lueckenrahmen"]')).toHaveAttribute(
      'stroke-dasharray',
      '3 2',
    );
  });
});
