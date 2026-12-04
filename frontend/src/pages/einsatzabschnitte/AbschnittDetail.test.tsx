import { aktionsKnoepfe } from '../../test/kuerzel';
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { ApiError } from '../../api/client';
import { ABSCHNITT_RUFNAME_MAX } from '../../api/eingabegrenzen';
import type { Einsatzabschnitt } from '../../api/types';
import type { SprechgruppenHandler } from '../../components/SprechgruppenAngabe';
import AbschnittDetail, { type AbschnittPatchHandler } from './AbschnittDetail';
import AbschnittDaten from './AbschnittDaten';

const sprechgruppe = (id: number, bezeichnung: string, betriebsart: 'TMO' | 'DMO') => ({
  id,
  einsatz_id: 1,
  einsatz_lokal: false,
  bezeichnung,
  betriebsart,
  hinweis: null,
  aktiv: true,
  sortier: id,
});

const nord = (o: Partial<Einsatzabschnitt> = {}): Einsatzabschnitt =>
  ({
    id: 5,
    einsatz_id: 1,
    ueber_abschnitt_id: null,
    name: 'Nord',
    kurzbezeichnung: 'EA N',
    leiter_id: null,
    leiter_name: null,
    lagezustand: 'planmaessig',
    abschnittsauftrag: null,
    bemerkung: null,
    sprechgruppen: [],
    rufname: null,
    verbindungen: [],
    sortier: 0,
    ...o,
  }) as Einsatzabschnitt;

const sued = nord({ id: 6, name: 'Süd', kurzbezeichnung: 'EA S', lagezustand: null });

const personal = [
  { id: 3, name: 'Carla Christ' },
  { id: 4, name: 'Dora Dreher' },
];

function renderDetail(
  abschnitt: Einsatzabschnitt,
  {
    darfSchreiben = true,
    onPatch = vi.fn<AbschnittPatchHandler>().mockResolvedValue(undefined),
    onSprechgruppen = vi.fn<SprechgruppenHandler>().mockResolvedValue(undefined),
    abschnitte = [abschnitt, ...(abschnitt.id === sued.id ? [] : [sued])],
    leiterOeffnen,
    onLeiterAuftragErledigt,
    personalGesperrt,
  }: {
    leiterOeffnen?: object | null;
    onLeiterAuftragErledigt?: () => void;
    personalGesperrt?: boolean;
    darfSchreiben?: boolean;
    onPatch?: ReturnType<typeof vi.fn<AbschnittPatchHandler>>;
    onSprechgruppen?: ReturnType<typeof vi.fn<SprechgruppenHandler>>;
    abschnitte?: Einsatzabschnitt[];
  } = {},
) {
  const ansicht = renderMitProviders(
    <AbschnittDetail
      abschnitt={abschnitt}
      abschnitte={abschnitte}
      personal={personal}
      einsatzId={1}
      staerken={{ eigene: null, inklUnter: null }}
      darfSchreiben={darfSchreiben}
      onPatch={onPatch}
      onSprechgruppen={onSprechgruppen}
      leiterOeffnen={leiterOeffnen}
      onLeiterAuftragErledigt={onLeiterAuftragErledigt}
      personalGesperrt={personalGesperrt}
    />,
  );
  return { onPatch, onSprechgruppen, ansicht };
}

const labelsOf = (wurzel: HTMLElement) =>
  Array.from(wurzel.querySelectorAll('[data-lfh="datenfeld"] dt')).map((e) => e.textContent);

describe('AbschnittDetail (LFH-1208)', () => {
  it('jede Angabe steht an ihrem Wert, kein Knopf „Bearbeiten“ und kein Fortschritt', () => {
    const { ansicht } = renderDetail(nord());
    expect(labelsOf(ansicht.container)).toEqual([
      'Name',
      'Kurzbezeichnung',
      'Abschnittsleiter',
      'Lagezustand',
      'Abschnittsauftrag',
      'Rufname',
      'Sprechgruppen',
      'Telefon und weitere Verbindungen',
      'Bemerkung',
      'Stärke (F/UF/M//Σ)',
      'Stärke einschließlich Unterabschnitte (F/UF/M//Σ)',
    ]);
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    expect(screen.queryByText(/Fortschritt/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Name bearbeiten' })).toHaveAccessibleDescription(
      'Nord',
    );
    for (const leer of [
      'Abschnittsleiter',
      'Abschnittsauftrag',
      'Rufname',
      'Sprechgruppen',
      'Telefon und weitere Verbindungen',
      'Bemerkung',
    ]) {
      expect(screen.getByRole('button', { name: `${leer} eintragen` })).toBeInTheDocument();
    }
  });

  it('die Lese-Ansicht (`AbschnittDaten`) zeigt ebenfalls keinen Fortschritt', () => {
    const { container } = renderMitProviders(
      <AbschnittDaten abschnitt={nord()} staerken={{ eigene: null, inklUnter: null }} />,
    );
    expect(labelsOf(container)).not.toContain('Fortschritt');
  });

  it('Auftrag „Leiter eintragen“: das Feld steht offen, der Auftrag ist erledigt (LLH-2431)', async () => {
    const onLeiterAuftragErledigt = vi.fn();
    renderDetail(nord(), { leiterOeffnen: {}, onLeiterAuftragErledigt });
    expect(await screen.findByRole('combobox', { name: 'Abschnittsleiter' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Abschnittsleiter speichern' })).toBeInTheDocument();
    expect(onLeiterAuftragErledigt).toHaveBeenCalledTimes(1);
  });

  it('ohne Freigabe Personal ist der leere Abschnittsleiter gesperrt mit Grund; der Auftrag bleibt nicht liegen (LLH-2431)', () => {
    const onLeiterAuftragErledigt = vi.fn();
    renderDetail(nord(), { personalGesperrt: true, leiterOeffnen: {}, onLeiterAuftragErledigt });
    expect(screen.getByText('Modul Personal gesperrt')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Abschnittsleiter' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Abschnittsleiter eintragen' })).toBeDisabled();
    expect(onLeiterAuftragErledigt).toHaveBeenCalledTimes(1);
  });

  // Entfernen braucht keine Personalliste: die Sperre gilt dem Eintragen, nicht dem Leeren.
  it('ohne Freigabe Personal bleibt ein eingetragener Leiter entfernbar (LLH-2431)', async () => {
    const user = userEvent.setup();
    const { onPatch } = renderDetail(
      { ...nord(), leiter_id: 3, leiter_name: 'Carla Christ' },
      { personalGesperrt: true },
    );
    expect(screen.queryByText('Modul Personal gesperrt')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Abschnittsleiter bearbeiten' }));
    expect(screen.getByRole('combobox', { name: 'Abschnittsleiter' })).toBeInTheDocument();
    expect(onPatch).not.toHaveBeenCalled();
  });

  it('Abschnittsleiter: genau `leiter_id` geht hinaus', async () => {
    const user = userEvent.setup();
    const { onPatch } = renderDetail(nord());
    await user.click(screen.getByRole('button', { name: 'Abschnittsleiter eintragen' }));
    await user.click(screen.getByRole('combobox', { name: 'Abschnittsleiter' }));
    await user.click(await screen.findByText('Dora Dreher'));
    await user.click(screen.getByRole('button', { name: 'Abschnittsleiter speichern' }));
    // Der Wert beim Öffnen geht als Altwert mit (Feld-CAS, LLH-1945).
    await waitFor(() =>
      expect(onPatch).toHaveBeenCalledWith(
        'Abschnittsleiter',
        { leiter_id: 4 },
        { leiter_id: null },
      ),
    );
    expect(onPatch).toHaveBeenCalledTimes(1);
  });

  // Feld-CAS (LLH-1945, Spec `formularseiten`, „Einzelangabe prüft auf zwischenzeitliche
  // Änderung“): jede Zeile reicht ihren Wert beim Öffnen in Patch-Form weiter.
  it('Name und Kurzbezeichnung schicken den Wert beim Öffnen als Altwert', async () => {
    const user = userEvent.setup();
    const { onPatch } = renderDetail(nord());
    await user.click(screen.getByRole('button', { name: 'Name bearbeiten' }));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Nord-Ost');
    await user.click(screen.getByRole('button', { name: 'Name speichern' }));
    await user.click(screen.getByRole('button', { name: 'Kurzbezeichnung bearbeiten' }));
    await user.clear(screen.getByRole('textbox', { name: 'Kurzbezeichnung' }));
    await user.click(screen.getByRole('button', { name: 'Kurzbezeichnung speichern' }));
    await waitFor(() => expect(onPatch).toHaveBeenCalledTimes(2));
    expect(onPatch.mock.calls).toEqual([
      ['Name', { name: 'Nord-Ost' }, { name: 'Nord' }],
      ['Kurzbezeichnung', { kurzbezeichnung: null }, { kurzbezeichnung: 'EA N' }],
    ]);
  });

  // Die Gegenprobe gegen einen geänderten Serverstand steht in `EinsatzabschnittePage.test.tsx`.
  it('zwei Zeilen nacheinander schicken je nur ihr Feld', async () => {
    const user = userEvent.setup();
    const { onPatch } = renderDetail(nord({ lagezustand: 'planmaessig' }));
    await user.click(screen.getByRole('button', { name: 'Bemerkung eintragen' }));
    await user.type(screen.getByRole('textbox', { name: 'Bemerkung' }), 'Zufahrt Nord');
    await user.click(screen.getByRole('button', { name: 'Bemerkung speichern' }));
    await user.click(screen.getByRole('button', { name: 'Abschnittsauftrag eintragen' }));
    await user.type(screen.getByRole('textbox', { name: 'Abschnittsauftrag' }), 'Deich halten');
    await user.click(screen.getByRole('button', { name: 'Abschnittsauftrag speichern' }));
    await waitFor(() => expect(onPatch).toHaveBeenCalledTimes(2));
    expect(onPatch.mock.calls).toEqual([
      ['Bemerkung', { bemerkung: 'Zufahrt Nord' }, { bemerkung: null }],
      ['Abschnittsauftrag', { abschnittsauftrag: 'Deich halten' }, { abschnittsauftrag: null }],
    ]);
  });

  it('unverändert gespeichert: keine Anfrage', async () => {
    const user = userEvent.setup();
    const { onPatch } = renderDetail(nord());
    await user.click(screen.getByRole('button', { name: 'Name bearbeiten' }));
    await user.click(screen.getByRole('button', { name: 'Name speichern' }));
    expect(await screen.findByRole('button', { name: 'Name bearbeiten' })).toBeInTheDocument();
    expect(onPatch).not.toHaveBeenCalled();
  });

  it('eine geleerte optionale Angabe geht als `null`', async () => {
    const user = userEvent.setup();
    const { onPatch } = renderDetail(nord({ rufname: 'Rotkreuz Musterstadt 1/10-1' }));
    await user.click(screen.getByRole('button', { name: 'Rufname bearbeiten' }));
    await user.clear(screen.getByRole('textbox', { name: 'Rufname' }));
    await user.click(screen.getByRole('button', { name: 'Rufname speichern' }));
    await waitFor(() =>
      expect(onPatch).toHaveBeenCalledWith(
        'Rufname',
        { rufname: null },
        { rufname: 'Rotkreuz Musterstadt 1/10-1' },
      ),
    );
  });

  // LLH-1134: Funk und Telefon getrennt, die Verbindungen als Ersatzliste.
  it('Rufname nimmt nicht mehr Zeichen an als der Server; Verbindungen gehen als `verbindungen`', async () => {
    const user = userEvent.setup();
    const { onPatch } = renderDetail(
      nord({ verbindungen: [{ id: 9, mittel: 'festnetz', wert: '0511 22', hinweis: null }] }),
    );
    await user.click(screen.getByRole('button', { name: 'Rufname eintragen' }));
    expect(screen.getByRole('textbox', { name: 'Rufname' })).toHaveAttribute(
      'maxLength',
      String(ABSCHNITT_RUFNAME_MAX),
    );
    await user.click(screen.getByRole('button', { name: 'Bearbeitung von Rufname abbrechen' }));
    expect(screen.getByRole('link', { name: '0511 22' })).toHaveAttribute('href', 'tel:051122');
    await user.click(
      screen.getByRole('button', { name: 'Telefon und weitere Verbindungen bearbeiten' }),
    );
    await user.type(screen.getByRole('textbox', { name: 'Hinweis 1' }), 'Lagedienst');
    await user.click(
      screen.getByRole('button', { name: 'Telefon und weitere Verbindungen speichern' }),
    );
    await waitFor(() =>
      expect(onPatch).toHaveBeenCalledWith(
        'Telefon und weitere Verbindungen',
        { verbindungen: [{ mittel: 'festnetz', wert: '0511 22', hinweis: 'Lagedienst' }] },
        { verbindungen: [{ mittel: 'festnetz', wert: '0511 22' }] },
      ),
    );
    expect(document.body.textContent).not.toMatch(/erreichbar|kommunikationsmittel/i);
  });

  it('Name ist Pflicht: leer gespeichert heißt keine Anfrage und ein Hinweis an der Zeile', async () => {
    const user = userEvent.setup();
    const { onPatch } = renderDetail(nord());
    await user.click(screen.getByRole('button', { name: 'Name bearbeiten' }));
    await user.clear(screen.getByRole('textbox', { name: 'Name' }));
    await user.click(screen.getByRole('button', { name: 'Name speichern' }));
    expect(await screen.findByText(/Name ist eine Pflichtangabe/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Name bearbeiten' })).toHaveAccessibleDescription(
      'Nord',
    );
    expect(onPatch).not.toHaveBeenCalled();
  });

  it('Kurzbezeichnung: vergeben (ohne Groß-/Kleinschreibung) heißt keine Anfrage, Grund am Feld', async () => {
    const user = userEvent.setup();
    const { onPatch } = renderDetail(nord());
    await user.click(screen.getByRole('button', { name: 'Kurzbezeichnung bearbeiten' }));
    const feld = screen.getByRole('textbox', { name: 'Kurzbezeichnung' });
    await user.clear(feld);
    await user.type(feld, 'ea s{Enter}');
    expect(await screen.findByText('Schon vergeben (Süd)')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Kurzbezeichnung' })).toHaveValue('ea s');
    expect(onPatch).not.toHaveBeenCalled();
  });

  it('Ablehnung einer Sprechgruppen-Änderung: Auswahl bleibt offen, Grund darunter', async () => {
    server.use(
      http.get('/api/incidents/1/talk-groups', () =>
        HttpResponse.json([sprechgruppe(7, '412_F_DRK', 'TMO'), sprechgruppe(8, 'DMO 31', 'DMO')]),
      ),
    );
    const user = userEvent.setup();
    const onSprechgruppen = vi
      .fn<SprechgruppenHandler>()
      .mockRejectedValue(new ApiError(400, 'Sprechgruppe gehört nicht zum Einsatz'));
    const { onPatch } = renderDetail(nord(), { onSprechgruppen });
    await user.click(screen.getByRole('button', { name: 'Sprechgruppen eintragen' }));
    await user.click(screen.getByRole('combobox', { name: 'Sprechgruppen' }));
    await user.click(await screen.findByText('DMO 31'));
    await user.click(screen.getByRole('button', { name: 'Sprechgruppen speichern' }));
    expect(await screen.findByText('Sprechgruppe gehört nicht zum Einsatz')).toBeInTheDocument();
    expect(onSprechgruppen).toHaveBeenCalledWith({ hinzu: [8], weg: [] }, expect.any(Function));
    expect(onPatch).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sprechgruppen speichern' })).toBeInTheDocument();
  });

  // Einzelwege (LLH-1456, Change `tjh219fc-abschnitt-fuehrungsstelle-sprechgruppen-einzelwege`, D1).
  it('Sprechgruppe hinzugefügt: nur dieser eine Eintrag, kein PATCH', async () => {
    const tmo = sprechgruppe(7, '412_F_DRK', 'TMO');
    const dmo = sprechgruppe(8, 'DMO 31', 'DMO');
    server.use(http.get('/api/incidents/1/talk-groups', () => HttpResponse.json([tmo, dmo])));
    const user = userEvent.setup();
    const { onPatch, onSprechgruppen } = renderDetail(nord({ sprechgruppen: [tmo] }));
    await user.click(screen.getByRole('button', { name: 'Sprechgruppen bearbeiten' }));
    await user.click(screen.getByRole('combobox', { name: 'Sprechgruppen' }));
    await user.click(await screen.findByTitle('DMO 31'));
    await user.click(screen.getByRole('button', { name: 'Sprechgruppen speichern' }));
    await waitFor(() =>
      expect(onSprechgruppen).toHaveBeenCalledWith({ hinzu: [8], weg: [] }, expect.any(Function)),
    );
    expect(onSprechgruppen).toHaveBeenCalledTimes(1);
    expect(onPatch).not.toHaveBeenCalled();
  });

  it('eine während der Bearbeitung fremd zugeordnete Sprechgruppe bleibt stehen', async () => {
    const tmo = sprechgruppe(7, '412_F_DRK', 'TMO');
    const dmo = sprechgruppe(8, 'DMO 31', 'DMO');
    server.use(http.get('/api/incidents/1/talk-groups', () => HttpResponse.json([tmo, dmo])));
    const user = userEvent.setup();
    const onSprechgruppen = vi.fn<SprechgruppenHandler>().mockResolvedValue(undefined);
    const props = {
      abschnitte: [nord(), sued],
      personal,
      einsatzId: 1,
      staerken: { eigene: null, inklUnter: null },
      darfSchreiben: true,
      onPatch: vi.fn<AbschnittPatchHandler>().mockResolvedValue(undefined),
      onSprechgruppen,
    };
    const { rerender } = renderMitProviders(
      <AbschnittDetail abschnitt={nord({ sprechgruppen: [tmo] })} {...props} />,
    );
    await user.click(screen.getByRole('button', { name: 'Sprechgruppen bearbeiten' }));
    const feld = screen.getByRole('combobox', { name: 'Sprechgruppen' }).closest('.ant-select')!;
    await waitFor(() =>
      expect(feld.querySelectorAll('.ant-select-selection-item')).toHaveLength(1),
    );
    // Ein anderer Arbeitsplatz ordnet DMO 31 zu; der Stand kommt live, der Entwurf bleibt.
    rerender(<AbschnittDetail abschnitt={nord({ sprechgruppen: [tmo, dmo] })} {...props} />);
    await user.click(feld.querySelector('.ant-select-clear')!);
    await user.click(screen.getByRole('button', { name: 'Sprechgruppen speichern' }));
    await waitFor(() =>
      expect(onSprechgruppen).toHaveBeenCalledWith({ hinzu: [], weg: [7] }, expect.any(Function)),
    );
  });

  describe('Lagezustand mit einem Klick', () => {
    const bar = () => screen.getByRole('radiogroup', { name: 'Lagezustand' });
    const level = (name: string) => within(bar()).getByRole('radio', { name });

    it('vier Stufen, die gespeicherte gewählt', () => {
      renderDetail(nord({ lagezustand: 'angespannt' }));
      expect(
        within(bar())
          .getAllByRole('radio')
          .map((r) => r.textContent),
      ).toEqual(['nicht beurteilt', 'planmäßig', 'angespannt', 'kritisch']);
      expect(level('angespannt')).toHaveAttribute('aria-checked', 'true');
      // Nicht gestreckt: sonst füllte der Fugengrund der Leiste die ganze Zeile grau.
      expect(bar().parentElement).toHaveStyle({ alignItems: 'flex-start' });
    });

    it('ein Klick speichert genau `lagezustand`', async () => {
      const user = userEvent.setup();
      const { onPatch } = renderDetail(nord({ lagezustand: 'angespannt' }));
      await user.click(level('kritisch'));
      await waitFor(() =>
        expect(onPatch).toHaveBeenCalledWith('Lagezustand', { lagezustand: 'kritisch' }),
      );
      expect(onPatch).toHaveBeenCalledTimes(1);
    });

    it('„nicht beurteilt“ leert das Feld', async () => {
      const user = userEvent.setup();
      const { onPatch } = renderDetail(nord({ lagezustand: 'kritisch' }));
      await user.click(level('nicht beurteilt'));
      await waitFor(() =>
        expect(onPatch).toHaveBeenCalledWith('Lagezustand', { lagezustand: null }),
      );
    });

    it('die gewählte Stufe noch einmal: keine Anfrage', async () => {
      const user = userEvent.setup();
      const { onPatch } = renderDetail(nord({ lagezustand: 'angespannt' }));
      await user.click(level('angespannt'));
      expect(onPatch).not.toHaveBeenCalled();
    });

    it('Pfeiltaste wählt und speichert die nächste Stufe', async () => {
      const user = userEvent.setup();
      const { onPatch } = renderDetail(nord({ lagezustand: 'angespannt' }));
      level('angespannt').focus();
      await user.keyboard('{ArrowRight}');
      await waitFor(() =>
        expect(onPatch).toHaveBeenCalledWith('Lagezustand', { lagezustand: 'kritisch' }),
      );
    });

    it('Ablehnung: die vorige Stufe steht wieder, der Grund an der Zeile', async () => {
      const user = userEvent.setup();
      const onPatch = vi
        .fn<AbschnittPatchHandler>()
        .mockRejectedValue(new ApiError(403, 'Einsatz abgeschlossen'));
      renderDetail(nord({ lagezustand: 'angespannt' }), { onPatch });
      await user.click(level('kritisch'));
      expect(await screen.findByText('Einsatz abgeschlossen')).toHaveAttribute(
        'data-fehler',
        'true',
      );
      expect(level('angespannt')).toHaveAttribute('aria-checked', 'true');
      expect(level('kritisch')).toHaveAttribute('aria-checked', 'false');
    });

    it('zwei schnelle Pfeilschritte: eine Anfrage zur Zeit, die letzte Wahl geht danach hinaus', async () => {
      // Vorher ging der zweite Schritt im Riegel verloren, während der Fokus schon auf ihm stand
      // (Review LFH-1208).
      const user = userEvent.setup();
      const zusagen: (() => void)[] = [];
      const onPatch = vi.fn<AbschnittPatchHandler>().mockImplementation(
        () =>
          new Promise<void>((r) => {
            zusagen.push(r);
          }),
      );
      renderDetail(nord({ lagezustand: 'kritisch' }), { onPatch });
      level('kritisch').focus();
      await user.keyboard('{ArrowLeft}');
      await user.keyboard('{ArrowLeft}');
      // Eine Anfrage unterwegs; Häkchen und Fokus stehen auf der letzten Wahl.
      expect(onPatch.mock.calls).toEqual([['Lagezustand', { lagezustand: 'angespannt' }]]);
      expect(level('planmäßig')).toHaveAttribute('aria-checked', 'true');
      expect(level('planmäßig')).toHaveFocus();

      zusagen[0]();
      await waitFor(() => expect(onPatch).toHaveBeenCalledTimes(2));
      expect(onPatch.mock.calls[1]).toEqual(['Lagezustand', { lagezustand: 'planmaessig' }]);
      zusagen[1]();
      await waitFor(() => expect(level('planmäßig')).toHaveAttribute('aria-checked', 'true'));
      expect(onPatch).toHaveBeenCalledTimes(2);
    });

    it('zurück zur gesendeten Stufe, solange sie unterwegs ist: keine zweite Anfrage', async () => {
      const user = userEvent.setup();
      let erfuelle: () => void = () => {};
      const onPatch = vi.fn<AbschnittPatchHandler>().mockImplementation(
        () =>
          new Promise<void>((r) => {
            erfuelle = r;
          }),
      );
      renderDetail(nord({ lagezustand: 'planmaessig' }), { onPatch });
      await user.click(level('kritisch'));
      await user.click(level('angespannt'));
      await user.click(level('kritisch'));
      erfuelle();
      await waitFor(() => expect(level('kritisch')).toHaveAttribute('aria-checked', 'true'));
      expect(onPatch).toHaveBeenCalledTimes(1);
    });
  });

  it('ohne Schreibrecht: kein Stift, keine Stufenwahl, leer als „—“', () => {
    renderDetail(nord({ lagezustand: null }), { darfSchreiben: false });
    expect(aktionsKnoepfe()).toHaveLength(0);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByText('nicht beurteilt')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(6);
  });

  it('ohne Schreibrecht steht ein beurteilter Lagezustand als Wort', () => {
    renderDetail(nord({ lagezustand: 'kritisch' }), { darfSchreiben: false });
    expect(screen.getByText('kritisch')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });
});
