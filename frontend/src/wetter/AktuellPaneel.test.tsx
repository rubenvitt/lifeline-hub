import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { WetterAktuell, WetterAnzeige } from '../api/types';
import { AktuellPaneel } from './WetterPaneele';
import { cssForm } from '../test/cssForm';
import { setzeViewportBreite } from '../test/viewport';

const BERLIN = { zeitzone: 'Europe/Berlin' };
/** 2026-10-01 06:10:00 UTC = 08:10 Berlin. */
const JETZT = Date.UTC(2026, 9, 1, 6, 10, 0);
const MIN = 60_000;
const vor = (ms: number) => new Date(JETZT - ms).toISOString();

const messung = (over: Partial<WetterAktuell> = {}): WetterAktuell => ({
  gemessen_at: vor(10 * MIN),
  station: { name: 'Ottenstein', entfernung_m: 9034 },
  symbol: 'bewoelkt',
  temperatur_c: 14.8,
  taupunkt_c: -0.4,
  luftfeuchte_prozent: 80,
  luftdruck_hpa: 1020.8,
  sicht_m: 53235,
  bewoelkung_prozent: 100,
  wind_kmh: 11.1,
  windrichtung_grad: 140,
  boeen_kmh: 34,
  niederschlag_mm: 1.2,
  ergaenzt: [],
  ...over,
});

const wetter = (aktuell: WetterAnzeige['aktuell']): WetterAnzeige => ({
  warnungen: { zustand: 'ok', abgerufen_at: vor(MIN), daten: [] },
  vorhersage: { zustand: 'ausfall' },
  aktuell,
});

function zeige(aktuell: WetterAnzeige['aktuell']) {
  return render(
    <AktuellPaneel
      zustand="daten"
      wetter={wetter(aktuell)}
      jetzt={JETZT}
      konv={BERLIN}
      onNeuladen={vi.fn()}
    />,
  );
}

const ok = (daten: WetterAktuell) => ({ zustand: 'ok' as const, abgerufen_at: vor(0), daten });
const paneel = () => document.querySelector('[data-lfh="wetter-aktuell"]') as HTMLElement;
/** Wert einer Kennzahl über ihre Augenbraue. */
const kennzahl = (titel: string) =>
  screen.getByText(titel, { selector: '[data-lfh="kennzahlenband"] *' }).closest('.lfh-kennzahl');
/** `<dd>` eines Datenfelds über seine Augenbraue. */
const feld = (label: string) =>
  screen
    .getByText(label, { selector: 'dt' })
    .closest('[data-lfh="datenfeld"]')!
    .querySelector('dd')!;

describe('AktuellPaneel (LFH-864)', () => {
  it('zeigt die Messung mit Station und Messzeit; die Quelle nennt die Seite, nicht das Paneel', () => {
    zeige(ok(messung()));
    expect(screen.getByText('Aktuelle Bedingungen')).toBeInTheDocument();
    expect(paneel()).toHaveTextContent('Station Ottenstein, 9,0 km · Messung 0800');
    // Ein Fuß mit Quellenjargon entfällt (LLH-2421, W4): die Quellenzeile steht am Seitenende.
    expect(paneel()).not.toHaveTextContent('Datenbasis');
    expect(paneel()).not.toHaveTextContent('SYNOP');

    expect(kennzahl('Temperatur')).toHaveTextContent('14,8°C');
    expect(kennzahl('Wind')).toHaveTextContent('11km/h');
    expect(kennzahl('Wind')).toHaveTextContent('aus SO');
    expect(kennzahl('Böen')).toHaveTextContent('34km/h');
    expect(kennzahl('Böen')).toHaveTextContent('stärkste der letzten Stunde');
    expect(kennzahl('Niederschlag')).toHaveTextContent('1,2mm');
    expect(kennzahl('Niederschlag')).toHaveTextContent('letzte Stunde');

    expect(feld('Wetterlage')).toHaveTextContent('bewölkt');
    expect(feld('Sicht')).toHaveTextContent('53,2 km');
    expect(feld('Bewölkung')).toHaveTextContent('100 %');
    expect(feld('Luftfeuchte')).toHaveTextContent('80 %');
    expect(feld('Taupunkt')).toHaveTextContent('−0,4 °C');
    expect(feld('Luftdruck')).toHaveTextContent('1021 hPa');
  });

  it('vier Kennzahlen in einer Reihe, am Handy zwei mal zwei — nie drei plus eins', () => {
    const band = () => paneel().querySelector('[data-lfh="kennzahlenband"]') as HTMLElement;
    const { unmount } = zeige(ok(messung()));
    expect(band().style.gridTemplateColumns).toBe(
      cssForm('grid-template-columns', 'repeat(4, minmax(0, 1fr))'),
    );
    expect(band().querySelectorAll('[data-lfh="kennzahl"]')).toHaveLength(4);
    unmount();
    setzeViewportBreite(390);
    zeige(ok(messung()));
    expect(band().style.gridTemplateColumns).toBe(
      cssForm('grid-template-columns', 'repeat(2, minmax(0, 1fr))'),
    );
  });

  it('die Wetterlage zeigt Wort und Icon; kein Icon ist ein eigenes Vorleseziel', () => {
    zeige(ok(messung({ symbol: 'nebel_nacht' })));
    expect(feld('Wetterlage')).toHaveTextContent('Nebel');
    const icon = feld('Wetterlage').querySelector('[data-lfh-icon="nebel-nacht"]');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    // Jedes Icon im Paneel ist stumm: das Wort trägt die Bedeutung.
    for (const i of paneel().querySelectorAll('[data-lfh-icon]')) {
      expect(i).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('ein fehlender Wert ist ein Strich, nie 0 — auch ohne Einheit dahinter', () => {
    zeige(
      ok(
        messung({
          sicht_m: undefined,
          temperatur_c: undefined,
          symbol: undefined,
          boeen_kmh: null,
        }),
      ),
    );
    expect(feld('Sicht')).toHaveTextContent(/^—$/);
    expect(feld('Wetterlage')).toHaveTextContent(/^—$/);
    expect(feld('Wetterlage').querySelector('[data-lfh-icon]')).toBeNull();
    expect(kennzahl('Temperatur')).not.toHaveTextContent('°C');
    expect(kennzahl('Temperatur')).toHaveTextContent('—');
    expect(kennzahl('Böen')).not.toHaveTextContent('km/h');
  });

  it('ein ergänzter Wert nennt seine Station, ein Wert der Kopf-Station nicht', () => {
    zeige(
      ok(
        messung({
          ergaenzt: [
            { station: { name: 'Hameln', entfernung_m: 12094 }, groessen: ['wind', 'boeen'] },
            { station: { name: 'Alfeld', entfernung_m: 21432 }, groessen: ['sicht'] },
          ],
        }),
      ),
    );
    expect(kennzahl('Wind')).toHaveTextContent('Station Hameln, 12,1 km');
    expect(kennzahl('Böen')).toHaveTextContent('Station Hameln, 12,1 km');
    expect(feld('Sicht')).toHaveTextContent('Station Alfeld, 21,4 km');
    expect(kennzahl('Temperatur')).not.toHaveTextContent('Station');
    expect(feld('Luftdruck')).not.toHaveTextContent('Station');
  });

  it('eine alte Messung zeigt „veraltet" mit der Messzeit', () => {
    zeige(ok(messung({ gemessen_at: vor(2 * 60 * MIN) })));
    const hinweis = paneel().querySelector('[data-lfh="wetter-veraltet"]');
    // Der Abruf gelang; alt ist die Messung der Station, nicht die Verbindung.
    expect(hinweis).toHaveTextContent(
      'Messung 0610 · veraltet — die Station hat seitdem keine neue Messung geliefert',
    );
    expect(hinweis).not.toHaveTextContent('Aktualisierung');
    expect(kennzahl('Temperatur')).toHaveTextContent('14,8');
  });

  it('Stand unbekannt (Ausfall oder zu alte Messung) zeigt keinen Wert', () => {
    const { unmount } = zeige({ zustand: 'ausfall' });
    expect(paneel()).toHaveTextContent('Stand unbekannt');
    expect(paneel().querySelector('[data-lfh="kennzahlenband"]')).toBeNull();
    unmount();
    zeige(ok(messung({ gemessen_at: vor(4 * 60 * MIN) })));
    expect(paneel()).toHaveTextContent('Stand unbekannt');
    expect(paneel()).toHaveTextContent('Keine Messung aus den letzten drei Stunden');
    expect(paneel()).not.toHaveTextContent('Wetterquelle nicht erreichbar');
    expect(paneel()).not.toHaveTextContent('14,8');
  });

  it('ohne Einsatzort nennt das Paneel nur den Zustand — erklärt wird auf der Seite (LLH-1752)', () => {
    zeige({ zustand: 'kein_ort' });
    expect(paneel()).toHaveTextContent('ohne Einsatzort');
    expect(paneel()).not.toHaveTextContent('Einsatzort nicht verortet');
    expect(within(paneel()).queryByRole('button')).toBeNull();
    expect(paneel().querySelector('[data-lfh="kennzahlenband"]')).toBeNull();
  });
});
