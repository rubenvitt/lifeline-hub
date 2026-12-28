/**
 * Der Dichte-Schalter an seinen drei Austritten, weil eine halb verdrahtete Umschaltung nichts
 * bricht: (1) der antd-ConfigProvider, (2) das Dichte-Merkmal am `<html>` (CSS-Seite), (3) der
 * Speicher (die Wahl überlebt den Neustart).
 *
 * Rendert `ThemeModeProvider` DIREKT statt über `renderMitProviders`: jenes hängt einen nackten
 * ConfigProvider ohne Theme-Provider auf.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Alert, Button, Checkbox, Collapse, Popconfirm, Radio, Switch, theme } from 'antd';
import { ThemeModeProvider, ThemeModusFest, useDichte, useThemeMode } from './ThemeModeProvider';
import { dichten, type Dichte } from './tokens';
import { sendeZeigerAenderung, setzeViewportZurueck, setzeZeigerGrob } from '../test/viewport';

const STUFEN: Dichte[] = ['kompakt', 'komfortabel', 'handschuh'];
const SPEICHER_SCHLUESSEL = 'lifeline-hub.dichte';

/** Die antd-Maße, die die Stufe tragen soll. Ausgelesen über eine Sonde IM Provider, weil die
 *  Tokens erst dort abgeleitet sind. */
function masse(token: ReturnType<typeof theme.useToken>['token']) {
  return {
    controlHeight: token.controlHeight,
    // Belegt im Provider, dass die kleine Höhe antds Ableitung (× 0,75) schlägt.
    controlHeightSM: token.controlHeightSM,
    fontSize: token.fontSize,
    padding: token.padding,
    paddingSM: token.paddingSM,
    paddingXS: token.paddingXS,
    paddingLG: token.paddingLG,
    margin: token.margin,
    marginSM: token.marginSM,
    marginXS: token.marginXS,
    marginLG: token.marginLG,
  };
}

function erwartet(stufe: Dichte) {
  const s = dichten[stufe];
  return {
    controlHeight: s.zeilenhoehe,
    controlHeightSM: s.kleineZeilenhoehe,
    fontSize: s.schriftgroesse,
    padding: s.abstand.md,
    paddingSM: s.abstand.sm,
    paddingXS: s.abstand.xs,
    paddingLG: s.abstand.lg,
    margin: s.abstand.md,
    marginSM: s.abstand.sm,
    marginXS: s.abstand.xs,
    marginLG: s.abstand.lg,
  };
}

function Sonde() {
  const { dichte, setDichte } = useDichte();
  const { token } = theme.useToken();
  return (
    <div>
      <span data-testid="stufe">{dichte}</span>
      <span data-testid="masse">{JSON.stringify(masse(token))}</span>
      {STUFEN.map((s) => (
        <button key={s} type="button" onClick={() => setDichte(s)}>
          {s}
        </button>
      ))}
    </div>
  );
}

function zeigeSonde() {
  return render(
    <ThemeModeProvider>
      <Sonde />
    </ThemeModeProvider>,
  );
}

const stufe = () => screen.getByTestId('stufe').textContent;
const gemesseneMasse = () => JSON.parse(screen.getByTestId('masse').textContent!);

// `src/test/setup.ts` räumt den Speicher, aber nicht das Merkmal am `<html>`; ohne diesen
// Aufräumer trüge ein Test seine Stufe in die Nachfolger.
afterEach(() => {
  delete document.documentElement.dataset.dichte;
  delete document.documentElement.dataset.theme;
  // Der Provider liest die Zeigerart; ohne Rückbau trüge ein Test seine Zeigerannahme weiter.
  setzeViewportZurueck();
});

describe('Bediendichte — Zustand und Persistenz (LFH-329 · B1)', () => {
  it('ohne gespeicherten Wert steht die Staffel auf kompakt', () => {
    zeigeSonde();
    expect(stufe()).toBe('kompakt');
  });

  it('die Wahl landet im Speicher', async () => {
    zeigeSonde();
    await userEvent.click(screen.getByRole('button', { name: 'komfortabel' }));
    expect(stufe()).toBe('komfortabel');
    expect(localStorage.getItem(SPEICHER_SCHLUESSEL)).toBe('komfortabel');
  });

  it('ein unbekannter gespeicherter Wert fällt auf kompakt zurück', () => {
    localStorage.setItem(SPEICHER_SCHLUESSEL, 'riesig');
    zeigeSonde();
    expect(stufe()).toBe('kompakt');
  });

  it('Round-Trip: die gewählte Stufe überlebt einen Remount', async () => {
    const ersteSitzung = zeigeSonde();
    await userEvent.click(screen.getByRole('button', { name: 'handschuh' }));
    expect(stufe()).toBe('handschuh');
    ersteSitzung.unmount();

    zeigeSonde();
    expect(stufe()).toBe('handschuh');
  });
});

/**
 * Die Zeigerart belegt die Stufe nur VOR: sie entscheidet, womit jemand anfängt, nie was er
 * gewählt hat. Sonst drehte sich der Umschalter auf einem 2-in-1-Tablet beim Neuladen selbst
 * zurück.
 */
describe('Bediendichte — Ableitung aus der Zeigerart (LFH-361 · B5a)', () => {
  it('grober Zeiger ohne gespeicherte Wahl beginnt bei komfortabel', () => {
    setzeZeigerGrob(true);
    zeigeSonde();
    expect(stufe()).toBe('komfortabel');
  });

  it('die gespeicherte Wahl schlägt das Kontextsignal', () => {
    localStorage.setItem(SPEICHER_SCHLUESSEL, 'kompakt');
    setzeZeigerGrob(true);
    zeigeSonde();
    expect(stufe()).toBe('kompakt');
  });

  // Ohne diesen Fall wäre der erste Test auch grün, wenn die Ableitung pauschal
  // `komfortabel` lieferte.
  it('feiner Zeiger ohne gespeicherte Wahl bleibt bei kompakt', () => {
    setzeZeigerGrob(false);
    zeigeSonde();
    expect(stufe()).toBe('kompakt');
  });

  it('ein unbekannter gespeicherter Wert fällt auf das Kontextsignal zurück, nicht auf kompakt', () => {
    localStorage.setItem(SPEICHER_SCHLUESSEL, 'riesig');
    setzeZeigerGrob(true);
    zeigeSonde();
    expect(stufe()).toBe('komfortabel');
  });

  // Spec `bedien-dichte`, „Keine Umschaltung während der Sitzung“ (LFH-724): die Zeigerart wird
  // nur beim Start gelesen. Ein 2-in-1, dessen Tastatur abgenommen wird, behält seine Stufe —
  // ein hilfreicher Zuhörer ließe das Layout unter dem Finger springen.
  it('ein Zeigerwechsel während der Sitzung ändert die Stufe nicht (LFH-724)', () => {
    setzeZeigerGrob(false);
    zeigeSonde();
    expect(stufe()).toBe('kompakt');

    act(() => {
      sendeZeigerAenderung(true);
    });
    expect(stufe()).toBe('kompakt');
    expect(localStorage.getItem(SPEICHER_SCHLUESSEL)).toBeNull();
  });
});

describe('Bediendichte — die drei Austritte (LFH-329 · B1)', () => {
  it('der ConfigProvider trägt die Stufe: die Steuermaße entsprechen der Staffel', async () => {
    zeigeSonde();
    expect(gemesseneMasse()).toEqual(erwartet('kompakt'));

    for (const s of ['komfortabel', 'handschuh'] as const) {
      await userEvent.click(screen.getByRole('button', { name: s }));
      expect(gemesseneMasse(), s).toEqual(erwartet(s));
    }
  });

  it('Literal-Gegenprobe: auf handschuh trägt die Trefffläche 72 px', async () => {
    // Der Test oben speist beide Seiten aus `dichten`; diese Zahl steht deshalb als Literal da
    // (72 px ≙ 19,05 mm, MIL-STD-1472F Fig. 12).
    zeigeSonde();
    await userEvent.click(screen.getByRole('button', { name: 'handschuh' }));
    expect(gemesseneMasse().controlHeight).toBe(72);
    expect(gemesseneMasse().fontSize).toBe(15);
  });

  it('<html> trägt die effektive Stufe', async () => {
    zeigeSonde();
    expect(document.documentElement.dataset.dichte).toBe('kompakt');
    await userEvent.click(screen.getByRole('button', { name: 'komfortabel' }));
    expect(document.documentElement.dataset.dichte).toBe('komfortabel');
  });

  it('die Dichte-Achse rührt die Theme-Achse nicht an', () => {
    // Zwei Zustände in EINEM Provider: ein geteilter Speicherschlüssel oder ein Setzer, der beide
    // Felder schreibt, fiele hier auf.
    zeigeSonde();
    // Ohne gespeicherte Wahl gilt der Nachtbetrieb; die Dichte-Achse dreht daran nichts und
    // speichert nichts.
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('lifeline-hub.theme')).toBeNull();
  });
});

describe('Nachtbetrieb als Vorgabe (Neuentwurf „Instrumententafel", 21.09.2026)', () => {
  it('startet ohne gespeicherte Wahl dunkel — unabhängig von der OS-Einstellung', () => {
    // `matchMedia` meldet hier kein dunkles System; die Vorgabe ist trotzdem dunkel.
    expect(window.matchMedia('(prefers-color-scheme: dark)').matches).toBe(false);
    zeigeSonde();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('eine gespeicherte Wahl gewinnt weiterhin — auch „System"', () => {
    localStorage.setItem('lifeline-hub.theme', 'system');
    zeigeSonde();
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('ein unbekannter Speicherwert fällt auf die Vorgabe, nicht auf Hell', () => {
    localStorage.setItem('lifeline-hub.theme', 'kaputt');
    zeigeSonde();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});

/**
 * Die kurze Achse eines beschrifteten Knopfs (LFH-381): Boden am Kontext
 * (`button.style.minWidth`), weil antds Polsterung kleiner Knöpfe ein Literal ohne Dichte ist.
 * Geprüft wird die VERDRAHTUNG im Provider, nicht `antdKnopf()` allein; die Werte stehen als
 * Literale da.
 */
describe('Bediendichte — Schließen-Kreuz eines Hinweises (LLH-1798)', () => {
  const BODEN = { kompakt: '24px', komfortabel: '48px', handschuh: '72px' } as const;

  for (const s of STUFEN) {
    it(`Stufe ${s}: das Kreuz „Hinweis schließen“ ist auf beiden Achsen mindestens ${BODEN[s]}`, () => {
      localStorage.setItem(SPEICHER_SCHLUESSEL, s);
      render(
        <ThemeModeProvider>
          <Alert
            type="info"
            title="Posten #7 gibt es nicht (mehr)"
            closable={{ 'aria-label': 'Hinweis schließen' }}
          />
        </ThemeModeProvider>,
      );
      const kreuz = screen.getByRole('button', { name: 'Hinweis schließen' });
      expect(kreuz.style.minWidth).toBe(BODEN[s]);
      expect(kreuz.style.minHeight).toBe(BODEN[s]);
    });
  }
});

describe('Bediendichte — die kurze Achse beschrifteter Knöpfe (LFH-381)', () => {
  const BODEN = { kompakt: '24px', komfortabel: '48px', handschuh: '72px' } as const;

  for (const s of STUFEN) {
    it(`Stufe ${s}: ein kleiner Knopf mit kurzem Etikett ist mindestens ${BODEN[s]} breit`, () => {
      localStorage.setItem(SPEICHER_SCHLUESSEL, s);
      render(
        <ThemeModeProvider>
          <Button size="small">OK</Button>
        </ThemeModeProvider>,
      );
      expect(screen.getByRole('button', { name: 'OK' }).style.minWidth).toBe(BODEN[s]);
    });
  }

  it('der Boden erreicht auch die Knöpfe, die antd selbst baut (Bestätigungsblase im Portal)', async () => {
    localStorage.setItem(SPEICHER_SCHLUESSEL, 'handschuh');
    render(
      <ThemeModeProvider>
        <Popconfirm title="Wirklich?">
          <Button>Entfernen</Button>
        </Popconfirm>
      </ThemeModeProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Entfernen' }));
    expect((await screen.findByRole('button', { name: 'OK' })).style.minWidth).toBe('72px');
    expect(screen.getByRole('button', { name: 'Abbrechen' }).style.minWidth).toBe('72px');
  });

  // antd führt Kontext- und Knopfstil JE EIGENSCHAFT zusammen (`useMergeSemantic`). Ersetzte eine
  // Bibliotheksversion den Kontextstil ganz, verlören Knöpfe mit eigenem `style` den Boden still.
  it('ein eigener Stil OHNE minWidth behält den Boden', () => {
    localStorage.setItem(SPEICHER_SCHLUESSEL, 'handschuh');
    render(
      <ThemeModeProvider>
        <Button style={{ marginLeft: 8 }}>OK</Button>
      </ThemeModeProvider>,
    );
    const knopf = screen.getByRole('button', { name: 'OK' });
    expect(knopf.style.minWidth).toBe('72px');
    expect(knopf.style.marginLeft).toBe('8px');
  });

  it('ein eigener Stil am Knopf schlägt den Boden (die benannte Ausnahme bleibt möglich)', () => {
    localStorage.setItem(SPEICHER_SCHLUESSEL, 'handschuh');
    render(
      <ThemeModeProvider>
        <Button style={{ minWidth: 0 }}>OK</Button>
      </ThemeModeProvider>,
    );
    expect(screen.getByRole('button', { name: 'OK' }).style.minWidth).toBe('0px');
  });
});

/**
 * Der Kippschalter bekommt seine Maße über die GLOBALE Stelle (LFH-380). `tokens.test.ts` prüft
 * die Rechnung, nicht ob antd die Tokennamen honoriert. Gemessen wird deshalb der von cssinjs
 * erzeugte CSS-Text, verankert an der `css-var-…`-Klasse GENAU dieses Schalters (sonst färbte
 * ein Schalter aus einem früheren Test den Nachweis grün). Drei Werte, weil antd Griff und
 * Mindestbreite aus der Schrift rechnet.
 */
describe('Switch folgt der Staffel bis in den CSS-Text (LFH-380)', () => {
  function regelFuer(schalter: HTMLElement): string {
    const scope = [...schalter.classList].find((k) => k.startsWith('css-var-'));
    expect(scope, 'antd vergibt dem Schalter eine Variablen-Klasse').toBeTruthy();
    // `innerHTML`, NICHT `textContent`: der Testfilter in `test/antdCssVariablen.ts` streicht die
    // Custom-Property-Deklarationen aus dem Text, `textContent` zeigte immer eine leere Regel.
    const css = [...document.querySelectorAll('style')].map((s) => s.innerHTML).join('');
    return css.match(new RegExp(`\\.${scope}\\.ant-switch\\{([^}]*)\\}`))?.[1] ?? '';
  }

  it('auf handschuh trägt der Schalter 72 × 144 mit 68-px-Griff', () => {
    localStorage.setItem(SPEICHER_SCHLUESSEL, 'handschuh');
    render(
      <ThemeModeProvider>
        <Switch aria-label="Probe" />
      </ThemeModeProvider>,
    );
    const regel = regelFuer(screen.getByRole('switch', { name: 'Probe' }));
    expect(regel, 'Spurhöhe').toContain('--ant-switch-track-height:72px');
    expect(regel, 'Griff').toContain('--ant-switch-handle-size:68px');
    expect(regel, 'Mindestbreite').toContain('--ant-switch-track-min-width:144px');
  });
});

/**
 * Klappkopf am Kontext (LFH-653): jedes `Collapse` bekommt den Boden der Stufe, ohne dass die
 * Stelle selbst etwas setzt. Geprüft am gerenderten Kopf, nicht an der Funktion — die prüft
 * `tokens.test.ts`; hier geht es um die Verdrahtung.
 */
describe('Klappkopf folgt der Staffel über den Kontext (LFH-653)', () => {
  for (const [stufe, soll] of [
    ['kompakt', '30px'],
    ['handschuh', '72px'],
  ] as const) {
    it(`auf ${stufe} trägt der Kopf min-height ${soll} und steht mittig`, () => {
      localStorage.setItem(SPEICHER_SCHLUESSEL, stufe);
      const { container } = render(
        <ThemeModeProvider>
          <Collapse ghost items={[{ key: 'w', label: 'Weitere Angaben', children: 'x' }]} />
        </ThemeModeProvider>,
      );
      const kopf = container.querySelector<HTMLElement>('.ant-collapse-header');
      expect(kopf, 'Klappkopf im Baum').not.toBeNull();
      expect(kopf!.style.minHeight).toBe(soll);
      expect(kopf!.style.alignItems).toBe('center');
    });
  }
});

/**
 * Beschriftetes Kästchen am Kontext (LFH-907): antd hat für die Höhe des `<label>` um Box und Text
 * kein Komponenten-Token, es ist nur so hoch wie seine Schrift (gemessen 21,5 / 36 px). Geprüft
 * wird die Verdrahtung am gerenderten Label; die Rechnung prüft `tokens.test.ts`.
 */
describe('Beschriftetes Kästchen folgt der Staffel über den Kontext (LFH-907)', () => {
  for (const [stufe, soll] of [
    ['kompakt', '24px'],
    ['komfortabel', '48px'],
    ['handschuh', '72px'],
  ] as const) {
    it(`auf ${stufe} trägt das Label min-height ${soll} und steht mittig`, () => {
      localStorage.setItem(SPEICHER_SCHLUESSEL, stufe);
      const { container } = render(
        <ThemeModeProvider>
          <Checkbox>Werte behalten</Checkbox>
        </ThemeModeProvider>,
      );
      const label = container.querySelector<HTMLElement>('label.ant-checkbox-wrapper');
      expect(label, 'Kästchen-Label im Baum').not.toBeNull();
      expect(label!.style.minHeight).toBe(soll);
      expect(label!.style.alignItems).toBe('center');
    });
  }

  // Dieselbe Zusammenführung je Eigenschaft wie beim Knopf: ein eigener Stil ohne `minHeight`
  // (Lagebericht: `marginBottom`) behält den Boden.
  it('ein eigener Stil OHNE minHeight behält den Boden', () => {
    localStorage.setItem(SPEICHER_SCHLUESSEL, 'handschuh');
    const { container } = render(
      <ThemeModeProvider>
        <Checkbox style={{ marginBottom: 8 }}>Vorschau neben dem Text</Checkbox>
      </ThemeModeProvider>,
    );
    const label = container.querySelector<HTMLElement>('label.ant-checkbox-wrapper')!;
    expect(label.style.minHeight).toBe('72px');
    expect(label.style.marginBottom).toBe('8px');
  });

  it('ein Kästchen ohne Text bleibt ohne Boden (Spaltenfilter der Tabelle)', () => {
    localStorage.setItem(SPEICHER_SCHLUESSEL, 'handschuh');
    const { container } = render(
      <ThemeModeProvider>
        <Checkbox aria-label="Filterwert" />
      </ThemeModeProvider>,
    );
    const label = container.querySelector<HTMLElement>('label.ant-checkbox-wrapper')!;
    expect(label.style.minHeight).toBe('');
  });
});

/**
 * Beschrifteter Optionsknopf am Kontext (LFH-1048): gebaut wie das Kästchen-Label, ohne
 * Komponenten-Token für seine Höhe. Geprüft wird die Verdrahtung am gerenderten Label; die
 * Rechnung prüft `tokens.test.ts`, die gemessene Höhe `e2e/trefflaeche-optionsknopf.spec.ts`.
 */
describe('Beschrifteter Optionsknopf folgt der Staffel über den Kontext (LFH-1048)', () => {
  for (const [stufe, soll] of [
    ['kompakt', '24px'],
    ['komfortabel', '48px'],
    ['handschuh', '72px'],
  ] as const) {
    it(`auf ${stufe} trägt das Label min-height ${soll} und steht mittig`, () => {
      localStorage.setItem(SPEICHER_SCHLUESSEL, stufe);
      const { container } = render(
        <ThemeModeProvider>
          <Radio.Group value="freigeben">
            <Radio value="freigeben">Auf allen Ansichten sichtbar machen</Radio>
          </Radio.Group>
        </ThemeModeProvider>,
      );
      const label = container.querySelector<HTMLElement>('label.ant-radio-wrapper');
      expect(label, 'Optionsknopf-Label im Baum').not.toBeNull();
      expect(label!.style.minHeight).toBe(soll);
      expect(label!.style.alignItems).toBe('center');
    });
  }

  it('ein Optionsknopf ohne Text bleibt ohne Boden (Auswahlspalte der Tabelle)', () => {
    localStorage.setItem(SPEICHER_SCHLUESSEL, 'handschuh');
    const { container } = render(
      <ThemeModeProvider>
        <Radio aria-label="Zeile wählen" />
      </ThemeModeProvider>,
    );
    const label = container.querySelector<HTMLElement>('label.ant-radio-wrapper')!;
    expect(label.style.minHeight).toBe('');
  });
});

/**
 * Gesperrter Browserspeicher (LFH-942): Auf einem gehärteten Rechner ist `localStorage` `null`
 * oder wirft. Der Provider sitzt über allem und ohne Error-Boundary; ein Wurf hier ließe die
 * Seite weiß. Er muss mit den Vorgaben rendern, und jede Wahl muss im Tab trotzdem wirken.
 */
describe('Gesperrter Browserspeicher (LFH-942)', () => {
  // Die Setter direkt aufrufen statt über einen Klick: React fängt Würfe aus Event-Handlern
  // ab und meldet sie nur, ein Wurf im Setter bliebe dann unbemerkt.
  let wert: ReturnType<typeof useThemeMode>;
  function Fenster() {
    wert = useThemeMode();
    return null;
  }

  function pruefeOhneSpeicher() {
    render(
      <ThemeModeProvider>
        <Fenster />
      </ThemeModeProvider>,
    );
    expect(wert.modus).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    act(() => wert.setModus('light'));
    expect(wert.modus).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    act(() => wert.setDichte('handschuh'));
    expect(document.documentElement.dataset.dichte).toBe('handschuh');
    act(() => wert.setHelligkeit(60));
    expect(wert.helligkeit).toBe(60);
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('localStorage ist null: Nachtbetrieb, jede Wahl wirkt ohne Wurf', () => {
    vi.stubGlobal('localStorage', null);
    pruefeOhneSpeicher();
  });

  it('jeder Zugriff wirft: Nachtbetrieb, jede Wahl wirkt ohne Wurf', () => {
    const wirf = () => {
      throw new DOMException('gesperrt', 'SecurityError');
    };
    vi.stubGlobal('localStorage', {
      getItem: wirf,
      setItem: wirf,
      removeItem: wirf,
      key: wirf,
      clear: wirf,
      length: 0,
    });
    pruefeOhneSpeicher();
  });
});

/**
 * Fester Modus für das Design System (d78gipem D5): jeder Abschnitt einer Karte (Nacht, Tag)
 * braucht seinen eigenen Modus, sonst lesen Bausteine mit `useModusFarben` im Tag-Abschnitt die
 * Nacht-Rollen. Kein Speicher, keine Medienabfrage.
 */
describe('ThemeModusFest', () => {
  function Sonde() {
    const { modus, effektiv, dichte } = useThemeMode();
    return <span data-testid="sonde">{`${modus} ${effektiv} ${dichte}`}</span>;
  }

  it('liefert den gesetzten Modus und die Dichte, unabhängig vom Speicher', () => {
    window.localStorage.setItem('lifeline-hub.theme', 'dark');
    try {
      render(
        <ThemeModusFest effektiv="light" dichte="kompakt">
          <Sonde />
        </ThemeModusFest>,
      );
      expect(screen.getByTestId('sonde')).toHaveTextContent('light light kompakt');
    } finally {
      window.localStorage.removeItem('lifeline-hub.theme');
    }
  });
});

describe('Bewegung reduzieren macht antds Einblendungen sofort (LLH-2439)', () => {
  const WENIGER = '(prefers-reduced-motion: reduce)';
  const SOFORT = '1ms 1ms 1ms';

  /** Lässt nur die Bewegungsabfrage zutreffen und gibt ihren Zuhörer heraus. */
  function bewegungAbfrage(reduziert: boolean) {
    const echt = window.matchMedia;
    const zustand = { reduziert, hoerer: new Set<(e: MediaQueryListEvent) => void>() };
    vi.spyOn(window, 'matchMedia').mockImplementation((abfrage: string) => {
      if (abfrage !== WENIGER) return echt(abfrage);
      return {
        get matches() {
          return zustand.reduziert;
        },
        media: abfrage,
        addEventListener: (_: string, f: (e: MediaQueryListEvent) => void) => zustand.hoerer.add(f),
        removeEventListener: (_: string, f: (e: MediaQueryListEvent) => void) =>
          zustand.hoerer.delete(f),
      } as unknown as MediaQueryList;
    });
    return zustand;
  }

  function BewegungsSonde() {
    const { token } = theme.useToken();
    return (
      <span data-testid="bewegung">
        {[token.motionDurationFast, token.motionDurationMid, token.motionDurationSlow].join(' ')}
      </span>
    );
  }

  const zeigeBewegung = () =>
    render(
      <ThemeModeProvider>
        <BewegungsSonde />
      </ThemeModeProvider>,
    );
  const bewegung = () => screen.getByTestId('bewegung').textContent;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ohne die Systemeinstellung bleibt antds Bewegung an', () => {
    bewegungAbfrage(false);
    zeigeBewegung();
    expect(bewegung()).not.toBe(SOFORT);
  });

  it('mit „Bewegung reduzieren“ dauert jede antd-Bewegung 1 ms', () => {
    bewegungAbfrage(true);
    zeigeBewegung();
    expect(bewegung()).toBe(SOFORT);
  });

  it('folgt einem Wechsel der Systemeinstellung ohne Neuladen', () => {
    const zustand = bewegungAbfrage(false);
    zeigeBewegung();
    expect(bewegung()).not.toBe(SOFORT);
    act(() => {
      zustand.reduziert = true;
      for (const f of zustand.hoerer) f({ matches: true, media: WENIGER } as MediaQueryListEvent);
    });
    expect(bewegung()).toBe(SOFORT);
  });
});

/**
 * Umstände für alle Fenster des Arbeitsplatzes (LLH-2727): Ein anderes Fenster schreibt den
 * Speicher, das `storage`-Ereignis kommt hier an. Gestellt wie im Browser: erst der Speicher, dann
 * das Ereignis.
 */
describe('Licht, Hand und Helligkeit folgen dem anderen Fenster (LLH-2727)', () => {
  function UmstaendeSonde() {
    const { effektiv, nacht, dichte, helligkeit } = useThemeMode();
    return (
      <output data-testid="umstaende">{`${effektiv}/${nacht ? 'nacht' : '-'}/${dichte}/${helligkeit}`}</output>
    );
  }
  const umstaende = () => screen.getByTestId('umstaende').textContent;
  function imAnderenFenster(schluessel: string, wert: string | null) {
    if (wert === null) localStorage.removeItem(schluessel);
    else localStorage.setItem(schluessel, wert);
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: schluessel, newValue: wert, storageArea: localStorage }),
      );
    });
  }

  it('übernimmt Nacht, Hand und Helligkeit ohne Neuladen', () => {
    localStorage.setItem('lifeline-hub.theme', 'light');
    render(
      <ThemeModeProvider>
        <UmstaendeSonde />
      </ThemeModeProvider>,
    );
    expect(umstaende()).toBe('light/-/kompakt/100');

    // „Nacht“ schreibt zwei Schlüssel; das Ereignis des ersten liest beide.
    localStorage.setItem('lifeline-hub.theme', 'dark');
    imAnderenFenster('lifeline-hub.nacht', '1');
    expect(umstaende()).toBe('dark/nacht/kompakt/100');
    expect(document.documentElement.dataset.theme).toBe('dark');

    imAnderenFenster('lifeline-hub.dichte', 'handschuh');
    expect(umstaende()).toBe('dark/nacht/handschuh/100');
    expect(document.documentElement.dataset.dichte).toBe('handschuh');

    imAnderenFenster('lifeline-hub.helligkeit', '60');
    expect(umstaende()).toBe('dark/nacht/handschuh/60');

    // Tag im alten Menü macht die Nacht aus.
    localStorage.removeItem('lifeline-hub.nacht');
    imAnderenFenster('lifeline-hub.theme', 'light');
    expect(umstaende()).toBe('light/-/handschuh/60');
  });

  it('fremde Schlüssel ändern nichts', () => {
    render(
      <ThemeModeProvider>
        <UmstaendeSonde />
      </ThemeModeProvider>,
    );
    const vorher = umstaende();
    localStorage.setItem('lifeline-hub.dichte', 'handschuh');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'etwas-anderes', newValue: 'x' }));
    });
    expect(umstaende()).toBe(vorher);
  });
});
