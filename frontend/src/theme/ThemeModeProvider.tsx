import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ConfigProvider } from 'antd';
import deDE from 'antd/locale/de_DE';
import {
  antdKaestchen,
  antdKlappkopf,
  antdHinweis,
  antdKnopf,
  antdOptionsknopf,
  antdThema,
  type Dichte,
} from './tokens';
import { PFLICHT_STANDARD } from '../components/pflichtRegel';
import { zeigerIstGrob } from '../components/useViewport';
import { sicherEntfernen, sicherLesen, sicherSchreiben } from '../lib/sichererSpeicher';
import { DICHTE_DEFAULT, startDichte } from './dichte';
import {
  HELLIGKEIT_DEFAULT,
  abdunkelung,
  alsHelligkeit,
  wirksameHelligkeit,
  type Helligkeit,
} from './helligkeit';

/** Vom Nutzer wählbarer Modus. `system` folgt der OS-Einstellung. */
export type ThemeModus = 'system' | 'light' | 'dark';
/** Tatsächlich angewandtes Theme nach Auflösung von `system`. */
type EffektivesTheme = 'light' | 'dark';

const SPEICHER_SCHLUESSEL = 'lifeline-hub.theme';
const DICHTE_SCHLUESSEL = 'lifeline-hub.dichte';
/** Gespiegelt im Vorlauf-Skript `vorlauf/vorlauf.js` (LFH-397) — wer eines ändert, ändert beide. */
const HELLIGKEIT_SCHLUESSEL = 'lifeline-hub.helligkeit';
/**
 * „Nacht“ des neuen Einsatzrahmens (`lebenslinie/`), neben dem Theme `dark`: Wer sie nicht kennt,
 * zeigt damit Dunkel. Neben einem anderen Theme gilt sie nicht; das Vorlauf-Skript braucht sie
 * deshalb nicht.
 */
const NACHT_SCHLUESSEL = 'lifeline-hub.nacht';

interface ThemeModeWert {
  modus: ThemeModus;
  effektiv: EffektivesTheme;
  /** Macht die Nacht aus, auch mit `dark`. */
  setModus: (m: ThemeModus) => void;
  /** Nacht gewählt; nur neben dem Modus `dark`. Wirkt allein im neuen Einsatzrahmen. */
  nacht: boolean;
  /** Wählt die Nacht und damit den Modus `dark`. */
  chooseNacht: () => void;
  /** Gewählte Bediendichte. Kein zweiter Typ wie bei `ThemeModus`/`EffektivesTheme`: die Wahl
   *  IST die effektive Stufe. Die Zeigerart entscheidet nur, womit eine Sitzung ohne
   *  gespeicherte Wahl beginnt (`gespeicherteDichte`); ein `automatisch` könnte die Wahl
   *  überstimmen. */
  dichte: Dichte;
  setDichte: (d: Dichte) => void;
  /** Gewählte Helligkeit (LFH-397). Die WAHL — was wirkt, sagt `helligkeitWirksam`. */
  helligkeit: Helligkeit;
  setHelligkeit: (h: Helligkeit) => void;
  /** Die Stufe am Bildschirm: die Wahl, bei aktiver Warnung mindestens der Boden. */
  helligkeitWirksam: Helligkeit;
  warnungAktiv: boolean;
  /** Meldet eine Warnquelle an oder ab (nur über `useWarnsperre`). */
  meldeWarnung: (quelle: string, aktiv: boolean) => void;
}

const ThemeModeContext = createContext<ThemeModeWert | null>(null);

function istThemeModus(wert: string | null): wert is ThemeModus {
  return wert === 'system' || wert === 'light' || wert === 'dark';
}

/**
 * Modus ohne gespeicherte Wahl: NACHTBETRIEB. Gespiegelt im Vorlauf-Skript `vorlauf/vorlauf.js`;
 * wer eines ändert, ändert beide.
 */
const MODUS_DEFAULT: ThemeModus = 'dark';

/** Ohne Speicher (gesperrt, LFH-942) gilt die Vorgabe wie ohne gespeicherte Wahl. */
function gespeicherterModus(): ThemeModus {
  const wert = sicherLesen(SPEICHER_SCHLUESSEL);
  return istThemeModus(wert) ? wert : MODUS_DEFAULT;
}

function gespeicherteNacht(): boolean {
  return sicherLesen(NACHT_SCHLUESSEL) === '1' && gespeicherterModus() === 'dark';
}

/**
 * Die Stufe, mit der eine Sitzung beginnt — die Regel steht in `./dichte` (LFH-724, Spec
 * `bedien-dichte`): Wahl → Zeigerart → `kompakt`. Hier nur die Quellen: der Speicher des
 * Geräts und die Zeigerfrage aus `useViewport` (`zeigerIstGrob`), kein eigenes `matchMedia`.
 * Gelesen EINMAL im `useState`-Initialisierer; ein Zuhörer auf die Zeigerart fehlt mit
 * Absicht (Spec: keine Umschaltung während der Sitzung).
 */
function gespeicherteDichte(): Dichte {
  return startDichte(sicherLesen(DICHTE_SCHLUESSEL), zeigerIstGrob());
}

function gespeicherteHelligkeit(): Helligkeit {
  return alsHelligkeit(sicherLesen(HELLIGKEIT_SCHLUESSEL));
}

function systemBevorzugtDunkel(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

const WENIGER_BEWEGUNG = '(prefers-reduced-motion: reduce)';

function systemWillWenigerBewegung(): boolean {
  return window.matchMedia(WENIGER_BEWEGUNG).matches;
}

const PFLICHT_FORM = { validateMessages: { required: PFLICHT_STANDARD } } as const;

export function ThemeModeProvider({ children }: { children: ReactNode }) {
  const [modus, setModusState] = useState<ThemeModus>(gespeicherterModus);
  const [nacht, setNachtState] = useState<boolean>(gespeicherteNacht);
  const [systemDunkel, setSystemDunkel] = useState<boolean>(systemBevorzugtDunkel);
  const [wenigerBewegung, setWenigerBewegung] = useState<boolean>(systemWillWenigerBewegung);
  const [dichte, setDichteState] = useState<Dichte>(gespeicherteDichte);
  const [helligkeit, setHelligkeitState] = useState<Helligkeit>(gespeicherteHelligkeit);
  // Die angemeldeten Warnquellen (LFH-397). Eine MENGE statt eines Schalters: endet die
  // Warnung der einen Quelle, darf das die Sperre einer zweiten nicht mit aufheben.
  const [warnQuellen, setWarnQuellen] = useState<ReadonlySet<string>>(() => new Set());

  // OS-Einstellung live verfolgen — relevant, sobald der Modus `system` ist.
  useEffect(() => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const aktualisiere = (e: MediaQueryListEvent) => setSystemDunkel(e.matches);
    mql.addEventListener('change', aktualisiere);
    return () => mql.removeEventListener('change', aktualisiere);
  }, []);

  // „Bewegung reduzieren“ des Systems: antds Einblendungen stehen dann sofort (LLH-2439). Die
  // e2e-Läufe setzen es (`playwright.config.ts`), damit kein Klick mehr in eine Einblendung fällt.
  useEffect(() => {
    const mql = window.matchMedia(WENIGER_BEWEGUNG);
    const aktualisiere = (e: MediaQueryListEvent) => setWenigerBewegung(e.matches);
    mql.addEventListener('change', aktualisiere);
    return () => mql.removeEventListener('change', aktualisiere);
  }, []);

  // Licht, Hand und Helligkeit gelten für alle Fenster des Arbeitsplatzes (LLH-2727, Ruben
  // 28.12.2026). Die Wahl steht schon im Speicher des Servers; das `storage`-Ereignis meldet sie
  // jedem anderen offenen Fenster desselben Origins. Gelesen wird der Speicher, nicht der Wert des
  // Ereignisses: Nacht und Theme hängen zusammen. Kein Kanal nötig, auch nicht vor der Anmeldung.
  // Die Warnsperre bleibt je Fenster, sie ist kein Speicher.
  useEffect(() => {
    const beiAenderung = (e: StorageEvent) => {
      const alle = e.key === null;
      if (alle || e.key === SPEICHER_SCHLUESSEL || e.key === NACHT_SCHLUESSEL) {
        setModusState(gespeicherterModus());
        setNachtState(gespeicherteNacht());
      }
      if (alle || e.key === DICHTE_SCHLUESSEL) setDichteState(gespeicherteDichte());
      if (alle || e.key === HELLIGKEIT_SCHLUESSEL) setHelligkeitState(gespeicherteHelligkeit());
    };
    window.addEventListener('storage', beiAenderung);
    return () => window.removeEventListener('storage', beiAenderung);
  }, []);

  const setModus = useCallback((m: ThemeModus) => {
    // Erst der State: Scheitert das Speichern, gilt die Wahl bis zum Neuladen (LFH-942).
    setModusState(m);
    setNachtState(false);
    sicherSchreiben(SPEICHER_SCHLUESSEL, m);
    sicherEntfernen(NACHT_SCHLUESSEL);
  }, []);

  const chooseNacht = useCallback(() => {
    setModusState('dark');
    setNachtState(true);
    sicherSchreiben(SPEICHER_SCHLUESSEL, 'dark');
    sicherSchreiben(NACHT_SCHLUESSEL, '1');
  }, []);

  const setDichte = useCallback((d: Dichte) => {
    setDichteState(d);
    sicherSchreiben(DICHTE_SCHLUESSEL, d);
  }, []);

  const setHelligkeit = useCallback((h: Helligkeit) => {
    setHelligkeitState(h);
    sicherSchreiben(HELLIGKEIT_SCHLUESSEL, String(h));
  }, []);

  const meldeWarnung = useCallback((quelle: string, aktiv: boolean) => {
    setWarnQuellen((vorher) => {
      // Unverändert → dieselbe Menge zurück, sonst rendert jeder Effektlauf den Baum neu.
      if (vorher.has(quelle) === aktiv) return vorher;
      const neu = new Set(vorher);
      if (aktiv) neu.add(quelle);
      else neu.delete(quelle);
      return neu;
    });
  }, []);

  const warnungAktiv = warnQuellen.size > 0;
  const helligkeitWirksam = wirksameHelligkeit(helligkeit, warnungAktiv);

  const effektiv: EffektivesTheme = modus === 'system' ? (systemDunkel ? 'dark' : 'light') : modus;

  // `data-theme` + `color-scheme` am <html> setzen, damit reines CSS
  // (z. B. LoginPage, ETB-Berichtigungszeilen) auf den Modus reagieren kann.
  useEffect(() => {
    document.documentElement.dataset.theme = effektiv;
    document.documentElement.style.colorScheme = effektiv;
  }, [effektiv]);

  // Das Merkmal am <html> schaltet die `[data-dichte='…']`-Blöcke in `rollen.css`; ohne es folgte
  // nur die antd-Fläche und das handgeschriebene CSS bliebe kompakt. Gesetzt für ALLE Stufen:
  // `kompakt` lebt unter `:root`. Wer einen `[data-dichte='kompakt']`-Block ergänzt, zieht
  // `DICHTE_BLOECKE` in `rollen.guard.test.ts` nach.
  useEffect(() => {
    document.documentElement.dataset.dichte = dichte;
  }, [dichte]);

  // Die Helligkeit wirkt ausschließlich über dieses Merkmal (LFH-397): die schwarze
  // Deckschicht in `rollen.css` liest `--lfh-abdunkelung`. Gesetzt wird die WIRKSAME Stufe,
  // nicht die Wahl — sonst dimmte die Anzeige an der Sperre vorbei. Paletten und
  // antd-Tokens bleiben unberührt (design.md D4).
  useEffect(() => {
    const wurzel = document.documentElement;
    wurzel.dataset.helligkeit = String(helligkeitWirksam);
    wurzel.style.setProperty('--lfh-abdunkelung', String(abdunkelung(helligkeitWirksam)));
  }, [helligkeitWirksam]);

  const knopf = useMemo(() => antdKnopf(dichte), [dichte]);
  const klappkopf = useMemo(() => antdKlappkopf(dichte), [dichte]);
  const kaestchen = useMemo(() => antdKaestchen(dichte), [dichte]);
  const optionsknopf = useMemo(() => antdOptionsknopf(dichte), [dichte]);
  const hinweis = useMemo(() => antdHinweis(dichte), [dichte]);

  const wert = useMemo<ThemeModeWert>(
    () => ({
      modus,
      effektiv,
      setModus,
      nacht,
      chooseNacht,
      dichte,
      setDichte,
      helligkeit,
      setHelligkeit,
      helligkeitWirksam,
      warnungAktiv,
      meldeWarnung,
    }),
    [
      modus,
      effektiv,
      setModus,
      nacht,
      chooseNacht,
      dichte,
      setDichte,
      helligkeit,
      setHelligkeit,
      helligkeitWirksam,
      warnungAktiv,
      meldeWarnung,
    ],
  );

  return (
    <ThemeModeContext.Provider value={wert}>
      <ConfigProvider
        locale={deDE}
        // Boden der kurzen Achse (LFH-381): die Breite eines beschrifteten Knopfs folgt der Staffel
        // nur über diesen Kontext-Stil.
        button={knopf}
        // Boden des Klappkopfs (LFH-653): antd rechnet den Kopf aus der Schrift, nicht aus
        // `controlHeight`; der Kontext erreicht jedes `Collapse` auf einmal.
        collapse={klappkopf}
        // Boden des beschrifteten Kästchens (LFH-907): antd hat für die Höhe des Labels kein
        // Komponenten-Token, es wäre nur so hoch wie seine Schrift.
        checkbox={kaestchen}
        // Boden des beschrifteten Optionsknopfs (LFH-1048): gebaut wie das Kästchen-Label.
        radio={optionsknopf}
        // Boden des Schließen-Kreuzes jedes Hinweises (LLH-1798): antd zeichnet es in jeder Stufe
        // 12 × 14 px, ohne Komponenten-Token für seine Größe.
        alert={hinweis}
        // Pflichtfehler „‹Feld› fehlt“ statt antds „Bitte geben Sie … an“ (LLH-1766,
        // `frontend/AGENTS.md`, „Erfassungs-Norm“): Rückfall für eine Regel ohne `pflicht()`.
        form={PFLICHT_FORM}
        // Farbrollen je Modus aus derselben Quelle wie `rollen.css`; die Dichte hängt hier und nicht
        // an einer Größen-Prop je Element (die endet bei 40 px). `antdToken` setzt die kleine
        // Steuerhöhe mit, sonst rechnete antd sie unter den Boden aus A1 Gate 3. Nachts hält
        // `antdAlgorithmus` die Signalfarben auf ihrem Rollenwert; antds Switch rechnet seine Maße
        // aus der Schrift statt aus `controlHeight` (LFH-380, `antdKomponenten`). Unter „Bewegung
        // reduzieren“ stehen antds Ein- und Ausblendungen sofort (LLH-2439).
        theme={antdThema(effektiv === 'dark', dichte, wenigerBewegung)}
      >
        {children}
      </ConfigProvider>
    </ThemeModeContext.Provider>
  );
}

/**
 * Ein fester Modus ohne Speicher, Medienabfrage und Umschalten, für die Vorschauen des Design
 * Systems (d78gipem D5): dort stehen Nacht und Tag untereinander, jeder Abschnitt braucht seinen
 * eigenen Modus. Ohne ihn lesen Bausteine mit `useModusFarben` im Tag-Abschnitt die Nacht-Rollen
 * der Vorgabe. Den antd-Provider setzt der Aufrufer selbst; die App nimmt {@link ThemeModeProvider}.
 */
export function ThemeModusFest({
  effektiv,
  dichte,
  children,
}: {
  effektiv: EffektivesTheme;
  dichte: Dichte;
  children: ReactNode;
}) {
  const wert = useMemo<ThemeModeWert>(
    () => ({ ...THEME_MODE_VORGABE, modus: effektiv, effektiv, dichte }),
    [effektiv, dichte],
  );
  return <ThemeModeContext.Provider value={wert}>{children}</ThemeModeContext.Provider>;
}

/** Der Wert außerhalb jedes Providers: Nacht, wie die App startet, und nichts schaltet. */
const THEME_MODE_VORGABE: ThemeModeWert = {
  modus: MODUS_DEFAULT,
  effektiv: 'dark',
  setModus: () => {},
  nacht: false,
  chooseNacht: () => {},
  dichte: DICHTE_DEFAULT,
  setDichte: () => {},
  helligkeit: HELLIGKEIT_DEFAULT,
  setHelligkeit: () => {},
  helligkeitWirksam: HELLIGKEIT_DEFAULT,
  warnungAktiv: false,
  meldeWarnung: () => {},
};

/**
 * Liefert den aktuellen Theme-Modus. Außerhalb des Providers (z. B. in isolierten Tests) wird
 * die Vorgabe `dark` zurückgegeben statt zu werfen, dieselbe, mit der die App startet.
 */
export function useThemeMode(): ThemeModeWert {
  const wert = useContext(ThemeModeContext);
  return wert ?? THEME_MODE_VORGABE;
}

/**
 * Benannter Zugang zur Bediendichte. Bedienwege sind die Leiste „Bediendichte“ im Benutzermenü
 * (Gruppe „Anzeige“, LLH-1642; der einzige, der die aktive Stufe auch anzeigt) und die
 * Kommandopalette.
 *
 * Das zurückgegebene Objekt ist je Aufruf frisch und gehört NICHT in ein Dependency-Array;
 * `dichte` und `setDichte` (identitätsstabil) gehören hinein.
 */
export function useDichte(): { dichte: Dichte; setDichte: (d: Dichte) => void } {
  const { dichte, setDichte } = useThemeMode();
  return { dichte, setDichte };
}

/**
 * Benannter Zugang zur Helligkeit (LFH-397), wie `useDichte` für die Dichte.
 *
 * `helligkeit` ist die WAHL (Anzeige im Menü, Speicher), `wirksam` die Stufe am
 * Bildschirm. Beide zu trennen ist die Aussage der Sperre: sie hebt an, was wirkt, und
 * lässt stehen, was gewählt ist.
 *
 * Wie bei `useDichte` ist das Objekt je Aufruf frisch — nicht in ein Dependency-Array.
 */
export function useHelligkeit(): {
  helligkeit: Helligkeit;
  setHelligkeit: (h: Helligkeit) => void;
  wirksam: Helligkeit;
  warnungAktiv: boolean;
} {
  const { helligkeit, setHelligkeit, helligkeitWirksam, warnungAktiv } = useThemeMode();
  return { helligkeit, setHelligkeit, wirksam: helligkeitWirksam, warnungAktiv };
}

/**
 * Meldet eine aktive Warnung an den Helligkeitsregler (LFH-397, design.md D3).
 *
 * Der Provider liegt über dem Router und kennt keinen Einsatz — die Quelle, die eine
 * Warnung erkennt, meldet sie hier. Beim Abbau (Einsatz verlassen) meldet sie sich
 * selbst ab; eine vergessene Abmeldung könnte die Sperre sonst nie lösen.
 */
export function useWarnsperre(aktiv: boolean): void {
  const quelle = useId();
  const { meldeWarnung } = useThemeMode();
  useEffect(() => {
    meldeWarnung(quelle, aktiv);
    return () => meldeWarnung(quelle, false);
  }, [quelle, aktiv, meldeWarnung]);
}
