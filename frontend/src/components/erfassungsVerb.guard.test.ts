/**
 * Sendeverb-Wächter (LLH-1766, Regel: `frontend/AGENTS.md`, „Erfassungs-Norm“, „Ein
 * Sendeverb.“): der Sendeknopf einer Erfassung heißt „Erfassen“, beim Neuanlegen von Struktur
 * „Anlegen“, beim Bearbeiten „Speichern“; Fachhandlungen und Aktionen an bestehenden Datensätzen
 * behalten ihr Verb, weil der Knopf ihre Folge nennt. Ein neues Verb braucht einen Eintrag in
 * {@link ERLAUBT} mit Grund.
 *
 * ── Was dieser Wächter sieht ────────────────────────────────────────────────────
 * In jeder Quelldatei außer Tests die Zeichenketten im Wert von `erfassenText` und `knopfText`, als
 * Prop (`=`) oder als Objekteigenschaft (`:`), direkt oder in einem `{…}`-Ausdruck (etwa einer
 * Bedingung aus zwei Texten); bei einem Template den festen Anfang vor dem ersten `${`. Erlaubt ist ein
 * Text, der einem Eintrag gleicht oder mit „‹Eintrag› “ beginnt („Erfassen als 14:20“).
 *
 * ── Was er NICHT sieht ──────────────────────────────────────────────────────────
 * Werte aus Bezeichnern (`wort.knopf`), Knopftexte als Kind eines `<Button>` (die Erfassungen mit eigenem Knopf hält je ein
 * Komponententest fest: ETB, „/person“, Infotelefon, Chat, Gerät-Meldung, Patient-Notiz), `okText`
 * handgebauter Dialoge und ob „Speichern“ wirklich nur beim Bearbeiten steht.
 */
import { describe, expect, it } from 'vitest';

const dateien = import.meta.glob('/src/**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const quellen = Object.entries(dateien).filter(([pfad]) => !/\.test\.tsx$/.test(pfad));

const ERLAUBT: readonly string[] = [
  // Die drei Grundverben (R2.1, R2.2).
  'Erfassen',
  'Anlegen',
  'Speichern',
  // Formen desselben Verbs mit fester Bedeutung.
  'Berichtigung erfassen',
  'Berichtigung speichern',
  'Änderung speichern',
  'Verbleib speichern',
  'Entwurf anlegen',
  // Fachhandlungen: der Knopf nennt ihre Folge (R2.3).
  'Auftrag erteilen',
  'Entlassen',
  'Disponieren',
  'Registrieren',
  'Zuordnen',
  // Sprechgruppe entfernen (LLH-2413): der Knopf nennt die Folge, mit und ohne Lösen der Zuordnungen.
  'Entfernen',
  'Lösen und entfernen',
  'Als weiteren Posten zuordnen',
  'Zuweisen',
  'Melden',
  'Einheit bilden',
  'Bilden',
  'Ablegen',
  // Dokumenten-Eingang (LLH-2292): die Mitarbeit legt eine Datei vor die Ablage, der Knopf nennt
  // die Folge wie „Ablegen“.
  'In den Eingang legen',
  'Heraufstufen',
  'Koppeln',
  'Eintragen',
  'Einrichten',
  'Ausgeben',
  // Helfer-App: gibt einen Einladungscode aus, wie „Koppeln“ beim Gerät.
  'Einladen',
  // Instanzkopplung: stellt einen Kopplungscode für die genannte Adresse aus (LLH-2233), wie
  // der Knopf „Code ausstellen“ der Seite.
  'Ausstellen',
  'Sichern',
  'Nachtragen',
  'Blöcke erzeugen',
  'Übernehmen',
  'Weiteren Posten übernehmen',
  'Eintreffen buchen',
  // Nachforderung (LLH-2296): meldet das Eintreffen und übernimmt in einem Schritt, wie der
  // gleichnamige Knopf der Karte.
  'Eintreffen melden',
  'Unangemeldet buchen',
  'Aufnehmen',
  'Zählen',
  'Weiter',
  // Baustein einsetzen (LLH-2010): füllt den ETB-Text, speichert noch nichts.
  'Einsetzen',
  // Mail an gewählte Stellen (LLH-2093): der Knopf nennt die Handlung, nicht „Erfassen“; er
  // erfasst keinen Datensatz, sondern legt Versände im Ausgangskorb an.
  'Senden',
  // Aktionen an bestehenden Datensätzen, keine Erfassungen.
  'Abschließen',
  'Abziehen',
  'Anlass festlegen',
  'Aufteilen',
  'Berichtigen',
  'Bestätigen',
  'Download starten',
  'Einsatz abschließen',
  'Einsatz schwärzen lassen',
  'Einsatz wieder öffnen',
  'Einspielen',
  'Frist aufheben',
  'Frist setzen',
  'Führung übernehmen',
  'Führung zurückholen',
  'Haushalt abmelden',
  'Haushalt ändern',
  'Hierher',
  'Passwort ändern',
  // LLH-2174: startet die Geräte-Abfrage des Passkeys (Fingerabdruck, Gesicht, PIN); Spec und
  // Anwenderkapitel nennen den Knopf so.
  'Passkey anlegen',
  'Person abmelden',
  'Person schwärzen lassen',
  'Prüfen',
  'Schicht beginnen',
  'Stelle schließen',
  'Streichen',
  'Transport festlegen',
  // LLH-2489: gibt einem gleichnamigen Konto am ELW einen neuen Benutzernamen.
  'Umbenennen',
  'Verlängern',
  'Verlegen',
  // LLH-2411: macht einen bestehenden Auftrag zum Bezug einer Meldung, erteilt keinen neuen.
  'Verknüpfen',
  'Vollziehen',
  'Vollzogen',
  'Wiederherstellen',
];

const WERT =
  /\b(?:erfassenText|knopfText)(?:=|:\s*)("[^"]*"|'(?:[^'\\]|\\.)*'|`[^`]*`|\{(?:[^{}]|\{[^{}]*\})*\})/g;
// Bei einem Template zählt der feste Anfang vor dem ersten `${`.
const TEXT = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\$]|\\.|\$(?!\{))*)(?:\$\{[^`]*)?`/g;

function istErlaubt(text: string): boolean {
  return ERLAUBT.some((e) => text === e || text.startsWith(`${e} `));
}

/** Knopftexte einer Quelle, die kein erlaubtes Verb tragen. */
export function verbVerstoesse(inhalt: string): string[] {
  return Array.from(inhalt.matchAll(WERT), (m) => m[1])
    .flatMap((wert) => Array.from(wert.matchAll(TEXT), (t) => (t[1] ?? t[2] ?? t[3] ?? '').trim()))
    .filter((text) => /^[A-ZÄÖÜ]/.test(text) && !istErlaubt(text));
}

describe('Ein Sendeverb (LLH-1766)', () => {
  it('erkennt Verb mit Objekt und fremde Verben (Gegenprobe)', () => {
    expect(verbVerstoesse('erfassenText="Meldung erfassen"')).toEqual(['Meldung erfassen']);
    expect(verbVerstoesse("knopfText={'Hinzufügen'}")).toEqual(['Hinzufügen']);
    expect(verbVerstoesse("erfassenText={neu ? 'Anlegen' : 'Absetzen'}")).toEqual(['Absetzen']);
    expect(verbVerstoesse("{ erfassenText: 'Meldung erfassen' }")).toEqual(['Meldung erfassen']);
    expect(verbVerstoesse("knopfText: 'Status anlegen',")).toEqual(['Status anlegen']);
    expect(verbVerstoesse('erfassenText={`Meldung erfassen ${x}`}')).toEqual(['Meldung erfassen']);
    expect(verbVerstoesse('erfassenText="Erfassen"')).toEqual([]);
    expect(verbVerstoesse('erfassenText={`Erfassen als ${zeit}`}')).toEqual([]);
    expect(verbVerstoesse('erfassenText="Anlegen und Code zeigen"')).toEqual([]);
  });

  it('jeder Sendeknopf der Hülle trägt ein erlaubtes Verb', () => {
    const verstoesse = quellen.flatMap(([pfad, inhalt]) =>
      verbVerstoesse(inhalt).map((v) => `${pfad}: ${v}`),
    );
    expect(verstoesse).toEqual([]);
  });
});
