import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import FachebenenInspector from './FachebenenInspector';
import { fachebeneFarbenHell } from '../../theme/tokens';
import { DEFAULT_KONVENTIONEN } from '../../anzeige/format';
import { AnzeigeKonventionenProvider } from '../../anzeige/AnzeigeKonventionenContext';
import { mitProzessZone } from '../../test/prozessZone';
import { zeitpunkt } from '../../anzeige/zeitDarstellung';

describe('FachebenenInspector', () => {
  it('Warnung (DWD): Headline, Schwere-Label, Beschreibung, Handlungsempfehlung', () => {
    render(
      <FachebenenInspector
        quelle="dwd"
        properties={{
          HEADLINE: 'Amtliche Warnung vor Dauerregen',
          EVENT: 'DAUERREGEN',
          SEVERITY: 'Moderate',
          URGENCY: 'Immediate',
          DESCRIPTION: 'Es tritt Dauerregen auf.',
          INSTRUCTION: 'Meiden Sie überflutete Bereiche.',
        }}
        onSchliessen={() => {}}
      />,
    );
    // Ereignis im Titel, davor das Icon des Satzes statt eines Emojis (LFH-595).
    const titel = screen.getByText('Dauerregen');
    expect(
      titel.closest('*:has([data-lfh-icon])')?.querySelector('[data-lfh-icon]'),
    ).toHaveAttribute('data-lfh-icon', 'regen');
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(screen.getByText('Amtliche Warnung vor Dauerregen')).toBeInTheDocument(); // volle Headline im Body
    // Schwere mit der amtlichen DWD-Bezeichnung aus dem Vertrag (LFH-662), nicht „Mäßig“.
    expect(screen.getByText('Markantes Wetter').closest('[data-lfh="status"]')).toHaveAttribute(
      'data-ton',
      'achtung',
    );
    expect(screen.getByText('Sofort')).toBeInTheDocument();
    expect(screen.getByText('Es tritt Dauerregen auf.')).toBeInTheDocument();
    expect(screen.getByText('Meiden Sie überflutete Bereiche.')).toBeInTheDocument();
  });

  describe('Schwere aus dem Statusfarb-Vertrag (LFH-662)', () => {
    const warnung = (quelle: 'dwd' | 'nina', properties: Record<string, unknown>) =>
      render(
        <FachebenenInspector quelle={quelle} properties={properties} onSchliessen={() => {}} />,
      );

    it('DWD „Minor“ heißt „Wetterwarnung“ in der Achtung-Rolle, nichts in Blau', () => {
      const { container } = warnung('dwd', { EVENT: 'FROST', SEVERITY: 'Minor' });
      expect(screen.getByText('Wetterwarnung').closest('[data-lfh="status"]')).toHaveAttribute(
        'data-ton',
        'achtung',
      );
      expect(screen.queryByText('Gering')).toBeNull();
      expect(container.querySelector('[data-ton="bedien"]')).toBeNull();
    });

    it('DWD „Extreme“ heißt „Extremes Unwetter“ in der Alarm-Rolle', () => {
      warnung('dwd', { EVENT: 'ORKANBÖEN', SEVERITY: 'Extreme' });
      expect(screen.getByText('Extremes Unwetter').closest('[data-lfh="status"]')).toHaveAttribute(
        'data-ton',
        'alarm',
      );
    });

    it('NINA „Severe“ heißt „Schwer“ in der Alarm-Rolle', () => {
      warnung('nina', { titel: 'Gefahrstoffaustritt', schwere: 'Severe' });
      expect(screen.getByText('Schwer').closest('[data-lfh="status"]')).toHaveAttribute(
        'data-ton',
        'alarm',
      );
      expect(screen.queryByText('Unwetterwarnung')).toBeNull();
    });

    it('NINA „Minor“ heißt „Gering“ in der Achtung-Rolle, nicht Blau', () => {
      const { container } = warnung('nina', { titel: 'Hinweis', schwere: 'Minor' });
      expect(screen.getByText('Gering').closest('[data-lfh="status"]')).toHaveAttribute(
        'data-ton',
        'achtung',
      );
      expect(container.querySelector('[data-ton="bedien"]')).toBeNull();
    });

    it('eine unbekannte Schwere steht als Rohwert ohne Rollenfarbe da', () => {
      warnung('nina', { titel: 'Test', schwere: 'Unknown' });
      const tag = screen.getByText('Unknown');
      expect(tag).not.toHaveAttribute('data-ton');
      expect(tag.className).not.toMatch(/ant-tag-(red|volcano|gold|blue)/);
    });
  });

  describe('angekündigte DWD-Warnung (LFH-662)', () => {
    const KUENFTIG = '2099-09-23T18:00:00Z';

    it('nennt „angekündigt“ und den Beginn als volle DTG', () => {
      render(
        <FachebenenInspector
          quelle="dwd"
          properties={{ EVENT: 'STURMBÖEN', SEVERITY: 'Moderate', ONSET: KUENFTIG }}
          onSchliessen={() => {}}
        />,
      );
      const zeile = screen.getByText(/angekündigt/);
      expect(zeile).toHaveTextContent(
        `angekündigt · ab ${zeitpunkt(KUENFTIG, DEFAULT_KONVENTIONEN)}`,
      );
    });

    it('wird bei offenem Inspector geltend, sobald der Beginn erreicht ist', async () => {
      // Die Properties sind eine Momentaufnahme vom Klick und tragen die Markierung der Karte
      // (`angekuendigt: true`); maßgeblich ist trotzdem der Beginn gegen die laufende Uhr.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date('2026-09-23T17:58:30Z'));
      try {
        render(
          <FachebenenInspector
            quelle="dwd"
            properties={{ EVENT: 'STURMBÖEN', ONSET: '2026-09-23T18:00:00Z', angekuendigt: true }}
            onSchliessen={() => {}}
          />,
        );
        expect(screen.getByText(/angekündigt/)).toBeInTheDocument();
        await act(() => vi.advanceTimersByTimeAsync(3 * 60_000));
        expect(screen.queryByText(/angekündigt/)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('eine Markierung ohne lesbaren Beginn behauptet keine Ankündigung', () => {
      render(
        <FachebenenInspector
          quelle="dwd"
          properties={{ EVENT: 'STURMBÖEN', angekuendigt: true }}
          onSchliessen={() => {}}
        />,
      );
      expect(screen.queryByText(/angekündigt/)).toBeNull();
    });

    it('eine geltende Warnung ist nicht angekündigt', () => {
      render(
        <FachebenenInspector
          quelle="dwd"
          properties={{ EVENT: 'STURMBÖEN', ONSET: '2020-01-01T00:00:00Z' }}
          onSchliessen={() => {}}
        />,
      );
      expect(screen.queryByText(/angekündigt/)).toBeNull();
    });

    it('NINA kennt keine Ankündigung — auch nicht mit Beginn in der Zukunft', () => {
      render(
        <FachebenenInspector
          quelle="nina"
          properties={{ titel: 'Test', beginn: KUENFTIG }}
          onSchliessen={() => {}}
        />,
      );
      expect(screen.queryByText(/angekündigt/)).toBeNull();
    });
  });

  describe('Vollmeldung bei warnung.bund.de (LLH-2103)', () => {
    const vollmeldung = () =>
      screen.queryByRole('link', { name: /Vollmeldung bei warnung\.bund\.de/ });

    it('NINA-Warnung verlinkt die Vollmeldung über ihre id in neuem Tab', () => {
      render(
        <FachebenenInspector
          quelle="nina"
          properties={{ titel: 'Gefahrstoffaustritt', id: 'mow.DE-SL-SLS-W038-20260904-000' }}
          onSchliessen={() => {}}
        />,
      );
      const link = vollmeldung();
      expect(link).toHaveAttribute(
        'href',
        'https://warnung.bund.de/meldungen/mow.DE-SL-SLS-W038-20260904-000/',
      );
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    });

    it('die id wird als Pfadsegment kodiert', () => {
      render(
        <FachebenenInspector
          quelle="nina"
          properties={{ titel: 'Test', id: 'a/b?c' }}
          onSchliessen={() => {}}
        />,
      );
      expect(vollmeldung()).toHaveAttribute('href', 'https://warnung.bund.de/meldungen/a%2Fb%3Fc/');
    });

    it('ohne id kein Link', () => {
      render(
        <FachebenenInspector
          quelle="nina"
          properties={{ titel: 'Test' }}
          onSchliessen={() => {}}
        />,
      );
      expect(vollmeldung()).toBeNull();
      expect(screen.queryByText(/Vollmeldung/)).toBeNull();
    });

    it('DWD-Warnung bekommt keinen warnung.bund.de-Link', () => {
      render(
        <FachebenenInspector
          quelle="dwd"
          properties={{ EVENT: 'FROST', id: 'x' }}
          onSchliessen={() => {}}
        />,
      );
      expect(screen.queryByText(/Vollmeldung/)).toBeNull();
    });

    it('ohne Netz ist der Knopf gesperrt und nennt den Grund', () => {
      setzeOnline(false);
      try {
        render(
          <FachebenenInspector
            quelle="nina"
            properties={{ titel: 'Test', id: 'mow.X' }}
            onSchliessen={() => {}}
          />,
        );
        expect(vollmeldung()).toBeNull();
        const knopf = screen.getByRole('button', { name: /Vollmeldung bei warnung\.bund\.de/ });
        expect(knopf).toBeDisabled();
        expect(screen.getByText('Ohne Netz nicht abrufbar')).toBeInTheDocument();
        act(() => setzeOnline(true));
        expect(vollmeldung()).not.toBeNull();
        expect(screen.queryByText('Ohne Netz nicht abrufbar')).toBeNull();
      } finally {
        setzeOnline(true);
      }
    });
  });

  describe('Quelle einer Warnung (LFH-882)', () => {
    const quelleText = () => screen.getByText('Quelle').closest('tr')?.textContent ?? '';

    it('DWD-Warnung ohne SENDERNAME nennt den DWD, nie BBK/MoWaS', () => {
      render(
        <FachebenenInspector
          quelle="dwd"
          properties={{ EVENT: 'FROST', SEVERITY: 'Minor' }}
          onSchliessen={() => {}}
        />,
      );
      expect(quelleText()).toContain('Deutscher Wetterdienst');
      expect(document.body.textContent).not.toMatch(/BBK|MoWaS/);
    });

    it('DWD-Warnung mit leerem SENDERNAME nennt ebenfalls den DWD', () => {
      render(
        <FachebenenInspector
          quelle="dwd"
          properties={{ EVENT: 'FROST', SENDERNAME: '  ' }}
          onSchliessen={() => {}}
        />,
      );
      expect(quelleText()).toContain('Deutscher Wetterdienst');
    });

    it('NINA-Warnung ohne SENDERNAME nennt BBK / MoWaS', () => {
      render(
        <FachebenenInspector
          quelle="nina"
          properties={{ titel: 'Test' }}
          onSchliessen={() => {}}
        />,
      );
      expect(quelleText()).toContain('BBK / MoWaS');
    });

    it('ein gelieferter SENDERNAME geht dem Rückfall vor', () => {
      render(
        <FachebenenInspector
          quelle="dwd"
          properties={{ EVENT: 'FROST', SENDERNAME: 'DWD / Nationales Warnzentrum Offenbach' }}
          onSchliessen={() => {}}
        />,
      );
      expect(quelleText()).toContain('DWD / Nationales Warnzentrum Offenbach');
    });
  });

  it('ODL:Messwert, Messende, Stufe im Wortlaut und der Hinweis auf die Projekt-Einteilung (LFH-78)', () => {
    render(
      <FachebenenInspector
        quelle="odl"
        properties={{
          titel: 'Chemnitz',
          kennung: 'DEZ3068',
          wert: 0.7,
          einheit: 'µSv/h',
          messende: '2026-09-21T09:00:00Z',
          betrieb: 'in Betrieb',
          stufe: 'stark_erhoeht',
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Chemnitz')).toBeInTheDocument();
    // Deutsches Zahlformat mit drei Nachkommastellen — so zeigt auch das BfS die Werte.
    expect(screen.getByText('0,700 µSv/h')).toBeInTheDocument();
    // Taktische DTG in der Anzeigezone: 09:00 UTC = 11:00 MESZ.
    expect(screen.getByText('211100sep26')).toBeInTheDocument();
    expect(screen.getByText('stark erhöht')).toBeInTheDocument();
    expect(screen.getByText('in Betrieb')).toBeInTheDocument();
    // Ortsnamen sind nicht eindeutig — die Kennung ist der Schlüssel für den Abgleich mit ODL-Info.
    expect(screen.getByText('DEZ3068')).toBeInTheDocument();
    // Ohne `bewertung` gilt der Bänder-Maßstab; die Zeile nennt ihn und den Vorbehalt.
    expect(screen.getByText(/Kein Grundpegel ·/)).toBeInTheDocument();
    expect(screen.getByText(/natürlichem Bereich \(0,05–0,2 µSv\/h, BfS\)/)).toBeInTheDocument();
    expect(screen.getByText(/Kein amtlicher Schwellenwert/)).toBeInTheDocument();
    expect(screen.queryByText('Grundpegel')).not.toBeInTheDocument();
    expect(screen.queryByText('Faktor')).not.toBeInTheDocument();
  });

  it('ODL: mit Grundpegel nennt der Inspector Grundpegel, Stand, Faktor und die Faktor-Schwellen (LFH-598)', () => {
    render(
      <FachebenenInspector
        quelle="odl"
        properties={{
          titel: 'Flensburg',
          kennung: 'DEZ0001',
          wert: 0.19,
          einheit: 'µSv/h',
          stufe: 'stark_erhoeht',
          bewertung: 'standort',
          grundpegel: 0.06,
          faktor: 3.17,
          grundpegel_stand: '2026-09-21T12:00:00Z',
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('stark erhöht')).toBeInTheDocument();
    expect(screen.getByText('Grundpegel')).toBeInTheDocument();
    // Stand als taktische DTG in der Anzeigezone: 12:00 UTC = 14:00 MESZ.
    expect(screen.getByText('0,060 µSv/h (Stand 211400sep26)')).toBeInTheDocument();
    expect(screen.getByText('3,17 ×')).toBeInTheDocument();
    // Die Schwellen als Literale (Backend `FAKTOR_ERHOEHT`/`FAKTOR_STARK`), sonst prüfte der Test
    // sich selbst. „über", nicht „ab": genau 1,5 × ist noch `normal`, genau 3 × noch `erhoeht`.
    expect(screen.getByText(/über 1,5 × erhöht, über 3 × stark erhöht/)).toBeInTheDocument();
    expect(screen.getByText(/kein amtlicher Schwellenwert/i)).toBeInTheDocument();
    // Der Bänder-Maßstab gilt für diese Sonde NICHT und wird deshalb nicht genannt.
    expect(screen.queryByText(/natürlichem Bereich/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Kein Grundpegel/)).not.toBeInTheDocument();
  });

  it('ODL: unter fremder Einheit behauptet der Inspector keinen fehlenden Grundpegel (LFH-598)', () => {
    render(
      <FachebenenInspector
        quelle="odl"
        properties={{
          titel: 'X',
          wert: 115,
          einheit: 'nSv/h',
          stufe: 'keine_messung',
          bewertung: 'absolut',
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('115,000 nSv/h')).toBeInTheDocument();
    expect(screen.queryByText(/Kein Grundpegel/)).not.toBeInTheDocument();
  });

  it('ODL: ein unbekanntes Grundlagen-Wort zeigt keinen Grundpegel (LFH-598)', () => {
    render(
      <FachebenenInspector
        quelle="odl"
        properties={{
          titel: 'X',
          wert: 0.19,
          stufe: 'erhoeht',
          bewertung: 'relativ',
          grundpegel: 0.06,
          faktor: 3.17,
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.queryByText('Grundpegel')).not.toBeInTheDocument();
    expect(screen.getByText(/natürlichem Bereich/)).toBeInTheDocument();
  });

  it('ODL: eine defekte Sonde sagt „kein Messwert", statt eine Zahl zu erfinden', () => {
    render(
      <FachebenenInspector
        quelle="odl"
        properties={{ titel: 'Bechhofen', betrieb: 'defekt', stufe: 'keine_messung' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('kein Messwert')).toBeInTheDocument();
    expect(screen.getByText('defekt')).toBeInTheDocument();
    expect(screen.getByText('keine Messung')).toBeInTheDocument();
    // Gezielt auf einen formatierten Messwert: ein bloßes /µSv\/h/ träfe auch den Hinweissatz.
    expect(screen.queryByText(/^\d+,\d{3} µSv\/h$/)).not.toBeInTheDocument();
    expect(screen.queryByText('Messende')).not.toBeInTheDocument();
  });

  it('Hochwasser: Meldeklasse im Wortlaut, Pegelname und Pegelnummer (LFH-77)', () => {
    render(
      <FachebenenInspector
        quelle="hochwasser"
        properties={{ titel: 'Wittenberge / Elbe', pgnr: 'BB_503050', klasse: 'gross' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Wittenberge / Elbe')).toBeInTheDocument();
    // Das Wort ist der zweite Kanal (WCAG 1.4.1): auf der Karte trennen nur Farbe und Punktgröße.
    expect(screen.getByText('großes Hochwasser')).toBeInTheDocument();
    expect(screen.getByText('BB_503050')).toBeInTheDocument();
  });

  it('nennt den Abrufzeitpunkt der Ebene und kennzeichnet einen alten Stand (LFH-591)', () => {
    const vor40h = new Date(Date.now() - 40 * 3_600_000).toISOString();
    render(
      <FachebenenInspector
        quelle="hochwasser"
        properties={{ titel: 'Wittenberge / Elbe', pgnr: 'BB_503050', klasse: 'gross' }}
        abgerufen={vor40h}
        onSchliessen={() => {}}
      />,
    );
    // Die Meldeklasse bleibt — sie ist nur als alt gekennzeichnet.
    expect(screen.getByText('großes Hochwasser')).toBeInTheDocument();
    const zeile = screen.getByText(/Ebene abgerufen/).closest('[data-lfh="fachebene-stand"]')!;
    expect(zeile).toHaveTextContent(
      `veraltet · Ebene abgerufen ${zeitpunkt(vor40h, DEFAULT_KONVENTIONEN)}`,
    );
  });

  it('ohne Abrufzeitpunkt keine Zeile zur Ebene (LFH-591)', () => {
    render(
      <FachebenenInspector
        quelle="hochwasser"
        properties={{ titel: 'Wittenberge / Elbe', pgnr: 'BB_503050', klasse: 'gross' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.queryByText(/Ebene abgerufen/)).not.toBeInTheDocument();
  });

  it('Hochwasser: ein Pegel ohne Meldeklassen sagt das, statt einen Rohwert zu zeigen', () => {
    render(
      <FachebenenInspector
        quelle="hochwasser"
        properties={{ titel: 'Irgendwo / Bach', pgnr: 'XX_1', klasse: 'unklassifiziert' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('ohne Meldeklassen')).toBeInTheDocument();
    expect(screen.queryByText('unklassifiziert')).not.toBeInTheDocument();
  });

  it('Luftqualität: Stufe als Wort, Leitschadstoff, Messwerte mit Einheit, Zeitpunkt (LFH-79)', () => {
    render(
      <FachebenenInspector
        quelle="luftqualitaet"
        properties={{
          titel: 'Potsdam-Zentrum',
          code: 'DEBB021',
          ort: 'Potsdam',
          stationstyp: 'Verkehr',
          umgebung: 'städtisches Gebiet',
          klasse: 'schlecht',
          leitschadstoff: 'NO₂',
          unvollstaendig: false,
          wert_no2: 145,
          einheit_no2: 'µg/m³',
          wert_pm10: 12,
          einheit_pm10: 'µg/m³',
          zeitpunkt: '2026-09-21T09:00:00+01:00',
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Potsdam-Zentrum')).toBeInTheDocument();
    // Das Wort trägt die Stufe — auf der Karte nur Farbe und Größe.
    expect(screen.getByText('schlecht')).toBeInTheDocument();
    // Der Leitschadstoff gehört ins Label-Paar „Leitschadstoff: NO₂" — ein bloßes
    // `getAllByText('NO₂')` fände auch die Messwertzeile.
    const leitLabel = screen.getByText('Leitschadstoff');
    expect(leitLabel.closest('tr')?.textContent).toContain('NO₂');
    expect(screen.getByText('145 µg/m³')).toBeInTheDocument();
    expect(screen.getByText('12 µg/m³')).toBeInTheDocument();
    expect(
      screen.getByText(zeitpunkt('2026-09-21T09:00:00+01:00', DEFAULT_KONVENTIONEN)),
    ).toBeInTheDocument();
    expect(screen.getByText('DEBB021')).toBeInTheDocument();
    expect(screen.getByText(/Verkehr/)).toBeInTheDocument();
    // Ohne Kennzeichnung der Quelle steht kein Unvollständigkeits-Hinweis da.
    expect(screen.queryByText(/unvollständige Datenbasis/i)).not.toBeInTheDocument();
  });

  it('Luftqualität: der Leitschadstoff steht auch ohne eigenen Messwert da', () => {
    // Trennscharf: Leitschadstoff O₃ ohne `wert_o3` — die O₃-Angabe kann nur aus der
    // Leitschadstoff-Zeile stammen.
    render(
      <FachebenenInspector
        quelle="luftqualitaet"
        properties={{ titel: 'Station', klasse: 'gut', leitschadstoff: 'O₃', wert_no2: 10 }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('O₃')).toBeInTheDocument();
  });

  it('Luftqualität: der Kartenakzent trägt die Stufe der Station, nicht die Ebenenfarbe', () => {
    // Sonst stünde neben einem Alarm-Tag der Akzent der Ebene — eine Farbe mit zwei Bedeutungen.
    const akzent = (klasse: string) => {
      const { container, unmount } = render(
        <FachebenenInspector
          quelle="luftqualitaet"
          properties={{ titel: 'S', klasse }}
          onSchliessen={() => {}}
        />,
      );
      const rand = (container.querySelector('[data-lfh="auswahl-kachel"]') as HTMLElement).style
        .borderColor;
      unmount();
      return rand;
    };
    const ebene = (() => {
      const probe = document.createElement('div');
      // Der Test rendert ohne unser Theme, also im Tagmodus.
      probe.style.color = fachebeneFarbenHell.luftqualitaet;
      return probe.style.color;
    })();
    expect(akzent('sehr_schlecht')).not.toBe(akzent('sehr_gut'));
    expect(akzent('sehr_schlecht')).not.toBe(ebene);
    expect(akzent('sehr_gut')).not.toBe(ebene);
  });

  it('Luftqualität: nennt eine unvollständige Datenbasis als Wort', () => {
    render(
      <FachebenenInspector
        quelle="luftqualitaet"
        properties={{ titel: 'Oldenburg', klasse: 'gut', unvollstaendig: true }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText(/unvollständige Datenbasis/i)).toBeInTheDocument();
  });

  it('Luftqualität: ein unbekanntes Stufenwort erscheint als „keine Daten", nie roh', () => {
    render(
      <FachebenenInspector
        quelle="luftqualitaet"
        properties={{ titel: 'Irgendwo', klasse: 'katastrophal' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('keine Daten')).toBeInTheDocument();
    expect(screen.queryByText('katastrophal')).not.toBeInTheDocument();
  });

  it('Pegel: Wasserstand mit Einheit, Zustand „Hoch“ in Achtung (LFH-881), Gewässer', () => {
    const { container } = render(
      <FachebenenInspector
        quelle="pegelonline"
        properties={{
          titel: 'KÖLN',
          gewaesser: 'RHEIN',
          wert: 320,
          einheit: 'cm',
          zustand: 'high',
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText(/320 cm/)).toBeInTheDocument();
    // Über MHW ist keine Meldestufe: Achtung, nicht Rot, und nie Bedienblau.
    expect(screen.getByText('Hoch').closest('[data-lfh="status"]')).toHaveAttribute(
      'data-ton',
      'achtung',
    );
    expect(container.querySelector('[data-ton="alarm"], [data-ton="bedien"]')).toBeNull();
    expect(screen.getByText('RHEIN')).toBeInTheDocument();
  });

  it.each([
    ['normal', 'Normal', 'normal'],
    ['low', 'Niedrig', 'achtung'],
  ])(
    'Pegel: Zustand %s zeigt „%s“ mit der Rolle %s aus dem Vertrag (LFH-881)',
    (zustand, wort, rolle) => {
      const { container } = render(
        <FachebenenInspector
          quelle="pegelonline"
          properties={{ titel: 'X', wert: 100, einheit: 'cm', zustand }}
          onSchliessen={() => {}}
        />,
      );
      expect(screen.getByText(wort).closest('[data-lfh="status"]')).toHaveAttribute(
        'data-ton',
        rolle,
      );
      expect(container.querySelector('[data-ton="bedien"]')).toBeNull();
    },
  );

  it.each(['unknown', 'commented', 'out-dated', 'constructor', undefined])(
    'Pegel: Zustand %s zeigt KEIN Tag (statt Rohwert)',
    (zustand) => {
      const { container } = render(
        <FachebenenInspector
          quelle="pegelonline"
          properties={{ titel: 'X', wert: 100, einheit: 'cm', zustand }}
          onSchliessen={() => {}}
        />,
      );
      if (zustand) expect(screen.queryByText(zustand)).toBeNull();
      expect(screen.getByText(/100 cm/)).toBeInTheDocument();
      expect(container.querySelector('[data-lfh="status"], [data-marke]')).toBeNull();
    },
  );

  it('KRITIS: Kategorie-Label, Adresse, klickbares Telefon', () => {
    render(
      <FachebenenInspector
        quelle="kritis"
        properties={{
          titel: 'Uniklinik',
          kategorie: 'krankenhaus',
          adresse: 'Hauptstr. 1, 50667 Köln',
          telefon: '0221-1',
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Uniklinik')).toBeInTheDocument();
    expect(screen.getByText('Krankenhaus')).toBeInTheDocument();
    expect(screen.getByText('Hauptstr. 1, 50667 Köln')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '0221-1' })).toHaveAttribute('href', 'tel:0221-1');
  });

  it('KRITIS: http(s)-Website wird Link, javascript:-URI nur Klartext (kein href)', () => {
    const { rerender } = render(
      <FachebenenInspector
        quelle="kritis"
        properties={{ titel: 'A', website: 'https://example.org' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByRole('link', { name: 'https://example.org' })).toHaveAttribute(
      'href',
      'https://example.org',
    );

    rerender(
      <FachebenenInspector
        quelle="kritis"
        properties={{ titel: 'A', website: 'javascript:alert(1)' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('javascript:alert(1)')).toBeInTheDocument();
  });

  it('Schließen-Button ruft Callback', async () => {
    const onSchliessen = vi.fn();
    const { default: userEvent } = await import('@testing-library/user-event');
    render(
      <FachebenenInspector
        quelle="kritis"
        properties={{ titel: 'X' }}
        onSchliessen={onSchliessen}
      />,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Schließen' }));
    expect(onSchliessen).toHaveBeenCalledOnce();
  });
});

describe('FachebenenInspector — Fläche (LFH-146)', () => {
  const box = [
    [
      [8, 50],
      [8.1, 50],
      [8.1, 50.1],
      [8, 50.1],
      [8, 50],
    ],
  ];

  it.each([
    ['GEWITTER', 'gewitterwolke'],
    ['DAUERREGEN', 'regen'],
    ['ORKANBÖEN', 'wind'],
    ['GLÄTTE', 'schneeflocke'],
    ['NEBEL', 'nebel'],
    ['HITZE', 'thermometer'],
    ['UV-INDEX', 'sonne'],
    ['UNBEKANNT', 'warndreieck'],
  ])('Warnung (DWD) %s trägt die Wettericon %s, kein Emoji (LFH-595)', (event, icon) => {
    const { container } = render(
      <FachebenenInspector quelle="dwd" properties={{ EVENT: event }} onSchliessen={() => {}} />,
    );
    expect(container.querySelector(`[data-lfh-icon="${icon}"]`)).not.toBeNull();
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('Warnung (NINA) trägt das Warndreieck des Satzes statt ⚠️ (LFH-595)', () => {
    const { container } = render(
      <FachebenenInspector
        quelle="nina"
        properties={{ HEADLINE: 'Bombenfund' }}
        onSchliessen={() => {}}
      />,
    );
    expect(container.querySelector('[data-lfh-icon="warndreieck"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('Warnung mit Polygon-Geometrie zeigt Fläche und Umfang', () => {
    render(
      <FachebenenInspector
        quelle="nina"
        properties={{ HEADLINE: 'X' }}
        geometrie={{ type: 'Polygon', coordinates: box }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Fläche')).toBeInTheDocument();
    expect(screen.getByText('Umfang')).toBeInTheDocument();
    expect(screen.getByText(/\d.*(m²|ha|km²)/)).toBeInTheDocument();
  });

  it('MultiPolygon-Geometrie zeigt (summierte) Fläche', () => {
    render(
      <FachebenenInspector
        quelle="dwd"
        properties={{ EVENT: 'STURM' }}
        geometrie={{ type: 'MultiPolygon', coordinates: [box, box] }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Fläche')).toBeInTheDocument();
  });

  it('Autobahn/Webcam: Standbild mit sprechendem Alt-Text, Livebild-Link, Betreiber', () => {
    render(
      <FachebenenInspector
        quelle="autobahn"
        properties={{
          titel: 'A1 | ID005 AK Köln-Nord',
          kategorie: 'webcam',
          strasse: 'A1',
          richtung: 'Blickrichtung Dortmund',
          betreiber: 'NRW',
          bild: 'https://www.verkehr.nrw/webcams/1.jpg',
          link: 'https://www.blitzvideoserver.de/player.html',
        }}
        onSchliessen={() => {}}
      />,
    );
    // Das Standbild ist der Zweck dieser Kategorie — es muss als Bild ankommen, nicht als URL-Text.
    const bild = screen.getByRole('img', { name: 'Webcam-Standbild: A1 | ID005 AK Köln-Nord' });
    expect(bild).toHaveAttribute('src', 'https://www.verkehr.nrw/webcams/1.jpg');
    expect(screen.getByText('Webcam')).toBeInTheDocument();
    expect(screen.getByText('Blickrichtung Dortmund')).toBeInTheDocument();
    expect(screen.getByText('NRW')).toBeInTheDocument();
    const livebild = screen.getByRole('link', { name: /Livebild/ });
    expect(livebild).toHaveAttribute('href', 'https://www.blitzvideoserver.de/player.html');
    // Eigenständige Aktion ⇒ Bedienziel. Geprüft wird die Struktur: ein antd-Knopf erbt
    // `controlHeight`, ein nackter `<a>` bliebe auf Zeilenhöhe. Ein Pixelmaß taugt in jsdom nicht.
    expect(livebild).toHaveClass('ant-btn');
  });

  it('Autobahn/Webcam: ein zweites Feature bekommt sein Standbild, auch nach einem Fehler', () => {
    // Der Inspector tauscht beim Klick auf ein anderes Feature nur die Props; ein Fehler-`boolean`
    // überlebte den Wechsel und verschluckte das nächste Standbild.
    const props = (bild: string) => ({
      quelle: 'autobahn' as const,
      properties: { titel: 'A1 | X', kategorie: 'webcam', bild },
      onSchliessen: () => {},
    });
    const { rerender } = render(<FachebenenInspector {...props('https://a.example/1.jpg')} />);
    fireEvent.error(screen.getByRole('img', { name: /Webcam-Standbild/ }));
    expect(screen.queryByRole('img', { name: /Webcam-Standbild/ })).not.toBeInTheDocument();

    rerender(<FachebenenInspector {...props('https://b.example/2.jpg')} />);
    expect(screen.getByRole('img', { name: /Webcam-Standbild/ })).toHaveAttribute(
      'src',
      'https://b.example/2.jpg',
    );

    // Und zurück auf A: auch der Rückweg beginnt mit einem frischen Versuch.
    rerender(<FachebenenInspector {...props('https://a.example/1.jpg')} />);
    expect(screen.getByRole('img', { name: /Webcam-Standbild/ })).toHaveAttribute(
      'src',
      'https://a.example/1.jpg',
    );
  });

  it('Autobahn: eine nicht-http(s)-Bild-/Link-URL wird weder als Bild noch als Link gerendert', () => {
    // Die Werte stammen aus einer fremden Quelle; ein javascript:-URI in src/href wäre XSS.
    render(
      <FachebenenInspector
        quelle="autobahn"
        properties={{
          titel: 'A1 | X',
          kategorie: 'webcam',
          bild: 'javascript:alert(1)',
          link: 'javascript:alert(2)',
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.queryByRole('img', { name: /Webcam-Standbild/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Livebild/ })).not.toBeInTheDocument();
  });

  it('Autobahn/Webcam: ein nicht ladendes Standbild nennt den Zustand statt eines kaputten Bildes', () => {
    render(
      <FachebenenInspector
        quelle="autobahn"
        properties={{ titel: 'A1 | X', kategorie: 'webcam', bild: 'https://example.invalid/x.jpg' }}
        onSchliessen={() => {}}
      />,
    );
    const bild = screen.getByRole('img', { name: /Webcam-Standbild/ });
    fireEvent.error(bild);
    // Beide Hälften: das tote Bild ist WEG und an seiner Stelle steht der Grund.
    expect(screen.queryByRole('img', { name: /Webcam-Standbild/ })).not.toBeInTheDocument();
    expect(screen.getByText('Standbild nicht abrufbar')).toBeInTheDocument();
  });

  it('Autobahn/Webcam: ein Standbild nur über http erscheint als Link statt als Bild (LLH-2234)', () => {
    // Die scharfe App-CSP lässt fremde Bilder nur über https zu; ein http-<img> bliebe leer.
    render(
      <FachebenenInspector
        quelle="autobahn"
        properties={{ titel: 'A1 | X', kategorie: 'webcam', bild: 'http://cam.example/a.jpg' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.queryByRole('img', { name: /Webcam-Standbild/ })).not.toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Bild öffnen' });
    expect(link).toHaveAttribute('href', 'http://cam.example/a.jpg');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('Standbild nur über http verfügbar')).toBeInTheDocument();
  });

  it('Autobahn/Baustelle: Zeilen der Quelle bleiben getrennt, kein Webcam-Zubehör', () => {
    render(
      <FachebenenInspector
        quelle="autobahn"
        properties={{
          titel: 'A1 | Saarbrücken-Von-der-Heydt - Riegelsberg',
          kategorie: 'baustelle',
          strasse: 'A1',
          beschreibung: 'Länge: 1.36 km\nMaximale Durchfahrtsbreite: 3.25 m',
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Baustelle')).toBeInTheDocument();
    // `pre-line` hält die Gliederung der Quelle; ohne sie stünde alles in einem Zug.
    const text = screen.getByText(/Maximale Durchfahrtsbreite/);
    expect(text).toHaveStyle({ whiteSpace: 'pre-line' });
    expect(screen.queryByRole('img', { name: /Webcam-Standbild/ })).not.toBeInTheDocument();
  });

  it('Autobahn/Verkehrsmeldung: Art und Reisezeitverlust stehen oben', () => {
    const { unmount } = render(
      <FachebenenInspector
        quelle="autobahn"
        properties={{
          titel: 'A1 | Hamburg-Südost - Norderelbbrücke',
          kategorie: 'verkehrsmeldung',
          art: 'stau',
          verzoegerung_min: 17,
          richtung: 'Lübeck -> Hamburg',
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Verkehrsmeldung')).toBeInTheDocument();
    expect(screen.getByText('Stau · +17 min Reisezeitverlust')).toBeInTheDocument();
    unmount();
    render(
      <FachebenenInspector
        quelle="autobahn"
        properties={{ titel: 'A7 | X', kategorie: 'verkehrsmeldung', verzoegerung_min: null }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Verkehrsmeldung')).toBeInTheDocument();
    expect(screen.queryByText(/Reisezeitverlust|Stau/)).not.toBeInTheDocument();
  });

  it('Autobahn/Verkehrsmeldung: Reisezeitverlust ab einer Stunde in der Form der Dauer', () => {
    render(
      <FachebenenInspector
        quelle="autobahn"
        properties={{ titel: 'A1 | X', kategorie: 'verkehrsmeldung', verzoegerung_min: 65 }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('+1 h 05 min Reisezeitverlust')).toBeInTheDocument();
  });

  it('Lkw-Parken: Name, Autobahn, Abschnitt, Stellplätze und Ausstattung', () => {
    const { unmount } = render(
      <FachebenenInspector
        quelle="autobahn_parken"
        properties={{
          titel: 'Krummhörens Kuhlen',
          kategorie: 'rastanlage',
          strasse: 'A1',
          abschnitt: 'Puttgarden',
          pkw_stellplaetze: 18,
          lkw_stellplaetze: 4,
          ausstattung: ['Toilette vorhanden', 'Picknickmöglichkeiten'],
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Rastanlage')).toBeInTheDocument();
    expect(screen.getByText('A1')).toBeInTheDocument();
    expect(screen.getByText('Puttgarden')).toBeInTheDocument();
    expect(screen.getByText('Pkw 18 · Lkw 4')).toBeInTheDocument();
    expect(screen.getByText('Toilette vorhanden')).toBeInTheDocument();
    expect(screen.getByText('Picknickmöglichkeiten')).toBeInTheDocument();
    unmount();
    render(
      <FachebenenInspector
        quelle="autobahn_parken"
        properties={{ titel: 'Rastanlage', kategorie: 'rastanlage', strasse: 'A7' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Pkw k. A. · Lkw k. A.')).toBeInTheDocument();
  });

  it('Punkt-/keine Geometrie zeigt keine Fläche', () => {
    render(
      <FachebenenInspector
        quelle="pegelonline"
        properties={{ titel: 'X', wert: 100, einheit: 'cm' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.queryByText('Fläche')).not.toBeInTheDocument();
  });
});

describe('FachebenenInspector — Energieanlagen (LFH-81)', () => {
  // Wire-Vertrag: flache Properties, `null` für Unbekanntes.
  const scholven = {
    titel: 'Kraftwerk Scholven',
    anlagenart: 'kohle',
    leistung_mw: 690,
    betreiber: 'Uniper',
    betriebsstatus: 'In Betrieb',
    herkunft: 'osm',
    mastr_nummer: null,
    mastr_id: null,
    mastr_einheiten: null,
  };

  it('Energie-Punkt zeigt den Energie-Inhalt, nicht den KRITIS-Rückfall', () => {
    render(<FachebenenInspector quelle="energie" properties={scholven} onSchliessen={() => {}} />);
    expect(screen.getByText('Kraftwerk Scholven')).toBeInTheDocument();
    // Die Zeilen, die KRITIS nicht kennt — im Rückfall stünde hier nur der Betreiber.
    expect(screen.getByText('Anlagenart')).toBeInTheDocument();
    expect(screen.getByText('Kohle')).toBeInTheDocument();
    expect(screen.getByText('Leistung')).toBeInTheDocument();
    expect(screen.getByText('690 MW')).toBeInTheDocument();
    expect(screen.getByText('Uniper')).toBeInTheDocument();
    expect(screen.getByText('In Betrieb')).toBeInTheDocument();
    expect(screen.getByText('OpenStreetMap')).toBeInTheDocument();
    // Reine OSM-Herkunft: keine MaStR-Zeile, kein Link.
    expect(screen.queryByText('MaStR-Nummer')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    // Die Anlagenart steht als Wort, nie als Rohwert.
    expect(screen.queryByText('kohle')).not.toBeInTheDocument();
  });

  it('Leistung „unbekannt" — bei null und bei fehlendem Feld gleich', () => {
    // Die Quelle schickt `null`; MapLibre liefert null-Properties beim Klick als FEHLEND.
    const { rerender } = render(
      <FachebenenInspector
        quelle="energie"
        properties={{ ...scholven, anlagenart: 'gas', leistung_mw: null }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('unbekannt')).toBeInTheDocument();
    expect(screen.queryByText(/MW/)).not.toBeInTheDocument();

    const ohneLeistung: Record<string, unknown> = { ...scholven, anlagenart: 'gas' };
    delete ohneLeistung.leistung_mw;
    delete ohneLeistung.betreiber;
    delete ohneLeistung.betriebsstatus;
    rerender(
      <FachebenenInspector quelle="energie" properties={ohneLeistung} onSchliessen={() => {}} />,
    );
    expect(screen.getByText('unbekannt')).toBeInTheDocument();
    // Fehlender Betreiber/Status: die Zeile entfällt, statt „null" zu zeigen.
    expect(screen.queryByText('Betreiber')).not.toBeInTheDocument();
    expect(screen.queryByText('null')).not.toBeInTheDocument();
  });

  it('eine Zeichenkette ist kein Messwert — Leistung bleibt „unbekannt"', () => {
    render(
      <FachebenenInspector
        quelle="energie"
        properties={{ ...scholven, leistung_mw: 'ca. 690' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('unbekannt')).toBeInTheDocument();
  });

  it('MaStR-Herkunft: Nummer als Link auf das Register, Einheitenzahl ab zwei', () => {
    render(
      <FachebenenInspector
        quelle="energie"
        properties={{
          ...scholven,
          titel: 'Pumpspeicherwerk Herdecke',
          anlagenart: 'speicher',
          leistung_mw: 153.5,
          herkunft: 'osm+mastr',
          mastr_nummer: 'SEE912345678901',
          mastr_id: 4711,
          mastr_einheiten: 3,
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Speicher')).toBeInTheDocument();
    expect(screen.getByText('153,5 MW')).toBeInTheDocument();
    expect(screen.getByText('OpenStreetMap + Marktstammdatenregister')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'SEE912345678901' });
    expect(link).toHaveAttribute(
      'href',
      'https://www.marktstammdatenregister.de/MaStR/Einheit/Detail/IndexOeffentlich/4711',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(screen.getByText('MaStR-Einheiten')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('reine MaStR-Herkunft mit einer Einheit: Nummer, aber keine Einheitenzahl', () => {
    render(
      <FachebenenInspector
        quelle="energie"
        properties={{
          ...scholven,
          titel: 'Solarpark Nord',
          anlagenart: 'solar',
          leistung_mw: 12,
          herkunft: 'mastr',
          mastr_nummer: 'SEE900000000001',
          mastr_id: 12,
          mastr_einheiten: 1,
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Marktstammdatenregister')).toBeInTheDocument();
    expect(screen.getByText('Solar')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'SEE900000000001' })).toBeInTheDocument();
    expect(screen.queryByText('MaStR-Einheiten')).not.toBeInTheDocument();
  });

  it('eine nicht-ganzzahlige MaStR-ID wird kein Link — die Nummer bleibt Klartext', () => {
    render(
      <FachebenenInspector
        quelle="energie"
        properties={{
          ...scholven,
          herkunft: 'mastr',
          mastr_nummer: 'SEE900000000002',
          mastr_id: '../../evil',
        }}
        onSchliessen={() => {}}
      />,
    );
    // Nur der Lizenzlink bleibt — die Nummer selbst ist kein Link.
    expect(screen.queryByRole('link', { name: 'SEE900000000002' })).toBeNull();
    expect(screen.getByText('SEE900000000002')).toBeInTheDocument();
  });

  it('MaStR-Herkunft nennt die Datenlizenz als Link (design.md, Entscheidung 5)', () => {
    for (const herkunft of ['mastr', 'osm+mastr']) {
      const { unmount } = render(
        <FachebenenInspector
          quelle="energie"
          properties={{ ...scholven, herkunft, mastr_nummer: 'SEE1', mastr_id: 1 }}
          onSchliessen={() => {}}
        />,
      );
      const link = screen.getByRole('link', {
        name: 'Datenlizenz Deutschland – Namensnennung – Version 2.0',
      });
      expect(link).toHaveAttribute('href', 'https://www.govdata.de/dl-de/by-2-0');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link.getAttribute('rel')?.split(' ').sort()).toEqual(['noopener', 'noreferrer']);
      unmount();
    }
  });

  it('reine OSM-Herkunft trägt keinen Lizenzlink', () => {
    render(<FachebenenInspector quelle="energie" properties={scholven} onSchliessen={() => {}} />);
    expect(screen.queryByText('Datenlizenz Deutschland – Namensnennung – Version 2.0')).toBeNull();
  });

  it('bildet alle elf Anlagenarten auf ein deutsches Wort ab', () => {
    const erwartet: Record<string, string> = {
      kohle: 'Kohle',
      gas: 'Gas',
      oel: 'Öl',
      kern: 'Kernenergie',
      abfall: 'Abfall',
      wasser: 'Wasser',
      wind: 'Wind',
      solar: 'Solar',
      biomasse: 'Biomasse',
      speicher: 'Speicher',
      sonstige: 'Sonstige',
    };
    for (const [wire, wort] of Object.entries(erwartet)) {
      const { unmount } = render(
        <FachebenenInspector
          quelle="energie"
          properties={{ ...scholven, anlagenart: wire }}
          onSchliessen={() => {}}
        />,
      );
      expect(screen.getByText(wort)).toBeInTheDocument();
      unmount();
    }
  });
});

/**
 * ── Schnellweg „Als maßgeblichen Pegel festlegen" ── Nur mit `pegelBezug` hängt der Inspektor an
 * Abfrage und Mutation; die Tests oben rendern ihn ohne QueryClient.
 */
describe('FachebenenInspector — Pegel festlegen (LFH-606)', () => {
  const UUID = '47174d8f-1b8e-4599-8a59-b580dd55bc87';
  const station = {
    titel: 'HANN. MÜNDEN',
    gewaesser: 'WESER',
    uuid: UUID,
    wert: 684,
    einheit: 'cm',
  };
  const eintrag = (uuid: string, i: number) => ({
    id: i + 1,
    station_uuid: uuid,
    name: `P${i}`,
    reihenfolge: i,
  });

  function stelleBereit(liste: unknown[]) {
    const posts: unknown[] = [];
    let stand = liste;
    server.use(
      http.get('/api/incidents/1/gauges', () => HttpResponse.json(stand)),
      http.post('/api/incidents/1/gauges', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        posts.push(body);
        stand = [...stand, { id: 99, reihenfolge: stand.length, ...body }];
        return HttpResponse.json(stand, { status: 201 });
      }),
    );
    return posts;
  }

  const inspector = (props: Partial<Parameters<typeof FachebenenInspector>[0]> = {}) =>
    renderMitProviders(
      <FachebenenInspector
        quelle="pegelonline"
        properties={station}
        onSchliessen={() => {}}
        pegelBezug={{ einsatzId: 1, darfSchreiben: true }}
        {...props}
      />,
    );

  it('mit Schreibrecht: POST mit Name und Gewässer, danach die Marke statt des Knopfs', async () => {
    const posts = stelleBereit([eintrag('00000000-0000-4000-8000-000000000001', 0)]);
    inspector();
    const knopf = await screen.findByRole('button', { name: 'Als maßgeblichen Pegel festlegen' });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    expect(await screen.findByText('maßgeblicher Pegel')).toBeInTheDocument();
    expect(posts).toEqual([{ station_uuid: UUID, name: 'HANN. MÜNDEN', gewaesser: 'WESER' }]);
    expect(screen.queryByRole('button', { name: 'Als maßgeblichen Pegel festlegen' })).toBeNull();
    expect(await screen.findByText('Als maßgeblicher Pegel festgelegt')).toBeInTheDocument();
  });

  it('schon maßgeblich: Marke statt Knopf — auch ohne Schreibrecht, als Leitpegel benannt', async () => {
    stelleBereit([eintrag(UUID, 0)]);
    inspector({ pegelBezug: { einsatzId: 1, darfSchreiben: false } });
    expect(await screen.findByText('maßgeblicher Pegel · Leitpegel')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /maßgeblichen Pegel/ })).toBeNull();
  });

  it('eine groß geschriebene uuid der Quelle trifft den kleingeschriebenen Bestand', async () => {
    stelleBereit([eintrag('00000000-0000-4000-8000-000000000001', 0), eintrag(UUID, 1)]);
    inspector({ properties: { ...station, uuid: UUID.toUpperCase() } });
    expect(await screen.findByText('maßgeblicher Pegel')).toBeInTheDocument();
  });

  it('ohne Schreibrecht und nicht maßgeblich: weder Knopf noch Marke', async () => {
    stelleBereit([]);
    inspector({ pegelBezug: { einsatzId: 1, darfSchreiben: false } });
    await screen.findByText('HANN. MÜNDEN');
    // Die Abfrage läuft trotzdem (Marke!) — kurz abwarten, dann darf nichts erscheinen.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('button', { name: /maßgeblichen Pegel/ })).toBeNull();
    expect(screen.queryByText(/maßgeblicher Pegel/)).toBeNull();
  });

  it('ohne Einsatz (Karte ohne Einsatz, LLH-2574): keine Pegel-Bindung und keine Einsatzroute', async () => {
    const anfragen: string[] = [];
    const merken = ({ request }: { request: Request }) => void anfragen.push(request.url);
    server.events.on('request:start', merken);
    try {
      inspector({ pegelBezug: undefined });
      await screen.findByText('HANN. MÜNDEN');
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole('button', { name: /maßgeblichen Pegel/ })).toBeNull();
      expect(anfragen.filter((u) => u.includes('/api/incidents/'))).toEqual([]);
    } finally {
      server.events.removeListener('request:start', merken);
    }
  });

  it('das Festlegen erneuert den Einsatz — dort steht der Auslöser der Lagekennzahl (LFH-640)', async () => {
    stelleBereit([]);
    const { client } = inspector();
    const erneuert = vi.spyOn(client, 'invalidateQueries');
    const knopf = await screen.findByRole('button', { name: 'Als maßgeblichen Pegel festlegen' });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await screen.findByText('Als maßgeblicher Pegel festgelegt');
    expect(erneuert).toHaveBeenCalledWith({ queryKey: ['einsatz', 1] });
  });

  it('ohne uuid gibt es nichts festzulegen', async () => {
    stelleBereit([]);
    const { uuid: _weg, ...ohneUuid } = station;
    void _weg;
    inspector({ properties: ohneUuid });
    await screen.findByText('HANN. MÜNDEN');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('button', { name: /maßgeblichen Pegel/ })).toBeNull();
  });

  it('bei fünf festgelegten Pegeln gesperrt, mit Grund und Weg in die Einstellungen', async () => {
    stelleBereit([0, 1, 2, 3, 4].map((i) => eintrag(`00000000-0000-4000-8000-00000000000${i}`, i)));
    inspector();
    const grund = await screen.findByText(/Höchstens 5 Pegel/);
    expect(screen.getByRole('button', { name: 'Als maßgeblichen Pegel festlegen' })).toBeDisabled();
    expect(within(grund).getByRole('link', { name: 'Pegel verwalten' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einstellungen/pegel',
    );
  });

  it('ein abgelehnter POST (volle Liste, 422) steht als Fehler im Panel, ohne Erfolgsmeldung', async () => {
    stelleBereit([eintrag('00000000-0000-4000-8000-000000000001', 0)]);
    server.use(
      http.post('/api/incidents/1/gauges', () =>
        HttpResponse.json({ error: 'höchstens 5 Pegel je Einsatz' }, { status: 422 }),
      ),
    );
    inspector();
    const knopf = await screen.findByRole('button', { name: 'Als maßgeblichen Pegel festlegen' });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    expect(await screen.findByText('Nicht gespeichert')).toBeInTheDocument();
    expect(screen.getByText('höchstens 5 Pegel je Einsatz')).toBeInTheDocument();
    expect(screen.queryByText('Als maßgeblicher Pegel festgelegt')).toBeNull();
  });

  it('Fehler und Ladezustand gehören zur Station: ein anderer Punkt zeigt sie nicht', async () => {
    stelleBereit([eintrag('00000000-0000-4000-8000-000000000001', 0)]);
    server.use(
      http.post('/api/incidents/1/gauges', () =>
        HttpResponse.json({ error: 'abgelehnt' }, { status: 422 }),
      ),
    );
    const { rerender } = inspector();
    const knopf = await screen.findByRole('button', { name: 'Als maßgeblichen Pegel festlegen' });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    expect(await screen.findByText('Nicht gespeichert')).toBeInTheDocument();
    // Derselbe Inspektor, ein anderer PEGELONLINE-Punkt (so wechselt die Lagekarte die Auswahl).
    rerender(
      <FachebenenInspector
        quelle="pegelonline"
        properties={{ ...station, titel: 'KASSEL', uuid: 'a1b2c3d4-0000-4000-8000-000000000003' }}
        onSchliessen={() => {}}
        pegelBezug={{ einsatzId: 1, darfSchreiben: true }}
      />,
    );
    expect(await screen.findByText('KASSEL')).toBeInTheDocument();
    expect(screen.queryByText('Nicht gespeichert')).toBeNull();
  });

  it('unter fünf kein Grenzhinweis — die Gegenaussage', async () => {
    stelleBereit([eintrag('00000000-0000-4000-8000-000000000001', 0)]);
    inspector();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Als maßgeblichen Pegel festlegen' }),
      ).toBeEnabled(),
    );
    expect(screen.queryByText(/Höchstens 5 Pegel/)).toBeNull();
  });
});

/** LFH-913 (Spec `zeiteingabe`): Zeitangaben der Quelle stehen in der Anzeigezone. */
describe('FachebenenInspector — Zeiten in der Anzeigezone (LFH-913)', () => {
  mitProzessZone('UTC');

  it('ein Messzeitpunkt von 08:00 UTC steht als Berliner 241000jul26 da', () => {
    render(
      <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
        <FachebenenInspector
          quelle="luftqualitaet"
          properties={{
            titel: 'Potsdam-Zentrum',
            klasse: 'gut',
            zeitpunkt: '2026-07-24T08:00:00Z',
          }}
          onSchliessen={() => {}}
        />
      </AnzeigeKonventionenProvider>,
    );
    expect(screen.getByText('241000jul26')).toBeInTheDocument();
  });
});

describe('FachebenenInspector — Copernicus (LLH-1200)', () => {
  // Wire-Vertrag aus `karte::copernicus::normalisiere_ebene`.
  const tiefe = {
    art: 'wassertiefe',
    klasse: 'tiefe_hoch',
    emsr: 'EMSR728',
    aktivierung: 'Flood in Germany',
    kategorie: 'Flood',
    gebiet: 'Stuttgart',
    produkt: 'DEL',
    monitoring: 2,
    version: 1,
    aufnahme: '2024-06-03 17:16:00',
    sensor: 'Sentinel-1',
    geliefert: '2024-06-04 15:06:21',
    beschreibung: 'Estimated Flood Depth',
  };

  it('zeigt Klasse, Aktivierung, Produkt, Aufnahme und den Link zur Aktivierung', () => {
    render(<FachebenenInspector quelle="copernicus" properties={tiefe} onSchliessen={() => {}} />);
    expect(screen.getAllByText('Wassertiefe über 1 m').length).toBeGreaterThan(0);
    expect(screen.getByText('EMSR728 · Flood in Germany')).toBeInTheDocument();
    expect(screen.getByText('Stuttgart')).toBeInTheDocument();
    expect(screen.getByText('Abgrenzung · Monitoring 2 · Version 1')).toBeInTheDocument();
    expect(screen.getByText(/Sentinel-1/)).toBeInTheDocument();
    expect(screen.getByText('Estimated Flood Depth')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Aktivierung bei Copernicus/ })).toHaveAttribute(
      'href',
      'https://mapping.emergency.copernicus.eu/activations/EMSR728/',
    );
    // Rohwerte erscheinen nie.
    expect(screen.queryByText('tiefe_hoch')).not.toBeInTheDocument();
  });

  it('warnt vor einer Aufnahme, die älter als 24 h ist', () => {
    render(<FachebenenInspector quelle="copernicus" properties={tiefe} onSchliessen={() => {}} />);
    expect(screen.getByText(/Aufnahme älter als 24 h/)).toBeInTheDocument();
  });

  it('warnt ohne Aufnahme vor einer alten Lieferung (Altbestand, LLH-2022)', () => {
    render(
      <FachebenenInspector
        quelle="copernicus"
        properties={{
          ...tiefe,
          aufnahme: undefined,
          sensor: undefined,
          emsr: 'EMSR517',
          geliefert: '2021-08-11 12:48:47',
        }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText(/Lieferung älter als 24 h/)).toBeInTheDocument();
    expect(screen.queryByText(/Aufnahme älter/)).not.toBeInTheDocument();
  });

  it('titelt ein Gebiet mit seinem Namen', () => {
    render(
      <FachebenenInspector
        quelle="copernicus"
        properties={{ ...tiefe, art: 'gebiet', klasse: 'gebiet' }}
        onSchliessen={() => {}}
      />,
    );
    expect(screen.getByText('Auswertungsgebiet Stuttgart')).toBeInTheDocument();
  });
});

describe('FachebenenInspector: Drohnenfoto (LLH-2108)', () => {
  const AUFNAHME_MS = Date.parse('2026-11-24T10:15:00Z');
  const foto = (extra: Record<string, unknown> = {}) => ({
    quelle: 'drohne' as const,
    einsatzId: 7,
    properties: {
      kind: 'photo',
      key: 'DJI_0001 (1).JPG',
      taken_at_ms: AUFNAHME_MS,
      lens: 'thermal',
      heading_deg: 90,
      ...extra,
    },
    onSchliessen: () => {},
  });

  it('zeigt die vorschau über die Einsatzroute mit Linse, Aufnahmezeit und Blickrichtung', () => {
    render(<FachebenenInspector {...foto()} />);
    const bild = screen.getByRole('img', { name: /Drohnenfoto/ });
    expect(bild).toHaveAttribute('src', '/api/incidents/7/drone/photos/DJI_0001%20(1).JPG/thumb');
    expect(screen.getByText('Wärmebild')).toBeInTheDocument();
    expect(
      screen.getByText(zeitpunkt(new Date(AUFNAHME_MS).toISOString(), DEFAULT_KONVENTIONEN)),
    ).toBeInTheDocument();
    expect(screen.getByText('Blickrichtung')).toBeInTheDocument();
    expect(screen.getByText('90°')).toBeInTheDocument();
  });

  it('benennt die übrigen Linsen und lässt eine fehlende Blickrichtung weg', () => {
    const { rerender } = render(<FachebenenInspector {...foto({ lens: 'wide' })} />);
    expect(screen.getByText('Weitwinkel')).toBeInTheDocument();
    rerender(<FachebenenInspector {...foto({ lens: 'zoom' })} />);
    expect(screen.getByText('Zoom')).toBeInTheDocument();
    rerender(<FachebenenInspector {...foto({ lens: 'visible' })} />);
    expect(screen.getByText('Sichtbild')).toBeInTheDocument();
    rerender(<FachebenenInspector {...foto({ lens: 'unknown', heading_deg: null })} />);
    expect(screen.getByText('unbekannte Linse')).toBeInTheDocument();
    expect(screen.queryByText('Blickrichtung')).not.toBeInTheDocument();
  });

  it('zeigt bei einem Ladefehler den Grund, und ein anderes Foto beginnt frisch', () => {
    const { rerender } = render(<FachebenenInspector {...foto()} />);
    fireEvent.error(screen.getByRole('img', { name: /Drohnenfoto/ }));
    expect(screen.queryByRole('img', { name: /Drohnenfoto/ })).not.toBeInTheDocument();
    expect(screen.getByText('Vorschau nicht abrufbar')).toBeInTheDocument();
    rerender(<FachebenenInspector {...foto({ key: 'B.JPG' })} />);
    expect(screen.getByRole('img', { name: /Drohnenfoto/ })).toHaveAttribute(
      'src',
      '/api/incidents/7/drone/photos/B.JPG/thumb',
    );
  });
});
