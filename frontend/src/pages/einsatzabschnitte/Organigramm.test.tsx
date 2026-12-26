import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderMitProviders } from '../../test/utils';
import { ladeFuehrungsstelle, ladeMitglieder, ladeModulFreigaben } from '../../api/einsaetze';
import { freigabenFixture } from '../../test/fixtures';
import { waehleMenueEintrag } from '../../test/menue';
import { MODUL_EINHEITEN_GESPERRT, fehlendesRechtGrund } from '../../components/nurAnsicht';
import { legeLageberichtAn } from '../../api/lageberichte';
import { ApiError } from '../../api/client';
import type {
  Einheit,
  EinsatzAnzeige,
  Einsatzabschnitt,
  Fuehrungsfunktion,
  MitgliedAnzeige,
} from '../../api/types';
import type { Quelle } from '../../api/abrufZustand';
import type { EinsatzleiterDarstellung } from '../../einsatz/einsatzleiter';
import { AnzeigeKonventionenProvider } from '../../anzeige/AnzeigeKonventionenContext';
import { useState } from 'react';
import EinsatzSeite from '../../components/EinsatzSeite';
import { useDruckNebenwege } from '../../components/druck/useDruckNebenwege';
import Organigramm, { OrganigrammBild } from './Organigramm';
import { baumZielStil } from '../../components/organigramm/HaengenderBaum';
import { antdToken, dichten, farbenDunkel } from '../../theme/tokens';
import { buildFuehrungsorganisation } from './fuehrungsorganisation';
import { contrastSurface } from '@einsatzzeichen/core/blocks';
import { ConfigProvider, theme } from 'antd';
import { ZEICHEN_THEME_DUNKEL } from '../../zeichen/zeichenTheme';
import { rechteFuer } from '../../test/rechte';

vi.mock('../../api/einsaetze', () => ({
  ladeModulFreigaben: vi.fn(),
  ladeMitglieder: vi.fn(async () => []),
  ladeFuehrungsstelle: vi.fn(async () => ({
    art: 'mobil',
    sprechgruppen: [],
    verbindungen: [],
    fahrzeug_ids: [],
  })),
}));
vi.mock('../../api/lageberichte', () => ({
  legeLageberichtAn: vi.fn(() => Promise.resolve({ id: 77 })),
}));
const { navigiere } = vi.hoisted(() => ({ navigiere: vi.fn() }));
vi.mock('react-router', async (orig) => ({ ...(await orig()), useNavigate: () => navigiere }));

const EINSATZ = {
  id: 1,
  bezeichnung: 'Hochwasser Nord',
  status: 'aktiv',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
} as EinsatzAnzeige;

function abschnitt(id: number, p: Partial<Einsatzabschnitt> = {}): Einsatzabschnitt {
  return {
    id,
    einsatz_id: 1,
    name: `Abschnitt ${id}`,
    sortier: id,
    sprechgruppen: [],
    verbindungen: [],
    ...p,
  };
}

function einheit(id: number, p: Partial<Einheit> = {}): Einheit {
  return {
    id,
    einsatz_id: 1,
    name: `Einheit ${id}`,
    sortier: id,
    sprechgruppen: [],
    fahrzeug_mitglieder: [],
    material_mitglieder: [],
    personal_mitglieder: [],
    ist: { fuehrer: 1, unterfuehrer: 2, mannschaft: 6 },
    ist_kumuliert: { fuehrer: 1, unterfuehrer: 2, mannschaft: 6 },
    status: { quelle: 'ohne', verteilung: [] },
    verbindungen: [],
    ...p,
  } as Einheit;
}

const ABSCHNITTE = [
  abschnitt(1, { name: 'EA Nord', kurzbezeichnung: 'EA-N', leiter_name: 'Anna Leiter' }),
  abschnitt(2, { name: 'UA Deich', ueber_abschnitt_id: 1 }),
];
const EINHEITEN = [
  einheit(10, {
    name: '1. Zug',
    abschnitt_id: 2,
    funkrufname: 'Florian 1/10',
    fuehrer_name: 'Bernd Führer',
    typ_label: 'Zug',
  }),
];

const daten = <T,>(d: T[]): Quelle<T> => ({ zustand: 'daten', daten: d });

/** Ein Mitglied mit Führungsfunktion: die Quelle des Kastens „Sachgebiete“ (i6k6mzed, D7). */
function mitglied(id: number, name: string, funktion?: Fuehrungsfunktion): MitgliedAnzeige {
  return {
    benutzer_id: id,
    anzeigename: name,
    benutzername: `konto${id}`,
    einsatz_rolle: 'fuehrungspersonal',
    rechte: rechteFuer('fuehrungspersonal'),
    zugewiesen_at: '2026-10-01T08:00:00',
    aktiv: true,
    ...(funktion ? { fuehrungsfunktion: funktion } : {}),
  };
}

function bild(
  zugeklappt: ReadonlySet<string> = new Set(),
  onUmschalten = vi.fn(),
  einsatzleiter: EinsatzleiterDarstellung = { art: 'nicht-erfasst' },
) {
  const org = buildFuehrungsorganisation(ABSCHNITTE, EINHEITEN);
  return {
    onUmschalten,
    ...renderMitProviders(
      <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
        <OrganigrammBild
          einsatzId={1}
          org={org}
          einsatzleiter={einsatzleiter}
          sachgebiete={[]}
          zugeklappt={zugeklappt}
          onUmschalten={onUmschalten}
        />
      </AnzeigeKonventionenProvider>,
    ),
  };
}

describe('OrganigrammBild — Einsatzleitung', () => {
  it('trägt „Leitung nicht erfasst“ und keine Stärke', () => {
    bild();
    const wurzel = screen.getByRole('group', { name: 'Einsatzleitung' });
    expect(within(wurzel).getByText('Leitung nicht erfasst')).toBeInTheDocument();
    expect(wurzel.textContent).not.toMatch(/\d+\/\d+\/\d+\/\/\d+/);
  });

  it('nennt Bezeichnung und Rufname der Führungsstelle; die Leitung bleibt offen (LFH-1181)', () => {
    renderMitProviders(
      <OrganigrammBild
        einsatzId={1}
        org={buildFuehrungsorganisation(ABSCHNITTE, EINHEITEN)}
        einsatzleiter={{ art: 'nicht-erfasst' }}
        sachgebiete={[]}
        fuehrungsstelle={{ bezeichnung: 'ELW 2 Musterstadt', rufname: 'Florian Musterstadt 10/1' }}
        zugeklappt={new Set()}
        onUmschalten={vi.fn()}
      />,
    );
    const wurzel = screen.getByRole('group', { name: 'Einsatzleitung' });
    expect(within(wurzel).getByText('ELW 2 Musterstadt')).toBeInTheDocument();
    expect(within(wurzel).getByText('Florian Musterstadt 10/1')).toBeInTheDocument();
    expect(within(wurzel).getByText('Leitung nicht erfasst')).toBeInTheDocument();
  });

  it('ohne Bezeichnung nur der Rufname, nichts erfunden (LFH-1181)', () => {
    renderMitProviders(
      <OrganigrammBild
        einsatzId={1}
        org={buildFuehrungsorganisation(ABSCHNITTE, EINHEITEN)}
        einsatzleiter={{ art: 'nicht-erfasst' }}
        sachgebiete={[]}
        fuehrungsstelle={{ bezeichnung: null, rufname: 'Florian 10/1' }}
        zugeklappt={new Set()}
        onUmschalten={vi.fn()}
      />,
    );
    const wurzel = screen.getByRole('group', { name: 'Einsatzleitung' });
    expect(within(wurzel).getByText('Florian 10/1')).toBeInTheDocument();
    expect(
      within(wurzel)
        .getAllByText(/./)
        .map((e) => e.textContent),
    ).not.toContain('—');
  });

  it('zeigt den erfassten Einsatzleiter mit „seit“ (LFH-1199)', () => {
    bild(new Set(), vi.fn(), {
      art: 'erfasst',
      name: 'Anna Schulz',
      seit: '2026-10-11 12:30:00',
      nichtMehrDisponiert: false,
    });
    const wurzel = screen.getByRole('group', { name: 'Einsatzleitung' });
    expect(within(wurzel).getByText('Anna Schulz')).toBeInTheDocument();
    // Die Zeit in Mono, „seit“ in der Textschrift (ADR-0094): zwei Knoten.
    expect(wurzel).toHaveTextContent('seit 111430');
    expect(within(wurzel).queryByText('Leitung nicht erfasst')).toBeNull();
  });

  it('nennt den Grund, wenn die Führungsstelle fehlt', () => {
    bild(new Set(), vi.fn(), { art: 'zustand', grund: 'nicht geladen' });
    const wurzel = screen.getByRole('group', { name: 'Einsatzleitung' });
    expect(within(wurzel).getByText('Leitung: nicht geladen')).toBeInTheDocument();
  });
});

describe('OrganigrammBild — Knoten', () => {
  it('zeigt Name als Link, Rufname, Leitung und Stärke', () => {
    bild();
    const nord = screen.getByRole('link', { name: 'EA Nord' });
    expect(nord).toHaveAttribute('href', '/einsaetze/1/einsatzabschnitte?abschnitt=1');
    const knoten = nord.closest('[data-lfh="org-knoten"]') as HTMLElement;
    expect(within(knoten).getByText('EA-N')).toBeInTheDocument();
    expect(within(knoten).getByText('Anna Leiter')).toBeInTheDocument();
    expect(within(knoten).getByText('1/2/6//9')).toBeInTheDocument();

    const zug = screen.getByRole('link', { name: '1. Zug' });
    expect(zug).toHaveAttribute('href', '/einsaetze/1/einheiten/10');
    const zugKnoten = zug.closest('[data-lfh="org-knoten"]') as HTMLElement;
    expect(within(zugKnoten).getByText('Florian 1/10')).toBeInTheDocument();
    expect(within(zugKnoten).getByText('Bernd Führer')).toBeInTheDocument();
  });

  it('benennt fehlende Angaben als Wort, nicht als Lücke', () => {
    bild();
    const deich = screen
      .getByRole('link', { name: 'UA Deich' })
      .closest('[data-lfh="org-knoten"]') as HTMLElement;
    expect(within(deich).getByText('kein Rufname')).toBeInTheDocument();
    expect(within(deich).getByText('Leitung nicht besetzt')).toBeInTheDocument();
  });

  it('zeigt „—“ statt einer Stärke, wenn einem Abschnitt keine Einheit zugeordnet ist', () => {
    const org = buildFuehrungsorganisation([abschnitt(5, { name: 'Leer' })], []);
    renderMitProviders(
      <OrganigrammBild
        einsatzId={1}
        org={org}
        einsatzleiter={{ art: 'nicht-erfasst' }}
        sachgebiete={[]}
        zugeklappt={new Set()}
        onUmschalten={vi.fn()}
      />,
    );
    const knoten = screen
      .getByRole('link', { name: 'Leer' })
      .closest('[data-lfh="org-knoten"]') as HTMLElement;
    expect(within(knoten).getByText('—')).toBeInTheDocument();
    expect(knoten.textContent).not.toContain('0/0/0');
  });

  it('versteckt die Zeichen vor Hilfstechnik', () => {
    const { container } = bild();
    const zeichen = container.querySelectorAll('[data-lfh="org-zeichen"]');
    expect(zeichen.length).toBeGreaterThan(0);
    zeichen.forEach((z) => expect(z).toHaveAttribute('aria-hidden', 'true'));
  });

  // LLH-1409: Zeichen ohne Organisation hätten im Nachtbetrieb keinen Grund, der sie trägt. Nachts
  // hinterlegt das Render-Theme `dark` jede Kontur hell, ohne Fläche dahinter; am Tag keins.
  it('zeichnet nachts jedes Zeichen mit dem Theme `dark`, am Tag ohne, nie mit Fläche dahinter', () => {
    const hinterlegung = `[stroke="${contrastSurface(ZEICHEN_THEME_DUNKEL)}"]`;
    const org = buildFuehrungsorganisation(ABSCHNITTE, EINHEITEN);
    const { container, unmount } = renderMitProviders(
      <ConfigProvider theme={{ algorithm: theme.darkAlgorithm, token: antdToken(farbenDunkel) }}>
        <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
          <OrganigrammBild
            einsatzId={1}
            org={org}
            einsatzleiter={{ art: 'nicht-erfasst' }}
            sachgebiete={[]}
            zugeklappt={new Set()}
            onUmschalten={vi.fn()}
          />
        </AnzeigeKonventionenProvider>
      </ConfigProvider>,
    );
    const nachts = container.querySelectorAll<SVGElement>('[data-lfh="org-zeichen"] svg');
    expect(nachts.length).toBeGreaterThan(0);
    nachts.forEach((z) => {
      expect(z.querySelector(hinterlegung)).not.toBeNull();
      expect(z.style.backgroundColor).toBe('');
    });
    unmount();

    const tags = bild().container.querySelectorAll<SVGElement>('[data-lfh="org-zeichen"] svg');
    expect(tags.length).toBeGreaterThan(0);
    tags.forEach((z) => {
      expect(z.querySelector(hinterlegung)).toBeNull();
      expect(z.style.backgroundColor).toBe('');
    });
  });

  it('stellt Einheiten ohne Abschnitt unter „Ohne Abschnitt“', () => {
    const org = buildFuehrungsorganisation(ABSCHNITTE, [einheit(20, { name: 'Lose Gruppe' })]);
    renderMitProviders(
      <OrganigrammBild
        einsatzId={1}
        org={org}
        einsatzleiter={{ art: 'nicht-erfasst' }}
        sachgebiete={[]}
        zugeklappt={new Set()}
        onUmschalten={vi.fn()}
      />,
    );
    const sammel = screen.getByRole('group', { name: 'Ohne Abschnitt' });
    expect(within(sammel).getByRole('link', { name: 'Lose Gruppe' })).toBeInTheDocument();
  });
  it('nennt an einer abgestellten Einheit ihre Obereinheit (LLH-1744)', () => {
    const org = buildFuehrungsorganisation(ABSCHNITTE, [
      einheit(10, { name: '1. Zug', abschnitt_id: 1 }),
      einheit(11, { name: 'Gruppe Deich', abschnitt_id: 2, ueber_einheit_id: 10 }),
    ]);
    renderMitProviders(
      <OrganigrammBild
        einsatzId={1}
        org={org}
        einsatzleiter={{ art: 'nicht-erfasst' }}
        sachgebiete={[]}
        zugeklappt={new Set()}
        onUmschalten={vi.fn()}
      />,
    );
    expect(screen.getByText('aus 1. Zug')).toBeInTheDocument();
  });
});

describe('OrganigrammBild — Lagezustand und Leitung (LLH-1742)', () => {
  function renderBild(abschnitte: Einsatzabschnitt[], einheiten: Einheit[]) {
    return renderMitProviders(
      <OrganigrammBild
        einsatzId={1}
        org={buildFuehrungsorganisation(abschnitte, einheiten)}
        einsatzleiter={{ art: 'nicht-erfasst' }}
        sachgebiete={[]}
        zugeklappt={new Set()}
        onUmschalten={vi.fn()}
      />,
    );
  }
  const knotenFrom = (name: string) =>
    screen.getByRole('link', { name }).closest('[data-lfh="org-knoten"]') as HTMLElement;
  const lageTag = (knoten: HTMLElement) =>
    knoten.querySelector('[data-lfh="org-lagezustand"] [data-lfh="status"]') as HTMLElement | null;

  it('zeigt den eigenen Lagezustand als Etikett am Abschnitt, nicht beurteilt ohne', () => {
    renderBild(
      [
        abschnitt(1, { name: 'EA Nord', lagezustand: 'planmaessig' }),
        abschnitt(2, { name: 'UHS Turnhalle', ueber_abschnitt_id: 1, lagezustand: 'kritisch' }),
        abschnitt(3, { name: 'EA West' }),
      ],
      [einheit(10, { name: 'GW-San', abschnitt_id: 2 })],
    );
    const uhs = lageTag(knotenFrom('UHS Turnhalle'));
    expect(uhs).toHaveTextContent('kritisch');
    expect(uhs).toHaveAttribute('data-ton', 'alarm');
    // Nur der eigene Zustand: der kritische Unterabschnitt färbt seinen Abschnitt nicht.
    expect(lageTag(knotenFrom('EA Nord'))).toHaveTextContent('planmäßig');
    expect(lageTag(knotenFrom('EA West'))).toBeNull();
    expect(lageTag(knotenFrom('GW-San'))).toBeNull();
  });

  it('steht direkt am Namen, nicht in der Metazeile', () => {
    renderBild([abschnitt(1, { name: 'UHS Turnhalle', lagezustand: 'kritisch' })], []);
    const link = screen.getByRole('link', { name: 'UHS Turnhalle' });
    const lage = knotenFrom('UHS Turnhalle').querySelector('[data-lfh="org-lagezustand"]');
    expect(link.parentElement).toBe(lage?.parentElement);
  });

  it('nennt „Leitung nicht besetzt“ gedämpft wie den Rufnamen, nicht in Achtungrolle', () => {
    const { container } = renderBild([abschnitt(1, { name: 'EA West' })], []);
    const knoten = knotenFrom('EA West');
    const wort = within(knoten).getByText('Leitung nicht besetzt');
    const rufname = within(knoten).getByText('kein Rufname');
    expect(getComputedStyle(wort).color).toBe(getComputedStyle(rufname).color);
    // Keine eigene Farbe am Wort: es erbt die gedämpfte Metazeile.
    expect(wort.style.color).toBe('');
    expect(container.querySelector('[data-lfh="status"]')).toBeNull();
  });
});

describe('OrganigrammBild — Klappen', () => {
  it('trägt den Zustand am Bedienziel und verbirgt beim Zuklappen nur die Kinder', async () => {
    const { onUmschalten, rerender } = bild();
    const knopf = screen.getByRole('button', { name: 'Unterstellte von EA Nord' });
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
    const kinder = document.getElementById(knopf.getAttribute('aria-controls')!);
    expect(kinder).not.toBeNull();
    await userEvent.click(knopf);
    expect(onUmschalten).toHaveBeenCalledWith('ab-1');

    const org = buildFuehrungsorganisation(ABSCHNITTE, EINHEITEN);
    rerender(
      <OrganigrammBild
        einsatzId={1}
        org={org}
        einsatzleiter={{ art: 'nicht-erfasst' }}
        sachgebiete={[]}
        zugeklappt={new Set(['ab-1'])}
        onUmschalten={onUmschalten}
      />,
    );
    expect(screen.getByRole('button', { name: 'Unterstellte von EA Nord' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.getByRole('link', { name: 'EA Nord' })).toBeInTheDocument();
    expect(screen.getByText('1/2/6//9')).toBeInTheDocument();
    // Zugeklappt sind die Kinder nicht im DOM: dann verweist der Knopf auch auf nichts.
    expect(screen.getByRole('button', { name: 'Unterstellte von EA Nord' })).not.toHaveAttribute(
      'aria-controls',
    );
    expect(screen.queryByRole('link', { name: 'UA Deich' })).toBeNull();
    expect(screen.queryByRole('link', { name: '1. Zug' })).toBeNull();
  });

  it('gibt Knoten ohne Kinder kein Klappziel', () => {
    bild();
    expect(screen.queryByRole('button', { name: 'Unterstellte von 1. Zug' })).toBeNull();
  });
});

describe('Organigramm — Klappzustand im Container', () => {
  beforeEach(() => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false } }),
    );
    vi.mocked(ladeMitglieder).mockReset().mockResolvedValue([]);
  });

  function container(abschnitte = ABSCHNITTE, einheiten = EINHEITEN) {
    return renderMitProviders(
      <Organigramm einsatz={EINSATZ} abschnitte={abschnitte} einheiten={daten(einheiten)} />,
    );
  }

  it('liest die Führungsstelle für die Wurzel; gescheitert ohne ihre Zeilen, mit Grund (LFH-1181, LFH-1199)', async () => {
    vi.mocked(ladeFuehrungsstelle).mockResolvedValueOnce({
      art: 'ortsfest',
      bezeichnung: 'TEL Rathaus',
      sprechgruppen: [],
      verbindungen: [],
      fahrzeug_ids: [],
    });
    const { unmount } = container();
    const wurzel = screen.getByRole('group', { name: 'Einsatzleitung' });
    expect(await within(wurzel).findByText('TEL Rathaus')).toBeInTheDocument();
    unmount();

    vi.mocked(ladeFuehrungsstelle).mockRejectedValueOnce(new Error('kaputt'));
    container();
    const neu = screen.getByRole('group', { name: 'Einsatzleitung' });
    await waitFor(() => expect(ladeFuehrungsstelle).toHaveBeenCalledTimes(2));
    // Keine Bezeichnung, kein Rufname; die Leitung nennt den Grund statt „nicht erfasst“ (LFH-1199).
    await waitFor(() => expect(neu.textContent).toBe('EinsatzleitungLeitung: nicht geladen'));
  });

  it('startet aufgeklappt; „Alle zuklappen“ und „Alle aufklappen“ wirken auf jede Ebene', async () => {
    container();
    expect(screen.getByRole('link', { name: '1. Zug' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Alle zuklappen' }));
    expect(screen.queryByRole('link', { name: 'UA Deich' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Unterstellte von EA Nord' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Alle aufklappen' }));
    expect(screen.getByRole('link', { name: '1. Zug' })).toBeInTheDocument();
  });

  it('zeigt einen live hinzukommenden Knoten aufgeklappt', async () => {
    const { rerender } = container();
    await userEvent.click(screen.getByRole('button', { name: 'Unterstellte von UA Deich' }));
    // Zeiger und Fokus verlassen das Organigramm, sonst hielte die Schleuse den Zugang (LFH-867).
    fireEvent.pointerLeave(screen.getByRole('region', { name: 'Organigramm' }), {
      pointerType: 'mouse',
    });
    act(() => (document.activeElement as HTMLElement).blur());
    const neu = [...ABSCHNITTE, abschnitt(3, { name: 'EA Süd' })];
    const neueEinheiten = [...EINHEITEN, einheit(11, { name: 'Gruppe Süd', abschnitt_id: 3 })];
    rerender(<Organigramm einsatz={EINSATZ} abschnitte={neu} einheiten={daten(neueEinheiten)} />);
    expect(screen.getByRole('link', { name: 'Gruppe Süd' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unterstellte von EA Süd' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    // Der zugeklappte bleibt zu.
    expect(screen.queryByRole('link', { name: '1. Zug' })).toBeNull();
  });

  it('zeigt den Einsatzleiter, sobald die Führungsstelle antwortet, auch unter ruhendem Zeiger (LLH-1166)', async () => {
    let antworte: (f: Awaited<ReturnType<typeof ladeFuehrungsstelle>>) => void = () => {};
    vi.mocked(ladeFuehrungsstelle).mockReturnValueOnce(new Promise((r) => (antworte = r)));
    container();
    fireEvent.pointerEnter(screen.getByRole('region', { name: 'Organigramm' }), {
      pointerType: 'mouse',
    });
    expect(screen.getByText('Live pausiert')).toBeInTheDocument();
    const wurzel = screen.getByRole('group', { name: 'Einsatzleitung' });
    expect(wurzel).toHaveTextContent('Leitung: lädt');
    await act(async () =>
      antworte({
        art: 'mobil',
        sprechgruppen: [],
        verbindungen: [],
        fahrzeug_ids: [],
        einsatzleiter: {
          art: 'extern',
          name: 'BI Krause',
          personal_noch_disponiert: true,
          seit: '2026-10-11 12:30:00',
        },
      }),
    );
    expect(
      await within(screen.getByRole('group', { name: 'Einsatzleitung' })).findByText(
        'BI Krause (extern)',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Live pausiert')).toBeInTheDocument();
  });

  it('nennt fehlende Einheiten als Grund und zeigt keine Stärke', () => {
    renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={ABSCHNITTE}
        einheiten={{ zustand: 'fehler', daten: [] }}
      />,
    );
    // In der festen Sammelzeile, nicht als eigene Zeile über dem Baum (LLH-1927).
    expect(
      screen.getByText('Einheiten: nicht geladen').closest('[data-lfh="org-ohne-leitung"]'),
    ).not.toBeNull();
    const knoten = screen
      .getByRole('link', { name: 'EA Nord' })
      .closest('[data-lfh="org-knoten"]') as HTMLElement;
    expect(within(knoten).getByText('—')).toBeInTheDocument();
  });
});

describe('Organigramm — Sammelzeile der fehlenden Leitung (LLH-1742)', () => {
  beforeEach(() => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false } }),
    );
    vi.mocked(ladeMitglieder).mockReset().mockResolvedValue([]);
  });

  const zeile = (c: HTMLElement) =>
    c.querySelector('[data-lfh="org-ohne-leitung"]') as HTMLElement | null;

  it('zählt Abschnitte ohne Leitung und Einheiten ohne Führer getrennt, in Achtungrolle', () => {
    const { container } = renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={[...ABSCHNITTE, abschnitt(3, { name: 'EA West' })]}
        einheiten={daten([
          ...EINHEITEN,
          einheit(11, { name: 'Trupp', abschnitt_id: 3 }),
          einheit(12, { name: 'Lose' }),
        ])}
      />,
    );
    const z = zeile(container)!;
    expect(z).toHaveTextContent('2 Abschnitte ohne Leitung');
    expect(z).toHaveTextContent('2 Einheiten ohne Führer');
    const chips = z.querySelectorAll('[data-lfh="status"]');
    expect([...chips].map((c) => c.getAttribute('data-ton'))).toEqual(['achtung', 'achtung']);
    // Feste Höhe ohne Umbruch: wird ein Chip auf schmalem Schirm gekappt, nennt der Titel ihn ganz.
    expect([...chips].map((c) => c.getAttribute('title'))).toEqual([
      '2 Abschnitte ohne Leitung',
      '2 Einheiten ohne Führer',
    ]);
    // Über dem Organigramm, außerhalb der Schleuse, mit fester Höhe; gedruckt wird sie mit.
    const baum = screen.getByRole('region', { name: 'Organigramm' });
    expect(baum.contains(z)).toBe(false);
    expect(z.compareDocumentPosition(baum) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(z.style.height).not.toBe('');
    expect(z.closest('.organigramm-no-print')).toBeNull();
  });

  it('nennt ohne Lücke leise „Leitung überall besetzt“', () => {
    const { container } = renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={[abschnitt(1, { name: 'EA Nord', leiter_name: 'Anna Leiter' })]}
        einheiten={daten([einheit(10, { abschnitt_id: 1, fuehrer_name: 'Bernd Führer' })])}
      />,
    );
    const z = zeile(container)!;
    expect(z.textContent).toBe('Leitung überall besetzt');
    expect(z.querySelector('[data-lfh="status"]')).toBeNull();
  });

  it('zählt bei fehlenden Einheiten nur die Abschnitte, ohne „0“', () => {
    const { container, rerender } = renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={ABSCHNITTE}
        einheiten={{ zustand: 'fehler', daten: [] }}
      />,
    );
    // Vorne der Grund der fehlenden Einheiten (LLH-1927), dann nur die Abschnitte.
    expect(zeile(container)!.textContent).toBe('Einheiten: nicht geladen1 Abschnitt ohne Leitung');
    // Alle Abschnitte besetzt, Einheiten unbekannt: kein „überall“.
    rerender(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={[abschnitt(1, { name: 'EA Nord', leiter_name: 'Anna Leiter' })]}
        einheiten={{ zustand: 'fehler', daten: [] }}
      />,
    );
    expect(zeile(container)!.textContent).toBe(
      'Einheiten: nicht geladenAlle Abschnitte mit Leitung',
    );
  });

  it('folgt live, auch während die Schleuse hält, und behält ihre Höhe', () => {
    const besetzt = [abschnitt(1, { name: 'EA Nord', leiter_name: 'Anna Leiter' })];
    const mitFuehrer = [einheit(10, { abschnitt_id: 1, fuehrer_name: 'Bernd Führer' })];
    const { container, rerender } = renderMitProviders(
      <Organigramm einsatz={EINSATZ} abschnitte={besetzt} einheiten={daten(mitFuehrer)} />,
    );
    const hoehe = zeile(container)!.style.height;
    fireEvent.pointerEnter(screen.getByRole('region', { name: 'Organigramm' }), {
      pointerType: 'mouse',
    });
    expect(screen.getByText('Live pausiert')).toBeInTheDocument();
    // Am gezeigten Knoten fällt der Führer weg: Knoten und Zeile zeigen es sofort.
    const ohneFuehrer = [einheit(10, { abschnitt_id: 1 })];
    rerender(<Organigramm einsatz={EINSATZ} abschnitte={besetzt} einheiten={daten(ohneFuehrer)} />);
    const knoten = screen
      .getByRole('link', { name: 'Einheit 10' })
      .closest('[data-lfh="org-knoten"]') as HTMLElement;
    expect(within(knoten).getByText('Leitung nicht besetzt')).toBeInTheDocument();
    expect(zeile(container)!.textContent).toBe('1 Einheit ohne Führer');
    expect(zeile(container)!.style.height).toBe(hoehe);
    // Eine neue Einheit ohne Führer wartet im Baum, gezählt wird sie schon.
    const neu = [...ohneFuehrer, einheit(11, { name: 'Trupp', abschnitt_id: 1 })];
    rerender(<Organigramm einsatz={EINSATZ} abschnitte={besetzt} einheiten={daten(neu)} />);
    expect(screen.queryByRole('link', { name: 'Trupp' })).toBeNull();
    expect(screen.getByRole('button', { name: 'anzeigen' })).toBeInTheDocument();
    expect(zeile(container)!.textContent).toBe('2 Einheiten ohne Führer');
    expect(zeile(container)!.style.height).toBe(hoehe);
  });

  it('nennt fehlende Einheiten vorne in der Zeile, leise vor den Lücken (LLH-1927)', () => {
    const { container, rerender } = renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={ABSCHNITTE}
        einheiten={{ zustand: 'laden', daten: [] }}
      />,
    );
    expect(zeile(container)!.textContent).toBe('Einheiten: lädt1 Abschnitt ohne Leitung');
    rerender(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={[abschnitt(1, { name: 'EA Nord', leiter_name: 'Anna Leiter' })]}
        einheiten={{ zustand: 'gesperrt', daten: [] }}
      />,
    );
    expect(zeile(container)!.textContent).toBe(
      'Einheiten: nicht freigegebenAlle Abschnitte mit Leitung',
    );
  });

  /**
   * Akzeptanzkriterium LLH-1927: laden die Einheiten fertig, während der Zeiger über dem
   * Organigramm ruht, bleibt die erste Ebene auf derselben Höhe. jsdom misst nicht; belegt wird,
   * dass über dem Baum kein Element erscheint oder verschwindet und die Sammelzeile ihre Höhe hält.
   */
  it('hält die erste Ebene, wenn die Einheiten unter ruhendem Zeiger fertig laden (LLH-1927)', () => {
    const { container, rerender } = renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={ABSCHNITTE}
        einheiten={{ zustand: 'laden', daten: [] }}
      />,
    );
    const baum = screen.getByRole('region', { name: 'Organigramm' });
    const wurzel = container.querySelector('[data-lfh="druckwurzel"]') as HTMLElement;
    const ueberDemBaum = () => {
      const kinder = [...wurzel.children];
      return kinder.slice(0, kinder.indexOf(baum));
    };
    const vorher = ueberDemBaum();
    const hoehe = zeile(container)!.style.height;
    fireEvent.pointerEnter(baum, { pointerType: 'mouse' });
    expect(screen.getByText('Live pausiert')).toBeInTheDocument();
    rerender(
      <Organigramm einsatz={EINSATZ} abschnitte={ABSCHNITTE} einheiten={daten(EINHEITEN)} />,
    );
    expect(screen.queryByText(/^Einheiten:/)).toBeNull();
    expect(ueberDemBaum()).toEqual(vorher);
    expect(zeile(container)!.style.height).toBe(hoehe);
  });

  it('zeigt einen neuen Lagezustand sofort, auch wenn die Schleuse hält', () => {
    const { rerender } = renderMitProviders(
      <Organigramm einsatz={EINSATZ} abschnitte={ABSCHNITTE} einheiten={daten(EINHEITEN)} />,
    );
    fireEvent.pointerEnter(screen.getByRole('region', { name: 'Organigramm' }), {
      pointerType: 'mouse',
    });
    expect(screen.getByText('Live pausiert')).toBeInTheDocument();
    rerender(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={[ABSCHNITTE[0], { ...ABSCHNITTE[1], lagezustand: 'kritisch' }]}
        einheiten={daten(EINHEITEN)}
      />,
    );
    const deich = screen
      .getByRole('link', { name: 'UA Deich' })
      .closest('[data-lfh="org-knoten"]') as HTMLElement;
    expect(deich.querySelector('[data-lfh="org-lagezustand"]')).toHaveTextContent('kritisch');
    expect(screen.queryByRole('button', { name: /anzeigen/ })).toBeNull();
  });
});

describe('Organigramm — Ausweg der fehlenden Leitung (LLH-2431, „Ein Hinweis trägt seinen Ausweg“)', () => {
  beforeEach(() => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false } }),
    );
    vi.mocked(ladeMitglieder).mockReset().mockResolvedValue([]);
    navigiere.mockReset();
  });

  const werkzeuge = (c: HTMLElement) =>
    within(c.querySelector('[data-lfh="org-werkzeuge"]') as HTMLElement);

  it('ein Abschnitt ohne Leitung: ein Sprung in sein offenes Leiterfeld', () => {
    const { container } = renderMitProviders(
      <Organigramm einsatz={EINSATZ} abschnitte={ABSCHNITTE} einheiten={daten(EINHEITEN)} />,
    );
    expect(
      werkzeuge(container).getByRole('link', {
        name: 'Abschnittsleiter eintragen für Abschnitt UA Deich',
      }),
    ).toHaveAttribute('href', '/einsaetze/1/einsatzabschnitte?abschnitt=2&leiter=1');
  });

  it('mehrere: ein Menü mit den Abschnitten, jeder führt in sein Leiterfeld', async () => {
    const { container } = renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={[...ABSCHNITTE, abschnitt(3, { name: 'EA West' })]}
        einheiten={daten(EINHEITEN)}
      />,
    );
    expect(werkzeuge(container).queryByRole('link')).toBeNull();
    await waehleMenueEintrag(
      werkzeuge(container).getByRole('button', {
        name: 'Abschnittsleiter eintragen: 2 Abschnitte ohne Leitung',
      }),
      'EA West',
    );
    expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/einsatzabschnitte?abschnitt=3&leiter=1');
  });

  it('überall besetzt: kein Ausweg', () => {
    const { container } = renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={[abschnitt(1, { name: 'EA Nord', leiter_name: 'Anna Leiter' })]}
        einheiten={daten([])}
      />,
    );
    expect(werkzeuge(container).queryByText(/Abschnittsleiter eintragen/)).toBeNull();
  });

  it('ohne Schreibrecht gesperrt, der Kurzgrund steht daneben (M16)', () => {
    const { container } = renderMitProviders(
      <Organigramm
        einsatz={
          {
            ...EINSATZ,
            meine_rolle: 'beobachter',
            meine_rechte: rechteFuer('beobachter'),
          } as EinsatzAnzeige
        }
        abschnitte={ABSCHNITTE}
        einheiten={daten(EINHEITEN)}
      />,
    );
    const knopf = werkzeuge(container).getByRole('button', { name: /Abschnittsleiter eintragen/ });
    expect(knopf).toBeDisabled();
    expect(knopf).toHaveAccessibleDescription(fehlendesRechtGrund('einsatzabschnitte'));
    expect(
      werkzeuge(container).getByText(fehlendesRechtGrund('einsatzabschnitte')),
    ).toBeInTheDocument();
    expect(werkzeuge(container).queryByRole('link')).toBeNull();
  });

  it('steht in der Werkzeugzeile und wird nicht gedruckt', () => {
    const { container } = renderMitProviders(
      <Organigramm einsatz={EINSATZ} abschnitte={ABSCHNITTE} einheiten={daten(EINHEITEN)} />,
    );
    const sprung = screen.getByRole('link', { name: /Abschnittsleiter eintragen/ });
    expect(sprung.closest('.organigramm-no-print')).not.toBeNull();
    expect(container.querySelector('[data-lfh="org-ohne-leitung"]')!.contains(sprung)).toBe(false);
  });
});

describe('Organigramm — Ausweg „Einheiten ohne Führer“ (LLH-2467)', () => {
  beforeEach(() => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false } }),
    );
    vi.mocked(ladeMitglieder).mockReset().mockResolvedValue([]);
    navigiere.mockReset();
  });

  const werkzeuge = (c: HTMLElement) =>
    within(c.querySelector('[data-lfh="org-werkzeuge"]') as HTMLElement);
  const OHNE_FUEHRER = einheit(11, { name: 'Trupp West', abschnitt_id: 1 });

  it('eine Einheit ohne Führer: ein Sprung auf ihr Feld „Einheitsführer“ (Feldmarke)', () => {
    const { container } = renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={ABSCHNITTE}
        einheiten={daten([...EINHEITEN, OHNE_FUEHRER])}
      />,
    );
    expect(
      werkzeuge(container).getByRole('link', {
        name: 'Einheitsführer eintragen für Einheit Trupp West',
      }),
    ).toHaveAttribute('href', '/einsaetze/1/einheiten/11?feld=fuehrer');
  });

  it('mehrere: ein Menü mit den Namen der Einheiten, jede führt auf ihr Feld', async () => {
    const { container } = renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={ABSCHNITTE}
        einheiten={daten([...EINHEITEN, OHNE_FUEHRER, einheit(12, { name: 'Lose' })])}
      />,
    );
    expect(werkzeuge(container).queryByRole('link', { name: /Einheitsführer/ })).toBeNull();
    await waehleMenueEintrag(
      werkzeuge(container).getByRole('button', {
        name: 'Einheitsführer eintragen: 2 Einheiten ohne Führer',
      }),
      'Lose',
    );
    expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/einheiten/12?feld=fuehrer');
  });

  it('alle Einheiten geführt: kein Ausweg', () => {
    const { container } = renderMitProviders(
      <Organigramm einsatz={EINSATZ} abschnitte={ABSCHNITTE} einheiten={daten(EINHEITEN)} />,
    );
    expect(werkzeuge(container).queryByText(/Einheitsführer eintragen/)).toBeNull();
  });

  it('ohne Schreibrecht gesperrt, der Kurzgrund steht daneben (M16)', () => {
    const { container } = renderMitProviders(
      <Organigramm
        einsatz={
          {
            ...EINSATZ,
            meine_rolle: 'beobachter',
            meine_rechte: rechteFuer('beobachter'),
          } as EinsatzAnzeige
        }
        abschnitte={ABSCHNITTE}
        einheiten={daten([...EINHEITEN, OHNE_FUEHRER])}
      />,
    );
    const knopf = werkzeuge(container).getByRole('button', { name: /Einheitsführer eintragen/ });
    expect(knopf).toBeDisabled();
    expect(knopf).toHaveAccessibleDescription(fehlendesRechtGrund('einheiten'));
    expect(werkzeuge(container).queryByRole('link', { name: /Einheitsführer/ })).toBeNull();
  });

  it('ohne Freigabe des Moduls Einheiten gesperrt: „Modul Einheiten gesperrt“', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false }, einheiten: { zugriff: false } }),
    );
    const { container } = renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={ABSCHNITTE}
        einheiten={daten([...EINHEITEN, OHNE_FUEHRER])}
      />,
    );
    await waitFor(() =>
      expect(
        werkzeuge(container).getByRole('button', { name: /Einheitsführer eintragen/ }),
      ).toBeDisabled(),
    );
    expect(
      werkzeuge(container).getByRole('button', { name: /Einheitsführer eintragen/ }),
    ).toHaveAccessibleDescription(MODUL_EINHEITEN_GESPERRT);
  });

  it('steht in der Werkzeugzeile und wird nicht gedruckt', () => {
    const { container } = renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={ABSCHNITTE}
        einheiten={daten([...EINHEITEN, OHNE_FUEHRER])}
      />,
    );
    const sprung = screen.getByRole('link', { name: /Einheitsführer eintragen/ });
    expect(sprung.closest('.organigramm-no-print')).not.toBeNull();
    expect(container.querySelector('[data-lfh="org-ohne-leitung"]')!.contains(sprung)).toBe(false);
  });
});

describe('Organigramm — veralteter Stand (LLH-1927)', () => {
  beforeEach(() => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false } }),
    );
    vi.mocked(ladeMitglieder).mockReset().mockResolvedValue([]);
  });

  it('steht in der Standzeile des Organigramms und ruft von dort erneut ab', async () => {
    const wiederholen = vi.fn();
    renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={ABSCHNITTE}
        einheiten={daten(EINHEITEN)}
        veraltet={{ deckt: [], onWiederholen: wiederholen }}
      />,
    );
    const stand = document.querySelector('[data-lfh="org-stand"]') as HTMLElement;
    expect(within(stand).getByText('Stand womöglich veraltet')).toBeInTheDocument();
    await userEvent.click(within(stand).getByRole('button', { name: 'Erneut abrufen' }));
    expect(wiederholen).toHaveBeenCalledTimes(1);
  });
});

describe('Organigramm — Kasten „Sachgebiete“', () => {
  beforeEach(() => {
    vi.mocked(ladeMitglieder).mockReset().mockResolvedValue([]);
    vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
  });

  function container() {
    return renderMitProviders(
      <Organigramm einsatz={EINSATZ} abschnitte={ABSCHNITTE} einheiten={daten(EINHEITEN)} />,
    );
  }

  // Spec `fuehrungsorganisation`, Kasten neben der Einsatzleitung (i6k6mzed, D7; LLH-2287).
  it('zeigt die geführten Sachgebiete in S-Folge mit den Namen der Mitglieder, alphabetisch', async () => {
    vi.mocked(ladeMitglieder).mockResolvedValue([
      mitglied(1, 'Clara Lage', 's2'),
      mitglied(2, 'Albert Lage', 's2'),
      mitglied(3, 'Bert Personal', 's1'),
      mitglied(4, 'Lea Leitung', 'el'),
      mitglied(5, 'Otto Ohne'),
    ]);
    container();
    const kasten = await screen.findByRole('group', { name: 'Sachgebiete' });
    const zeilen = within(kasten)
      .getAllByRole('listitem')
      .map((z) => z.textContent);
    expect(zeilen).toEqual(['S1Bert Personal', 'S2Albert Lage, Clara Lage']);
  });

  it('heißt „Sachgebiete“ und nennt S7, sobald ein Mitglied es trägt (LLH-2287)', async () => {
    vi.mocked(ladeMitglieder).mockResolvedValue([
      mitglied(1, 'Paula Psnv', 's7'),
      mitglied(2, 'Bert Personal', 's1'),
    ]);
    container();
    const kasten = await screen.findByRole('group', { name: 'Sachgebiete' });
    expect(within(kasten).getByText('Sachgebiete')).toBeInTheDocument();
    expect(within(kasten).queryByText('Stab')).toBeNull();
    const zeilen = within(kasten)
      .getAllByRole('listitem')
      .map((z) => z.textContent);
    expect(zeilen).toEqual(['S1Bert Personal', 'S7Paula Psnv']);
  });

  it('zeigt ohne geführtes Sachgebiet keinen Kasten', async () => {
    vi.mocked(ladeMitglieder).mockResolvedValue([mitglied(4, 'Lea Leitung', 'el')]);
    container();
    await waitFor(() => expect(ladeMitglieder).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('group', { name: 'Sachgebiete' })).toBeNull();
  });

  // Eine Modulfreigabe ist nicht nötig: das frühere Modul `stab` spielt keine Rolle mehr.
  it('zeigt den Kasten auch bei ausgeblendetem Altmodul `stab`', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false } }),
    );
    vi.mocked(ladeMitglieder).mockResolvedValue([mitglied(1, 'Clara Lage', 's2')]);
    container();
    const kasten = await screen.findByRole('group', { name: 'Sachgebiete' });
    expect(within(kasten).getByText('Clara Lage')).toBeInTheDocument();
  });

  it('zeigt den Kasten, sobald er geladen ist, auch unter ruhendem Zeiger (LLH-1166)', async () => {
    let antworte: (m: MitgliedAnzeige[]) => void = () => {};
    vi.mocked(ladeMitglieder).mockReturnValueOnce(new Promise((r) => (antworte = r)));
    container();
    fireEvent.pointerEnter(screen.getByRole('region', { name: 'Organigramm' }), {
      pointerType: 'mouse',
    });
    await waitFor(() => expect(ladeMitglieder).toHaveBeenCalled());
    expect(screen.queryByRole('group', { name: 'Sachgebiete' })).toBeNull();
    await act(async () => antworte([mitglied(1, 'Clara Lage', 's1')]));
    const kasten = await screen.findByRole('group', { name: 'Sachgebiete' });
    expect(within(kasten).getByText('Clara Lage')).toBeInTheDocument();
    expect(screen.getByText('Live pausiert')).toBeInTheDocument();
  });

  it('zeigt keinen Kasten, wenn der Abruf der Mitglieder scheitert', async () => {
    vi.mocked(ladeMitglieder).mockRejectedValue(new Error('kaputt'));
    container();
    await waitFor(() => expect(ladeMitglieder).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('group', { name: 'Sachgebiete' })).toBeNull();
  });
});

describe('Organigramm — In Lagebericht übernehmen', () => {
  beforeEach(() => {
    navigiere.mockReset();
    vi.mocked(legeLageberichtAn).mockClear();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false } }),
    );
    vi.mocked(ladeMitglieder).mockReset().mockResolvedValue([]);
  });

  function container(einsatz = EINSATZ, einheiten: Quelle<Einheit> = daten(EINHEITEN)) {
    return renderMitProviders(
      <Organigramm einsatz={einsatz} abschnitte={ABSCHNITTE} einheiten={einheiten} />,
    );
  }

  it('legt EINEN Freitext-Bericht mit der Gliederung an und öffnet ihn', async () => {
    container();
    const knopf = await screen.findByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/lageberichte/77'));
    expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledTimes(1);
    const [einsatzId, eingabe] = vi.mocked(legeLageberichtAn).mock.calls[0];
    expect(einsatzId).toBe(1);
    expect(eingabe.vorlage).toBe('freitext');
    expect(eingabe.titel).toMatch(/^Führungsorganisation \S+/);
    expect(eingabe.abschnitte).toHaveLength(1);
    expect(eingabe.abschnitte![0].schluessel).toBe('text');
    expect(eingabe.abschnitte![0].text).toContain('**EA Nord** · Rufname EA-N');
    expect(eingabe.abschnitte![0].text).toContain('- Leitung nicht erfasst');
  });

  it('übernimmt den erfassten Einsatzleiter (LFH-1199)', async () => {
    vi.mocked(ladeFuehrungsstelle).mockResolvedValueOnce({
      art: 'mobil',
      sprechgruppen: [],
      verbindungen: [],
      fahrzeug_ids: [],
      einsatzleiter: {
        art: 'extern',
        name: 'KBM Weber',
        personal_noch_disponiert: false,
        seit: '2026-10-11 12:30:00',
      },
    });
    container();
    await screen.findByText('KBM Weber (extern)');
    const knopf = screen.getByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledTimes(1));
    const text = vi.mocked(legeLageberichtAn).mock.calls[0][1].abschnitte![0].text;
    expect(text).toMatch(/- Einsatzleiter: KBM Weber \(extern\) \(seit 11\d{4}okt26\)/);
  });

  it('sperrt die Übernahme, solange die Führungsstelle lädt', async () => {
    vi.mocked(ladeFuehrungsstelle).mockReturnValueOnce(new Promise(() => {}));
    container();
    const knopf = await screen.findByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(ladeModulFreigaben).toHaveBeenCalled());
    expect(knopf).toBeDisabled();
  });

  it('nimmt den Stand aus dem Datenstand, nicht aus dem Klick', async () => {
    renderMitProviders(
      <Organigramm
        einsatz={EINSATZ}
        abschnitte={ABSCHNITTE}
        einheiten={daten(EINHEITEN)}
        datenstand={new Date('2026-01-01T10:12:00Z').getTime()}
      />,
    );
    const knopf = await screen.findByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledTimes(1));
    const eingabe = vi.mocked(legeLageberichtAn).mock.calls[0][1];
    expect(eingabe.titel).toMatch(/^Führungsorganisation 01\d{4}jan26$/);
  });

  it('schreibt einen gescheiterten Abruf der Mitglieder in den Bericht', async () => {
    vi.mocked(ladeMitglieder).mockRejectedValue(new Error('kaputt'));
    container();
    await waitFor(() => expect(ladeMitglieder).toHaveBeenCalled());
    const knopf = await screen.findByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledTimes(1));
    expect(vi.mocked(legeLageberichtAn).mock.calls[0][1].abschnitte![0].text).toContain(
      '- Führungsfunktionen: Mitglieder nicht geladen',
    );
  });

  it('übernimmt die Führungsfunktionen aus den Mitgliedern (i6k6mzed, D7)', async () => {
    vi.mocked(ladeMitglieder).mockResolvedValue([mitglied(1, 'Dora Einsatz', 's3')]);
    container();
    await screen.findByRole('group', { name: 'Sachgebiete' });
    const knopf = screen.getByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledTimes(1));
    expect(vi.mocked(legeLageberichtAn).mock.calls[0][1].abschnitte![0].text).toContain(
      '- Führungsfunktionen: S3 Dora Einsatz',
    );
  });

  it('sperrt die Übernahme, solange die Einheiten laden', async () => {
    container(EINSATZ, { zustand: 'laden', daten: [] });
    expect(await screen.findByRole('button', { name: /In Lagebericht übernehmen/ })).toBeDisabled();
    // Der Grund steht am Knopf: er dreht, solange eine Quelle lädt (kein Tooltip, LFH-1078).
    expect(screen.getByRole('button', { name: /In Lagebericht übernehmen/ })).toHaveClass(
      'ant-btn-loading',
    );
  });

  it('sperrt die Übernahme, solange die Mitglieder laden', async () => {
    vi.mocked(ladeMitglieder).mockReturnValue(new Promise(() => {}));
    container();
    await waitFor(() => expect(ladeMitglieder).toHaveBeenCalled());
    expect(await screen.findByRole('button', { name: /In Lagebericht übernehmen/ })).toBeDisabled();
  });

  it('zeigt einen Fehler an der Seite und navigiert nicht', async () => {
    vi.mocked(legeLageberichtAn).mockRejectedValueOnce(
      new ApiError(422, 'Einsatz ist abgeschlossen'),
    );
    container();
    const knopf = await screen.findByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    expect(await screen.findByText('Einsatz ist abgeschlossen')).toBeInTheDocument();
    expect(navigiere).not.toHaveBeenCalled();
  });

  it('fehlt ohne Schreibrecht', async () => {
    container({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige);
    expect(await screen.findByRole('button', { name: 'Alle aufklappen' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /In Lagebericht übernehmen/ })).toBeNull();
  });

  it('fehlt, wenn das Modul Lageberichte nicht freigegeben ist', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false }, lageberichte: { sichtbar: false } }),
    );
    container();
    await waitFor(() => expect(ladeModulFreigaben).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: /In Lagebericht übernehmen/ })).toBeNull();
  });
});

describe('Organigramm — Druck', () => {
  beforeEach(() => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false } }),
    );
  });

  it('ist eine Druckwurzel mit Druckkopf „Führungsorganisation“', () => {
    const { container } = renderMitProviders(
      <Organigramm einsatz={EINSATZ} abschnitte={ABSCHNITTE} einheiten={daten(EINHEITEN)} />,
    );
    const wurzel = container.querySelector('[data-lfh="druckwurzel"]');
    expect(wurzel).not.toBeNull();
    expect(within(wurzel as HTMLElement).getByText('Führungsorganisation')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-lfh="druckwurzel"]')).toHaveLength(1);
  });

  it('trägt selbst keinen Druckknopf: gedruckt wird aus dem Seitenkopf (LLH-1836)', () => {
    renderMitProviders(
      <Organigramm einsatz={EINSATZ} abschnitte={ABSCHNITTE} einheiten={daten(EINHEITEN)} />,
    );
    expect(screen.queryByRole('button', { name: /Drucken/ })).toBeNull();
  });

  it('klappt vor dem Druck aus dem Seitenkopf alles auf', async () => {
    const drucke = vi.spyOn(window, 'print').mockImplementation(() => {});
    // Dieselbe Verdrahtung wie `EinsatzabschnittePage`: Klappzustand außen, Druck im Kopf.
    function MitKopf() {
      const [zu, setZu] = useState<ReadonlySet<string>>(new Set());
      const wege = useDruckNebenwege({ vorDemDruck: () => setZu(new Set()) });
      return (
        <EinsatzSeite titel="Abschnitte" weitere={{ name: 'Weitere', eintraege: wege }}>
          <Organigramm
            einsatz={EINSATZ}
            abschnitte={ABSCHNITTE}
            einheiten={daten(EINHEITEN)}
            zugeklappt={zu}
            onZugeklappt={setZu}
          />
        </EinsatzSeite>
      );
    }
    renderMitProviders(<MitKopf />);
    await userEvent.click(screen.getByRole('button', { name: 'Alle zuklappen' }));
    expect(screen.queryByRole('link', { name: '1. Zug' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Drucken / als PDF' }));
    expect(await screen.findByRole('link', { name: '1. Zug' })).toBeInTheDocument();
    await waitFor(() => expect(drucke).toHaveBeenCalledTimes(1));
    drucke.mockRestore();
  });
});

/**
 * Trefffläche der Namenslinks (LFH-365, Muster `bedienzielStil`): ein `<a>` erbt keine
 * Steuerhöhe. Geprüft wird die reine Stilfunktion gegen die Dichtestufen; die Böden stehen als
 * LITERALE da, sonst prüfte der Token sich selbst.
 */
describe('baumZielStil', () => {
  const tokenFuer = (stufe: keyof typeof dichten) => ({
    controlHeight: dichten[stufe].zeilenhoehe,
  });

  it('trägt den Boden aus controlHeight — 30 / 48 / 72 px', () => {
    expect(baumZielStil(tokenFuer('kompakt')).minHeight).toBe(30);
    expect(baumZielStil(tokenFuer('komfortabel')).minHeight).toBe(48);
    expect(baumZielStil(tokenFuer('handschuh')).minHeight).toBe(72);
  });

  it('ist ein Block in der Zeile, damit die Höhe greift', () => {
    expect(baumZielStil(tokenFuer('kompakt')).display).toBe('inline-flex');
  });

  it('hängt an den Namenslinks', () => {
    bild();
    const link = screen.getByRole('link', { name: 'EA Nord' });
    expect(link.style.display).toBe('inline-flex');
    expect(link.style.minHeight).not.toBe('');
  });
});
