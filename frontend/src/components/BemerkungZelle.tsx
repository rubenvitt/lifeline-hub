import { IconStift } from '../icons';
import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Button, Typography } from 'antd';
import { OFFEN_LASSEN } from './InlineAngabe';
import { useRollen } from './instrument/rollenwerte';
import { useSeitenSperre } from './offeneBearbeitung';
import { useFokusRueckgabe } from './useFokusRueckgabe';
import { istZuLang, Zeichenzaehler } from './zeichenGrenze';

/**
 * Inline bearbeitbare Bemerkung — mit sichtbarer Affordanz im LEEREN Zustand (LFH-369 · B5i).
 *
 * Antds `Typography.Text editable` ließ bei leerem Wert nur das Stift-Icon übrig. Namenlos war
 * es nicht (antd setzt `aria-label` aus der Locale, mit `deDE` „Bearbeiten"), aber:
 *
 * 1. **Sichtbar stand keine Aufforderung**, nur ein Icon mit kleiner Trefffläche.
 * 2. **Der Name sagt nicht, WAS**: n Zeilen lieferten n gleichnamige Knöpfe. Deshalb trägt
 *    {@link BemerkungZelleProps.kennung} die Zeilenkennung in den Namen.
 * 3. **Die Affordanz war falsch herum verteilt**: der Lesezweig hatte ein „—", der Schreibzweig
 *    nichts.
 *
 * ── NUR FÜR OPTIONALE NOTIZEN ──────────────────────────────────────────────────────────
 *
 * `pages/gefahren/GefahrenPage.tsx` und `pages/lagekarte/Sidebar.tsx` benennen **Pflichtnamen**
 * um; ein „hinzufügen"-Platzhalter hätte dort keinen Zustand. Die Mechanik ist verschieden:
 * `Sidebar` verwirft eine leere Eingabe selbst, `GefahrenPage` fängt sie erst in der Anzeige ab
 * (`api/gefahren.ts`, `gefahrengebietName`). Sie bleiben draußen.
 *
 * {@link BemerkungZelleProps.bezeichnung} tauscht nur das Wort (etwa „Zustand hinzufügen" in
 * `personen/personenSpalten.tsx`), die Mechanik bleibt eine.
 *
 * ── WARUM EIN ECHTER `Button` ──────────────────────────────────────────────────────────
 *
 * Ein `Button` erbt seine Höhe vom `ConfigProvider`; ein gestyltes `<span onClick>` schuldete
 * die zwei Angaben eines handgebauten Bedienziels (LFH-365). `type="link"` macht ihn zum
 * Bedienziel in Blau, die TEXTfarbe kommt aus `rollen.bedienText` (siehe am Knopf).
 *
 * ── DER GEFÜLLTE WERT IST SELBST DAS ZIEL (LFH-650) ────────────────────────────────────
 *
 * Der Wert ist ein `Button type="text"` mit Stift-Icon: dieselbe Bauform wie der Platzhalter,
 * also dieselbe Höhe in beiden Zuständen (keine Zeile schrumpft nach dem Speichern) und die
 * ganze Zelle als Trefffläche. `text` statt `link`, weil der Wert Inhalt ist — blau läse er sich
 * als Verweis. Er darf umbrechen (`height: auto`) und schuldet damit die ZWEI Angaben eines
 * handgebauten Bedienziels: {@link wertKnopfStil}, rein und exportiert.
 *
 * Der zugängliche NAME bleibt die Aufforderung („Zustand zu R-042 bearbeiten"), der Wert wird
 * zur BESCHREIBUNG (`aria-describedby`) — ein `aria-label` verdeckte den Inhalt.
 */

/**
 * Stil des gefüllten Wertknopfs. Rein, damit die Zusicherung über zwei Dichtestufen ohne
 * Rendern prüfbar ist (Muster `bedienzielStil`): `minHeight` aus `controlHeight` trägt den
 * Boden, die Polsterung den Abstand des umbrechenden Textes zum Rand.
 */
export function wertKnopfStil(token: {
  controlHeight: number;
  paddingXS: number;
  paddingSM: number;
}): CSSProperties {
  return {
    height: 'auto',
    minHeight: token.controlHeight,
    // Beide Achsen gesetzt, sonst hinge die Inline-Polsterung an antds Knopfvorgabe statt an der
    // Stufe. Senkrecht zählt der 1-px-Rand des Knopfs (antds `lineWidth`) zur Polsterung: eine
    // Zeile (21,5 px) hält so in `kompakt` die Stufe von 30 px, mit vollem `paddingXS` des Rasters
    // (4 px, LLH-1809) stand sie bei 31,5 (`e2e/inline-angabe-dichte.spec.ts`).
    paddingBlock: token.paddingXS - 1,
    paddingInline: token.paddingSM,
    maxWidth: '100%',
    whiteSpace: 'normal',
    textAlign: 'start',
    // Der Text beginnt links wie jede andere Zelle; antd zentriert Knopfinhalt.
    justifyContent: 'flex-start',
    overflowWrap: 'anywhere',
  };
}

interface BemerkungZelleProps {
  /**
   * Aktueller Wert. `null`/`undefined`/`''` = leer, dann erscheint der Platzhalter. `undefined`
   * kommt aus dem Wire (`bemerkung?: string | null`); für die Anzeige ist beides dasselbe Nichts.
   */
  wert: string | null | undefined;
  /** Ohne Schreibrecht bleibt die Zelle reine Anzeige. */
  darfSchreiben: boolean;
  /**
   * Übernahme des neuen Wertes. Absichtlich NUR der Wert: die Aufrufer schließen über ihre eigene
   * Kennung und Mutation.
   *
   * Liefert er eine Zusage (`mutateAsync`), WARTET die Zelle (LFH-1077, design.md D3): das Feld
   * bleibt mit dem Wortlaut offen, bis sie erfüllt ist; bei Ablehnung bleibt es stehen, den Grund
   * zeigt der Aufrufer an der Zeile. Solange sie aussteht, ist das Feld nur lesbar, sendet ein
   * weiteres Verlassen nichts und Escape bricht nicht ab. Den abgelehnten Wortlaut schickt nur
   * Enter erneut, nicht das Verlassen.
   *
   * `kontext.beimOeffnen` ist der Wert beim Öffnen des Felds (`null` = leer), wie bei
   * `InlineAngabe`: der Aufrufer schickt ihn als Altwert des Feld-CAS (LLH-1945).
   * Erfüllt die Zusage mit `OFFEN_LASSEN`, bleibt das Feld mit dem Entwurf offen.
   */
  onSpeichern: (wert: string, kontext: { beimOeffnen: string | null }) => void | Promise<unknown>;
  /**
   * Das Feld öffnet. Für Aufrufer, die den Wert beim Öffnen selbst festhalten (LLH-1945); sonst
   * reicht `kontext.beimOeffnen` an `onSpeichern`.
   */
  onOeffnen?: () => void;
  /**
   * Menschenlesbare Zeilenkennung (Funkrufname, Name, Bezeichnung) für den zugänglichen Namen —
   * sonst liefern n Zeilen n gleichnamige Knöpfe. Optional für den Einzelgebrauch außerhalb einer
   * Liste.
   */
  kennung?: string;
  /**
   * Das Wort für das Feld in Platzhalter und zugänglichem Namen („Zustand hinzufügen",
   * „Zustand zu R-042 bearbeiten"). Vorgabe „Bemerkung".
   */
  bezeichnung?: string;
  /**
   * Ein Schreibvorgang läuft (LFH-650). Der Aufrufer reicht dann den NEUEN Wert als `wert`; die
   * Zelle zeigt ihn sofort mit Ladeanzeige statt des alten Stands.
   */
  laeuft?: boolean;
  /**
   * Zeichengrenze des Servers (`api/eingabegrenzen.ts`, LLH-1067). Das Feld zählt wie
   * `zeichenGrenze` („n / max“ ab 80 %, darüber „· zu lang“) und kürzt nie; ein zu langer
   * Wortlaut geht weder mit Enter noch beim Verlassen hinaus ({@link istZuLang}), das Feld bleibt
   * mit dem vollen Text offen. Antds `editable` kennt kein `count`, der Zähler steht deshalb unter
   * dem Feld. Ohne Angabe keine Grenze.
   */
  max?: number;
  /**
   * Sperrgrund in wenigen Wörtern (LLH-1103, design.md D8: „Zustand / Verdacht“ ohne Netz). Er
   * steht sichtbar am Feld (`frontend/AGENTS.md`, „Texte: zeigen statt erklären“), die Knöpfe sind
   * gesperrt und verweisen per `aria-describedby` darauf. Ein schon offenes Feld behält seinen
   * Entwurf und sendet weder mit Enter noch beim Verlassen, bis die Sperre fällt — nichts geht
   * still verloren, nichts wird still nachgeholt.
   *
   * Steht der Grund schon an anderer Stelle sichtbar, nennt `{ beschreibungId }` dessen Element
   * (wie bei `InlineAngabe`): gesperrt, Verweis per `aria-describedby`, keine eigene Zeile. So
   * sperrt auch die Grundzeile einer Listenseite (`OffeneBearbeitungGrundZeile`, LLH-1480) die
   * Bemerkungen, solange eine Inline-Angabe der Seite einen Entwurf hat; ein eigenes `gesperrt`
   * geht vor.
   */
  gesperrt?: string | { beschreibungId: string };
  /**
   * Der gefüllte Wert in EINER Zeile mit Auslassung (LLH-2420: „Zustand / Verdacht“ in der Liste
   * der Betroffenen); den ganzen Text tragen Titel und Beschreibung des Knopfs.
   */
  einzeilig?: boolean;
}

/**
 * Ein Wert in einer Zeile mit Auslassung. `width: 0` mit `minWidth: 100%`: der Text trägt nichts
 * zur Breite seines Behälters bei (eine Tabellenspalte wüchse sonst auf die ganze Zeile) und füllt
 * ihn trotzdem aus.
 */
export const EINZEILIG_STIL: CSSProperties = {
  display: 'block',
  width: 0,
  minWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

/** Dasselbe im Wertknopf (Flex): der Text nimmt den Rest neben dem Stift. */
const EINZEILIG_IM_KNOPF: CSSProperties = {
  flex: '1 1 0',
  width: 0,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  textAlign: 'start',
};

/** Wortlaut an EINER Stelle — Seiten und Tests greifen denselben Namen.
 *  Entspricht dem Platzhalter mit der Vorgabe-`bezeichnung` (Test pinnt die Gleichheit). */
export const BEMERKUNG_HINZUFUEGEN = 'Bemerkung hinzufügen';

export function BemerkungZelle({
  wert,
  darfSchreiben,
  onSpeichern,
  onOeffnen,
  kennung,
  bezeichnung = 'Bemerkung',
  laeuft = false,
  max,
  einzeilig = false,
  gesperrt,
}: BemerkungZelleProps) {
  const [bearbeitet, setBearbeitet] = useState(false);
  const { token, rollen } = useRollen();
  const wertId = useId();
  const sperrId = useId();
  const seitenSperre = useSeitenSperre();
  const sperre = gesperrt || seitenSperre;
  /** Ein leerer Grund sperrt nicht: gesperrt heißt immer mit sichtbarem Grund. */
  const isGesperrt = Boolean(sperre);
  /** Der Grund steht hier (Text) oder an anderer Stelle (Kennung seines Elements). */
  const sperrText = typeof sperre === 'string' ? sperre : undefined;
  const sperrBeschreibung = typeof sperre === 'object' ? sperre.beschreibungId : sperrId;
  const knopfRef = useFokusRueckgabe(bearbeitet);
  // Ref, weil Enter und das folgende Verlassen im selben Zug ankommen.
  const sendetRef = useRef(false);
  // Ref für den Riegel, Zustand für die Anzeige: Sperre und `aria-busy` brauchen einen Render.
  const [sendet, setSendet] = useState(false);
  // Abgelehnter Wortlaut (LFH-1077): das Verlassen schickt ihn nicht noch einmal, Enter schon.
  const abgelehntRef = useRef<string | null>(null);
  // Von `onChange` zurückgehaltener Wortlaut, den ein folgendes `onEnd` (Enter) doch schickt.
  const zurueckRef = useRef<string | null>(null);
  const huelleRef = useRef<HTMLDivElement>(null);
  // Der getippte Wortlaut für Zähler und Sperre; antds `editable` meldet ihn erst beim Übernehmen.
  const [entwurf, setEntwurf] = useState('');
  // Der Wert beim Öffnen (Feld-CAS, LLH-1945), fest bis zum nächsten Öffnen; leer ist `null`.
  const beimOeffnenRef = useRef<string | null>(wert || null);
  const zuLang = max != null && istZuLang(entwurf, max);
  const gefuellt = !!wert;

  // Solange gesendet wird, ist das Feld nur lesbar: sonst ginge Getipptes verloren (ein zweites
  // Enter liefe in den Riegel, beim Erfolg schlösse das Feld). `readOnly` statt `disabled`, damit
  // der Fokus bleibt; antds `editable` reicht das Attribut nicht durch.
  useLayoutEffect(() => {
    const feld = huelleRef.current?.querySelector('textarea');
    if (feld) feld.readOnly = sendet;
  }, [sendet, bearbeitet]);

  // Überlänge am Feld selbst angesagt; antd reicht `aria-invalid` nicht durch. Ebenso der
  // Sperrgrund als Beschreibung des offenen Felds.
  useLayoutEffect(() => {
    const feld = huelleRef.current?.querySelector('textarea');
    if (!feld) return;
    if (zuLang) feld.setAttribute('aria-invalid', 'true');
    else feld.removeAttribute('aria-invalid');
    if (isGesperrt) feld.setAttribute('aria-describedby', sperrBeschreibung);
    else feld.removeAttribute('aria-describedby');
  }, [zuLang, bearbeitet, isGesperrt, sperrBeschreibung]);

  const sperrHinweis = sperrText ? (
    <div id={sperrId} style={{ color: rollen.text2 }}>
      {sperrText}
    </div>
  ) : null;

  const oeffnen = () => {
    onOeffnen?.();
    beimOeffnenRef.current = wert || null;
    setEntwurf(wert ?? '');
    setBearbeitet(true);
  };

  /**
   * Lesezweig bei „—": ohne Schreibrecht gibt es keine Aktion, eine Aufforderung liefe ins Leere.
   * Konsistent ist die **Bedeutung** des Leerzustands, nicht der Wortlaut.
   *
   * Gleiche Zeilenhöhe ZWISCHEN Lese- und Schreibzweig ist NICHT zugesichert (blanker Text gegen
   * `Button`). INNERHALB des Schreibzweigs sind leer und gefüllt gleich hoch
   * (`e2e/gate3-trefflaeche.spec.ts`).
   */
  if (!darfSchreiben) {
    if (einzeilig && wert) {
      return (
        <span title={wert} style={EINZEILIG_STIL}>
          {wert}
        </span>
      );
    }
    return <>{wert || '—'}</>;
  }

  if (!bearbeitet && !gefuellt) {
    return (
      <>
        <Button
          ref={knopfRef}
          type="link"
          loading={laeuft}
          disabled={isGesperrt}
          aria-describedby={isGesperrt ? sperrBeschreibung : undefined}
          // `bedienText`, die Rolle für blauen TEXT; seit LFH-652 wertgleich mit antds `colorLink`.
          // Gemessen in `e2e/betroffene-kontrast.spec.ts`.
          // Einzeilig (Liste) füllt der Knopf die Zelle und endet mit „…“, statt die Spalte zu
          // weiten (LLH-2420, B3).
          style={{
            color: rollen.bedienText,
            ...(einzeilig && { display: 'flex', width: '100%', paddingInline: 0 }),
          }}
          // Sichtbar bleibt der kurze Text, der Name trägt die Zeile — sonst wird die Spalte
          // so breit wie die längste Kennung.
          aria-label={
            kennung
              ? `${bezeichnung} zu ${kennung} hinzufügen`
              : einzeilig
                ? `${bezeichnung} hinzufügen`
                : undefined
          }
          onClick={oeffnen}
        >
          {einzeilig ? (
            // Neu mit „+“ wie die Zeile „Ohne Angabe“ der Personenseite (LLH-2420, B4).
            <span style={EINZEILIG_IM_KNOPF}>{`+ ${bezeichnung}`}</span>
          ) : (
            `${bezeichnung} hinzufügen`
          )}
        </Button>
        {sperrHinweis}
      </>
    );
  }

  if (!bearbeitet) {
    return (
      <>
        <Button
          ref={knopfRef}
          type="text"
          disabled={isGesperrt}
          // `loading` sperrt den zweiten Klick, solange der erste schreibt, und ersetzt das Stift-Icon
          // durch antds Ladeanzeige.
          loading={laeuft}
          aria-label={
            kennung ? `${bezeichnung} zu ${kennung} bearbeiten` : `${bezeichnung} bearbeiten`
          }
          aria-describedby={isGesperrt ? `${wertId} ${sperrBeschreibung}` : wertId}
          // Der Wert ist Inhalt und schreibt in der Textfarbe: Textknöpfe schreiben seit LLH-2401 in
          // `bedienText`, blau läse sich der Wert als Verweis (siehe Dateikopf). Gesperrt behält antds
          // Sperrfarbe.
          title={einzeilig ? (wert ?? undefined) : undefined}
          style={{
            ...wertKnopfStil(token),
            ...(isGesperrt ? {} : { color: rollen.text }),
            // Einzeilig ohne Innenabstand: die Zelle hat ihren eigenen, der Text bekommt die Breite.
            ...(einzeilig ? { width: '100%', whiteSpace: 'nowrap', paddingInline: 0 } : {}),
          }}
          onClick={oeffnen}
        >
          <span id={wertId} style={einzeilig ? EINZEILIG_IM_KNOPF : undefined}>
            {wert}
          </span>
          {/* Icon ohne eigenes Vorleseziel: das Icon des Satzes ist selbst `aria-hidden`
            (LFH-595), die Hülle bleibt als zweite Sicherung (früher: antds `role="img"` „edit"). */}
          {!laeuft && (
            <span aria-hidden="true" style={{ color: token.colorTextSecondary }}>
              <IconStift />
            </span>
          )}
        </Button>
        {sperrHinweis}
      </>
    );
  }

  const schliessen = () => {
    abgelehntRef.current = null;
    setBearbeitet(false);
  };

  const senden = (val: string) => {
    zurueckRef.current = null;
    // Gesperrt: nichts geht hinaus, das Feld bleibt mit dem Entwurf offen (LLH-1103, design.md
    // D8). Bis LLH-1950 pausierte die Mutation sonst und holte nach der Rückkehr still nach.
    if (isGesperrt) return;
    // Über der Grenze geht nichts hinaus, der Server lehnte mit 400 ab; das Feld bleibt offen.
    if (max != null && istZuLang(val, max)) return;
    // antd vergleicht NICHT — `onChange` feuert beim Verlassen unbedingt. Ohne diesen Riegel kostete
    // ein Fehlklick ein PATCH samt Invalidierung und Live-Ereignis.
    const ergebnis =
      val !== (wert ?? '') ? onSpeichern(val, { beimOeffnen: beimOeffnenRef.current }) : undefined;
    if (!(ergebnis instanceof Promise)) {
      schliessen();
      return;
    }
    sendetRef.current = true;
    setSendet(true);
    ergebnis.then(
      (antwort) => {
        sendetRef.current = false;
        setSendet(false);
        // Rückfrage mit Escape geschlossen (`useFeldKonflikt`, LLH-1945): nichts gespeichert, das
        // Feld bleibt mit dem Entwurf offen; wie nach einer Ablehnung schickt nur Enter erneut.
        if (antwort === OFFEN_LASSEN) abgelehntRef.current = val;
        else schliessen();
      },
      () => {
        // Abgelehnt: Feld und Wortlaut bleiben, der Grund steht an der Zeile.
        sendetRef.current = false;
        setSendet(false);
        abgelehntRef.current = val;
      },
    );
  };

  return (
    // `aria-busy` an der Hülle, `readOnly` am Feld (Effekt oben): antd reicht keines davon durch.
    <div
      ref={huelleRef}
      aria-busy={sendet || undefined}
      // Eingaben im Feld laufen hier vorbei: Zähler und Sperre brauchen den Wortlaut beim Tippen.
      onInput={(e) => {
        const ziel = e.target;
        if (ziel instanceof HTMLTextAreaElement) setEntwurf(ziel.value);
      }}
    >
      <Typography.Text
        editable={{
          // `editing` KONTROLLIERT und hier immer an: außerhalb der Bearbeitung trägt einer der
          // beiden Knöpfe oben, `Typography` steht nur für das Eingabefeld im Baum.
          editing: true,
          onChange: (val) => {
            if (sendetRef.current) return;
            // Enter und Verlassen rufen beide hierher. Den abgelehnten Wortlaut hält dieser Zweig
            // zurück; nur Enter (`onEnd`, gleich danach) schickt ihn erneut.
            if (val === abgelehntRef.current) {
              zurueckRef.current = val;
              return;
            }
            senden(val);
          },
          onEnd: () => {
            if (zurueckRef.current !== null) senden(zurueckRef.current);
          },
          onCancel: () => {
            if (!sendetRef.current) schliessen();
          },
        }}
      >
        {wert ?? ''}
      </Typography.Text>
      {max != null && <Zeichenzaehler wert={entwurf} max={max} />}
      {sperrHinweis}
    </div>
  );
}
