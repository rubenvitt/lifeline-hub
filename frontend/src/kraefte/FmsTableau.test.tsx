import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useQuery } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, GRUND_VERALTET } from '../api/client';
import { listeEinsatzFahrzeuge, updateDisposition } from '../api/einsatzFahrzeuge';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzFahrzeug, Einheit, FahrzeugStatus } from '../api/types';
import type { StatusBedienung } from '../components/StatusWahl';
import { renderMitProviders } from '../test/utils';
import FmsTableau, { grosseZiffer, kachelRasterStil, type FmsTableauProps } from './FmsTableau';
import { useFahrzeugStatusWechsel } from './useFahrzeugStatusWechsel';

vi.mock('../api/einsatzFahrzeuge', () => ({
  updateDisposition: vi.fn(),
  listeEinsatzFahrzeuge: vi.fn(),
  nimmStatuswechselZurueck: vi.fn(),
}));

const KATALOG: FahrzeugStatus[] = [
  {
    id: 1,
    label: '2 – Frei auf Wache',
    kategorie: 'verfuegbar',
    farbe: null,
    fms_anker: 2,
    sortier: 20,
  },
  {
    id: 2,
    label: '3 – Einsatz übernommen',
    kategorie: 'gebunden',
    farbe: null,
    fms_anker: 3,
    sortier: 30,
  },
  {
    id: 3,
    label: '4 – Am Einsatzort',
    kategorie: 'gebunden',
    farbe: null,
    fms_anker: 4,
    sortier: 40,
  },
  // Doppelt belegte Ziffer 3 — der Anker ist nicht eindeutig.
  {
    id: 4,
    label: 'Anfahrt Bereitstellungsraum',
    kategorie: 'gebunden',
    farbe: null,
    fms_anker: 3,
    sortier: 35,
  },
  { id: 5, label: 'Reserve', kategorie: 'verfuegbar', farbe: null, fms_anker: null, sortier: 90 },
];

function fzg(id: number, funkrufname: string, overrides: Partial<EinsatzFahrzeug> = {}) {
  return {
    id,
    einsatz_id: 7,
    fahrzeug_id: id,
    einheit_id: 1,
    ist_adhoc: false,
    funkrufname,
    status_id: 2,
    status_label: '3 – Einsatz übernommen',
    status_kategorie: 'gebunden',
    status_farbe: null,
    // UTC ohne Zonenkennung, wie der Server sie liefert.
    status_seit: '2026-09-23 12:05:00',
    ...overrides,
  } as unknown as EinsatzFahrzeug;
}

const EINHEITEN = [
  { id: 1, name: 'Zug 1', abschnitt_id: 10, abschnitt_name: 'EA Nord' },
] as unknown as Einheit[];

function bedienung(overrides: Partial<StatusBedienung> = {}) {
  const onWaehlen = vi.fn();
  const von = vi.fn((ef: EinsatzFahrzeug): StatusBedienung => ({
    optionen: [],
    aktuell: ef.status_id,
    kennung: ef.funkrufname,
    onWaehlen,
    ...overrides,
  }));
  return { von, onWaehlen };
}

function zeige(props: Partial<FmsTableauProps> = {}) {
  const b = bedienung();
  const alle: FmsTableauProps = {
    fahrzeuge: [fzg(10, 'Florian 1')],
    katalog: KATALOG,
    einheiten: EINHEITEN,
    darfSchreiben: true,
    bedienungVon: b.von,
    ...props,
  };
  const r = renderMitProviders(<FmsTableau {...alle} />);
  return { ...r, ...b, props: alle };
}

const ausloeser = (funkrufname: string) =>
  screen.getByRole('button', { name: `Status von ${funkrufname} ändern` });

/** Ziffer am fokussierten Auslöser — fireEvent, weil nur der keydown zählt. */
function tippe(ziel: HTMLElement, key: string, extra: Partial<KeyboardEventInit> = {}) {
  act(() => ziel.focus());
  fireEvent.keyDown(ziel, { key, ...extra });
}

afterEach(() => {
  document.querySelectorAll('[data-test-portal]').forEach((n) => n.remove());
});

describe('FmsTableau (LFH-642)', () => {
  it('zeigt je Abschnitt ein Paneel und je Fahrzeug Funkrufname, S-Code, Wort, Seit und Einheit', () => {
    zeige({ fahrzeuge: [fzg(10, 'Florian 1'), fzg(11, 'MTW', { einheit_id: null })] });
    expect(screen.getByRole('heading', { name: 'EA Nord' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'ohne Einheit' })).toBeInTheDocument();

    const kachel = ausloeser('Florian 1').closest<HTMLElement>('[data-lfh="fms-kachel"]')!;
    // Rufname groß (22 px Mono), Ziffer als großer Statusblock (40 px), Wort ohne Präfix „3 – “.
    expect(within(kachel).getByText('Florian 1')).toHaveStyle({ fontSize: '22px' });
    expect(within(ausloeser('Florian 1')).getByText('3')).toHaveStyle({ fontSize: '40px' });
    expect(within(kachel).getByText('Einsatz übernommen')).toBeInTheDocument();
    expect(within(kachel).getByText(/^seit \d{4}/)).toBeInTheDocument();
    expect(within(kachel).getByText('Zug 1')).toBeInTheDocument();
  });

  it('zeigt Fahrzeugtyp und Einheit in einer Zeile, lässt Fehlendes aus (LLH-1782)', () => {
    zeige({
      fahrzeuge: [
        fzg(10, 'Florian 1', { fahrzeugtyp: 'RTW' }),
        fzg(11, 'MTW', { fahrzeugtyp: null, einheit_id: null }),
      ],
    });
    const k1 = ausloeser('Florian 1').closest<HTMLElement>('[data-lfh="fms-kachel"]')!;
    expect(within(k1).getByText('RTW · Zug 1')).toBeInTheDocument();
    const k2 = ausloeser('MTW').closest<HTMLElement>('[data-lfh="fms-kachel"]')!;
    expect(k2.querySelector('[data-lfh="fms-zusatz"]')?.textContent).not.toMatch(/·/);
  });

  it('Kacheln mindestens 240 px, eine einzelne wird nicht fensterbreit (auto-fill)', () => {
    expect(kachelRasterStil({ marginXS: 8 }).gridTemplateColumns).toBe(
      'repeat(auto-fill, minmax(min(100%, 240px), 1fr))',
    );
    expect(grosseZiffer('S4')).toBe('4');
    expect(grosseZiffer(null)).toBeNull();
  });

  it('erklärt den Tastenweg nicht in einem Satz — der S-Code im Menü ist die Ziffer (LFH-1078)', async () => {
    const { unmount } = zeige();
    expect(screen.queryByText(/setzt den Status/)).toBeNull();
    // Hilfstechnik erfährt die Ziffern am Auslöser — nur die eindeutig belegten (3 ist doppelt).
    expect(ausloeser('Florian 1')).toHaveAttribute('aria-keyshortcuts', '2 4');
    await userEvent.click(ausloeser('Florian 1'));
    const menue = document.querySelector<HTMLElement>('.ant-dropdown [role="menu"]')!;
    expect(within(menue).getByText(/^S4 · /)).toBeInTheDocument();
    unmount();
    zeige({ darfSchreiben: false });
    // Ohne Schreibrecht kein Auslöser — nur der Statusblock ohne Rahmen.
    expect(screen.queryByRole('button', { name: /Status von/ })).toBeNull();
    expect(document.querySelectorAll('[data-lfh="status-block"]').length).toBeGreaterThan(0);
  });

  describe('Ziffern', () => {
    it('eine eindeutig belegte Ziffer setzt den Status der fokussierten Kachel', () => {
      const { onWaehlen } = zeige();
      tippe(ausloeser('Florian 1'), '4');
      expect(onWaehlen).toHaveBeenCalledExactlyOnceWith(3, 2);
    });

    it('trifft die Kachel, in der der Fokus steht — nicht die erste', () => {
      const b = bedienung();
      zeige({
        fahrzeuge: [fzg(10, 'Florian 1'), fzg(11, 'Florian 2')],
        bedienungVon: b.von,
      });
      tippe(ausloeser('Florian 2'), '2');
      expect(b.onWaehlen).toHaveBeenCalledExactlyOnceWith(1, 2);
      expect(b.von.mock.calls[b.von.mock.calls.length - 1]?.[0].id).toBe(11);
    });

    it('eine doppelt belegte Ziffer setzt NICHTS und sagt warum', async () => {
      const { onWaehlen } = zeige({ fahrzeuge: [fzg(10, 'Florian 1', { status_id: 3 })] });
      tippe(ausloeser('Florian 1'), '3');
      expect(onWaehlen).not.toHaveBeenCalled();
      expect(
        await screen.findByText('Ziffer 3 ist im Statuskatalog 2-fach belegt'),
      ).toBeInTheDocument();
    });

    it('eine unbelegte Ziffer setzt nichts', async () => {
      const { onWaehlen } = zeige();
      tippe(ausloeser('Florian 1'), '9');
      expect(onWaehlen).not.toHaveBeenCalled();
      expect(await screen.findByText(/Ziffer 9 ist keinem Status zugeordnet/)).toBeInTheDocument();
    });

    it('der aktuelle Status wird nicht erneut gesetzt', () => {
      const { onWaehlen } = zeige({ fahrzeuge: [fzg(10, 'Florian 1', { status_id: 3 })] });
      tippe(ausloeser('Florian 1'), '4');
      expect(onWaehlen).not.toHaveBeenCalled();
    });

    it('mit Strg, ⌘ oder Alt ist die Ziffer kein Statuswechsel', () => {
      const { onWaehlen } = zeige();
      const knopf = ausloeser('Florian 1');
      tippe(knopf, '4', { ctrlKey: true });
      tippe(knopf, '4', { metaKey: true });
      tippe(knopf, '4', { altKey: true });
      expect(onWaehlen).not.toHaveBeenCalled();
    });

    it('während eine Mutation läuft, nimmt die Kachel keine Ziffer an', () => {
      const b = bedienung({ gesperrt: true });
      zeige({ bedienungVon: b.von });
      // Der gesperrte Knopf ist `disabled` und nicht fokussierbar — der Riegel muss auch halten, wenn
      // das Ereignis von anderswo aus der Kachel kommt.
      const kachel = ausloeser('Florian 1').closest<HTMLElement>('[data-lfh="fms-kachel"]')!;
      fireEvent.keyDown(kachel, { key: '4' });
      expect(b.onWaehlen).not.toHaveBeenCalled();
    });

    it('ausserhalb einer Kachel (Tastenhinweis, Paneelkopf) wirkt keine Ziffer', () => {
      const { onWaehlen } = zeige();
      fireEvent.keyDown(screen.getByRole('heading', { name: 'EA Nord' }), { key: '4' });
      expect(onWaehlen).not.toHaveBeenCalled();
    });

    it('eine Ziffer im geöffneten Statusmenü (Portal) setzt nichts', async () => {
      const { onWaehlen } = zeige();
      await userEvent.click(ausloeser('Florian 1'));
      const menue = document.querySelector<HTMLElement>('.ant-dropdown [role="menu"]')!;
      expect(menue).not.toBeNull();
      // Das Synthetic Event steigt aus dem Portal auf, der DOM-Vorfahr ist aber keine Kachel.
      fireEvent.keyDown(menue, { key: '4' });
      expect(onWaehlen).not.toHaveBeenCalled();
    });
  });

  it('zeigt während der eigenen Mutation kein „Seit" — die neue Zeit kennt erst der Server', () => {
    const b = bedienung({ laeuft: true });
    zeige({ bedienungVon: b.von });
    const kachel = ausloeser('Florian 1').closest<HTMLElement>('[data-lfh="fms-kachel"]')!;
    expect(within(kachel).getByText('seit …')).toBeInTheDocument();
  });

  it('zeigt „seit —" ohne Zeitstempel', () => {
    zeige({ fahrzeuge: [fzg(10, 'Florian 1', { status_seit: null })] });
    expect(screen.getByText('seit —')).toBeInTheDocument();
  });

  it('läuft ohne Einheiten ungegliedert weiter und nennt den Grund', () => {
    zeige({
      einheiten: null,
      einheitenHinweis: 'Einheiten nicht abrufbar — Fahrzeuge ohne Gliederung',
    });
    expect(screen.getByRole('heading', { name: 'Alle Fahrzeuge' })).toBeInTheDocument();
    expect(screen.getByText(/Einheiten nicht abrufbar/)).toBeInTheDocument();
    // Ohne Liste ist die Einheit UNBEKANNT, nicht „keine" — die Zeile fehlt deshalb.
    expect(screen.queryByText('ohne Einheit')).toBeNull();
    expect(ausloeser('Florian 1')).toBeInTheDocument();
  });

  it('sagt es, wenn nichts disponiert ist', () => {
    zeige({ fahrzeuge: [] });
    expect(screen.getByText('Noch keine Fahrzeuge disponiert')).toBeInTheDocument();
  });

  describe('Zufluss (Kriterium 12)', () => {
    it('hält ein neues Fahrzeug hinter dem Sammelbanner, solange der Fokus im Tableau steht', async () => {
      const { rerender, props } = zeige();
      act(() => ausloeser('Florian 1').focus());
      rerender(<FmsTableau {...props} fahrzeuge={[...props.fahrzeuge, fzg(11, 'Florian 0')]} />);

      expect(screen.queryByText('Florian 0')).toBeNull();
      const banner = screen.getByRole('status');
      expect(banner).toHaveTextContent('1 neues Fahrzeug');
      await userEvent.click(within(banner).getByRole('button', { name: 'anzeigen' }));
      expect(screen.getByText('Florian 0')).toBeInTheDocument();
    });

    it('ohne Fokus im Tableau steht ein neues Fahrzeug sofort da', () => {
      const { rerender, props } = zeige();
      rerender(<FmsTableau {...props} fahrzeuge={[...props.fahrzeuge, fzg(11, 'Florian 0')]} />);
      expect(screen.getByText('Florian 0')).toBeInTheDocument();
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('ein Wechsel ins Statusmenü (Portal) taut die Schleuse NICHT auf', () => {
      const { rerender, props } = zeige();
      const knopf = ausloeser('Florian 1');
      act(() => knopf.focus());
      // jsdom schiebt den Fokus beim Öffnen nicht ins Portal; ein Test, der nur das Menü öffnet,
      // belegte nichts. Deshalb der Handler direkt.
      const portal = document.createElement('div');
      portal.className = 'ant-dropdown';
      portal.dataset.testPortal = '';
      document.body.appendChild(portal);
      fireEvent.focusOut(knopf, { relatedTarget: portal });

      rerender(<FmsTableau {...props} fahrzeuge={[...props.fahrzeuge, fzg(11, 'Florian 0')]} />);
      expect(screen.queryByText('Florian 0')).toBeNull();
    });

    it('verlässt der Fokus das Tableau, taut die Schleuse auf', () => {
      const { rerender, props } = zeige();
      const knopf = ausloeser('Florian 1');
      act(() => knopf.focus());
      fireEvent.focusOut(knopf, { relatedTarget: document.body });
      rerender(<FmsTableau {...props} fahrzeuge={[...props.fahrzeuge, fzg(11, 'Florian 0')]} />);
      expect(screen.getByText('Florian 0')).toBeInTheDocument();
    });
  });

  /**
   * Während der Mutation sind alle Auslöser `disabled`, und ein fokussierter Knopf verliert den
   * Fokus an `<body>` (`focusout` ohne `relatedTarget`). jsdom tut das nicht selbst — der Test
   * spielt es mit `blur()` nach.
   */
  describe('Fokus nach dem Statuswechsel', () => {
    function zeigeMitSperre() {
      const onWaehlen = vi.fn();
      const offen = (ef: EinsatzFahrzeug): StatusBedienung => ({
        optionen: [],
        aktuell: ef.status_id,
        kennung: ef.funkrufname,
        onWaehlen,
      });
      const gesperrt = (ef: EinsatzFahrzeug): StatusBedienung => ({
        ...offen(ef),
        gesperrt: true,
        laeuft: ef.id === 10,
      });
      const props: FmsTableauProps = {
        fahrzeuge: [fzg(10, 'Florian 1')],
        katalog: KATALOG,
        einheiten: EINHEITEN,
        darfSchreiben: true,
        bedienungVon: offen,
      };
      const r = renderMitProviders(<FmsTableau {...props} />);
      return { ...r, props, offen, gesperrt, onWaehlen };
    }

    it('gibt den Fokus zurück, und die Schleuse bleibt dabei zu', () => {
      const { rerender, props, offen, gesperrt, onWaehlen } = zeigeMitSperre();
      const neu = [...props.fahrzeuge, fzg(11, 'Florian 0')];
      tippe(ausloeser('Florian 1'), '4');
      expect(onWaehlen).toHaveBeenCalledExactlyOnceWith(3, 2);

      // Mutation läuft: Fokus fällt auf <body>, Knopf gesperrt, ein neues Fahrzeug kommt an. Der
      // Fokusverlust steht VOR der Sperre, weil jsdom `blur()` an einem gesperrten Knopf ignoriert.
      act(() => ausloeser('Florian 1').blur());
      rerender(<FmsTableau {...props} fahrzeuge={neu} bedienungVon={gesperrt} />);
      expect(document.activeElement).toBe(document.body);
      expect(screen.queryByText('Florian 0')).toBeNull();

      // Mutation fertig: der Fokus steht wieder am Auslöser, die zweite Ziffer wirkt.
      rerender(<FmsTableau {...props} fahrzeuge={neu} bedienungVon={offen} />);
      expect(ausloeser('Florian 1')).toHaveFocus();
      expect(screen.queryByText('Florian 0')).toBeNull();
      fireEvent.keyDown(ausloeser('Florian 1'), { key: '2' });
      expect(onWaehlen).toHaveBeenLastCalledWith(1, 2);
    });

    it('auch über das Menü', async () => {
      const { rerender, props, offen, gesperrt, onWaehlen } = zeigeMitSperre();
      await userEvent.click(ausloeser('Florian 1'));
      const menue = document.querySelector<HTMLElement>(
        '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
      )!;
      await userEvent.click(within(menue).getByRole('menuitem', { name: /S4 · Am Einsatzort/ }));
      expect(onWaehlen).toHaveBeenCalledWith(3, 2);

      // Das Menü gibt den Fokus nur bei Escape zurück; in jsdom bleibt er stehen, deshalb von Hand.
      act(() => (document.activeElement as HTMLElement | null)?.blur());
      rerender(<FmsTableau {...props} bedienungVon={gesperrt} />);
      expect(document.activeElement).toBe(document.body);
      rerender(<FmsTableau {...props} bedienungVon={offen} />);
      expect(ausloeser('Florian 1')).toHaveFocus();
    });

    it('holt den Fokus nicht zurück, wenn die Person inzwischen woanders steht', () => {
      const { rerender, props, offen, gesperrt } = zeigeMitSperre();
      const woanders = document.createElement('button');
      document.body.appendChild(woanders);
      try {
        tippe(ausloeser('Florian 1'), '4');
        rerender(<FmsTableau {...props} bedienungVon={gesperrt} />);
        act(() => woanders.focus());
        rerender(<FmsTableau {...props} bedienungVon={offen} />);
        expect(woanders).toHaveFocus();
      } finally {
        woanders.remove();
      }
    });

    /** Das Tableau am echten Schreibweg: die Rückfrage liegt zwischen den zwei Mutationen. */
    function AmSchreibweg() {
      const { data = [] } = useQuery({
        queryKey: einsatzKeys.fahrzeuge(7),
        queryFn: () => listeEinsatzFahrzeuge(7),
      });
      const { bedienungVon } = useFahrzeugStatusWechsel(7, KATALOG, {
        beginne: () => undefined,
        melde: () => undefined,
      });
      return (
        <FmsTableau
          fahrzeuge={data}
          katalog={KATALOG}
          einheiten={EINHEITEN}
          darfSchreiben
          bedienungVon={bedienungVon}
        />
      );
    }

    /** Gesehen S3, inzwischen S4, getippt 2: bis die Rückfrage offen ist. */
    async function bisZurRueckfrage() {
      vi.mocked(updateDisposition)
        .mockReset()
        .mockRejectedValueOnce(
          new ApiError(409, 'Zwischenzeitlich geändert', { grund: GRUND_VERALTET }),
        );
      vi.mocked(listeEinsatzFahrzeuge)
        .mockReset()
        .mockResolvedValueOnce([fzg(10, 'Florian 1')])
        .mockResolvedValue([fzg(10, 'Florian 1', { status_id: 3 })]);
      renderMitProviders(<AmSchreibweg />);
      await screen.findByRole('button', { name: 'Status von Florian 1 ändern' });
      tippe(ausloeser('Florian 1'), '2');
      // jsdom behält den Fokus an einem gesperrten Knopf, der Browser nicht.
      act(() => ausloeser('Florian 1').blur());
      return screen.findByRole('dialog');
    }

    it('nach „Meine Änderung übernehmen“ wirkt die nächste Ziffer', async () => {
      await bisZurRueckfrage();
      let antworte: () => void = () => undefined;
      vi.mocked(updateDisposition).mockImplementationOnce(
        () =>
          new Promise((r) => {
            antworte = () => r(fzg(10, 'Florian 1', { status_id: 1 }) as never);
          }),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Meine Änderung übernehmen' }));
      await waitFor(() => expect(updateDisposition).toHaveBeenCalledTimes(2));
      vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([fzg(10, 'Florian 1', { status_id: 1 })]);
      await act(async () => antworte());
      await waitFor(() => expect(ausloeser('Florian 1')).toHaveFocus());

      vi.mocked(updateDisposition).mockResolvedValueOnce(fzg(10, 'Florian 1') as never);
      fireEvent.keyDown(ausloeser('Florian 1'), { key: '4' });
      await waitFor(() => expect(updateDisposition).toHaveBeenCalledTimes(3));
    });

    it('solange die Rückfrage offen ist, bleibt der Fokus in ihr; Escape bringt ihn an den Auslöser', async () => {
      const dialog = await bisZurRueckfrage();
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      // Die Liste lädt nach dem 409 neu und zeichnet das Tableau neu: kein Griff nach dem Fokus.
      await waitFor(() =>
        expect(within(ausloeser('Florian 1')).getByText('4')).toBeInTheDocument(),
      );
      expect(dialog.contains(document.activeElement)).toBe(true);

      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(ausloeser('Florian 1')).toHaveFocus());
      expect(updateDisposition).toHaveBeenCalledTimes(1);
    });

    it('nach „Verwerfen und neu laden“ steht der Fokus wieder am Auslöser', async () => {
      await bisZurRueckfrage();
      await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
      await waitFor(() => expect(ausloeser('Florian 1')).toHaveFocus());
    });
  });

  it('taut die Schleuse auf, wenn die fokussierte Kachel verschwindet (WebKit feuert kein focusout)', () => {
    const { rerender, props } = zeige({ fahrzeuge: [fzg(10, 'Florian 1'), fzg(12, 'Florian 5')] });
    act(() => ausloeser('Florian 1').focus());
    // Fahrzeug 10 wird fremd entfernt, Fahrzeug 11 kommt an. jsdom verschiebt den Fokus beim
    // Entfernen still auf <body>, wie WebKit — ohne Ereignis.
    rerender(<FmsTableau {...props} fahrzeuge={[fzg(12, 'Florian 5'), fzg(11, 'Florian 0')]} />);
    expect(screen.getByText('Florian 0')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('stapelt bei wiederholter Ziffer keine Hinweise', async () => {
    zeige();
    const knopf = ausloeser('Florian 1');
    tippe(knopf, '9');
    tippe(knopf, '9');
    tippe(knopf, '9');
    await screen.findByText(/Ziffer 9 ist keinem Status zugeordnet/);
    expect(screen.getAllByText(/Ziffer 9 ist keinem Status zugeordnet/)).toHaveLength(1);
  });

  it('zeigt während des ersten Ladens (auch der Gliederung) ein Skelett statt „Alle Fahrzeuge"', () => {
    zeige({ einheiten: null, ladend: true });
    expect(screen.queryByRole('heading', { name: 'Alle Fahrzeuge' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'FMS-Tableau' })).toBeNull();
  });
});
