import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { AnzeigeKonventionenProvider } from '../anzeige/AnzeigeKonventionenContext';
import { mitProzessZone } from '../test/prozessZone';
import { mitVorgehenderGeraeteuhr } from '../test/vorgehendeUhr';
import type { NeuerAuftrag } from '../api/types';
import AuftragFormular from './AuftragFormular';
import { tippeZeit, zeitFeld } from '../test/zeitEingabe';

// Katalog und Besetzung stehen fest, statt über das Netz zu kommen (LFH-549).
vi.mock('../fuehrung/useFunktionsVorschlaege', async () => ({
  useFunktionsVorschlaege: (await import('../test/fuehrungsfunktionen')).vorschlaegeFuer,
}));

// MapLibre läuft in jsdom nicht; der Ausschnitt hat eigene Tests (`anzeige/Kartenausschnitt.test.tsx`).
vi.mock('../anzeige/Kartenausschnitt', () => ({
  Kartenausschnitt: ({
    punkt,
    etikett,
  }: {
    punkt: { lat: number; lon: number } | null;
    etikett: string;
  }) => (
    <div role="group" aria-label={`Karte: ${etikett}`}>
      {punkt && `${punkt.lat},${punkt.lon}`}
    </div>
  ),
}));

/** Klappteil „Ausführung“: Mittel, Ziel, Weg, Zeit nach FwDV 100 (LLH-1091). */
const AUSFUEHRUNG = ['Mittel / Womit', 'Ziel / Ort', 'Weg', 'Zeit / Wann'];
/** Die Schemafelder unter „Weitere Angaben“ (dazu Richtung und Erteilzeit). */
const WEITERE = ['Lage', 'Absicht', 'Verbindung / Meldewege', 'Sicherheit / Besonderes'];
/** Alle acht Freitextfelder des Befehlsschemas. */
const SCHEMA = [...AUSFUEHRUNG, ...WEITERE];

function felderZaehlen(): number {
  return screen.getAllByRole('textbox').length + screen.getAllByRole('combobox').length;
}

/** Beschriftungen der Felder in Dokumentfolge. */
function labels(): string[] {
  return [...document.querySelectorAll('.ant-form-item-label label')].map(
    (l) => l.textContent ?? '',
  );
}

const openAusfuehrung = () => userEvent.click(screen.getByText(/^Ausführung:/));
const openWeitere = () => userEvent.click(screen.getByText('Weitere Angaben'));

function rendern(over: Partial<Parameters<typeof AuftragFormular>[0]> = {}) {
  return renderMitProviders(
    <AuftragFormular
      card={false}
      senden={false}
      abschnitte={[{ id: 1, name: 'Abschnitt Nord' }]}
      einheiten={[{ id: 2, name: 'LZ 1' }]}
      onAnlegen={vi.fn()}
      {...over}
    />,
  );
}

/** Richtung „extern“ samt Bezeichnung: der externe Adressat zählt als Empfänger. */
async function externMitBezeichnung() {
  await openWeitere();
  await userEvent.click(screen.getByLabelText('Richtung'));
  await userEvent.click(await screen.findByTitle('Extern'));
  await userEvent.type(screen.getByLabelText('Externe Bezeichnung'), 'Leitstelle Nord');
}

describe('AuftragFormular — Feldbudget (LFH-343 · C8, Befund H49)', () => {
  /**
   * „≤ 4" allein ist nicht widerlegbar (ohne `forceRender` rendert der Collapse erst beim
   * Aufklappen); erst das Paar — Zahl klein UND Aufklappen bringt die Felder — trägt.
   */
  it('zeigt im Ausgangszustand genau vier Felder in der Folge der FwDV 100', () => {
    rendern();
    expect(felderZaehlen()).toBe(4);
    expect(labels()).toEqual([
      'Empfänger',
      'Auftrag / Was',
      'Priorität',
      'Frist (Quittung/Vollzug)',
    ]);
    for (const feld of SCHEMA) expect(screen.queryByLabelText(feld)).toBeNull();
  });

  it('holt Mittel, Ziel, Weg und Zeit erst beim Aufklappen der Ausführung ins DOM', async () => {
    rendern();
    await openAusfuehrung();
    expect(felderZaehlen()).toBe(8);
    expect(labels().slice(4)).toEqual(AUSFUEHRUNG);
    for (const feld of WEITERE) expect(screen.queryByLabelText(feld)).toBeNull();
  });

  it('holt die weiteren Angaben samt Richtung und Erteilzeit erst beim Aufklappen ins DOM', async () => {
    rendern();
    await openWeitere();
    expect(felderZaehlen()).toBe(10);
    expect(labels().slice(4)).toEqual([...WEITERE, 'Richtung', 'Erteilt am (optional)']);
    for (const feld of AUSFUEHRUNG) expect(screen.queryByLabelText(feld)).toBeNull();
  });

  it('gibt dem Empfänger den ersten Fokus, auch vor einem vorbelegten Auftragstext', async () => {
    rendern({ initialText: 'Aus der Meldung' });
    await waitFor(() => expect(screen.getByLabelText('Empfänger')).toHaveFocus());
    expect(labels().slice(0, 2)).toEqual(['Empfänger', 'Auftrag / Was']);
  });

  /**
   * Der Empfänger ist PFLICHT und darf nicht hinter den Collapse: strukturierte Ziele und freie
   * Funktionstexte laufen durch EIN Feld.
   */
  it('nimmt freie Funktionstexte über dasselbe Feld wie die strukturierten Ziele', async () => {
    const onAnlegen = vi.fn();
    rendern({ onAnlegen });

    const empfaenger = screen.getByLabelText('Empfänger');
    await userEvent.type(empfaenger, 'S3{Enter}');
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));

    expect(onAnlegen).toHaveBeenCalledWith(
      expect.objectContaining({
        auftrag_text: 'Erkunden',
        empfaenger: [{ empfaenger_typ: 'funktion', funktion_text: 'S3' }],
      }),
    );
  });

  it('erkennt einen gewählten Abschnitt als strukturiertes Ziel', async () => {
    const onAnlegen = vi.fn();
    rendern({ onAnlegen });

    await userEvent.click(screen.getByLabelText('Empfänger'));
    await userEvent.click(await screen.findByTitle('Abschnitt Nord'));
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));

    // Der Präfix `abschnitt:` unterscheidet die beiden Sorten im selben Feld.
    expect(onAnlegen).toHaveBeenCalledWith(
      expect.objectContaining({
        empfaenger: [{ empfaenger_typ: 'abschnitt', abschnitt_id: 1 }],
      }),
    );
  });
});

describe('AuftragFormular — Funktionskatalog (LFH-549)', () => {
  it('macht aus der Wahl „S3 – Einsatz“ einen Katalogempfänger', async () => {
    const onAnlegen = vi.fn();
    rendern({ onAnlegen, einsatzId: 7 });

    await userEvent.click(screen.getByLabelText('Empfänger'));
    await userEvent.click(await screen.findByTitle('S3 – Einsatz'));
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));

    expect(onAnlegen).toHaveBeenCalledWith(
      expect.objectContaining({ empfaenger: [{ empfaenger_typ: 'funktion', funktion: 's3' }] }),
    );
  });

  it('zeigt die Besetzung im Vorschlag', async () => {
    rendern({ einsatzId: 7 });
    await userEvent.click(screen.getByLabelText('Empfänger'));
    expect(await screen.findByTitle('S2 – Lage (Müller)')).toBeInTheDocument();
  });

  it('„S3“ + Enter nimmt den markierten Katalogeintrag (LLH-1753)', async () => {
    const onAnlegen = vi.fn();
    rendern({ onAnlegen, einsatzId: 7 });

    await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));

    expect(onAnlegen).toHaveBeenCalledWith(
      expect.objectContaining({ empfaenger: [{ empfaenger_typ: 'funktion', funktion: 's3' }] }),
    );
  });

  it('„S3“ bleibt Freitext nur über „„S3“ als Freitext übernehmen“, auch mit Katalog', async () => {
    const onAnlegen = vi.fn();
    rendern({ onAnlegen, einsatzId: 7 });

    await userEvent.type(screen.getByLabelText('Empfänger'), 'S3');
    await userEvent.click(await screen.findByTitle('„S3“ als Freitext übernehmen'));
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));

    expect(onAnlegen).toHaveBeenCalledWith(
      expect.objectContaining({
        empfaenger: [{ empfaenger_typ: 'funktion', funktion_text: 'S3' }],
      }),
    );
  });

  it('bietet „Fachberater: <Tipptext>“ als ausdrückliche Wahl an', async () => {
    const onAnlegen = vi.fn();
    rendern({ onAnlegen, einsatzId: 7 });

    await userEvent.type(screen.getByLabelText('Empfänger'), 'THW');
    await userEvent.click(await screen.findByTitle('Fachberater: THW'));
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Beraten');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));

    expect(onAnlegen).toHaveBeenCalledWith(
      expect.objectContaining({
        empfaenger: [{ empfaenger_typ: 'funktion', funktion: 'fachberater', funktion_text: 'THW' }],
      }),
    );
  });
});

/** LFH-692 (Spec `zeiteingabe`): Browser auf UTC, Organisation auf Europe/Berlin. */
describe('AuftragFormular — Frist und Erteilung in der Anzeigezone (LFH-692)', () => {
  mitProzessZone('UTC');

  it('„erteilt am“ zeigt jetzt in Berlin, eine Frist 13:00 geht als 11:00 UTC hinaus', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-09-24T08:00:00Z'));
    try {
      const onAnlegen = vi.fn();
      renderMitProviders(
        <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
          <AuftragFormular
            card={false}
            senden={false}
            abschnitte={[{ id: 1, name: 'Abschnitt Nord' }]}
            einheiten={[{ id: 2, name: 'LZ 1' }]}
            onAnlegen={onAnlegen}
          />
        </AnzeigeKonventionenProvider>,
      );
      await openWeitere();
      expect(await screen.findByRole('textbox', { name: 'Erteilt am (optional)' })).toHaveValue(
        '241000sep26',
      );
      await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
      await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
      const frist = screen.getByRole('textbox', { name: 'Frist (Quittung/Vollzug)' });
      // Getippt und verlassen: der Klick auf „Auftrag erteilen“ übernimmt die Frist (blur).
      await userEvent.type(frist, '2026-09-24 13:00');
      await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
      expect(onAnlegen).toHaveBeenCalledWith(
        expect.objectContaining({
          frist_at: '2026-09-24 11:00:00',
          erteilt_at: '2026-09-24 08:00:00',
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('LLH-1077: „1430“ + Enter in der Frist, „0945“ in „erteilt am“ (Berliner Zeit)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    // 10:00 Berliner Zeit: die Frist 14:30 liegt heute vor uns, die Erteilung 09:45 dahinter.
    vi.setSystemTime(new Date('2026-09-24T08:00:00Z'));
    try {
      const onAnlegen = vi.fn();
      renderMitProviders(
        <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
          <AuftragFormular
            card={false}
            senden={false}
            abschnitte={[{ id: 1, name: 'Abschnitt Nord' }]}
            einheiten={[{ id: 2, name: 'LZ 1' }]}
            onAnlegen={onAnlegen}
          />
        </AnzeigeKonventionenProvider>,
      );
      const user = userEvent.setup();
      await openWeitere();
      await user.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
      await user.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
      const erteilt = await screen.findByRole('textbox', { name: 'Erteilt am (optional)' });
      // Getippt und verlassen (Enter sendete schon hier ab, Erfassungs-Norm); Enter in der Frist.
      await user.clear(erteilt);
      await user.type(erteilt, '0945');
      await tippeZeit(user, zeitFeld('Frist (Quittung/Vollzug)'), '1430');
      await waitFor(() =>
        expect(onAnlegen).toHaveBeenCalledWith(
          expect.objectContaining({
            frist_at: '2026-09-24 12:30:00',
            erteilt_at: '2026-09-24 07:45:00',
          }),
        ),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('AuftragFormular — Eingabegrenzen (LFH-937)', () => {
  it('zeigt den Zähler am Auftragstext erst ab 80 % und kürzt eingefügten Text nie', () => {
    rendern();
    const text = screen.getByLabelText('Auftrag / Was');
    fireEvent.change(text, { target: { value: 'a'.repeat(7_999) } });
    expect(screen.queryByText(/\/ 10\.000/)).toBeNull();
    fireEvent.change(text, { target: { value: 'a'.repeat(8_000) } });
    expect(screen.getByText('8.000 / 10.000')).toBeInTheDocument();
    fireEvent.change(text, { target: { value: 'a'.repeat(10_003) } });
    expect(text).toHaveValue('a'.repeat(10_003));
    expect(screen.getByText('10.003 / 10.000 · zu lang')).toBeInTheDocument();
  });

  it('ein zu langer initialText bleibt beim Löschen eines Zeichens vollständig', () => {
    const start = `${'m'.repeat(10_000)}ENDE`;
    rendern({ initialText: start });
    const text = screen.getByLabelText('Auftrag / Was');
    fireEvent.change(text, { target: { value: start.slice(1) } });
    expect(text).toHaveValue(start.slice(1));
  });

  it('kürzt einen zu langen initialText nicht still: Senden scheitert, bis gekürzt ist', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen, initialText: 'm'.repeat(10_001) });
    const text = screen.getByLabelText('Auftrag / Was');
    expect(text).toHaveValue('m'.repeat(10_001));
    expect(screen.getByText('10.001 / 10.000 · zu lang')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    expect(
      await screen.findByText('Auftragstext darf höchstens 10.000 Zeichen lang sein'),
    ).toBeInTheDocument();
    expect(onAnlegen).not.toHaveBeenCalled();

    fireEvent.change(text, { target: { value: 'Erkunden' } });
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
  });

  it('lehnt einen freien Empfänger über 200 Zeichen ab', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    fireEvent.change(screen.getByLabelText('Empfänger'), {
      target: { value: `${'f'.repeat(201)},` },
    });
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    expect(
      await screen.findByText('Ein Empfänger darf höchstens 200 Zeichen lang sein'),
    ).toBeInTheDocument();
    expect(onAnlegen).not.toHaveBeenCalled();
  });

  it('nimmt höchstens 50 Empfänger an, auch beim Einfügen einer langen Liste', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    const liste = Array.from({ length: 51 }, (_, i) => `Stelle ${i + 1}`).join(',');
    fireEvent.change(screen.getByLabelText('Empfänger'), { target: { value: `${liste},` } });
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0].empfaenger).toHaveLength(50);
  });

  it('begrenzt die Extern-Bezeichnung nativ auf 200 Zeichen', async () => {
    rendern();
    await openWeitere();
    await userEvent.click(screen.getByLabelText('Richtung'));
    await userEvent.click(await screen.findByTitle('Extern'));
    expect(screen.getByLabelText('Externe Bezeichnung')).toHaveAttribute('maxlength', '200');
  });

  it('zählt die acht Befehlsfelder ab 80 %; über 2 000 Zeichen bleiben sie stehen und sperren', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    await openAusfuehrung();
    await openWeitere();
    fireEvent.change(screen.getByLabelText('Lage'), { target: { value: 'l'.repeat(1_600) } });
    expect(screen.getByText('1.600 / 2.000')).toBeInTheDocument();
    for (const feld of SCHEMA) {
      const el = screen.getByLabelText(feld);
      expect(el).not.toHaveAttribute('maxlength');
      fireEvent.change(el, { target: { value: 's'.repeat(2_001) } });
      expect(el).toHaveValue('s'.repeat(2_001));
    }
    expect(screen.getAllByText('2.001 / 2.000 · zu lang')).toHaveLength(8);
    await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    // antd zeigt die Fehler jedes Felds für sich an; unter Last kommt eine Meldung später als die
    // andere. Deshalb jede abwarten (LLH-1903).
    for (const feld of ['Absicht', 'Sicherheit', 'Weg', 'Ziel/Ort']) {
      expect(
        await screen.findByText(`${feld} darf höchstens 2.000 Zeichen lang sein`),
      ).toBeInTheDocument();
    }
    expect(onAnlegen).not.toHaveBeenCalled();
  });

  it('extern: 50 Tags plus externer Adressat sind 51 Empfänger und werden abgelehnt', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    const liste = Array.from({ length: 50 }, (_, i) => `Stelle ${i + 1}`).join(',');
    fireEvent.change(screen.getByLabelText('Empfänger'), { target: { value: `${liste},` } });
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await externMitBezeichnung();
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    expect(await screen.findByText('Höchstens 50 Empfänger je Auftrag')).toBeInTheDocument();
    expect(onAnlegen).not.toHaveBeenCalled();
  });

  it('extern: 49 Tags plus externer Adressat gehen als 50 Empfänger hinaus', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    const liste = Array.from({ length: 49 }, (_, i) => `Stelle ${i + 1}`).join(',');
    fireEvent.change(screen.getByLabelText('Empfänger'), { target: { value: `${liste},` } });
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await externMitBezeichnung();
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0].empfaenger).toHaveLength(50);
  });
});

/** LFH-1031: „erteilt am“ ist nach der Serveruhr vorbelegt, eine Eingabe bleibt. */
describe('AuftragFormular — Erteilt am in der Zukunft (LLH-2468)', () => {
  mitProzessZone('UTC');

  it('fragt einmal nach und erteilt beim zweiten Druck', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-11T10:00:00Z'));
    try {
      const onAnlegen = vi.fn().mockResolvedValue(undefined);
      rendern({ onAnlegen });
      await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
      await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
      await openWeitere();
      const feld = screen.getByRole('textbox', { name: 'Erteilt am (optional)' });
      await userEvent.clear(feld);
      // Tab statt Enter: Enter im Feld wäre schon der erste Druck.
      await userEvent.type(feld, '2026-06-12 12:00{Tab}');
      await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
      const trotzdem = await screen.findByRole('button', { name: 'Trotzdem erteilen' });
      expect(onAnlegen).not.toHaveBeenCalled();
      expect(await screen.findByText('liegt 1 d 02 h in der Zukunft')).toBeInTheDocument();
      expect(screen.queryByText('in 1 d 02 h')).not.toBeInTheDocument();
      await userEvent.click(trotzdem);
      await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
      expect(onAnlegen).toHaveBeenCalledWith(
        expect.objectContaining({ erteilt_at: '2026-06-12 12:00:00' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('AuftragFormular — Gerät mit 5 min Vorlauf (LFH-1031)', () => {
  mitProzessZone('UTC');
  const SERVER = Date.parse('2026-10-04T10:00:00Z');
  mitVorgehenderGeraeteuhr(SERVER);

  async function erteilen(onAnlegen: ReturnType<typeof vi.fn>) {
    await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    return (onAnlegen.mock.calls[0][0] as { erteilt_at?: string }).erteilt_at;
  }

  it('der aufgeklappte, unberührte Vorschlag sendet die Serverzeit', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    // Zugeklappt geht kein Wert hinaus, dann setzt der Server die Erteilzeit selbst.
    await openWeitere();
    expect(await erteilen(onAnlegen)).toBe('2026-10-04 10:00:00');
  });

  it('eine eingetragene Zeit bleibt unverändert', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    await openWeitere();
    const feld = screen.getByRole('textbox', { name: 'Erteilt am (optional)' });
    await userEvent.click(feld);
    await userEvent.clear(feld);
    await userEvent.type(feld, '2026-10-04 09:30');
    await userEvent.keyboard('{Enter}');
    expect(await erteilen(onAnlegen)).toBe('2026-10-04 09:30:00');
  });
});

/**
 * Der Pflicht-Empfänger ist eine Prüfung ohne Server: sie steht als Regel am Feld, nicht als
 * Toast (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“).
 */
describe('AuftragFormular — Pflicht-Empfänger am Feld (LFH-1077)', () => {
  it('ohne Empfänger steht der Grund am Feld, und nichts geht hinaus', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));

    const grund = await screen.findByText('Empfänger fehlt');
    expect(grund.closest('.ant-form-item')).toContainElement(screen.getByLabelText('Empfänger'));
    expect(onAnlegen).not.toHaveBeenCalled();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    expect(screen.getByLabelText('Auftrag / Was')).toHaveValue('Erkunden');
  });

  it('meldet sich nicht, bevor abgesendet wurde, auch nicht beim Umschalten der Richtung', async () => {
    rendern();
    await openWeitere();
    await userEvent.click(screen.getByLabelText('Richtung'));
    await userEvent.click(await screen.findByTitle('Extern'));
    await userEvent.type(screen.getByLabelText('Externe Bezeichnung'), 'L');
    await userEvent.clear(screen.getByLabelText('Externe Bezeichnung'));
    await userEvent.click(screen.getByLabelText('Richtung'));
    await userEvent.click(await screen.findByTitle('Intern'));

    // Die Prüfung läuft asynchron: erst eine Runde abwarten, dann das Fehlen feststellen.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Empfänger fehlt')).toBeNull();
  });

  it('ein externer Adressat mit Bezeichnung räumt den Grund und genügt als Empfänger', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    await screen.findByText('Empfänger fehlt');

    // Die Regel hängt an Richtung und Bezeichnung (`dependencies`), nicht nur am Feld selbst.
    await externMitBezeichnung();
    await waitFor(() => expect(screen.queryByText('Empfänger fehlt')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0].empfaenger).toEqual([
      {
        empfaenger_typ: 'extern',
        extern_kategorie: 'leitstelle',
        extern_bezeichnung: 'Leitstelle Nord',
      },
    ]);
  });
});

/** LLH-1091: der Weg geht mit hinaus, Ziel und Absicht sind getrennte Angaben. */
describe('AuftragFormular — Schema nach FwDV 100 (LLH-1091)', () => {
  it('sendet Mittel, Ziel, Weg und Zeit getrimmt unter ihren Wire-Namen', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Deich sichern');
    await openAusfuehrung();
    await userEvent.type(screen.getByLabelText('Mittel / Womit'), 'Sandsäcke');
    await userEvent.type(screen.getByLabelText('Ziel / Ort'), 'Deich km 3');
    await userEvent.type(screen.getByLabelText('Weg'), ' über B 3 ');
    await userEvent.type(screen.getByLabelText('Zeit / Wann'), 'sofort');
    await openWeitere();
    await userEvent.type(screen.getByLabelText('Absicht'), 'Überflutung verhindern');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        mittel: 'Sandsäcke',
        ort: 'Deich km 3',
        weg: 'über B 3',
        zeit: 'sofort',
        absicht: 'Überflutung verhindern',
      }),
    );
  });

  it('ein leerer Weg geht nicht hinaus', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await openAusfuehrung();
    await userEvent.type(screen.getByLabelText('Weg'), '   ');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0].weg).toBeUndefined();
  });

  /** Ein Fehler hinter einem geschlossenen Kopf sperrte das Senden lautlos (design.md D4). */
  it('öffnet einen geschlossenen Klappteil, wenn die Prüfung darin scheitert', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen });
    await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await openAusfuehrung();
    fireEvent.change(screen.getByLabelText('Weg'), { target: { value: 'w'.repeat(2_001) } });
    await openAusfuehrung();
    const kopf = screen.getByText(/^Ausführung:/).closest('.ant-collapse-header');
    await waitFor(() => expect(kopf).toHaveAttribute('aria-expanded', 'false'));

    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));

    await waitFor(() => expect(kopf).toHaveAttribute('aria-expanded', 'true'));
    // jsdom spielt die Aufklapp-Bewegung nicht ab (Höhe 0); belegt wird der offene Klappteil.
    const grund = await screen.findByText('Weg darf höchstens 2.000 Zeichen lang sein');
    expect(grund.closest('.ant-collapse-item')).toHaveClass('ant-collapse-item-active');
    expect(onAnlegen).not.toHaveBeenCalled();
  });

  it('ein Fehler nur im Empfänger öffnet keinen Klappteil', async () => {
    rendern();
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    await screen.findByText('Empfänger fehlt');
    for (const kopf of document.querySelectorAll('.ant-collapse-header')) {
      expect(kopf).toHaveAttribute('aria-expanded', 'false');
    }
  });

  /**
   * „Werte behalten“ übernimmt die Richtung: ein zugeklappter Kopf, der „Extern“ verschwiege,
   * schickte Folgeaufträge still nach außen (Erfassungs-Norm: der Kopf nennt die Abweichung).
   */
  it('nennt eine Richtung „Extern“ im Kopf der weiteren Angaben', async () => {
    rendern();
    expect(screen.getByText('Weitere Angaben')).toBeInTheDocument();
    await openWeitere();
    await userEvent.click(screen.getByLabelText('Richtung'));
    await userEvent.click(await screen.findByTitle('Extern'));
    expect(screen.getByText('Weitere Angaben · Richtung: Extern')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Richtung'));
    await userEvent.click(await screen.findByTitle('Intern'));
    expect(screen.getByText('Weitere Angaben')).toBeInTheDocument();
  });

  it('gibt dem Empfänger nach „Speichern und nächste“ wieder den Fokus', async () => {
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    rendern({ onAnlegen, serie: true });
    await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Erkunden');
    await userEvent.click(screen.getByRole('button', { name: /Speichern und nächste/ }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText('Auftrag / Was')).toHaveValue(''));
    await waitFor(() => expect(screen.getByLabelText('Empfänger')).toHaveFocus());
  });
});

describe('AuftragFormular — Berichtigen (LLH-1098)', () => {
  const auftrag = {
    id: 1,
    lfd_nr: 4,
    auftrag_text: 'Sandsäcke zum Deich',
    absicht: null,
    lage: null,
    ort: null,
    zeit: null,
    mittel: 'LKW',
    verbindung: null,
    sicherheit: null,
    prioritaet: 'normal',
    richtung: 'intern',
    frist_at: null,
    erteilt_at: '2026-10-12 12:00:00',
    empfaenger: [
      {
        id: 1,
        empfaenger_typ: 'einheit',
        einheit_id: 2,
        snap_anzeige: 'LZ 1',
        quittiert_at: null,
      },
    ],
  } as unknown as Parameters<typeof AuftragFormular>[0]['berichtigen'] extends infer B
    ? B extends { auftrag: infer A }
      ? A
      : never
    : never;

  it('belegt vor, heißt „Berichtigung speichern“ und sendet nur das Geänderte', async () => {
    const onSpeichern = vi.fn().mockResolvedValue(undefined);
    const onFertig = vi.fn();
    rendern({ berichtigen: { auftrag, onSpeichern }, onFertig });
    const text = screen.getByLabelText('Auftrag / Was');
    expect(text).toHaveValue('Sandsäcke zum Deich');
    expect(screen.queryByRole('button', { name: 'Auftrag erteilen' })).toBeNull();
    await userEvent.clear(text);
    await userEvent.type(text, 'Sandsäcke zum Deich Nord');
    await userEvent.click(screen.getByRole('button', { name: 'Berichtigung speichern' }));
    await waitFor(() =>
      expect(onSpeichern).toHaveBeenCalledWith({ auftrag_text: 'Sandsäcke zum Deich Nord' }),
    );
    await waitFor(() => expect(onFertig).toHaveBeenCalled());
  });

  it('fragt beim Berichtigen nie nach der Erteilzeit (LLH-2468)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Die gespeicherte Erteilzeit liegt nach dieser Uhr in der Zukunft; berichtigt wird sie nicht.
    vi.setSystemTime(new Date('2026-10-12T10:00:00Z'));
    try {
      const onSpeichern = vi.fn().mockResolvedValue(undefined);
      const onFertig = vi.fn();
      rendern({ berichtigen: { auftrag, onSpeichern }, onFertig });
      const text = screen.getByLabelText('Auftrag / Was');
      await userEvent.type(text, ' Nord');
      await userEvent.click(screen.getByRole('button', { name: 'Berichtigung speichern' }));
      await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
      expect(document.querySelector('[data-ungewoehnlich]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('sendet ohne Änderung nichts und schließt', async () => {
    const onSpeichern = vi.fn();
    const onFertig = vi.fn();
    rendern({ berichtigen: { auftrag, onSpeichern }, onFertig });
    await userEvent.click(screen.getByRole('button', { name: 'Berichtigung speichern' }));
    await waitFor(() => expect(onFertig).toHaveBeenCalled());
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('ein geleertes Schemafeld geht als null', async () => {
    const onSpeichern = vi.fn().mockResolvedValue(undefined);
    rendern({ berichtigen: { auftrag, onSpeichern } });
    await openAusfuehrung();
    await userEvent.clear(screen.getByLabelText('Mittel / Womit'));
    await userEvent.click(screen.getByRole('button', { name: 'Berichtigung speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledWith({ mittel: null }));
  });

  /** LLH-1091: der Weg ist ein Schemafeld wie die übrigen und lässt sich berichtigen. */
  it('ein geänderter Weg geht als weg, sonst nichts', async () => {
    const onSpeichern = vi.fn().mockResolvedValue(undefined);
    rendern({ berichtigen: { auftrag, onSpeichern } });
    await openAusfuehrung();
    await userEvent.type(screen.getByLabelText('Weg'), ' über B 3 ');
    await userEvent.click(screen.getByRole('button', { name: 'Berichtigung speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledWith({ weg: 'über B 3' }));
  });
});

/**
 * Ziel als Ortsfeld (LLH-1114, Spec `auftragsschema`, „Das Ziel trägt eine Koordinate“): im Einsatz
 * sucht das Feld über die Ortssuche; ein Treffer geht mit Text und Koordinate hinaus, Freitext nur
 * als Text. Mutationsprobe: die Koordinate nicht abbilden → rot in „ein Treffer …“.
 */
describe('AuftragFormular — Ziel als Ortsfeld (LLH-1114)', () => {
  function mitOrtssuche() {
    server.use(
      http.get('/api/incidents/:eid', ({ params }) =>
        HttpResponse.json({ id: Number(params.eid), einsatzort_lat: 52.1, einsatzort_lon: 8.6 }),
      ),
      http.get('/api/incidents/:eid/place-preview', () =>
        HttpResponse.json({ ortsname: null, peilung: null }),
      ),
      http.get('/api/incidents/:eid/place-search', () =>
        HttpResponse.json({
          zustand: 'ok',
          treffer: [
            { lat: 53.0775, lon: 8.81, name: 'Deich km 3, Musterstadt', kurz: 'Deich km 3' },
          ],
        }),
      ),
    );
  }

  async function bisZumZiel(onAnlegen: (d: NeuerAuftrag) => Promise<unknown>) {
    rendern({ onAnlegen, einsatzId: 7 });
    await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
    await userEvent.type(screen.getByLabelText('Auftrag / Was'), 'Deich sichern');
    await openAusfuehrung();
  }

  it('ein Treffer schickt Ziel und Koordinate mit, Enter sendet nicht ab', async () => {
    mitOrtssuche();
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    await bisZumZiel(onAnlegen);
    await userEvent.type(screen.getByLabelText('Ziel / Ort'), 'Deich{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: /Deich km 3, Musterstadt/ }));
    expect(onAnlegen).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Karte: Ziel' })).toHaveTextContent('53.0775,8.81');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toEqual(
      expect.objectContaining({ ort: 'Deich km 3', ort_lat: 53.0775, ort_lon: 8.81 }),
    );
  });

  it('Freitext geht nur als Text hinaus', async () => {
    mitOrtssuche();
    const onAnlegen = vi.fn().mockResolvedValue(undefined);
    await bisZumZiel(onAnlegen);
    await userEvent.type(screen.getByLabelText('Ziel / Ort'), ' Deich km 3 ');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    const rumpf = onAnlegen.mock.calls[0][0];
    expect(rumpf.ort).toBe('Deich km 3');
    expect(rumpf).not.toHaveProperty('ort_lat');
    expect(rumpf).not.toHaveProperty('ort_lon');
  });
});
