import {
  createContext,
  useCallback,
  useContext,
  useId,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Button } from 'antd';
import type { Dayjs } from 'dayjs';
import { zukunftGrund } from '../anzeige/zukunftGrund';
import { serverJetzt } from '../offline/serveruhr';
// Direkt aus den Blattmodulen, nicht über `./instrument`: `instrument/Feld` zeigt den Hinweis und
// importiert diese Datei; über den Sammelexport entstünde ein Kreis.
import Knopfreihe from './instrument/Knopfreihe';
import { schriftStil, useRollen } from './instrument/rollenwerte';
import { useBestaetigungsRiegel } from './ungewoehnlichRiegel';
import { randkante, stattKante } from '../theme/randkante';

/**
 * Ungewöhnliches mit Rückfrage statt Sperre (LLH-2276, `frontend/AGENTS.md`, Bedien-Leitlinie
 * „Drei Sorten Grenze“).
 *
 * Eine Eingabe, die möglich, aber vermutlich ein Versehen ist (eine Zeit in der Zukunft im ETB,
 * „seit“ des Einsatzleiters morgen, Zählen nach dem Ende eines Zeitfensters), wird nicht gesperrt.
 * Die App fragt einmal nach:
 *
 * 1. Der Grund steht sofort am Ort, in Achtung (nie Rot), mit dem Wert.
 * 2. Der erste Druck auf den Hauptknopf sendet nicht ({@link Ungewoehnlich.vorAbsenden} liefert
 *    `false`); danach heißt der Knopf „Trotzdem …“ ({@link Ungewoehnlich.bereit}).
 * 3. Der zweite Druck sendet. Die Bestätigung gilt nur für DIESEN Wert: ändert er sich, fragt die
 *    App erneut, sobald auch der neue Wert ungewöhnlich ist.
 * 4. Ein Druck, den niemand nach dem Hinweis gemeint haben kann, bestätigt nicht (LLH-2475): einer
 *    binnen {@link UNGEWOEHNLICH_SPERRE_MS} nach dem fragenden (Doppelklick, Doppeltipp) und eine
 *    gehaltene Enter-Taste. Der Knopf bleibt dabei aktiv und heißt schon „Trotzdem …“.
 *
 * Gesperrt bleibt, was Daten oder Zustand beschädigt, Rechte oder eine Sicherheitsgrenze verletzt
 * oder fachlich nie stimmen kann; dafür gibt es `pruefe`/`FeldFehler` und die harten Grenzen der
 * Zeiteingabe (`keineZukunftstage`, Liste in `ungewoehnlich.guard.test.ts`).
 */
export interface Ungewoehnlich<T = unknown> {
  /** Der Grund in einem Satzteil mit dem Wert („liegt 25 min in der Zukunft“); `null` = üblich. */
  grund: string | null;
  /** Der erste Druck ist geschehen und der Wert unverändert: der nächste sendet. */
  bereit: boolean;
  /**
   * Vor dem Senden aufrufen: `true` = senden. Bei einem ungewöhnlichen, noch nicht angefragten
   * Wert merkt es die Anfrage vor und liefert `false`; der Aufrufer setzt dann den Fokus. Ohne
   * Argument gilt der Wert des letzten Renders; wer den Entwurf aus einem Ref liest, reicht ihn.
   */
  vorAbsenden: (wert?: T) => boolean;
  /** Die Anfrage verwerfen, etwa nach dem Senden oder beim Leeren des Formulars. */
  zuruecksetzen: () => void;
}

/**
 * Prüft `wert` mit `pruefe` und hält die Bestätigung für genau diesen Wert. `gleich` vergleicht
 * zwei Werte (Vorgabe `Object.is`; für `Dayjs` über `valueOf`).
 */
export function useUngewoehnlich<T>(
  wert: T,
  pruefe: (wert: T) => string | null,
  gleich: (a: T, b: T) => boolean = Object.is,
): Ungewoehnlich<T> {
  const [angefragt, setAngefragt] = useState<{ wert: T } | null>(null);
  const riegel = useBestaetigungsRiegel();
  const grund = pruefe(wert);
  const bereit = grund !== null && angefragt !== null && gleich(angefragt.wert, wert);
  return {
    grund,
    bereit,
    vorAbsenden: (...args: [T?]) => {
      const w = (args.length > 0 ? args[0] : wert) as T;
      if (pruefe(w) === null) return true;
      if (angefragt !== null && gleich(angefragt.wert, w)) return !riegel.gesperrt();
      setAngefragt({ wert: w });
      riegel.angefragt();
      return false;
    },
    zuruecksetzen: () => setAngefragt(null),
  };
}

/**
 * Prüfungen je Feld eines Formulars (LLH-2425): der Schlüssel ist der Feldname, die Prüfung
 * bekommt den Wert des Felds und alle Werte und liefert den Grund oder `null`.
 *
 * - Sie läuft schon, bevor das Formular Werte hat, und für Felder, die gerade nicht stehen: der
 *   Wert kann fehlen, die Werte sind unvollständig.
 * - Sie gilt nur Feldern der Hülle mit diesem `name` (`Feld`, `DatenfeldEingabe`). Ein Schlüssel
 *   ohne solches Feld fragt nie: das Formular kennt seinen Wert nicht.
 */
export type UngewoehnlichPruefungen<W> = {
  [K in keyof W & string]?: (wert: W[K] | undefined, werte: Partial<W>) => string | null;
};

export interface UngewoehnlichFelder<W> {
  /** Grund je ungewöhnlichem Feld, in der Reihenfolge der Prüfungen; leer = alles üblich. */
  gruende: Readonly<Record<string, string>>;
  /** Das erste ungewöhnliche Feld: dorthin geht der Fokus, wenn der Druck nicht sendet. */
  erstesFeld: string | null;
  /** Der erste Druck ist geschehen und die ungewöhnlichen Werte sind unverändert. */
  bereit: boolean;
  /** Vor dem Senden mit den Werten des Formulars aufrufen: `true` = senden. */
  vorAbsenden: (werte: W) => boolean;
  /**
   * Das erste ungewöhnliche Feld DIESER Werte. Für den Fokus nach einem Druck, der nicht sendet:
   * {@link erstesFeld} gilt dem letzten Render und hinkt nach, wenn ein Feld seinen Wert erst im
   * Zug des Drucks meldet (Enter in einer Zeiteingabe).
   */
  erstesFeldVon: (werte: W) => string | null;
  zuruecksetzen: () => void;
  /** Die `id` des Hinweises eines Felds, für `aria-describedby` am Knopf. */
  hinweisId: (feld: string) => string;
  /** Die Felder mit Prüfung: sie halten ihre Hinweiszeile frei (LLH-2468). */
  felder: readonly string[];
}

const KEINE_GRUENDE: Readonly<Record<string, string>> = Object.freeze({});
const KEINE_FELDER: readonly string[] = Object.freeze([]);

function isInhaltGleich(a: unknown, b: unknown): boolean {
  return Object.is(a, b) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** Gründe je Feld und eine Signatur der ungewöhnlichen Werte (`null` = alles üblich). */
function checkFelder<W extends object>(
  werte: Partial<W> | undefined,
  pruefungen: UngewoehnlichPruefungen<W> | undefined,
  ausgangswerte: W | undefined,
): { gruende: Record<string, string>; signatur: string | null } {
  const gruende: Record<string, string> = {};
  const teile: [string, unknown][] = [];
  if (werte && pruefungen) {
    for (const feld of Object.keys(pruefungen) as (keyof W & string)[]) {
      const pruefe = pruefungen[feld];
      if (!pruefe) continue;
      const wert = werte[feld];
      // Was beim Öffnen schon so stand, hat schon jemand bestätigt: es fragt nicht erneut.
      if (ausgangswerte && isInhaltGleich(wert, ausgangswerte[feld])) continue;
      const grund = pruefe(wert, werte);
      if (grund === null) continue;
      gruende[feld] = grund;
      teile.push([feld, wert]);
    }
  }
  return { gruende, signatur: teile.length === 0 ? null : JSON.stringify(teile) };
}

/**
 * Die Rückfrage für ein ganzes Formular (LLH-2425), Gegenstück zu {@link useUngewoehnlich} für
 * die Hüllen `ErfassungsFormular` und `BearbeitbaresPaneel`. Mehrere ungewöhnliche Felder werden
 * als EINE Kombination bestätigt: ein Druck fragt, der nächste sendet; ändert sich einer der
 * ungewöhnlichen Werte, fragt die App erneut. Mit `ausgangswerte` fragen nur Felder, deren Wert
 * vom Ausgang abweicht (Bearbeiten: was schon gespeichert ist, hat schon jemand bestätigt).
 */
export function useUngewoehnlichFelder<W extends object>(
  werte: Partial<W> | undefined,
  pruefungen: UngewoehnlichPruefungen<W> | undefined,
  ausgangswerte?: W,
): UngewoehnlichFelder<W> {
  const basis = useId();
  const [angefragt, setAngefragt] = useState<string | null>(null);
  const riegel = useBestaetigungsRiegel();
  const befund = checkFelder(werte, pruefungen, ausgangswerte);
  // Stabile Identität, solange sich kein Grund ändert: der Kontext weckt die Felder sonst bei
  // jedem Tastendruck.
  const schluessel = JSON.stringify(befund.gruende);
  const gruende = useMemo<Readonly<Record<string, string>>>(() => {
    const g = JSON.parse(schluessel) as Record<string, string>;
    return Object.keys(g).length === 0 ? KEINE_GRUENDE : g;
  }, [schluessel]);
  // Stabil, weil `verwerfen` der Hülle und der Kontext daran hängen.
  const zuruecksetzen = useCallback(() => setAngefragt(null), []);
  const hinweisId = useCallback((feld: string) => `${basis}-ungew-${feld}`, [basis]);
  const feldListe = pruefungen
    ? Object.keys(pruefungen).filter((f) => pruefungen[f as keyof W & string])
    : [];
  const felderSchluessel = feldListe.join('\u0000');
  const felder = useMemo<readonly string[]>(
    () => (felderSchluessel === '' ? KEINE_FELDER : felderSchluessel.split('\u0000')),
    [felderSchluessel],
  );
  return {
    gruende,
    erstesFeld: Object.keys(gruende)[0] ?? null,
    bereit: befund.signatur !== null && befund.signatur === angefragt,
    vorAbsenden: (w: W) => {
      const { signatur } = checkFelder(w, pruefungen, ausgangswerte);
      if (signatur === null) return true;
      if (signatur === angefragt) return !riegel.gesperrt();
      setAngefragt(signatur);
      riegel.angefragt();
      return false;
    },
    erstesFeldVon: (w: W) =>
      Object.keys(checkFelder(w, pruefungen, ausgangswerte).gruende)[0] ?? null,
    zuruecksetzen,
    hinweisId,
    felder,
  };
}

const FelderKontext = createContext<Pick<
  UngewoehnlichFelder<never>,
  'gruende' | 'hinweisId' | 'felder'
> | null>(null);

/** Reicht die Gründe an die Felder der Hülle; `Feld` und `DatenfeldEingabe` zeigen den Hinweis. */
export function UngewoehnlichFelderProvider({
  gruende,
  hinweisId,
  felder = KEINE_FELDER,
  children,
}: {
  gruende: Readonly<Record<string, string>>;
  hinweisId: (feld: string) => string;
  /** Die Felder mit Prüfung (`UngewoehnlichFelder.felder`). */
  felder?: readonly string[];
  children: ReactNode;
}): ReactElement {
  const wert = useMemo(() => ({ gruende, hinweisId, felder }), [gruende, hinweisId, felder]);
  return <FelderKontext.Provider value={wert}>{children}</FelderKontext.Provider>;
}

/**
 * Grund und Hinweis-`id` eines Felds der umgebenden Hülle; `null` = das Feld hat keine Prüfung
 * (oder keine Hülle), `grund: null` = es hat eine, der Wert ist üblich. Nur Felder der obersten
 * Ebene (`name` als Text oder einteiliger Pfad) tragen eine Prüfung.
 */
export function useUngewoehnlichFeld(name: unknown): { grund: string | null; id: string } | null {
  const kontext = useContext(FelderKontext);
  if (!kontext) return null;
  const feld = Array.isArray(name) ? (name.length === 1 ? name[0] : undefined) : name;
  if (typeof feld !== 'string') return null;
  const grund = kontext.gruende[feld];
  if (grund === undefined && !kontext.felder.includes(feld)) return null;
  return { grund: grund ?? null, id: kontext.hinweisId(feld) };
}

/**
 * Die Hinweiszeile eines Felds mit Prüfung (LLH-2468): sie steht immer, auch ohne Grund. Ein
 * Zeitfeld übernimmt beim Verlassen, also im Mausdruck auf den Hauptknopf; käme die Zeile erst mit
 * dem Grund, rutschte der Knopf unter dem Zeiger weg und der Klick ginge verloren (LLH-2423).
 */
export function UngewoehnlichZeile({ id, grund }: { id: string; grund: string | null }) {
  return (
    <div data-lfh="hinweis-zeile">
      <UngewoehnlichHinweis id={id}>{grund}</UngewoehnlichHinweis>
    </div>
  );
}

/**
 * Die Prüfung eines Ereignis-Zeitfelds für `ungewoehnlich.felder` (LLH-2468): eine Zeit mehr als
 * {@link ZUKUNFT_TOLERANZ_S} nach der Serveruhr ist ungewöhnlich, nicht verboten. Verträgt einen
 * fehlenden Wert.
 */
export function ereignisZukunft(wert: Dayjs | null | undefined): string | null {
  return zukunftGrund(wert ?? null, serverJetzt());
}

/** Knopftext: nach dem ersten Druck „Trotzdem <verb>“, sonst der übliche Text. */
export function trotzdemText(u: Pick<Ungewoehnlich, 'bereit'>, ueblich: string, verb: string) {
  return u.bereit ? `Trotzdem ${verb}` : ueblich;
}

/**
 * Der Grund am Feld in Achtung. Höflich (`role="status"`): er erscheint beim Tippen und unterbricht
 * den Vorleser nicht. Ohne Grund rendert er nichts. `data-ungewoehnlich` ist der Prüfgriff.
 */
export function UngewoehnlichHinweis({ id, children }: { id?: string; children?: ReactNode }) {
  const { rollen } = useRollen();
  if (children == null || children === false || children === '') return null;
  return (
    <div
      id={id}
      role="status"
      data-ungewoehnlich=""
      style={{ ...schriftStil('textKlein'), lineHeight: 1.5, color: rollen.achtungText }}
    >
      {children}
    </div>
  );
}

/**
 * Rückfrage am Ort für eine Handlung ohne Formular (Verpflegung: Zählen nach dem Ende des
 * Zeitfensters): der Grund als Satz in Achtung, der bestätigende Knopf mit benannter Handlung und,
 * wo es einen passenderen Weg gibt, dieser als zweiter Knopf. Nicht rot, kein Modal: die Seite
 * bleibt lesbar, und wer den Hinweis übersieht, kann nichts versehentlich auslösen.
 */
export function UngewoehnlichRueckfrage({
  grund,
  bestaetigen,
  onBestaetigen,
  weiterer,
}: {
  grund: ReactNode;
  /** Benannte Handlung, z. B. „Trotzdem zählen“. */
  bestaetigen: string;
  onBestaetigen: () => void;
  /** Der passendere Weg, z. B. „Ausgabe nachtragen“. */
  weiterer?: { text: string; onClick: () => void };
}) {
  const { token, rollen } = useRollen();
  return (
    <div
      role="group"
      aria-label="Rückfrage"
      data-lfh="ungewoehnlich-rueckfrage"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: token.marginXS,
        padding: token.paddingSM,
        background: rollen.achtungFlaeche,
        borderInlineStart: randkante(rollen.achtung),
      }}
    >
      <div
        {...stattKante('achtung')}
        style={{ ...schriftStil('text'), lineHeight: 1.5, color: rollen.text }}
      >
        {grund}
      </div>
      <Knopfreihe>
        <Button onClick={onBestaetigen}>{bestaetigen}</Button>
        {weiterer && <Button onClick={weiterer.onClick}>{weiterer.text}</Button>}
      </Knopfreihe>
    </div>
  );
}

export { ZUKUNFT_TOLERANZ_S, zukunftGrund } from '../anzeige/zukunftGrund';
export { UNGEWOEHNLICH_SPERRE_MS, setzeUngewoehnlichSperre } from './ungewoehnlichRiegel';
export { vorBeginnGrund } from '../anzeige/vorBeginnGrund';
