import { Alert, Flex, theme, Typography } from 'antd';
import type { ReactNode } from 'react';
import { AusgangUnbekannt, fehlerText as apiFehlerText } from '../api/client';
import { useRuhigeGestalt } from '../einsatz/neuerRahmen';
import Stapel from './instrument/Stapel';
import { Status } from './instrument/Status';

/**
 * Persistenter Speicher-Fehler und Rechte-Hinweis „Nur Ansicht · Grund“ (LFH-345 · C10, LFH-1078).
 *
 * ── Warum nicht der Toast ──────────────────────────────────────────────────────
 * Ein Toast ist nach rund drei Sekunden weg, das ausgefüllte Formular steht unverändert da und
 * wirkt gespeichert. Der Fehlerzustand gehört deshalb an die SEITE (`mutation.error`). Der
 * ERFOLG bleibt beim Toast: er quittiert eine abgeschlossene Handlung.
 *
 * Der Alert verschwindet beim nächsten Absenden von selbst (react-query räumt `error` beim
 * Übergang nach `pending`) — die zweite Hälfte der Zusicherung, mitgetestet.
 *
 * `fehlerText` ist rein und exportiert, damit die Fallunterscheidung ohne Render prüfbar ist.
 * „Ohne Fehler NICHTS" ist die Aussage, die ein Primitiv auffliegen lässt, das immer einen Text
 * liefert. Den Wortlaut nimmt sie aus `api/client.fehlerText`, damit Netzfehler („nicht
 * abgeschickt“) und unklarer Ausgang („ist unklar“) am Ort so heißen wie vorher im Toast
 * (LFH-1077); nur ein fremder Fehler bekommt den Rückfalltext.
 */
export function fehlerText(fehler: unknown, fallback = 'Speichern fehlgeschlagen'): string | null {
  return fehler == null ? null : apiFehlerText(fehler, fallback);
}

interface SpeicherFehlerProps {
  /** `mutation.error` — react-query hält ihn bis zum nächsten `mutate()`. */
  fehler: unknown;
  /**
   * Überschrift; Vorgabe „Nicht gespeichert". Bei unklarem Ausgang ({@link AusgangUnbekannt})
   * weicht das Ende („nicht angelegt“, „fehlgeschlagen“) {@link TITEL_UNKLAR}, siehe
   * {@link speicherFehlerTitel} (LLH-2696).
   */
  titel?: string;
  /**
   * Text für einen Fehler, der keine `ApiError` ist (Netz, Programmfehler); Vorgabe
   * „Speichern fehlgeschlagen" wie in {@link fehlerText}. Für Seiten, deren Vorgang kein
   * Speichern ist (etwa Import/Entfernen der Demo-Daten).
   */
  fallback?: string;
}

/** Überschrift eines Speicherfehlers mit unklarem Ausgang (LLH-2696). */
export const TITEL_UNKLAR = 'Ausgang unklar';

/** Schluss einer Fehlerüberschrift, der behauptet, die Aktion sei nicht geschehen. */
const ENDE_GESCHEITERT = /\s*(?:\bnicht\s+\S+|\bfehlgeschlagen|\bgescheitert)$/i;

/**
 * Die Überschrift zum Fehler. Bei unklarem Ausgang widerspräche „Erinnerung nicht angelegt“ dem
 * Text „ob die Aktion angekommen ist, ist unklar“: Der Gegenstand bleibt, das Ende wird
 * „Ausgang unklar“ („Erinnerung: Ausgang unklar“). Ein Titel, der „unklar“ selbst nennt, bleibt
 * (LLH-2696).
 */
export function speicherFehlerTitel(fehler: unknown, titel = 'Nicht gespeichert'): string {
  if (!(fehler instanceof AusgangUnbekannt) || /unklar$/i.test(titel)) return titel;
  const gegenstand = titel.replace(ENDE_GESCHEITERT, '').trim();
  return gegenstand && gegenstand !== titel ? `${gegenstand}: ${TITEL_UNKLAR}` : TITEL_UNKLAR;
}

export function SpeicherFehler({ fehler, titel, fallback }: SpeicherFehlerProps) {
  const text = fehlerText(fehler, fallback);
  if (text === null) return null;
  return (
    <Alert type="error" showIcon title={speicherFehlerTitel(fehler, titel)} description={text} />
  );
}

interface RechteHinweisProps {
  /** Grund in wenigen Wörtern („Einsatz abgeschlossen“), aus `components/nurAnsicht.ts`. */
  text: string;
  /** Nur bei FEHLENDER Berechtigung sichtbar. */
  sichtbar: boolean;
  /**
   * Was fehlt, wenn nicht die ganze Fläche nur zu lesen ist (LLH-1036 D5: „Ohne Besatzung ·
   * Modul Personal gesperrt“). Vorgabe „Nur Ansicht“.
   */
  marke?: string;
}

/**
 * Nennt eine fehlende Berechtigung, statt sie stumm auszugrauen (M16). „Ausgegraut“ allein ist
 * eine Ein-Kanal-Aussage (WCAG 1.4.1) und nennt keinen Grund. Hier steht der Grund über einem
 * ganzen Block, nicht je Zeile.
 *
 * Eine Zeile „Nur Ansicht · Grund“, kein Kasten mit Satz (LFH-1078): dass Werte nur zu lesen
 * sind, zeigen die gesperrten Knöpfe; der Grund bleibt ohne Hover lesbar. Das Leerzeichen
 * zwischen Marke und Grund rendert im Flex nicht, trennt aber für Screenreader und `textContent`.
 */
export function RechteHinweis({ text, sichtbar, marke = 'Nur Ansicht' }: RechteHinweisProps) {
  const { token } = theme.useToken();
  if (!sichtbar) return null;
  return (
    <Flex role="status" align="center" wrap gap={token.marginXS} data-lfh="rechte-hinweis">
      <Status groesse="klein" ton="neutral" wort={marke} />{' '}
      <Typography.Text type="secondary">{text}</Typography.Text>
    </Flex>
  );
}

interface SeitenHinweiseProps {
  /** `mutation.error`; mehrere Mutationen einer Seite werden mit `??` verkettet. */
  fehler?: unknown;
  /** Grund der fehlenden Berechtigung (`components/nurAnsicht.ts`); ohne Text kein Hinweis. */
  rechteText?: string;
  /** Nur bei FEHLENDER Berechtigung. */
  rechteFehlt?: boolean;
  /** Siehe {@link RechteHinweisProps.marke}: wenn nur ein Teil der Seite zu lesen ist. */
  rechteMarke?: string;
  fehlerTitel?: string;
  /** Siehe {@link SpeicherFehlerProps.fallback}. */
  fehlerFallback?: string;
}

/**
 * Beide Hinweise für EINEN Slot (`AdminPage`/`EinsatzSeite` haben genau einen `hinweis`); der
 * Abstand zwischen den Alerts steht an einer Stelle.
 *
 * Das `null` im Leerfall spart den Slot **nicht** ein: `<SeitenHinweise/>` ist als JSX-Element
 * immer truthy, die Hüllen rendern ihr `<div>` ohnehin. Sichtbar bleibt nichts, weil ein leeres
 * `<div>` kollabiert. Wer hier einen festen Abstand hineinschreibt, fasst die Hülle mit an.
 */
export function SeitenHinweise({
  fehler,
  rechteText,
  rechteFehlt = false,
  rechteMarke,
  fehlerTitel,
  fehlerFallback,
}: SeitenHinweiseProps) {
  const zeigtRecht = rechteFehlt && rechteText != null;
  const zeigtFehler = fehlerText(fehler) !== null;
  if (!zeigtRecht && !zeigtFehler) return null;
  return (
    <Stapel abstand="sm">
      {zeigtRecht && <RechteHinweis sichtbar text={rechteText} marke={rechteMarke} />}
      <SpeicherFehler fehler={fehler} titel={fehlerTitel} fallback={fehlerFallback} />
    </Stapel>
  );
}

interface ZeilenFehlerProps {
  /** Nur der Fehler DIESER Zeile, aus `components/useZeilenFehler.ts`. */
  fehler: unknown;
  /** Siehe {@link SpeicherFehlerProps.fallback}. */
  fallback?: string;
  /**
   * Kennung der Zeile, wenn der Grund nicht an ihr steht (Block über Liste oder Fläche). Sie steht
   * in derselben Meldung, sonst läse ein Screenreader den Grund ohne die Zeile.
   */
  kennung?: ReactNode;
}

/**
 * Grund einer abgelehnten Zeilenaktion an der Zeile selbst (LFH-1077, `frontend/AGENTS.md`,
 * „Rückwege und Fehler“): eine Zeile Text statt Alert, damit die Liste nicht springt. `data-fehler`
 * ist der Prüfgriff, wie an den Modul-Zeilen der Einstellungen.
 */
export function ZeilenFehler({ fehler, fallback, kennung }: ZeilenFehlerProps) {
  const isRuhig = useRuhigeGestalt();
  const text = fehlerText(fehler, fallback);
  if (text === null) return null;
  return (
    <Typography.Text type="danger" role="alert" data-fehler="true">
      {kennung != null && (
        <Typography.Text>
          {kennung}
          {isRuhig ? ': ' : ' · '}
        </Typography.Text>
      )}
      {text}
    </Typography.Text>
  );
}
