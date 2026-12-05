import { useState, type ReactNode } from 'react';
import { Button } from 'antd';
import { Knopfreihe, schriftStil, useRollen } from './instrument';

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
  const grund = pruefe(wert);
  const bereit = grund !== null && angefragt !== null && gleich(angefragt.wert, wert);
  return {
    grund,
    bereit,
    vorAbsenden: (...args: [T?]) => {
      const w = (args.length > 0 ? args[0] : wert) as T;
      if (pruefe(w) === null) return true;
      if (angefragt !== null && gleich(angefragt.wert, w)) return true;
      setAngefragt({ wert: w });
      return false;
    },
    zuruecksetzen: () => setAngefragt(null),
  };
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
        borderInlineStart: `3px solid ${rollen.achtung}`,
      }}
    >
      <div style={{ ...schriftStil('text'), lineHeight: 1.5, color: rollen.text }}>{grund}</div>
      <Knopfreihe>
        <Button onClick={onBestaetigen}>{bestaetigen}</Button>
        {weiterer && <Button onClick={weiterer.onClick}>{weiterer.text}</Button>}
      </Knopfreihe>
    </div>
  );
}

export { ZUKUNFT_TOLERANZ_S, zukunftGrund } from '../anzeige/zukunftGrund';
export { vorBeginnGrund } from '../anzeige/vorBeginnGrund';
