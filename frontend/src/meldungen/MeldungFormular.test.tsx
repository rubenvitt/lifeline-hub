import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { merkeServerzeit, serveruhrVergessenFuerTests } from '../offline/serveruhr';
import { App as AntApp } from 'antd';
import { AnzeigeKonventionenProvider } from '../anzeige/AnzeigeKonventionenContext';
import { mitProzessZone } from '../test/prozessZone';
import MeldungFormular, { vonZuBezug } from './MeldungFormular';
import type { Einheit, Einsatzabschnitt } from '../api/types';
import { TEST_VORSCHLAEGE } from '../test/fuehrungsfunktionen';
import { tippeZeit, zeitFeld } from '../test/zeitEingabe';
import { renderMitProviders } from '../test/utils';
import type { Vorschlagsquelle } from '../components/StammdatenFeld';

/** `onAnlegen` gibt eine Zusage zurück, auf die die Erfassungshülle wartet — wie `mutateAsync`. */
function anlegenMock() {
  return vi.fn<(d: unknown) => Promise<unknown>>().mockResolvedValue(undefined);
}

function renderFormular(onAnlegen = anlegenMock()) {
  render(
    <AntApp>
      <MeldungFormular senden={false} onAnlegen={onAnlegen} />
    </AntApp>,
  );
  return onAnlegen;
}

/** Die beiden Pflichtfelder füllen (Absender, Wortlaut). */
async function fuellePflichtfelder(absender: string, inhalt: string) {
  await userEvent.type(screen.getByLabelText('Absender'), absender);
  await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), inhalt);
}

describe('MeldungFormular', () => {
  it('der Fast-Path „Sofortmeldung" ist kein roter Knopf — er belegt nur vor (LFH-962)', () => {
    renderFormular();
    const knopf = screen.getByRole('button', { name: /Sofortmeldung/ });
    expect(knopf).not.toHaveClass('ant-btn-dangerous');
  });

  it('Fast-Path-Button belegt Sofortmeldung + Bestätigungspflicht vor', async () => {
    const onAnlegen = renderFormular();
    await userEvent.click(screen.getByRole('button', { name: /Sofortmeldung/ }));
    await fuellePflichtfelder('RTW 2', 'MANV');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    expect(onAnlegen).toHaveBeenCalledWith(
      expect.objectContaining({
        meldungsart: 'sofortmeldung',
        prioritaet: 'sofort',
        bestaetigung_pflicht: true,
      }),
    );
  });

  it('reicht das Frist-Override in Minuten durch', async () => {
    const onAnlegen = renderFormular();
    // Bestätigungspflicht aktivieren, dann Frist-Override setzen.
    await userEvent.click(screen.getByRole('button', { name: /Weitere Angaben/ }));
    await userEvent.click(screen.getByRole('switch', { name: 'Bestätigung erforderlich' }));
    // Leer gilt die Vorgabe des Einsatzes bzw. der Organisation (LFH-944); die Zahl kennt das
    // Formular nicht, deshalb nennt der Platzhalter keine.
    expect(screen.getByLabelText('Bestätigungsfrist in Minuten')).toHaveAttribute(
      'placeholder',
      'Frist (Vorgabe)',
    );
    // Antds Vorgabebreite (90 px) schnitt den Platzhalter neben „Min“ zu „Frist (…“ ab. Die Hülle
    // des Felds nimmt bis zur Stufe `schmal` (200 px) und schrumpft am schmalen Schirm (LFH-1151).
    // Gesetzt, nicht berechnet: berechnet löst jsdom die Stufe zur Pixelzahl auf (LLH-2023).
    const huelle = screen
      .getByLabelText('Bestätigungsfrist in Minuten')
      .closest<HTMLElement>('.lfh-formfeld')!;
    expect(huelle.style.flexBasis).toBe('var(--lfh-feld-schmal)');
    expect(huelle).toHaveStyle({ flexShrink: '1' });
    await userEvent.type(screen.getByLabelText('Bestätigungsfrist in Minuten'), '30');
    await fuellePflichtfelder('RTW 2', 'MANV');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    expect(onAnlegen).toHaveBeenCalledWith(
      expect.objectContaining({
        bestaetigung_pflicht: true,
        bestaetigung_frist_min: 30,
      }),
    );
  });

  it('Lagemeldung-Fast-Path belegt meldungsart + richtung extern vor', async () => {
    const onAnlegen = renderFormular();
    await userEvent.click(
      screen.getByRole('button', { name: /Lagemeldung an übergeordnete Stelle/ }),
    );
    await fuellePflichtfelder('S3', 'Lage: ...');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    expect(onAnlegen).toHaveBeenCalledWith(
      expect.objectContaining({
        meldungsart: 'lagemeldung',
        richtung: 'extern',
      }),
    );
  });

  // Pflichtfehler „‹Feld› fehlt“ mit ausdrücklichem Namen (LLH-1766, Review Focus 1).
  it('nennt fehlenden Absender und Inhalt als „Absender fehlt“ und „Inhalt fehlt“', async () => {
    const onAnlegen = renderFormular();
    await userEvent.click(screen.getByRole('button', { name: /^Erfassen/ }));
    expect(await screen.findByText('Inhalt fehlt')).toBeInTheDocument();
    expect(await screen.findByText('Absender fehlt')).toBeInTheDocument();
    expect(onAnlegen).not.toHaveBeenCalled();
  });

  it('sendet ohne Pflicht keine Frist', async () => {
    const onAnlegen = renderFormular();
    await fuellePflichtfelder('RTW 2', 'Lage ruhig');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    expect(onAnlegen).toHaveBeenCalledWith(
      expect.objectContaining({
        bestaetigung_pflicht: false,
        bestaetigung_frist_min: undefined,
      }),
    );
  });

  // --- Serienerfassung, Wertübernahme, Fehlschlag ---

  it('zählt die Serie und leert den Wortlaut nach „Speichern und nächste"', async () => {
    const onAnlegen = renderFormular();
    await fuellePflichtfelder('RTW 2', 'Erste Meldung');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Erfasst: 1/)).toBeInTheDocument();
    // Der Wortlaut ist KEIN Wiederholfeld — er würde die nächste Meldung verfälschen.
    expect(screen.getByLabelText('Inhalt / Wortlaut')).toHaveValue('');
  });

  it('übernimmt Absender, Meldeweg und Empfänger in die nächste Meldung', async () => {
    const onAnlegen = renderFormular();
    await userEvent.type(screen.getByLabelText('Empfänger / Adressat'), 'ELW 1');
    // Meldeweg vom Default (Funk) wegdrehen, damit die Übernahme beweisbar ist.
    await userEvent.click(screen.getByRole('button', { name: /Weitere Angaben/ }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Meldeweg' }));
    await userEvent.click(await screen.findByText('Telefon'));
    await fuellePflichtfelder('RTW 2', 'Erste Meldung');
    // „Werte behalten" steht per Vorgabe AUS.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Werte behalten' }));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));

    // Die drei Wiederholfelder stehen noch im Formular …
    expect(screen.getByLabelText('Absender')).toHaveValue('RTW 2');
    expect(screen.getByLabelText('Empfänger / Adressat')).toHaveValue('ELW 1');
    // … und gehen unverändert in die zweite Meldung, ohne erneute Eingabe.
    await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'Zweite Meldung');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(2));
    expect(onAnlegen.mock.calls[1][0]).toMatchObject({
      absender: 'RTW 2',
      empfaenger: 'ELW 1',
      meldeweg: 'telefon',
      inhalt: 'Zweite Meldung',
    });
  });

  it('leert ohne den Schalter auch die Wiederholfelder', async () => {
    const onAnlegen = renderFormular();
    await userEvent.type(screen.getByLabelText('Empfänger / Adressat'), 'ELW 1');
    await fuellePflichtfelder('RTW 2', 'Erste Meldung');
    // Kein Klick auf „Werte behalten": das ist der unangetastete Vorgabezustand.
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Absender')).toHaveValue('');
    expect(screen.getByLabelText('Empfänger / Adressat')).toHaveValue('');
    expect(screen.getByLabelText('Inhalt / Wortlaut')).toHaveValue('');
  });

  it('lässt den Wortlaut stehen, wenn das Senden fehlschlägt', async () => {
    // `onAnlegen` lehnt ab, die Hülle leert nichts — der Wortlaut bleibt trotz Fehler stehen.
    const onAnlegen = anlegenMock().mockRejectedValue(new Error('Netz weg'));
    renderFormular(onAnlegen);
    await fuellePflichtfelder('RTW 2', 'Wichtiger Wortlaut');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Inhalt / Wortlaut')).toHaveValue('Wichtiger Wortlaut');
    expect(screen.getByLabelText('Absender')).toHaveValue('RTW 2');
    // Ein Fehlschlag zählt nicht mit.
    expect(screen.queryByText(/Erfasst:/)).not.toBeInTheDocument();
  });

  describe('Absender an Einheit/Abschnitt binden (LFH-610)', () => {
    const einheiten = [{ id: 7, name: '1. Zug' }] as Einheit[];
    const abschnitte = [{ id: 3, name: 'Nord' }] as Einsatzabschnitt[];

    function renderMitBezug(onAnlegen = anlegenMock()) {
      render(
        <AntApp>
          <MeldungFormular
            senden={false}
            onAnlegen={onAnlegen}
            einheiten={einheiten}
            abschnitte={abschnitte}
          />
        </AntApp>,
      );
      return onAnlegen;
    }

    async function waehle(name: string) {
      const kopf = screen.getByRole('button', { name: /Weitere Angaben/ });
      if (kopf.getAttribute('aria-expanded') !== 'true') await userEvent.click(kopf);
      await userEvent.click(screen.getByRole('combobox', { name: 'Von Einheit / Abschnitt' }));
      const eintrag = await screen.findByText(
        (_, el) =>
          typeof el?.className === 'string' &&
          el.className.includes('ant-select-item-option-content') &&
          el.textContent === name,
      );
      await userEvent.click(eintrag);
    }

    it('sendet die Einheit und belegt den Absender mit ihrem Namen vor', async () => {
      const onAnlegen = renderMitBezug();
      await waehle('1. Zug');
      expect(screen.getByLabelText('Absender')).toHaveValue('1. Zug');
      await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'Lage ruhig');
      await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
      await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
      expect(onAnlegen.mock.calls[0][0]).toMatchObject({ einheit_id: 7, absender: '1. Zug' });
      expect(onAnlegen.mock.calls[0][0]).not.toHaveProperty('abschnitt_id');
    });

    it('ohne Auswahl geht kein Bezug mit', async () => {
      const onAnlegen = renderMitBezug();
      await fuellePflichtfelder('RTW 2', 'Lage ruhig');
      await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
      await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
      expect(onAnlegen.mock.calls[0][0]).not.toHaveProperty('einheit_id');
      expect(onAnlegen.mock.calls[0][0]).not.toHaveProperty('abschnitt_id');
    });

    it('bleibt bei „Werte behalten" über die Serie stehen', async () => {
      const onAnlegen = renderMitBezug();
      await waehle('Nord');
      await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'Erste');
      await userEvent.click(screen.getByRole('checkbox', { name: 'Werte behalten' }));
      await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
      await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
      await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'Zweite');
      await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
      await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(2));
      expect(onAnlegen.mock.calls[1][0]).toMatchObject({ abschnitt_id: 3, absender: 'Nord' });
    });

    it('ohne Einheiten und Abschnitte entfällt das Feld', () => {
      renderFormular();
      expect(
        screen.queryByRole('combobox', { name: 'Von Einheit / Abschnitt' }),
      ).not.toBeInTheDocument();
    });

    it('vonZuBezug verwirft Unbrauchbares ganz', () => {
      expect(vonZuBezug('einheit:7')).toEqual({ einheit_id: 7 });
      expect(vonZuBezug('abschnitt:3')).toEqual({ abschnitt_id: 3 });
      expect(vonZuBezug('einheit:x')).toEqual({});
      expect(vonZuBezug(undefined)).toEqual({});
    });
  });
});

/** LLH-1214 (design.md D8): Empfängerfunktion aus dem Katalog, füllt den freien Empfänger vor. */
describe('MeldungFormular — Art vorgegeben (LLH-1031)', () => {
  function renderLage(onAnlegen = anlegenMock(), onFertig = vi.fn()) {
    // Mit Einsatz: das Ortsfeld sucht im Einsatz und liest den Einsatzort (Query-Client).
    renderMitProviders(
      <MeldungFormular
        einsatzId={1}
        senden={false}
        onAnlegen={onAnlegen}
        artVorgabe="lagemeldung"
        serie={false}
        onFertig={onFertig}
      />,
    );
    return { onAnlegen, onFertig };
  }

  it('sendet die Art Lagemeldung, ohne Vorbelegungsknöpfe und ohne Serie', async () => {
    const { onAnlegen, onFertig } = renderLage();
    expect(screen.queryByRole('button', { name: /Sofortmeldung/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Speichern und nächste' })).toBeNull();
    // Die vorgegebene Art ist keine Abweichung im Kopf.
    expect(screen.getByRole('button', { name: /Weitere Angaben/ })).toHaveTextContent(
      /^Weitere Angaben$/,
    );
    await fuellePflichtfelder('Pegel Süd', 'Pegel steigt');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    expect(onAnlegen).toHaveBeenCalledWith(
      expect.objectContaining({ meldungsart: 'lagemeldung', inhalt: 'Pegel steigt' }),
    );
    expect(onAnlegen.mock.calls[0][0]).not.toHaveProperty('lat');
    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
  });

  it('verortet eine Lagemeldung beim Erfassen über das Ortsfeld (LLH-2307)', async () => {
    const { onAnlegen } = renderLage();
    await userEvent.click(screen.getByRole('button', { name: /Weitere Angaben/ }));
    // Eine getippte Koordinate erkennt das Ortsfeld ohne Server; Text und Punkt gehen mit.
    await userEvent.type(screen.getByLabelText('Ort (optional)'), '51.16040, 10.45140');
    await fuellePflichtfelder('Pegel Süd', 'Pegel steigt');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() =>
      expect(onAnlegen).toHaveBeenCalledWith(
        expect.objectContaining({ lat: 51.1604, lon: 10.4514, lage_ort: '51.16040, 10.45140' }),
      ),
    );
  });

  it('schickt einen Ort ohne Treffer als Text, ohne Koordinate', async () => {
    const { onAnlegen } = renderLage();
    await userEvent.click(screen.getByRole('button', { name: /Weitere Angaben/ }));
    await userEvent.type(screen.getByLabelText('Ort (optional)'), 'Brücke Nord');
    await fuellePflichtfelder('Pegel Süd', 'Pegel steigt');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() =>
      expect(onAnlegen).toHaveBeenCalledWith(expect.objectContaining({ lage_ort: 'Brücke Nord' })),
    );
    expect(onAnlegen.mock.calls[0][0]).not.toHaveProperty('lat');
  });

  it('eine andere Art zeigt kein Ortsfeld', async () => {
    renderMitProviders(<MeldungFormular einsatzId={1} senden={false} onAnlegen={anlegenMock()} />);
    await userEvent.click(screen.getByRole('button', { name: /Weitere Angaben/ }));
    expect(screen.queryByLabelText('Ort (optional)')).toBeNull();
    await userEvent.click(
      screen.getByRole('button', { name: /Lagemeldung an übergeordnete Stelle/ }),
    );
    expect(screen.getByLabelText('Ort (optional)')).toBeInTheDocument();
  });
});

describe('MeldungFormular — Empfängerfunktion', () => {
  function renderMitKatalog(onAnlegen = anlegenMock()) {
    render(
      <AntApp>
        <MeldungFormular
          senden={false}
          onAnlegen={onAnlegen}
          funktionsVorschlaege={TEST_VORSCHLAEGE}
        />
      </AntApp>,
    );
    return onAnlegen;
  }

  async function oeffneFunktionen() {
    await userEvent.click(screen.getByRole('combobox', { name: 'Empfängerfunktion' }));
  }

  async function waehleFunktion(label: string) {
    await oeffneFunktionen();
    const eintrag = await screen.findByText(
      (_, el) =>
        typeof el?.className === 'string' &&
        el.className.includes('ant-select-item-option-content') &&
        el.textContent === label,
    );
    await userEvent.click(eintrag);
  }

  it('bietet die Katalogfunktionen mit Besetzung an, ohne Fachberater', async () => {
    renderMitKatalog();
    await oeffneFunktionen();
    await screen.findByText('Einsatzleitung');
    const optionen = [...document.querySelectorAll('.ant-select-item-option-content')].map(
      (o) => o.textContent,
    );
    expect(optionen).toEqual(['Einsatzleitung', 'S2 – Lage (Müller)', 'S3 – Einsatz']);
  });

  it('sendet die gewählte Funktion und füllt den leeren Empfänger mit ihrem Kürzel vor', async () => {
    const onAnlegen = renderMitKatalog();
    await waehleFunktion('S2 – Lage (Müller)');
    expect(screen.getByLabelText('Empfänger / Adressat')).toHaveValue('S2');
    await fuellePflichtfelder('RTW 2', 'Lage ruhig');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toMatchObject({
      empfaenger_funktion: 's2',
      empfaenger: 'S2',
    });
  });

  it('lässt einen schon eingetragenen Empfänger stehen', async () => {
    const onAnlegen = renderMitKatalog();
    await userEvent.type(screen.getByLabelText('Empfänger / Adressat'), 'ELW 1');
    await waehleFunktion('S3 – Einsatz');
    expect(screen.getByLabelText('Empfänger / Adressat')).toHaveValue('ELW 1');
    await fuellePflichtfelder('RTW 2', 'Lage ruhig');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toMatchObject({
      empfaenger_funktion: 's3',
      empfaenger: 'ELW 1',
    });
  });

  it('ohne Wahl geht keine Funktion mit, und der Platzhalter nennt „keine“', async () => {
    const onAnlegen = renderMitKatalog();
    expect(screen.getByText('keine')).toBeInTheDocument();
    await fuellePflichtfelder('RTW 2', 'Lage ruhig');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toMatchObject({ empfaenger_funktion: undefined });
  });

  it('ohne Katalog entfällt das Feld', () => {
    renderFormular();
    expect(screen.queryByRole('combobox', { name: 'Empfängerfunktion' })).not.toBeInTheDocument();
  });

  // LLH-1062: eine Lagemeldung geht vorgabemäßig an S2, der freie Empfänger bleibt leer.
  it('„Lagemeldung“ schlägt S2 als Empfängerfunktion vor', async () => {
    const onAnlegen = renderMitKatalog();
    await userEvent.click(
      screen.getByRole('button', { name: /Lagemeldung an übergeordnete Stelle/ }),
    );
    await fuellePflichtfelder('UHS Nord', 'Decken knapp');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toMatchObject({
      meldungsart: 'lagemeldung',
      empfaenger_funktion: 's2',
      empfaenger: undefined,
    });
  });

  it('der Vorschlag überschreibt keine gewählte Funktion', async () => {
    const onAnlegen = renderMitKatalog();
    await waehleFunktion('S3 – Einsatz');
    await userEvent.click(
      screen.getByRole('button', { name: /Lagemeldung an übergeordnete Stelle/ }),
    );
    await fuellePflichtfelder('UHS Nord', 'Decken knapp');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toMatchObject({ empfaenger_funktion: 's3' });
  });
});

/** LFH-692 (Spec `zeiteingabe`): Browser auf UTC, Organisation auf Europe/Berlin. */
describe('MeldungFormular — Ereigniszeit in der Anzeigezone (LFH-692)', () => {
  mitProzessZone('UTC');

  it('eine eingegebene 13:00 Berliner Zeit geht als 11:00 UTC hinaus', async () => {
    const onAnlegen = anlegenMock();
    render(
      <AntApp>
        <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
          <MeldungFormular senden={false} onAnlegen={onAnlegen} />
        </AnzeigeKonventionenProvider>
      </AntApp>,
    );
    await fuellePflichtfelder('RTW 2', 'MANV');
    await userEvent.click(screen.getByRole('button', { name: /Weitere Angaben/ }));
    const feld = screen.getByRole('textbox', { name: 'Zeitpunkt des Ereignisses' });
    await userEvent.click(feld);
    await userEvent.type(feld, '2026-09-24 13:00');
    await userEvent.keyboard('{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() =>
      expect(onAnlegen).toHaveBeenCalledWith(
        expect.objectContaining({ ereigniszeit: '2026-09-24 11:00:00' }),
      ),
    );
  });

  it('LLH-1077: „1430“ + Enter in der Ereigniszeit gilt heute 14:30 Berliner Zeit', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    // 15:00 Berliner Zeit: 14:30 ist eben vorbei, also heute.
    vi.setSystemTime(new Date('2026-09-24T13:00:00Z'));
    try {
      const onAnlegen = anlegenMock();
      render(
        <AntApp>
          <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
            <MeldungFormular senden={false} onAnlegen={onAnlegen} />
          </AnzeigeKonventionenProvider>
        </AntApp>,
      );
      await fuellePflichtfelder('RTW 2', 'MANV');
      await userEvent.click(screen.getByRole('button', { name: /Weitere Angaben/ }));
      await tippeZeit(userEvent.setup(), zeitFeld('Zeitpunkt des Ereignisses'), '1430');
      await waitFor(() =>
        expect(onAnlegen).toHaveBeenCalledWith(
          expect.objectContaining({ ereigniszeit: '2026-09-24 12:30:00' }),
        ),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('MeldungFormular — Ereigniszeit in der Zukunft (LLH-2468)', () => {
  mitProzessZone('UTC');

  function zeigeInBerlin(onAnlegen = anlegenMock()) {
    render(
      <AntApp>
        <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
          <MeldungFormular senden={false} onAnlegen={onAnlegen} />
        </AnzeigeKonventionenProvider>
      </AntApp>,
    );
    return onAnlegen;
  }

  /** Morgen 14:00 Berliner Zeit eintragen und „Weitere Angaben“ wieder zuklappen. */
  async function trageMorgenEin() {
    await fuellePflichtfelder('RTW 2', 'MANV');
    const kopf = screen.getByRole('button', { name: /Weitere Angaben/ });
    await userEvent.click(kopf);
    // Tab statt Enter: Enter im Feld wäre schon der erste Druck.
    await userEvent.type(zeitFeld('Zeitpunkt des Ereignisses'), '2026-06-12 14:00{Tab}');
    await userEvent.click(kopf);
    await waitFor(() => expect(kopf).toHaveAttribute('aria-expanded', 'false'));
    return kopf;
  }

  it('fragt einmal nach, klappt auf und erfasst beim zweiten Druck', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-11T10:00:00Z'));
    try {
      const onAnlegen = zeigeInBerlin();
      const kopf = await trageMorgenEin();
      await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
      const trotzdem = await screen.findByRole('button', { name: 'Trotzdem erfassen' });
      expect(onAnlegen).not.toHaveBeenCalled();
      // Offen heißt: der Kopf steht auf „aufgeklappt“ (die Animation endet in jsdom nicht sicher).
      expect(kopf).toHaveAttribute('aria-expanded', 'true');
      expect(await screen.findByText('liegt 1 d 02 h in der Zukunft')).toBeInTheDocument();
      // Den Abstand nennt die Hülle unter dem Feld, nicht auch das Feld daneben.
      expect(screen.queryByText('in 1 d 02 h')).not.toBeInTheDocument();
      await userEvent.click(trotzdem);
      await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
      expect(onAnlegen).toHaveBeenCalledWith(
        expect.objectContaining({ ereigniszeit: '2026-06-12 12:00:00' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('„Speichern und nächste“ hält ebenso zurück', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-11T10:00:00Z'));
    try {
      const onAnlegen = zeigeInBerlin();
      await trageMorgenEin();
      await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
      expect(await screen.findByRole('button', { name: 'Trotzdem erfassen' })).toBeInTheDocument();
      expect(onAnlegen).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

/** LFH-895: „leer = jetzt“ gilt nach der Serveruhr, eine eingetragene Ereigniszeit bleibt. */
describe('MeldungFormular — Ereigniszeit eines vorgehenden Geräts (LFH-895)', () => {
  mitProzessZone('UTC');
  const SERVER = Date.parse('2026-10-04T10:00:00Z');
  const VORLAUF = 5 * 60_000;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SERVER + VORLAUF);
    serveruhrVergessenFuerTests();
    merkeServerzeit(new Response(null, { headers: { Date: new Date(SERVER).toUTCString() } }));
    return () => {
      vi.useRealTimers();
      serveruhrVergessenFuerTests();
    };
  });

  function gesendeteEreigniszeit(onAnlegen: ReturnType<typeof anlegenMock>): string {
    return (onAnlegen.mock.calls[0][0] as { ereigniszeit: string }).ereigniszeit;
  }

  it('ein leeres Feld sendet die Serverzeit', async () => {
    const onAnlegen = renderFormular();
    await fuellePflichtfelder('RTW 2', 'MANV');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    const ms = Date.parse(gesendeteEreigniszeit(onAnlegen).replace(' ', 'T') + 'Z');
    expect(Math.abs(ms - SERVER)).toBeLessThanOrEqual(1_000);
  });

  it('eine eingetragene Ereigniszeit bleibt unverändert', async () => {
    const onAnlegen = renderFormular();
    await fuellePflichtfelder('RTW 2', 'MANV');
    await userEvent.click(screen.getByRole('button', { name: /Weitere Angaben/ }));
    const feld = screen.getByRole('textbox', { name: 'Zeitpunkt des Ereignisses' });
    // Getippt und verlassen: der Klick auf „Erfassen“ übernimmt die Zeit (blur).
    await userEvent.type(feld, '2026-10-04 09:30');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(gesendeteEreigniszeit(onAnlegen)).toBe('2026-10-04 09:30:00');
  });
});

describe('MeldungFormular — Eingabegrenzen (LFH-937)', () => {
  it('begrenzt Absender und Empfänger nativ auf 500 Zeichen', () => {
    renderFormular();
    expect(screen.getByLabelText('Absender')).toHaveAttribute('maxlength', '500');
    expect(screen.getByLabelText('Empfänger / Adressat')).toHaveAttribute('maxlength', '500');
  });

  it('zählt den Wortlaut ab 80 %; über 20 000 Zeichen bleibt er ganz stehen und sperrt', async () => {
    const onAnlegen = renderFormular();
    const inhalt = screen.getByLabelText('Inhalt / Wortlaut');
    expect(inhalt).not.toHaveAttribute('maxlength');
    fireEvent.change(inhalt, { target: { value: 'w'.repeat(16_000) } });
    expect(screen.getByText('16.000 / 20.000')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Absender'), 'RTW 2');
    fireEvent.change(inhalt, { target: { value: 'w'.repeat(20_001) } });
    expect(inhalt).toHaveValue('w'.repeat(20_001));
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    expect(
      await screen.findByText('Inhalt darf höchstens 20.000 Zeichen lang sein'),
    ).toBeInTheDocument();
    expect(onAnlegen).not.toHaveBeenCalled();
  });
});

/**
 * Feldbudget und Fokus (LFH-974, Spec `meldungen-handy`): eingeklappt Wortlaut, Absender,
 * Empfänger; alles Übrige hinter „Weitere Angaben", im Baum (`forceRender`) und erst beim
 * Aufklappen sichtbar. Sichtbarkeit über die positive Klasse `ant-collapse-panel-active` wie in
 * `pages/FahrzeugePage.test.tsx`.
 */
describe('MeldungFormular — Feldbudget und Fokus (LFH-974)', () => {
  function sichtbareFelder() {
    return [...document.querySelectorAll<HTMLElement>('.ant-form-item-label label')]
      .filter((l) => {
        const klapp = l.closest('.ant-collapse-panel');
        return klapp == null || klapp.classList.contains('ant-collapse-panel-active');
      })
      .map((l) => l.textContent);
  }

  const klappkopf = () => screen.getByRole('button', { name: /Weitere Angaben/ });
  const wortlaut = () => screen.getByLabelText('Inhalt / Wortlaut');

  it('zeigt eingeklappt Wortlaut, Absender und Empfänger; Aufklappen deckt den Rest auf', async () => {
    renderFormular();
    expect(sichtbareFelder()).toEqual([
      'Inhalt / Wortlaut',
      'Absender (Funkrufname/Stelle)',
      'Empfänger / Adressat',
    ]);
    // Im Baum, nur nicht sichtbar: die Zählung oben ist nicht aus Abwesenheit richtig.
    expect(document.querySelector('[aria-label="Bestätigung erforderlich"]')).not.toBeNull();
    await userEvent.click(klappkopf());
    await waitFor(() => expect(sichtbareFelder().length).toBeGreaterThan(3));
    expect(sichtbareFelder()).toContain('Zeitpunkt des Ereignisses');
  });

  it('der Kopf heißt ohne Abweichung nur „Weitere Angaben"', () => {
    renderFormular();
    expect(klappkopf()).toHaveTextContent(/^Weitere Angaben$/);
  });

  it('kein „≠" in der Maske', () => {
    const { container } = render(
      <AntApp>
        <MeldungFormular senden={false} onAnlegen={anlegenMock()} />
      </AntApp>,
    );
    expect(container.textContent).not.toContain('≠');
  });

  it('fokussiert beim Öffnen den Wortlaut', async () => {
    renderFormular();
    await waitFor(() => expect(wortlaut()).toHaveFocus());
  });

  it('„Sofortmeldung" setzt den Fokus in den Wortlaut und nennt die Vorbelegung im Kopf', async () => {
    renderFormular();
    await userEvent.click(screen.getByLabelText('Absender'));
    await userEvent.click(screen.getByRole('button', { name: /Sofortmeldung/ }));
    await waitFor(() => expect(wortlaut()).toHaveFocus());
    expect(klappkopf()).toHaveTextContent('Sofortmeldung');
    expect(klappkopf()).toHaveTextContent('Priorität Sofort');
    expect(klappkopf()).toHaveTextContent('Bestätigung');
  });

  it('„Lagemeldung an übergeordnete Stelle" setzt den Fokus in den Wortlaut und nennt Art und Richtung', async () => {
    renderFormular();
    await userEvent.click(screen.getByLabelText('Absender'));
    await userEvent.click(
      screen.getByRole('button', { name: /Lagemeldung an übergeordnete Stelle/ }),
    );
    await waitFor(() => expect(wortlaut()).toHaveFocus());
    expect(klappkopf()).toHaveTextContent('Lagemeldung');
    expect(klappkopf()).toHaveTextContent('Extern');
  });

  it('fokussiert nach „Speichern und nächste" wieder den Wortlaut', async () => {
    const onAnlegen = renderFormular();
    await fuellePflichtfelder('RTW 2', 'Erste');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(wortlaut()).toHaveFocus());
  });

  it('klappt auf, wenn die Prüfung an einem eingeklappten Feld scheitert', async () => {
    const onAnlegen = renderFormular();
    await userEvent.click(klappkopf());
    await userEvent.click(screen.getByRole('switch', { name: 'Bestätigung erforderlich' }));
    fireEvent.change(screen.getByLabelText('Bestätigungsfrist in Minuten'), {
      target: { value: '0' },
    });
    await userEvent.click(klappkopf());
    await waitFor(() => expect(klappkopf()).toHaveAttribute('aria-expanded', 'false'));
    await fuellePflichtfelder('RTW 2', 'MANV');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(klappkopf()).toHaveAttribute('aria-expanded', 'true'));
    // Das Aufklappen kommt aus `onFinishFailed`; die Meldung am Feld zeigt antd für sich an und
    // kann einen Takt später stehen (LLH-1903).
    expect(await screen.findByText('Frist mindestens 1 Min')).toBeInTheDocument();
    expect(onAnlegen).not.toHaveBeenCalled();
  });

  it('lehnt eine Frist über einer Woche ab, wie der Server', async () => {
    const onAnlegen = renderFormular();
    await userEvent.click(klappkopf());
    await userEvent.click(screen.getByRole('switch', { name: 'Bestätigung erforderlich' }));
    fireEvent.change(screen.getByLabelText('Bestätigungsfrist in Minuten'), {
      target: { value: '10081' },
    });
    await fuellePflichtfelder('RTW 2', 'MANV');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    expect(await screen.findByText('Frist höchstens 10080 Min')).toBeInTheDocument();
    expect(onAnlegen).not.toHaveBeenCalled();
  });
});

/**
 * Tastaturregel des Vorschlagsfelds an Absender und Empfänger (Spec `stammdaten-feld`,
 * Anforderung „Tastatur“; design.md D5 der Change `kwc2yszv-etb-neuentwurf`): Enter und Tab nehmen
 * den obersten passenden Vorschlag, Freitext trotz Treffer über den eigenen letzten Eintrag. Enter
 * bei offener Liste sendet die Meldung nie.
 */
describe('MeldungFormular — Vorschlagsfeld Absender (Tastatur)', () => {
  const quellen: Vorschlagsquelle[] = [
    {
      id: 'funkrufnamenEinsatz',
      gruppe: 'einsatz',
      eintraege: [
        { label: 'Florian 1', wert: 'Florian 1' },
        { label: 'Sanitätsgruppe UHS', wert: 'Sanitätsgruppe UHS' },
      ],
    },
  ];
  function renderMitQuellen(onAnlegen = anlegenMock()) {
    render(
      <AntApp>
        <MeldungFormular senden={false} onAnlegen={onAnlegen} vorschlagsquellen={quellen} />
      </AntApp>,
    );
    return onAnlegen;
  }
  const absender = () => screen.getByRole('combobox', { name: 'Absender' });
  const listeOffen = () => absender().getAttribute('aria-expanded') === 'true';

  it('Enter nach „Flo“ übernimmt „Florian 1“, schließt die Liste und sendet die Meldung nicht', async () => {
    const onAnlegen = renderMitQuellen();
    await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'Lage ruhig');
    await userEvent.type(absender(), 'Flo');
    await waitFor(() => expect(listeOffen()).toBe(true));
    await userEvent.keyboard('{Enter}');
    expect(absender()).toHaveValue('Florian 1');
    await waitFor(() => expect(listeOffen()).toBe(false));
    expect(onAnlegen).not.toHaveBeenCalled();
    // Bei geschlossener Liste gilt die Erfassungs-Norm: Enter sendet.
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toMatchObject({ absender: 'Florian 1' });
  });

  it('Tab nach „San“ übernimmt „Sanitätsgruppe UHS“ und springt ins nächste Feld', async () => {
    renderMitQuellen();
    await userEvent.type(absender(), 'San');
    await waitFor(() => expect(listeOffen()).toBe(true));
    await userEvent.tab();
    expect(absender()).toHaveValue('Sanitätsgruppe UHS');
    expect(absender()).not.toHaveFocus();
  });

  it('„Flo“ bleibt über „„Flo“ als Freitext übernehmen“ frei und geht so hinaus', async () => {
    const onAnlegen = renderMitQuellen();
    await userEvent.type(absender(), 'Flo');
    await userEvent.click(await screen.findByTitle('„Flo“ als Freitext übernehmen'));
    expect(absender()).toHaveValue('Flo');
    expect(document.querySelector('[data-lfh="quellenmarke"]')).toHaveTextContent('frei');
    await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'Lage ruhig');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toMatchObject({ absender: 'Flo' });
  });
});

/**
 * Dialog-Form (LLH-1921, design.md D4): die Seite Lagemeldungen erfasst im Erfassungsdialog statt
 * im Paneel, mit demselben Formular. Kreuz und Escape laufen über den Abbruch der Hülle und leeren.
 */
describe('MeldungFormular als Dialog (LLH-1921)', () => {
  const klappkopf = () => screen.getByRole('button', { name: /Weitere Angaben/ });

  function DialogHarness({
    onAnlegen,
    onFertig = () => {},
  }: {
    onAnlegen: (d: unknown) => Promise<unknown>;
    onFertig?: () => void;
  }) {
    const [offen, setOffen] = useState(true);
    return (
      <AntApp>
        <button type="button" onClick={() => setOffen(true)}>
          Öffnen
        </button>
        <MeldungFormular
          senden={false}
          onAnlegen={onAnlegen}
          artVorgabe="lagemeldung"
          serie={false}
          onFertig={() => {
            onFertig();
            setOffen(false);
          }}
          dialog={{ offen, titel: 'Lagemeldung erfassen', onAbbrechen: () => setOffen(false) }}
        />
      </AntApp>
    );
  }

  it('erfasst im Dialog eine Lagemeldung und meldet sich fertig', async () => {
    const onAnlegen = anlegenMock();
    const onFertig = vi.fn();
    render(<DialogHarness onAnlegen={onAnlegen} onFertig={onFertig} />);
    const dialog = screen.getByRole('dialog', { name: 'Lagemeldung erfassen' });
    expect(within(dialog).queryByRole('button', { name: 'Speichern und nächste' })).toBeNull();
    await fuellePflichtfelder('ELW 1', 'Lage ruhig');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toMatchObject({
      meldungsart: 'lagemeldung',
      absender: 'ELW 1',
    });
    await waitFor(() => expect(onFertig).toHaveBeenCalledTimes(1));
  });

  // Die Rasterstufen richten sich nach dem Fenster, nicht nach dem 520-px-Dialog (Review
  // LLH-1921): im Dialog stehen Absender, Empfängerfunktion und Empfänger untereinander.
  it('setzt Absender, Empfängerfunktion und Empfänger im Dialog einspaltig', () => {
    render(
      <AntApp>
        <MeldungFormular
          senden={false}
          onAnlegen={anlegenMock()}
          artVorgabe="lagemeldung"
          serie={false}
          funktionsVorschlaege={TEST_VORSCHLAEGE}
          dialog={{ offen: true, titel: 'Lagemeldung erfassen', onAbbrechen: () => {} }}
        />
      </AntApp>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Lagemeldung erfassen' });
    for (const name of ['Absender', 'Empfängerfunktion', 'Empfänger / Adressat']) {
      // Die Spalte der Formularzeile, nicht die innere von `Form.Item`.
      const spalte = within(dialog)
        .getByLabelText(name)
        .closest('.ant-form-item')
        ?.closest('.ant-col');
      expect(spalte, name).toHaveClass('ant-col-24');
      expect(spalte?.className, name).not.toMatch(/ant-col-(sm|lg)-/);
    }
  });

  it('leert die Eingabe über das Schließkreuz', async () => {
    render(<DialogHarness onAnlegen={anlegenMock()} />);
    await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'Verworfen');
    await userEvent.click(screen.getByRole('button', { name: /Close|Schliessen|Schließen/i }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await userEvent.click(await screen.findByRole('button', { name: 'Verwerfen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    await waitFor(() => expect(screen.getByLabelText('Inhalt / Wortlaut')).toHaveValue(''));
  });

  // Das Formular bleibt bei geschlossenem Dialog eingehängt (Review LLH-1921): jedes Öffnen
  // beginnt zugeklappt, nach einem Abbruch wie nach einer erfassten Meldung.
  it('beginnt nach Abbrechen und nach dem Erfassen wieder zugeklappt', async () => {
    render(<DialogHarness onAnlegen={anlegenMock()} />);
    await userEvent.click(klappkopf());
    expect(klappkopf()).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    await waitFor(() => expect(klappkopf()).toHaveAttribute('aria-expanded', 'false'));

    await userEvent.click(klappkopf());
    await fuellePflichtfelder('ELW 1', 'Lage ruhig');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    await waitFor(() => expect(klappkopf()).toHaveAttribute('aria-expanded', 'false'));
  });

  it('klappt „Weitere Angaben“ auch im Dialog auf, wenn die Prüfung dort scheitert', async () => {
    const onAnlegen = anlegenMock();
    render(<DialogHarness onAnlegen={onAnlegen} />);
    await userEvent.click(klappkopf());
    await userEvent.click(screen.getByRole('switch', { name: 'Bestätigung erforderlich' }));
    fireEvent.change(screen.getByLabelText('Bestätigungsfrist in Minuten'), {
      target: { value: '0' },
    });
    await userEvent.click(klappkopf());
    await waitFor(() => expect(klappkopf()).toHaveAttribute('aria-expanded', 'false'));
    await fuellePflichtfelder('ELW 1', 'Lage ruhig');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(klappkopf()).toHaveAttribute('aria-expanded', 'true'));
    expect(onAnlegen).not.toHaveBeenCalled();
  });
});

describe('MeldungFormular — eigene Stelle (LLH-1759)', () => {
  const EIGENE = { von: 'ELW 1', an: 'ELW 1 EL' };
  const absender = () => screen.getByLabelText('Absender');
  const empfaenger = () => screen.getByLabelText('Empfänger / Adressat');

  function renderEigene(
    props: Partial<Parameters<typeof MeldungFormular>[0]> = {},
    onAnlegen = anlegenMock(),
  ) {
    const ui = (p: Partial<Parameters<typeof MeldungFormular>[0]>) => (
      <AntApp>
        <MeldungFormular senden={false} onAnlegen={onAnlegen} eigeneStelle={EIGENE} {...p} />
      </AntApp>
    );
    const { rerender } = render(ui(props));
    return { onAnlegen, rerender: (p: typeof props) => rerender(ui(p)) };
  }

  it('belegt bei einer Meldung den Empfänger vor, nicht den Absender', async () => {
    renderEigene();
    await waitFor(() => expect(empfaenger()).toHaveValue('ELW 1 EL'));
    expect(absender()).toHaveValue('');
  });

  it('belegt bei einer Lagemeldung den Absender vor', async () => {
    renderEigene({ artVorgabe: 'lagemeldung', serie: false });
    await waitFor(() => expect(absender()).toHaveValue('ELW 1'));
    expect(empfaenger()).toHaveValue('');
  });

  it('der Fast-Path Lagemeldung tauscht die unangefasste Vorgabe', async () => {
    renderEigene();
    await waitFor(() => expect(empfaenger()).toHaveValue('ELW 1 EL'));
    await userEvent.click(
      screen.getByRole('button', { name: /Lagemeldung an übergeordnete Stelle/ }),
    );
    await waitFor(() => expect(absender()).toHaveValue('ELW 1'));
    expect(empfaenger()).toHaveValue('');
  });

  it('eine gewählte Empfängerfunktion ersetzt die unveränderte Vorgabe durch ihr Kürzel', async () => {
    renderEigene({ funktionsVorschlaege: TEST_VORSCHLAEGE });
    await waitFor(() => expect(empfaenger()).toHaveValue('ELW 1 EL'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Empfängerfunktion' }));
    await userEvent.click(
      await screen.findByText(
        (_, el) =>
          typeof el?.className === 'string' &&
          el.className.includes('ant-select-item-option-content') &&
          el.textContent === 'S3 – Einsatz',
      ),
    );
    await waitFor(() => expect(empfaenger()).toHaveValue('S3'));
  });

  it('überschreibt keinen eingetragenen Empfänger', async () => {
    renderEigene();
    await waitFor(() => expect(empfaenger()).toHaveValue('ELW 1 EL'));
    await userEvent.clear(empfaenger());
    await userEvent.type(empfaenger(), 'Leitstelle');
    await userEvent.click(
      screen.getByRole('button', { name: /Lagemeldung an übergeordnete Stelle/ }),
    );
    await waitFor(() => expect(absender()).toHaveValue('ELW 1'));
    expect(empfaenger()).toHaveValue('Leitstelle');
  });

  it('füllt einen bewusst geleerten Empfänger nicht wieder', async () => {
    renderEigene();
    await waitFor(() => expect(empfaenger()).toHaveValue('ELW 1 EL'));
    await userEvent.clear(empfaenger());
    await userEvent.type(absender(), 'RTW 2');
    expect(empfaenger()).toHaveValue('');
  });

  it('greift auch, wenn der Standard erst später kommt', async () => {
    const { rerender } = renderEigene({ eigeneStelle: null });
    expect(empfaenger()).toHaveValue('');
    rerender({ eigeneStelle: EIGENE });
    await waitFor(() => expect(empfaenger()).toHaveValue('ELW 1 EL'));
  });

  it('nach dem Erfassen steht die Vorgabe wieder', async () => {
    const { onAnlegen } = renderEigene();
    await waitFor(() => expect(empfaenger()).toHaveValue('ELW 1 EL'));
    await fuellePflichtfelder('RTW 2', 'Erste Meldung');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toMatchObject({ absender: 'RTW 2', empfaenger: 'ELW 1 EL' });
    await waitFor(() => expect(empfaenger()).toHaveValue('ELW 1 EL'));
    expect(absender()).toHaveValue('');
  });

  it('ohne eigene Stelle bleibt alles leer', () => {
    renderEigene({ eigeneStelle: null });
    expect(absender()).toHaveValue('');
    expect(empfaenger()).toHaveValue('');
  });
});
