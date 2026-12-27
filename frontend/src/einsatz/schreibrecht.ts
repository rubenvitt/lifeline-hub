import type {
  BenutzerAnzeige,
  EinsatzAnzeige,
  MeAntwort,
  Meldung,
  ModulFreigaben,
} from '../api/types';
import { alsBackendZeit, alsZeitpunkt } from '../anzeige/zeitEingabe';
import { istModulAusblendbar, istSprungGesperrt, type ModulKey } from './modulRegistry';
import { modulRecht, type EinsatzRecht, type RechtSchluessel } from './rechte';

/**
 * Zentrale Quelle für die Einsatz-Schreibrecht-Regel „darf der aktuelle Benutzer in diesem
 * Einsatz schreiben?". Reine Funktionen; `schreibrecht.guard.test.ts` verbietet Vergleiche auf
 * `meine_rolle` und `einsatz_rolle` außerhalb dieser Datei.
 *
 * Rechte statt Rollen (LLH-2282, Entwurf
 * `docs/superpowers/specs/2026-12-07-ryz4tkb6-rechtematrix-einsatzrollen-design.md`, §10): jede
 * Regel fragt `meine_rechte` des Einsatzkopfs, die der Server vervollständigt schickt (bei einer
 * Person die Rechte der Mitgliedschaft, bei einem Gerät die seiner Ansicht). `meine_rolle` ist nur
 * noch die Grundstufe für die Anzeige. Modulrechte haben drei Stufen (`read` lesen, LLH-2526;
 * `record` erfassen; `write` schreiben); jede höhere schließt die niedrigeren ein, auch wenn die
 * Menge sie nicht nennt. Die Modul-Regeln nehmen das Modul als Pflichtparameter (der Compiler findet jede
 * Aufrufstelle); `null` heißt „in irgendeinem Modul“ wie das Gate ohne Modul des Servers
 * (Kopfdaten, Anhänge).
 *
 * Zwei Achsen, strikt getrennt: die Einsatz-Funktionen kennen NUR `status`, `meine_rechte` und
 * System-`admin`. Objekt-Gates (`br.status`, `istEntwurf`, `quittiert_at` …) bleiben am
 * Aufrufort und werden dort mit `lokal && darfImEinsatzSchreiben(...)` verknüpft. Die ORG-Achse
 * (`darfVerwaltung`) steht am Dateiende mit eigenem Kontext-Typ.
 *
 * Spiegel (LLH-1492, design.md D13): führt eine andere Instanz den Einsatz (`spiegel` gesetzt),
 * sperren alle Schreib- und Leitungsregeln wie ohne Rechte, damit jede Seite ohne eigene
 * Prüfung lesend wird. Offen bleiben nur die beantragbaren Erfassungen über
 * {@link darfBeantragen}; der Server macht daraus einen Antrag an die führende Instanz.
 *
 * Führung je Einsatz (LLH-1491, LLH-1641): Führt eine gekoppelte Instanz, ist der Einsatz hier ein
 * Spiegel; die Akte selbst sperrt nichts. `istSpiegel` ist darum die einzige Schranke für fremde
 * Führung, `fuehrtHier` nur Anzeige.
 *
 * Norm: `aktiv && !spiegel && Recht`. Die System-Rolle Admin schreibt in Modulen nur mit Recht aus
 * einer Mitgliedschaft, wie der Server (`EinsatzSchreibzugriff`, LFH-1118); ohne sie bleiben ihm
 * nur die Verwaltungswege der eigenen Org (`darfEinsatzVerwalten`, `darfModuleVerwalten`). Reine
 * UI-Schranke; die verbindliche Autorisierung erzwingt das Backend (`crates/lifeline-fachmodule/src/einsatz/kontext.rs`).
 */

/** Nur die Rechte des Einsatzkopfs. `meine_rechte` darf fehlen (ein älterer Einsatzkopf aus dem
 *  Speicher ohne Netz): dann gilt kein Recht. */
export type EinsatzRechtekontext = Partial<Pick<EinsatzAnzeige, 'meine_rechte'>> | null | undefined;

/** Nur die Einsatz-Felder, die die Regel braucht — `Pick` + nullable, damit Partial-Fixtures und
 *  `einsatzQuery.data?.`-Aufrufstellen ohne Cast durchlaufen. `spiegel` ist optional wie am Wire. */
export type EinsatzSchreibkontext =
  | (Pick<EinsatzAnzeige, 'status' | 'fuehrung' | 'spiegel'> &
      Partial<Pick<EinsatzAnzeige, 'meine_rechte'>>)
  | null
  | undefined;

/** Nur die System-Rolle des Benutzers (für den Admin-Zweig). */
export type BenutzerSchreibkontext = Pick<BenutzerAnzeige, 'system_rolle'> | null | undefined;

/** System-Admin (globale Rolle). Einziger erlaubter `system_rolle`-Vergleich im Einsatz-Kontext. */
export function istAdmin(benutzer?: BenutzerSchreibkontext): boolean {
  return benutzer?.system_rolle === 'admin';
}

/**
 * Betreiber des Servers (LLH-2222, ADR-0135): nur er sieht und ändert, was für den ganzen Server
 * gilt (Datenträger, Anmeldewege, Karten-Registry). Der Server entscheidet (`GET /api/auth/me`);
 * an einer Instanz mit einer Organisation ist es jeder System-Admin.
 */
export function istBetreiber(benutzer?: Pick<MeAntwort, 'betreiber'> | null): boolean {
  return benutzer?.betreiber === true;
}

/** Der Einsatz ist ein Spiegel: eine andere Instanz führt ihn (LLH-1492, Spec `einsatz-spiegel`). */
export function istSpiegel(einsatz?: Pick<EinsatzAnzeige, 'spiegel'> | null): boolean {
  return einsatz?.spiegel != null;
}

/**
 * Der Einsatz ist hier für jedes Recht gesperrt: abgeschlossen oder ein Spiegel (LLH-1675). Eine
 * Seite zeigt dann „Nur Ansicht“ mit {@link einsatzRechteGrund}; fehlt nur das Recht im aktiven
 * eigenen Einsatz, sagen es die fehlenden Knöpfe.
 */
export function isEinsatzGesperrt(einsatz?: EinsatzSchreibkontext): boolean {
  return einsatz?.status !== 'aktiv' || istSpiegel(einsatz);
}

/** Aktiv und kein Spiegel: hier wird geschrieben. */
function istHierAktiv(einsatz?: EinsatzSchreibkontext): boolean {
  return einsatz?.status === 'aktiv' && !istSpiegel(einsatz);
}

/** Die Rechte des Einsatzkopfs; ohne Einsatz oder Feld keine. */
function rechteVon(einsatz: EinsatzRechtekontext): readonly string[] {
  return einsatz?.meine_rechte ?? [];
}

/** Trägt der Einsatzkopf das Recht `recht`? Reine Mitgliedschaft in `meine_rechte`, ohne Status
 *  und Spiegel; für Modulrechte nimmt man {@link darfImEinsatzSchreiben} & Co. */
export function hatRecht(einsatz: EinsatzRechtekontext, recht: RechtSchluessel): boolean {
  return rechteVon(einsatz).includes(recht);
}

/** Ist `recht` ein Modulrecht der Stufe `stufe` (in irgendeinem Modul)? */
function istModulrechtDerStufe(recht: string, stufe: 'record' | 'write'): boolean {
  return recht.startsWith('module:') && recht.endsWith(`:${stufe}`);
}

/**
 * Schreibrecht im Modul `modul` wie `berechtigung::fordere_schreibrecht`: `module:<modul>:write`;
 * `null` = in irgendeinem Modul. Die nicht ausblendbaren Module tragen keine Modulrechte, dort
 * schreibt `incident:edit`.
 */
function schreibtIn(rechte: readonly string[], modul: ModulKey | null): boolean {
  if (modul === null) return rechte.some((r) => istModulrechtDerStufe(r, 'write'));
  if (!istModulAusblendbar(modul)) return rechte.includes('incident:edit');
  return rechte.includes(modulRecht(modul, 'write'));
}

/** Erfassungsrecht wie `berechtigung::fordere_erfassungsrecht`: `record` oder `write`. */
function erfasstIn(rechte: readonly string[], modul: ModulKey | null): boolean {
  if (schreibtIn(rechte, modul)) return true;
  if (modul === null) return rechte.some((r) => istModulrechtDerStufe(r, 'record'));
  return istModulAusblendbar(modul) && rechte.includes(modulRecht(modul, 'record'));
}

/**
 * Trägt der Einsatzkopf das Modulrecht der Stufe `stufe` in `modul`? Nur die Menge, ohne Status,
 * Spiegel und Freigabe; Schreiben schließt Erfassen ein. Für den Grund an einem gesperrten
 * Ziel-Feld ({@link zielmodulGrund} in `components/nurAnsicht.ts`, LLH-2525); ob geschrieben
 * werden darf, sagen {@link darfZielmodulSchreiben} & Co.
 */
export function hatModulrecht(
  einsatz: EinsatzRechtekontext,
  modul: ModulKey,
  stufe: 'record' | 'write' = 'write',
): boolean {
  const rechte = rechteVon(einsatz);
  return stufe === 'write' ? schreibtIn(rechte, modul) : erfasstIn(rechte, modul);
}

/**
 * Nur erfassen, nicht schreiben (bis LLH-2282 „Rolle Mitarbeit“, LLH-1817): erfassen im Modul ja,
 * schreiben nein — wie `EinsatzKontext::erfasst_nur`. Dann gelten die Eigen-Regeln der Erfassung
 * (nur eigene Einträge berichtigen, keine Lagemeldung). `null` = über alle Module: erfasst
 * irgendwo, schreibt nirgends. Ohne Status; ob erfasst werden darf, sagt
 * {@link darfImEinsatzErfassen}.
 */
export function nurErfassen(einsatz: EinsatzRechtekontext, modul: ModulKey | null): boolean {
  const rechte = rechteVon(einsatz);
  return erfasstIn(rechte, modul) && !schreibtIn(rechte, modul);
}

/** Führung je Einsatz (LLH-1491, Spec `instanz-fuehrung`): führt diese Instanz den Einsatz? Ohne
    Führungsakte (keine Kopplung, Schalter aus) immer. Nur Anzeige: Führt eine gekoppelte Instanz,
    ist der Einsatz hier ein Spiegel, und {@link istSpiegel} sperrt (LLH-1641). */
export function fuehrtHier(einsatz?: Pick<EinsatzAnzeige, 'fuehrung'> | null): boolean {
  return !einsatz?.fuehrung || einsatz.fuehrung.fuehrend;
}

/**
 * Eine Aktion mit einem Recht auf den Einsatz: aktiver Einsatz, kein Spiegel UND `recht` — wie der
 * Server (`EinsatzLeitungszugriff<R>`: Recht, dann `fordere_aktiv`). Kein Admin-Zweig und darum
 * kein Benutzer-Parameter (LFH-1118). Etwa Geräte koppeln (`incident:devices`), Helfer verwalten
 * (`incident:helpers`), Einsatz abschließen (`incident:close`).
 */
export function darfLeitungsaktion(einsatz: EinsatzSchreibkontext, recht: EinsatzRecht): boolean {
  return istHierAktiv(einsatz) && hatRecht(einsatz, recht);
}

/** Zugriff verwalten (Mitglieder aufnehmen, Rolle setzen, entfernen, Führungsstelle je Person):
    aktiver Einsatz UND `incident:members` — wie der Server
    (`EinsatzLeitungszugriff<ZugriffVerwalten>`). Kein Admin-Zweig (LFH-1118). */
export function darfZugriffVerwalten(einsatz?: EinsatzSchreibkontext): boolean {
  return darfLeitungsaktion(einsatz, 'incident:members');
}

/** Ein Mitglied, wie die Mitgliederliste es zeigt: seine Rechte. */
type MitgliedRechte = { rechte: readonly string[] };

/** Verwaltet dieses Mitglied den Zugriff (`incident:members`)? Für die Invariante „mindestens eine
    aktive Person verwaltet den Zugriff“ (LLH-2282, Entwurf §6; vorher „letzte Einsatzleitung“,
    LFH-966) und für „Wen fragen?“ an einer Sperre (LLH-1819). */
export function mitgliedVerwaltetZugriff(mitglied: MitgliedRechte): boolean {
  return mitglied.rechte.includes('incident:members');
}

/** Gibt dieses Mitglied Module frei (`incident:modules`)? Für „Wen fragen?“ an einer Modulsperre. */
export function mitgliedVerwaltetModule(mitglied: MitgliedRechte): boolean {
  return mitglied.rechte.includes('incident:modules');
}

/** Gehört dieses Mitglied zur Führung (`incident:leadership`) und trägt darum eine
    Führungsfunktion (LLH-2064)? */
export function mitgliedFuehrt(mitglied: MitgliedRechte): boolean {
  return mitglied.rechte.includes('incident:leadership');
}

/** Notweg „Weitere Einsatzverwaltung bestimmen“ (LLH-2198, erweitert durch LLH-2283): System-Admin
    oder Führungskraft der Einsatz-Org an einem aktiven, nicht gespiegelten Einsatz — wie der
    Server (`EinsatzNotwegzugriff`). Ob schon jemand aktiv den Zugriff verwaltet
    ({@link mitgliedVerwaltetZugriff}), entscheidet nur die Form des Angebots (Warnkasten oder
    Knopf), nicht das Recht. */
export function darfEinsatzleitungBestimmen(
  einsatz: EinsatzOrgKontext,
  benutzer: BenutzerOrgKontext,
): boolean {
  if (!einsatz || einsatz.status !== 'aktiv' || istSpiegel(einsatz)) return false;
  const darf = istAdmin(benutzer) || benutzer?.org_rolle === 'fuehrungskraft';
  return darf && benutzer?.org_id === einsatz.org_id;
}

/** Recht `recht` ODER System-Admin der Einsatz-Org — wie `fordere_recht_oder_admin`. */
function hatRechtOderOrgAdmin(
  einsatz: NonNullable<EinsatzOrgKontext>,
  benutzer: BenutzerOrgKontext,
  recht: EinsatzRecht,
): boolean {
  return hatRecht(einsatz, recht) || (istAdmin(benutzer) && benutzer?.org_id === einsatz.org_id);
}

/** Führung je Einsatz bedienen (LLH-1491): `incident:command` ODER System-Admin der Einsatz-Org,
    unabhängig von Status und Führung — wie der Server (`EinsatzFuehrungszugriff`): übergeben wird
    auch ein abgeschlossener Einsatz, bestätigt oder widersprochen, wenn eine andere Instanz führt. */
export function darfFuehrungBedienen(
  einsatz: EinsatzOrgKontext,
  benutzer: BenutzerOrgKontext,
): boolean {
  if (!einsatz) return false;
  return hatRechtOderOrgAdmin(einsatz, benutzer, 'incident:command');
}

/** Notübernahme mit eigener Unterschrift (LLH-1676, Spec `instanz-fuehrung`): nur ein System-Admin
    der Einsatz-Org. Unterschriftsschlüssel haben nur Admins, und das Gegenüber prüft die
    Unterschrift gegen die Schlüssel der Einsatz-Org; wer die Führung bedient, übernimmt mit dem Code. */
export function darfFuehrungUnterschreiben(
  einsatz: EinsatzOrgKontext,
  benutzer: BenutzerOrgKontext,
): boolean {
  if (!einsatz) return false;
  return istAdmin(benutzer) && benutzer?.org_id === einsatz.org_id;
}

/** Einsatz-Kontext mit Org — nur für Rechte, deren Admin-Zweig an der Einsatz-Org hängt. Eigener
    Typ, damit die geteilten `…Schreibkontext`-Typen und ihre Fixtures unberührt bleiben. */
export type EinsatzOrgKontext =
  | (Pick<EinsatzAnzeige, 'status' | 'org_id' | 'fuehrung' | 'spiegel'> &
      Partial<Pick<EinsatzAnzeige, 'meine_rechte'>>)
  | null
  | undefined;

/** System-Rolle und eigene Org des Benutzers — Gegenstück zu {@link EinsatzOrgKontext}. Die
    Org-Rolle ist optional: nur der Notweg (LLH-2283) fragt sie, und die übrigen Aufrufer reichen
    ältere Fixtures ohne sie. */
export type BenutzerOrgKontext =
  | (Pick<BenutzerAnzeige, 'system_rolle' | 'org_id'> & Partial<Pick<BenutzerAnzeige, 'org_rolle'>>)
  | null
  | undefined;

/**
 * Grenze beim Vergeben einer Rolle (LLH-2282, ADR-0170, wie `EinsatzKontext::rechtegrenze`): die
 * eigenen Rechte im Einsatz; `null` für den System-Admin der Einsatz-Org, der ohne Grenze vergibt.
 */
export function rechtegrenze(
  einsatz: EinsatzOrgKontext,
  benutzer: BenutzerOrgKontext,
): readonly string[] | null {
  if (einsatz && istAdmin(benutzer) && benutzer?.org_id === einsatz.org_id) return null;
  return einsatz?.meine_rechte ?? [];
}

/** Ob eine Rolle mit `rechte` innerhalb der {@link rechtegrenze} liegt (`null`: keine Grenze). */
export function liegtInRechtegrenze(
  rechte: readonly string[],
  grenze: readonly string[] | null,
): boolean {
  return grenze === null || rechte.every((r) => grenze.includes(r));
}

/** Modul-Overrides des Einsatzes verwalten (LFH-995): aktiver Einsatz UND (`incident:modules` ODER
    System-Admin der Einsatz-Org) — wie der Server (`modul_override_setzen`). Der Admin einer
    fremden Org bekäme dort 403; das Recht aus der Mitgliedschaft trägt auch über die Org-Grenze. */
export function darfModuleVerwalten(
  einsatz: EinsatzOrgKontext,
  benutzer: BenutzerOrgKontext,
): boolean {
  if (!einsatz || !istHierAktiv(einsatz)) return false;
  return hatRechtOderOrgAdmin(einsatz, benutzer, 'incident:modules');
}

/**
 * Frist zum Wiederöffnen in Stunden (LLH-1814, Spec `einsatz-abschluss`): gleich der Schonfrist
 * des Servers (`NACHLAUF_STUNDEN` in `crates/lifeline-fachmodule/src/einsatz/berechtigung.rs`, gepinnt in
 * `schreibrecht.test.ts`). Der Server bleibt die Wahrheit; die Zahl lässt nur den Knopf rechtzeitig
 * verschwinden.
 */
export const WIEDEREROEFFNEN_STUNDEN = 24;

/** Was {@link darfEinsatzWiedereroeffnen} vom Einsatz braucht. */
export type EinsatzWiedereroeffnenKontext =
  | (Pick<EinsatzAnzeige, 'status' | 'org_id' | 'abgeschlossen_at'> &
      Partial<Pick<EinsatzAnzeige, 'fuehrung' | 'spiegel' | 'meine_rechte'>>)
  | null
  | undefined;

/** Ende der Frist zum Wiederöffnen als Wire-Zeit (UTC), `null` ohne lesbaren Abschluss. */
export function wiedereroeffnenBis(
  einsatz: Pick<EinsatzAnzeige, 'abgeschlossen_at'> | null | undefined,
): string | null {
  const abgeschlossen = alsZeitpunkt(einsatz?.abgeschlossen_at);
  return abgeschlossen ? alsBackendZeit(abgeschlossen.add(WIEDEREROEFFNEN_STUNDEN, 'hour')) : null;
}

/**
 * Einen abgeschlossenen Einsatz wieder öffnen (LLH-1814, Spec `einsatz-abschluss`): abgeschlossen,
 * kein Spiegel, `incident:close` ODER System-Admin der Einsatz-Org, und `jetzt` vor dem Ende der
 * Frist ({@link WIEDEREROEFFNEN_STUNDEN}) — wie der Server (`EinsatzWiedereroeffnungszugriff`).
 * Ohne lesbaren Abschlusszeitpunkt nie. Sperren der Aufbewahrung (Schwärzung, Archiv, Vormerkung)
 * kennt nur der Server; er lehnt dann ab, und der Dialog nennt den Grund.
 */
export function darfEinsatzWiedereroeffnen(
  einsatz: EinsatzWiedereroeffnenKontext,
  benutzer: BenutzerOrgKontext,
  jetzt: number,
): boolean {
  if (einsatz?.status !== 'abgeschlossen' || istSpiegel(einsatz)) return false;
  const istBerechtigt =
    hatRecht(einsatz, 'incident:close') ||
    (istAdmin(benutzer) && benutzer?.org_id === einsatz.org_id);
  if (!istBerechtigt) return false;
  const abgeschlossen = alsZeitpunkt(einsatz.abgeschlossen_at);
  if (!abgeschlossen) return false;
  return jetzt < abgeschlossen.add(WIEDEREROEFFNEN_STUNDEN, 'hour').valueOf();
}

/** Verwaltungsangaben des Einsatzes ändern (LFH-1066): Kopfdaten, Einstellungen und
    Führungsstelle. Aktiver Einsatz UND (`incident:edit` ODER System-Admin der Einsatz-Org) — wie
    der Server (`EinsatzVerwaltungszugriff`). Der Admin einer fremden Org liest nur; das Recht aus
    der Mitgliedschaft trägt auch über die Org-Grenze. Nicht zu verwechseln mit der mitgelieferten
    Rolle „Einsatzverwaltung“ (Wire `einsatzleitung`, LLH-2281). */
export function darfEinsatzVerwalten(
  einsatz: EinsatzOrgKontext,
  benutzer: BenutzerOrgKontext,
): boolean {
  if (!einsatz || !istHierAktiv(einsatz)) return false;
  return hatRechtOderOrgAdmin(einsatz, benutzer, 'incident:edit');
}

/** Schreiben im Modul `modul` (`null` = in irgendeinem): aktiver Einsatz, kein Spiegel UND
    `module:<modul>:write` — die Norm für die Schreib-UI der Einsatz-Module. Kein Admin-Zweig und
    darum kein Benutzer-Parameter: der Server (`EinsatzSchreibzugriff<M>`) lehnt den Admin ohne
    Schreibrecht mit 403 ab (LFH-1118). */
export function darfImEinsatzSchreiben(
  einsatz: EinsatzSchreibkontext,
  modul: ModulKey | null,
): boolean {
  return istHierAktiv(einsatz) && schreibtIn(rechteVon(einsatz), modul);
}

/**
 * Ein Querweg aus einem Modul in das Zielmodul `ziel` (Chat → ETB, ETB → Auftrag, Zone →
 * Evakuierungsbezirk; `src/AGENTS.md`, „Querwege prüfen das Zielrecht“): Schreibrecht im Ziel
 * wie `fordere_zielmodul_schreiben` des Servers, dazu seine Freigabe (Lesart
 * {@link istSprungGesperrt}: unbekannt heißt offen). Das Recht im Quellmodul prüft der Aufrufer
 * wie bisher; ohne dieses hier zeigte die Seite einer eigenen Rolle Knöpfe, die der Server mit
 * 403 ablehnt (LLH-2282).
 */
export function darfZielmodulSchreiben(
  einsatz: EinsatzSchreibkontext,
  ziel: ModulKey,
  freigaben: ModulFreigaben | undefined,
): boolean {
  return darfImEinsatzSchreiben(einsatz, ziel) && !istSprungGesperrt(ziel, freigaben);
}

/**
 * Wie {@link darfZielmodulSchreiben}, aber mit der Stufe Erfassen (`fordere_zielmodul_erfassen`
 * des Servers): Erfassungsrecht im Ziel `ziel` und seine Freigabe (unbekannt heißt offen). Etwa die
 * RTW-Anforderung am Handy der Einheit, die eine Meldung erfasst (LLH-2525).
 */
export function darfZielmodulErfassen(
  einsatz: EinsatzSchreibkontext,
  ziel: ModulKey,
  freigaben: ModulFreigaben | undefined,
): boolean {
  return darfImEinsatzErfassen(einsatz, ziel) && !istSprungGesperrt(ziel, freigaben);
}

/**
 * Erfassen im Modul `modul` (LLH-1817, design.md D9; seit LLH-2282 die Stufe `record`): aktiver
 * Einsatz, kein Spiegel UND `module:<modul>:record` oder `write`. Nur an den Erfassungsorten
 * (Chat-Eingabe und eigene Nachricht, Meldung, ETB-Eintrag, Erfassungs-Anhänge); Ändern, Kanal,
 * Bezug, Heraufstufen und alle anderen Module bleiben bei {@link darfImEinsatzSchreiben}. Der
 * Server prüft dieselbe Menge (Erfassungs-Gate), und was ein bloßes Erfassen je Eintrag darf,
 * bleibt Sache des Aufrufers ({@link nurErfassen}: nur Eigenes).
 */
export function darfImEinsatzErfassen(
  einsatz: EinsatzSchreibkontext,
  modul: ModulKey | null,
): boolean {
  return istHierAktiv(einsatz) && erfasstIn(rechteVon(einsatz), modul);
}

/**
 * Eine beantragbare Erfassung starten (LLH-1492, design.md D13, Spec `spiegel-antraege`): ETB-Eintrag,
 * Meldung, Person, Einträge an einer Person, Stand- und Belegungsmeldung, Registrierung und
 * Abmeldung, Eintreffen, Verpflegungsausgabe, Schaden (LLH-2495) — genau die Erfassungen, die ohne
 * Netz vormerkbar sind. Ohne Spiegel gilt {@link darfImEinsatzSchreiben}. Am Spiegel dieselbe
 * Schranke ohne den Spiegel-Ausschluss (der Server prüft die gespiegelte Mitgliedschaft wie die
 * Route); nach dem Widerruf (`spiegel.beendet`) nimmt der Server keinen Antrag mehr an. Nur an den
 * Erfassungsorten, nie für Bearbeiten oder Löschen.
 */
export function darfBeantragen(einsatz: EinsatzSchreibkontext, modul: ModulKey | null): boolean {
  if (einsatz?.spiegel?.beendet) return false;
  return einsatz?.status === 'aktiv' && schreibtIn(rechteVon(einsatz), modul);
}

/**
 * Wie {@link darfZielmodulSchreiben}, aber an einem Erfassungsort, der am Spiegel beantragt
 * ({@link darfBeantragen}): Schreibrecht im Ziel `ziel` und seine Freigabe (unbekannt heißt offen).
 * Für Registrieren und Abmelden an einer Betreuungsstelle, die Personen anlegen oder ändern
 * (LLH-2282, Server `betreuung_registrierung.rs`).
 */
export function darfZielmodulBeantragen(
  einsatz: EinsatzSchreibkontext,
  ziel: ModulKey,
  freigaben: ModulFreigaben | undefined,
): boolean {
  return darfBeantragen(einsatz, ziel) && !istSprungGesperrt(ziel, freigaben);
}

/**
 * Eine Meldung korrigieren (LLH-1817): Wer in Meldungen schreiben darf, an jeder; wer dort nur
 * erfasst, nur an einer eigenen (`erfasst_von_id`) und nur, solange sie weder in der Lage steht
 * noch eine Lagemeldung ist — wie der Server (`meldung_korrektur`), der sonst mit 404 bzw. 403
 * ablehnt. Die übrigen Objekt-Gates (Status, Modul) bleiben am Aufrufort.
 */
export function darfMeldungKorrigieren(
  einsatz: EinsatzSchreibkontext,
  meldung: Pick<Meldung, 'erfasst_von_id' | 'lagerelevant' | 'meldungsart'>,
  benutzerId: number | null | undefined,
): boolean {
  if (darfImEinsatzSchreiben(einsatz, 'meldungen')) return true;
  return (
    darfImEinsatzErfassen(einsatz, 'meldungen') &&
    benutzerId != null &&
    meldung.erfasst_von_id === benutzerId &&
    !meldung.lagerelevant &&
    meldung.meldungsart !== 'lagemeldung'
  );
}

/**
 * ETB-Eintrag oder Meldung erfassen bzw. am Spiegel beantragen (LLH-1817, design.md D9): wie
 * {@link darfBeantragen}, aber mit der Stufe Erfassen. Nur an der ETB- und Meldungserfassung; alle
 * anderen beantragbaren Erfassungen (Personen, Sichtung, Verpflegung …) bleiben bei
 * {@link darfBeantragen}.
 */
export function darfErfassungBeantragen(
  einsatz: EinsatzSchreibkontext,
  modul: ModulKey | null,
): boolean {
  if (einsatz?.spiegel?.beendet) return false;
  return einsatz?.status === 'aktiv' && erfasstIn(rechteVon(einsatz), modul);
}

/** Nicht übernommene Erfassungen nach einer Notübernahme ablegen (LLH-1646, N6): Schreibrecht in
    irgendeinem Modul, auch am abgeschlossenen Einsatz und nach beendetem Abgleich (der Server
    prüft wie `EinsatzSchreibfreigabe` ohne Modul, das Modul der Zeile dazu). */
export function darfNachreichenVerwerfen(einsatz?: EinsatzRechtekontext): boolean {
  return schreibtIn(rechteVon(einsatz), null);
}

/** Original eines Bild-Anhangs mit Standort- und Gerätedaten laden (LFH-747, Spec
    `anhang-metadaten`): `incident:sharing` ODER System-Admin, unabhängig vom Einsatzstatus (auch
    im abgeschlossenen Einsatz). Reine UI-Schranke: das Backend verlangt beim Admin zusätzlich die
    Org des Einsatzes und vermerkt jeden Abruf im ETB (`support::original_freigeben`). */
export function darfOriginalLaden(
  einsatz?: EinsatzRechtekontext,
  benutzer?: BenutzerSchreibkontext,
): boolean {
  return hatRecht(einsatz, 'incident:sharing') || istAdmin(benutzer);
}

// ─── ORG-Achse ─────────────────────────────────────────────────────────────────────────────
//
// `darfVerwaltung` fragt „darf er die Organisation verwalten?" — ohne `einsatz`, `status` oder
// `meine_rolle`. Die Trennung trägt ein EIGENER Kontext-Typ (`BenutzerVerwaltungskontext`):
// wer die Achsen mischt, merkt es am Typ. Die Einsatz-Funktionen oben kennen kein `org_rolle`.

/** Nur die zwei Benutzer-Felder der Org-Achse — getrennt von `BenutzerSchreibkontext`, damit die
    Achsen nicht über einen gemeinsamen Typ verschmelzen. */
type BenutzerVerwaltungskontext =
  Pick<BenutzerAnzeige, 'system_rolle' | 'org_rolle'> | null | undefined;

/**
 * Zugang zum Verwaltungsbereich (`/admin` samt Stammdaten): System-Admin ODER Führungskraft der
 * Organisation. Die EINE Quelle für dieses Gate (erzwungen von `verwaltungsrecht.guard.test.ts`).
 * NICHT für die Benutzerverwaltung: die ist strenger und bleibt bei `istAdmin`.
 */
export function darfVerwaltung(benutzer?: BenutzerVerwaltungskontext): boolean {
  return benutzer?.system_rolle === 'admin' || benutzer?.org_rolle === 'fuehrungskraft';
}

/**
 * Vorplanung ohne Einsatz (LLH-1561, Spec `vorplanung`): Planungen lesen und schreiben dieselben
 * Personen, die einen Einsatz anlegen dürfen (System-Admin oder org-weite Führungskraft; Server
 * `darf_einsatz_anlegen`). Ohne das Recht fehlt „Planungen“ in der Kopfleiste.
 */
export function darfPlanen(benutzer?: BenutzerVerwaltungskontext): boolean {
  return darfVerwaltung(benutzer);
}

/** Was {@link liestModul} vom Einsatzkopf braucht. */
export type EinsatzLesekontext =
  | (Pick<EinsatzAnzeige, 'org_id'> & Partial<Pick<EinsatzAnzeige, 'meine_rechte'>>)
  | null
  | undefined;

/** Was {@link liestModul} von der angemeldeten Person braucht: Org-Achse samt eigener Org. */
export type BenutzerLesekontext =
  Pick<BenutzerAnzeige, 'system_rolle' | 'org_rolle' | 'org_id'> | null | undefined;

/**
 * Ob die Person das Modul im Einsatz liest (LLH-2526), Spiegel von `EinsatzKontext::liest_modul`:
 * wenn `meine_rechte` das Modul lesen, erfassen oder schreiben, oder wenn sie die Organisation
 * des Einsatzes verwaltet (Admin oder Führungskraft; die Org-Achse geht vor, Entscheidung
 * 08.12.2026). Wer ohne Mitgliedschaft liest, kommt nur über diese Achse in den Einsatz. Fehlt
 * `meine_rechte` (älterer Einsatzkopf aus dem Speicher), entscheidet der Server. Ausblenden und
 * Modulstufe prüft das nicht: das sagen die Modulfreigaben.
 */
export function liestModul(
  einsatz: EinsatzLesekontext,
  benutzer: BenutzerLesekontext,
  modul: string,
): boolean {
  if (!einsatz?.meine_rechte) return true;
  const rechte = einsatz.meine_rechte;
  if ((['read', 'record', 'write'] as const).some((s) => rechte.includes(modulRecht(modul, s)))) {
    return true;
  }
  return benutzer?.org_id === einsatz.org_id && darfVerwaltung(benutzer);
}
