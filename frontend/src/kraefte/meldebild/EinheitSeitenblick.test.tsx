import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import dayjs from 'dayjs';
import { fireEvent, screen, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { renderMitProviders } from '../../test/utils';
import { besatzungText } from '../kraeftebaumKern';
import EinheitSeitenblick from './EinheitSeitenblick';
import { testZeile } from './testZeile';

const lena = testZeile({ key: 'ep-7', art: 'person', mittelId: 7, bezeichnung: 'Lena Beispiel' });
const clara = testZeile({ key: 'ep-8', art: 'person', mittelId: 8, bezeichnung: 'Clara Muster' });
const ktw = testZeile({
  key: 'ef-2',
  art: 'fahrzeug',
  mittelId: 2,
  bezeichnung: 'Rotkreuz Musterstadt 85-2',
  zusatz: 'KTW',
  status: { ton: 'alarm', wort: 'Nicht einsatzbereit', code: 'S6' },
  children: [lena],
});
const rucksack = testZeile({
  key: 'em-3',
  art: 'material',
  mittelId: 3,
  bezeichnung: 'Sanitätsrucksack',
  status: { ton: 'achtung', wort: 'Desinfektion nötig ×1', code: null },
});
const unter = testZeile({ key: 'eh-2', art: 'einheit', einheitId: 2, bezeichnung: 'Trupp 1' });
const einheit = testZeile({
  key: 'eh-1',
  art: 'einheit',
  einheitId: 1,
  bezeichnung: 'Sanitätsgruppe UHS',
  zusatz: 'Gruppe',
  abschnitt: 'UHS Turnhalle',
  staerke: { fuehrer: 0, unterfuehrer: 1, mannschaft: 1, gesamt: 2 },
  children: [
    ktw,
    testZeile({ key: 'ofz-1', art: 'ohne-fahrzeug', children: [clara] }),
    testZeile({ key: 'mtl-1', art: 'material-gruppe', children: [rucksack] }),
    unter,
  ],
});

const basis = {
  einsatzId: 1,
  rueckmeldung: null,
  imEinsatz: null,
  hinweise: [],
  auftraege: 'daten' as const,
  personalBekannt: true,
  markiert: null,
  jetzt: dayjs(),
  handStatus: null,
  handFehler: null,
  fahrzeugStatus: null,
  fahrzeugFehler: () => null,
  sprungGesperrt: () => false,
  onEinheit: () => undefined,
  onSchliessen: () => undefined,
};

describe('EinheitSeitenblick', () => {
  it('ohne Zeile geschlossen', () => {
    renderMitProviders(<EinheitSeitenblick {...basis} zeile={null} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('die ganze Einheit: Lage, Kräfte, Fahrzeuge mit Besatzung, ohne Fahrzeug, Material', async () => {
    renderMitProviders(<EinheitSeitenblick {...basis} zeile={einheit} />);
    const blick = await screen.findByRole('dialog');
    expect(within(blick).getByText('Sanitätsgruppe UHS')).toBeInTheDocument();
    expect(within(blick).getByText('Gruppe · UHS Turnhalle')).toBeInTheDocument();
    expect(within(blick).getByText('kein Auftrag')).toBeInTheDocument();
    expect(within(blick).getByText('0/1/1//2')).toBeInTheDocument();
    const fz = within(blick).getByRole('region', { name: 'Fahrzeuge · 1' });
    expect(fz).toHaveTextContent('Rotkreuz Musterstadt 85-2');
    expect(fz).toHaveTextContent('Lena Beispiel');
    expect(within(blick).getByRole('region', { name: 'Ohne Fahrzeug · 1' })).toHaveTextContent(
      'Clara Muster',
    );
    expect(within(blick).getByRole('region', { name: 'Material · 1' })).toHaveTextContent(
      'Sanitätsrucksack',
    );
  });

  it('Abschnitt, Auftrag und Material führen auf ihre Ansicht (LLH-2275)', async () => {
    const mitAuftrag = {
      ...einheit,
      auftrag: { id: 42, nr: 3, text: 'Sanitätswache', inArbeit: true, ueberfaellig: false },
    };
    renderMitProviders(<EinheitSeitenblick {...basis} zeile={mitAuftrag} abschnittVon={() => 9} />);
    const blick = await screen.findByRole('dialog');
    expect(within(blick).getByRole('link', { name: 'UHS Turnhalle' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzabschnitte?abschnitt=9',
    );
    expect(within(blick).getByRole('link', { name: 'Nr. 3 Sanitätswache' })).toHaveAttribute(
      'href',
      '/einsaetze/1/auftraege?auftrag=42',
    );
    expect(within(blick).getByRole('link', { name: 'Sanitätsrucksack' })).toHaveAttribute(
      'href',
      '/einsaetze/1/material?material=3',
    );
  });

  it('ohne Recht auf Einsatzabschnitte steht der Abschnitt als Text', async () => {
    renderMitProviders(
      <EinheitSeitenblick
        {...basis}
        zeile={einheit}
        abschnittVon={() => 9}
        sprungGesperrt={(m) => m === 'einsatzabschnitte'}
      />,
    );
    const blick = await screen.findByRole('dialog');
    expect(within(blick).getByText('Gruppe · UHS Turnhalle')).toBeInTheDocument();
    expect(within(blick).queryByRole('link', { name: 'UHS Turnhalle' })).toBeNull();
  });

  it('Personal unbekannt: Kräfte „—“ statt 0, keine Besatzung (LLH-1462)', async () => {
    const besatzung = {
      ist: { fuehrer: 0, unterfuehrer: 0, mannschaft: 1 },
      soll: { fuehrer: 1, unterfuehrer: 0, mannschaft: 3 },
      urteil: 'unterbesetzt' as const,
      fremd: [],
    };
    const ktwBesetzt = { ...ktw, besatzung };
    renderMitProviders(
      <EinheitSeitenblick
        {...basis}
        zeile={{ ...einheit, children: [ktwBesetzt] }}
        personalBekannt={false}
      />,
    );
    const blick = await screen.findByRole('dialog');
    expect(within(blick).queryByText('0/1/1//2')).toBeNull();
    expect(within(blick).getAllByText('—').length).toBeGreaterThan(0);
    expect(within(blick).getByRole('region', { name: 'Fahrzeuge · 1' })).not.toHaveTextContent(
      besatzungText(besatzung),
    );
  });

  it.each([
    ['gesperrt', 'Modul Aufträge gesperrt'],
    ['fehler', 'Aufträge nicht abrufbar'],
    ['laden', '…'],
  ] as const)('Aufträge %s: nie „kein Auftrag“', async (zustand, text) => {
    renderMitProviders(<EinheitSeitenblick {...basis} zeile={einheit} auftraege={zustand} />);
    const blick = await screen.findByRole('dialog');
    expect(within(blick).queryByText('kein Auftrag')).toBeNull();
    expect(within(blick).getByText(text)).toBeInTheDocument();
  });

  it('Untereinheit öffnet ihren Seitenblick', async () => {
    const onEinheit = vi.fn();
    renderMitProviders(<EinheitSeitenblick {...basis} zeile={einheit} onEinheit={onEinheit} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Trupp 1' }));
    expect(onEinheit).toHaveBeenCalledWith(2);
  });

  it('markiert hebt das Mittel hervor', async () => {
    renderMitProviders(<EinheitSeitenblick {...basis} zeile={einheit} markiert="ep-7" />);
    await screen.findByRole('dialog');
    expect(document.querySelector('[data-key="ep-7"]')).toHaveClass('zeile-hervorgehoben');
    expect(document.querySelector('[data-key="ep-8"]')).not.toHaveClass('zeile-hervorgehoben');
  });

  it('Fahrzeugstatus mit Auslöser: steht statt des Chips an der Fahrzeugzeile (LLH-2245)', async () => {
    const fahrzeugStatus = vi.fn((z) => <button type="button">Status von {z.bezeichnung}</button>);
    renderMitProviders(
      <EinheitSeitenblick {...basis} zeile={einheit} fahrzeugStatus={fahrzeugStatus} />,
    );
    await screen.findByRole('dialog');
    const zeile = document.querySelector<HTMLElement>('[data-key="ef-2"]')!;
    expect(
      within(zeile).getByRole('button', { name: 'Status von Rotkreuz Musterstadt 85-2' }),
    ).toBeInTheDocument();
    expect(zeile).not.toHaveTextContent('Nicht einsatzbereit');
    // Nur Fahrzeuge: Person und Material bleiben lesend.
    expect(fahrzeugStatus).toHaveBeenCalled();
    expect(fahrzeugStatus.mock.calls.every(([z]) => z.art === 'fahrzeug')).toBe(true);
    expect(document.querySelector('[data-key="em-3"]')).toHaveTextContent('Desinfektion nötig');
  });

  it('ohne Auslöser bleibt der Fahrzeugstatus lesend (LLH-2245)', async () => {
    renderMitProviders(<EinheitSeitenblick {...basis} zeile={einheit} />);
    await screen.findByRole('dialog');
    expect(document.querySelector('[data-key="ef-2"]')).toHaveTextContent('Nicht einsatzbereit');
  });

  it('der Grund einer Ablehnung steht unter genau dieser Fahrzeugzeile (LLH-2245)', async () => {
    renderMitProviders(
      <EinheitSeitenblick
        {...basis}
        zeile={einheit}
        fahrzeugFehler={(efId) =>
          efId === 2 ? { fehler: new ApiError(409, 'Fahrzeug wurde entlassen') } : null
        }
      />,
    );
    const grund = await screen.findByText('Fahrzeug wurde entlassen');
    expect(grund).toHaveAttribute('data-fehler');
    expect(document.querySelector('[data-key="ef-2"]')?.parentElement).toContainElement(grund);
  });

  it('Hinweise in ihrer Rolle; Einheiten gesperrt: Sprung aus', async () => {
    renderMitProviders(
      <EinheitSeitenblick
        {...basis}
        zeile={einheit}
        sprungGesperrt={(m) => m === 'einheiten'}
        hinweise={[
          {
            art: 'ausfall_fahrzeug',
            rolle: 'alarm',
            text: 'KTW 85-2 nicht einsatzbereit',
            mittelKey: 'ef-2',
          },
        ]}
      />,
    );
    const h = await screen.findByText('KTW 85-2 nicht einsatzbereit');
    expect(h).toHaveAttribute('data-ton', 'alarm');
    expect(screen.getByRole('button', { name: 'In Einheiten öffnen' })).toBeDisabled();
  });

  describe('Material: Status und „Desinfektion erfassen“ (LLH-2431)', () => {
    const hinweisMaterial = {
      art: 'material' as const,
      rolle: 'achtung' as const,
      text: 'Material: Sanitätsrucksack, Desinfektion nötig',
      mittelKey: 'em-3',
    };

    it('Materialstatus mit Auslöser: steht statt des Chips an der Materialzeile', async () => {
      const materialStatus = vi.fn((z) => (
        <button type="button">Status von {z.bezeichnung}</button>
      ));
      renderMitProviders(
        <EinheitSeitenblick {...basis} zeile={einheit} materialStatus={materialStatus} />,
      );
      await screen.findByRole('dialog');
      const zeile = document.querySelector<HTMLElement>('[data-key="em-3"]')!;
      expect(
        within(zeile).getByRole('button', { name: 'Status von Sanitätsrucksack' }),
      ).toBeInTheDocument();
      expect(zeile).not.toHaveTextContent('Desinfektion nötig');
      expect(materialStatus.mock.calls.every(([z]) => z.art === 'material')).toBe(true);
    });

    it('auch die Beladung eines Fahrzeugs trägt den Auslöser', async () => {
      const beladung = testZeile({
        key: 'em-9',
        art: 'material',
        mittelId: 9,
        bezeichnung: 'Trage',
        status: { ton: 'achtung', wort: 'Defekt', code: null },
      });
      const ktwBeladen = {
        ...ktw,
        children: [lena, testZeile({ key: 'bel-2', art: 'material-gruppe', children: [beladung] })],
      };
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={{ ...einheit, children: [ktwBeladen] }}
          materialStatus={(z) => <button type="button">Status von {z.bezeichnung}</button>}
        />,
      );
      await screen.findByRole('dialog');
      const zeile = document.querySelector<HTMLElement>('[data-key="em-9"]')!;
      expect(within(zeile).getByRole('button', { name: 'Status von Trage' })).toBeInTheDocument();
      // Die Person daneben bleibt lesend.
      expect(
        within(document.querySelector<HTMLElement>('[data-key="ep-7"]')!).queryByRole('button'),
      ).toBeNull();
    });

    it('der Grund einer Ablehnung steht unter genau dieser Materialzeile', async () => {
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={einheit}
          materialFehler={(emId) =>
            emId === 3 ? { fehler: new ApiError(409, 'Posten wurde entlassen') } : null
          }
        />,
      );
      const grund = await screen.findByText('Posten wurde entlassen');
      expect(grund).toHaveAttribute('data-fehler');
      expect(document.querySelector('[data-key="em-3"]')?.parentElement).toContainElement(grund);
    });

    it('der Hinweis trägt „Desinfektion erfassen“, ein Klick erfasst sie', async () => {
      const onErfassen = vi.fn();
      const desinfektion = vi.fn((key: string) => (key === 'em-3' ? { onErfassen } : null));
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={einheit}
          hinweise={[hinweisMaterial]}
          desinfektionErfassen={desinfektion}
        />,
      );
      const hinweise = await screen.findByRole('region', { name: 'Hinweise' });
      fireEvent.click(
        within(hinweise).getByRole('button', {
          name: 'Desinfektion erfassen für Sanitätsrucksack',
        }),
      );
      expect(onErfassen).toHaveBeenCalledTimes(1);
    });

    it('gesperrt mit sichtbarem Grund (M16)', async () => {
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={einheit}
          hinweise={[hinweisMaterial]}
          desinfektionErfassen={() => ({ gesperrt: 'Einsatz abgeschlossen' })}
        />,
      );
      const hinweise = await screen.findByRole('region', { name: 'Hinweise' });
      expect(
        within(hinweise).getByRole('button', { name: /Desinfektion erfassen/ }),
      ).toBeDisabled();
      expect(within(hinweise).getByText('Einsatz abgeschlossen')).toBeInTheDocument();
    });

    it('ein anderer Materialhinweis (defekt) trägt keinen Knopf „Desinfektion erfassen“', async () => {
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={einheit}
          hinweise={[{ ...hinweisMaterial, text: 'Material: Sanitätsrucksack, Defekt' }]}
          desinfektionErfassen={() => null}
        />,
      );
      const hinweise = await screen.findByRole('region', { name: 'Hinweise' });
      expect(within(hinweise).queryByRole('button')).toBeNull();
    });
  });

  describe('„Besatzung nicht erfasst“ führt zur Besatzung (LLH-2431)', () => {
    const ohneBesatzung = {
      ...ktw,
      children: [],
      besatzung: {
        ist: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
        soll: null,
        urteil: 'nicht_erfasst' as const,
        fremd: [],
      },
    };

    it('der Link „Besatzung erfassen“ steht an der Fahrzeugzeile und trägt das Ziel', async () => {
      const ziel = vi.fn((z) => `/ziel/${z.mittelId}`);
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={{ ...einheit, children: [ohneBesatzung] }}
          besatzungZiel={ziel}
        />,
      );
      await screen.findByRole('dialog');
      const zeile = document.querySelector<HTMLElement>('[data-key="ef-2"]')!;
      expect(zeile).toHaveTextContent('Besatzung nicht erfasst');
      expect(
        within(zeile).getByRole('link', {
          name: 'Besatzung erfassen für Rotkreuz Musterstadt 85-2',
        }),
      ).toHaveAttribute('href', '/ziel/2');
    });

    it('mit erfasster Besatzung kein Link', async () => {
      const besetzt = {
        ...ohneBesatzung,
        besatzung: {
          ...ohneBesatzung.besatzung,
          ist: { fuehrer: 0, unterfuehrer: 0, mannschaft: 1 },
          urteil: 'kein_soll' as const,
        },
      };
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={{ ...einheit, children: [besetzt] }}
          besatzungZiel={() => '/ziel'}
        />,
      );
      await screen.findByRole('dialog');
      expect(screen.queryByRole('link', { name: /Besatzung erfassen/ })).toBeNull();
    });

    it('ohne Ziel (nur Ansicht) oder ohne bekanntes Personal bleibt es beim Text', async () => {
      const { unmount } = renderMitProviders(
        <EinheitSeitenblick {...basis} zeile={{ ...einheit, children: [ohneBesatzung] }} />,
      );
      await screen.findByRole('dialog');
      expect(screen.getByText('Besatzung nicht erfasst')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Besatzung erfassen/ })).toBeNull();
      unmount();
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={{ ...einheit, children: [ohneBesatzung] }}
          personalBekannt={false}
          besatzungZiel={() => '/ziel'}
        />,
      );
      await screen.findByRole('dialog');
      expect(screen.queryByRole('link', { name: /Besatzung erfassen/ })).toBeNull();
    });
  });

  describe('Rückmeldung erfassen (LLH-2274)', () => {
    const keine = { zustand: 'keine' as const, letzte: null, seitMin: null };
    const aktuell = {
      zustand: 'aktuell' as const,
      letzte: {
        meldung_id: 5,
        lfd_nr: 4,
        bezug_id: 20,
        inhalt: 'Lage unverändert',
        ereigniszeit: '2026-12-03T08:00:00Z',
        faellig_at: '2026-12-03T09:00:00Z',
        meldeweg: 'funk' as const,
      },
      seitMin: null,
    };
    const hinweisKeine = {
      art: 'rueckmeldung_keine' as const,
      rolle: 'alarm' as const,
      text: 'Keine Rückmeldung',
      mittelKey: null,
    };

    it('der Hinweis trägt den Knopf, ein Klick öffnet die Erfassung', async () => {
      const onOeffnen = vi.fn();
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={einheit}
          rueckmeldung={keine}
          hinweise={[hinweisKeine]}
          rueckmeldungErfassen={{ onOeffnen }}
        />,
      );
      const hinweise = await screen.findByRole('region', { name: 'Hinweise' });
      fireEvent.click(within(hinweise).getByRole('button', { name: 'Rückmeldung erfassen' }));
      expect(onOeffnen).toHaveBeenCalledTimes(1);
      // Einmal je Seitenblick: am Hinweis, nicht noch einmal am Feld.
      expect(screen.getAllByRole('button', { name: 'Rückmeldung erfassen' })).toHaveLength(1);
    });

    it('ohne Hinweis steht der Knopf am Feld „Rückmeldung“', async () => {
      const onOeffnen = vi.fn();
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={einheit}
          rueckmeldung={aktuell}
          rueckmeldungErfassen={{ onOeffnen }}
        />,
      );
      await screen.findByRole('dialog');
      fireEvent.click(screen.getByRole('button', { name: 'Rückmeldung erfassen' }));
      expect(onOeffnen).toHaveBeenCalledTimes(1);
    });

    it('gesperrt mit sichtbarem Grund', async () => {
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={einheit}
          rueckmeldung={keine}
          hinweise={[hinweisKeine]}
          rueckmeldungErfassen={{ gesperrt: 'Einsatz abgeschlossen' }}
        />,
      );
      await screen.findByRole('dialog');
      expect(screen.getByRole('button', { name: 'Rückmeldung erfassen' })).toBeDisabled();
      expect(screen.getByText('Einsatz abgeschlossen')).toBeInTheDocument();
    });

    it('ohne Angabe kein Knopf', async () => {
      renderMitProviders(
        <EinheitSeitenblick
          {...basis}
          zeile={einheit}
          rueckmeldung={keine}
          hinweise={[hinweisKeine]}
        />,
      );
      await screen.findByRole('dialog');
      expect(screen.queryByRole('button', { name: 'Rückmeldung erfassen' })).toBeNull();
    });
  });
});

describe('EinheitSeitenblick — Ausweg der Dienstzeit (LLH-2501)', () => {
  const dienst = {
    art: 'dienst_zu_lang' as const,
    rolle: 'achtung' as const,
    text: 'Dienst zu lang, 13 h 20 min',
    mittelKey: null,
  };
  function Ort() {
    const l = useLocation();
    return <div data-testid="ort">{l.pathname + l.search}</div>;
  }

  it('„Ablösung planen“ steht am Hinweis und springt zur Schicht', () => {
    renderMitProviders(
      <>
        <EinheitSeitenblick
          {...basis}
          zeile={einheit}
          hinweise={[dienst]}
          abloesungPlanen={{ ziel: '/einsaetze/1/abloesung?schicht=5' }}
        />
        <Ort />
      </>,
    );
    const hinweis = screen.getByText('Dienst zu lang, 13 h 20 min').closest('li') as HTMLElement;
    fireEvent.click(within(hinweis).getByRole('button', { name: 'Ablösung planen' }));
    expect(screen.getByTestId('ort')).toHaveTextContent('/einsaetze/1/abloesung?schicht=5');
  });

  it('ohne Freigabe gesperrt mit Kurzgrund', () => {
    renderMitProviders(
      <EinheitSeitenblick
        {...basis}
        zeile={einheit}
        hinweise={[{ ...dienst, art: 'ruhe_zu_kurz', text: 'Ruhe zu kurz, 5 h' }]}
        abloesungPlanen={{ gesperrt: 'Ablösung nicht freigegeben' }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Ablösung planen' })).toBeDisabled();
    expect(screen.getByText('Ablösung nicht freigegeben')).toBeInTheDocument();
  });

  it('ohne Dienst-Hinweis kein Knopf', () => {
    renderMitProviders(
      <EinheitSeitenblick
        {...basis}
        zeile={einheit}
        hinweise={[]}
        abloesungPlanen={{ ziel: '/einsaetze/1/abloesung?schicht=5' }}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Ablösung planen' })).toBeNull();
  });
});
