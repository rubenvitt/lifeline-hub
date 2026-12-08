import type { BenutzerAnzeige, EinsatzAnzeige, MeAntwort, Meldung } from '../api/types';
import { alsBackendZeit, alsZeitpunkt } from '../anzeige/zeitEingabe';

/**
 * Zentrale Quelle für die Einsatz-Schreibrecht-Regel „darf der aktuelle Benutzer in diesem
 * Einsatz schreiben?". Reine Funktionen; `schreibrecht.guard.test.ts` verbietet rohe
 * `meine_rolle`-Vergleiche außerhalb dieser Datei.
 *
 * Zwei Achsen, strikt getrennt: die Einsatz-Funktionen kennen NUR `status`, `meine_rolle` und
 * System-`admin`. Objekt-Gates (`br.status`, `istEntwurf`, `quittiert_at` …) bleiben am
 * Aufrufort und werden dort mit `lokal && darfImEinsatzSchreiben(...)` verknüpft. Die ORG-Achse
 * (`darfVerwaltung`) steht am Dateiende mit eigenem Kontext-Typ.
 *
 * Spiegel (LLH-1492, design.md D13): führt eine andere Instanz den Einsatz (`spiegel` gesetzt),
 * sperren alle Schreib- und Leitungsregeln wie beim Beobachter, damit jede Seite ohne eigene
 * Prüfung lesend wird. Offen bleiben nur die 16 beantragbaren Erfassungen über
 * {@link darfBeantragen}; der Server macht daraus einen Antrag an die führende Instanz.
 *
 * Führung je Einsatz (LLH-1491, LLH-1641): Führt eine gekoppelte Instanz, ist der Einsatz hier ein
 * Spiegel; die Akte selbst sperrt nichts. `istSpiegel` ist darum die einzige Schranke für fremde
 * Führung, `fuehrtHier` nur Anzeige.
 *
 * Norm: `aktiv && !spiegel && (EL || FüPers)`. Die System-Rolle Admin schreibt in Modulen nur mit
 * Einsatzrolle, wie der Server (`EinsatzSchreibzugriff`, LFH-1118); ohne Rolle bleiben ihm nur die
 * Verwaltungswege der eigenen Org (`darfEinsatzVerwalten`, `darfModuleVerwalten`). Reine
 * UI-Schranke; die verbindliche Autorisierung erzwingt das Backend.
 */

/** Nur die Einsatz-Felder, die die Regel braucht — `Pick` + nullable, damit Partial-Fixtures und
 *  `einsatzQuery.data?.`-Aufrufstellen ohne Cast durchlaufen. `spiegel` ist optional wie am Wire. */
export type EinsatzSchreibkontext =
  Pick<EinsatzAnzeige, 'status' | 'meine_rolle' | 'fuehrung' | 'spiegel'> | null | undefined;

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
export function istSpiegel(einsatz?: EinsatzSchreibkontext): boolean {
  return einsatz?.spiegel != null;
}

/**
 * Der Einsatz ist hier für jede Rolle gesperrt: abgeschlossen oder ein Spiegel (LLH-1675). Eine
 * Seite zeigt dann „Nur Ansicht“ mit {@link einsatzRechteGrund}; fehlt nur die Schreibrolle im
 * aktiven eigenen Einsatz, sagen es die fehlenden Knöpfe.
 */
export function isEinsatzGesperrt(einsatz?: EinsatzSchreibkontext): boolean {
  return einsatz?.status !== 'aktiv' || istSpiegel(einsatz);
}

/** Beobachter-Rolle im Einsatz (rein lesend). */
export function istBeobachter(einsatz?: EinsatzSchreibkontext): boolean {
  return einsatz?.meine_rolle === 'beobachter';
}

/** Mitarbeit im Einsatz (LLH-1817): erfasst, ändert sonst nichts. Nur für die Auswahl innerhalb der
    Erfassung (ETB-Typen, Meldungsart); ob erfasst werden darf, sagt {@link darfImEinsatzErfassen}. */
export function istMitarbeit(einsatz?: Pick<EinsatzAnzeige, 'meine_rolle'> | null): boolean {
  return einsatz?.meine_rolle === 'mitarbeit';
}

/** Führung je Einsatz (LLH-1491, Spec `instanz-fuehrung`): führt diese Instanz den Einsatz? Ohne
    Führungsakte (keine Kopplung, Schalter aus) immer. Nur Anzeige: Führt eine gekoppelte Instanz,
    ist der Einsatz hier ein Spiegel, und {@link istSpiegel} sperrt (LLH-1641). */
export function fuehrtHier(einsatz?: Pick<EinsatzAnzeige, 'fuehrung'> | null): boolean {
  return !einsatz?.fuehrung || einsatz.fuehrung.fuehrend;
}

/** Strikte Einsatzleitungs-Rolle — ohne aktiv-Status und OHNE Admin; für EL-Lese-Gates wie die
    Audit-Trail-Sichtbarkeit. */
export function istEinsatzLeitung(einsatz?: EinsatzSchreibkontext): boolean {
  return einsatz?.meine_rolle === 'einsatzleitung';
}

/** Leitungs-Schreibrecht: aktiver Einsatz UND Einsatzleitung — für Leitungsaktionen (Mitglieder
    verwalten, Einsatz abschließen, Abgleich entscheiden). Kein
    Admin-Zweig und darum kein Benutzer-Parameter: der Server (`EinsatzLeitungszugriff`) fragt
    allein die Einsatzrolle (LFH-1118). */
export function darfEinsatzLeiten(einsatz?: EinsatzSchreibkontext): boolean {
  return einsatz?.status === 'aktiv' && !istSpiegel(einsatz) && istEinsatzLeitung(einsatz);
}

/** Notweg „Weitere Einsatzleitung bestimmen“ (LLH-2198, erweitert durch LLH-2283): System-Admin
    oder Führungskraft der Einsatz-Org an einem aktiven, nicht gespiegelten Einsatz — wie der
    Server (`EinsatzNotwegzugriff`). Ob schon eine aktive Einsatzleitung da ist, entscheidet nur
    die Form des Angebots (Warnkasten oder Knopf), nicht das Recht. */
export function darfEinsatzleitungBestimmen(
  einsatz: EinsatzOrgKontext,
  benutzer: BenutzerOrgKontext,
): boolean {
  if (!einsatz || einsatz.status !== 'aktiv' || istSpiegel(einsatz)) return false;
  const darf = istAdmin(benutzer) || benutzer?.org_rolle === 'fuehrungskraft';
  return darf && benutzer?.org_id === einsatz.org_id;
}

/** Führung je Einsatz bedienen (LLH-1491): Einsatzleitung ODER System-Admin der Einsatz-Org,
    unabhängig von Status und Führung — wie der Server (`EinsatzFuehrungszugriff`): übergeben wird
    auch ein abgeschlossener Einsatz, bestätigt oder widersprochen, wenn eine andere Instanz führt. */
export function darfFuehrungBedienen(
  einsatz: EinsatzOrgKontext,
  benutzer: BenutzerOrgKontext,
): boolean {
  if (!einsatz) return false;
  if (istEinsatzLeitung(einsatz)) return true;
  return istAdmin(benutzer) && benutzer?.org_id === einsatz.org_id;
}

/** Notübernahme mit eigener Unterschrift (LLH-1676, Spec `instanz-fuehrung`): nur ein System-Admin
    der Einsatz-Org. Unterschriftsschlüssel haben nur Admins, und das Gegenüber prüft die
    Unterschrift gegen die Schlüssel der Einsatz-Org; die Einsatzleitung übernimmt mit dem Code. */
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
  | Pick<EinsatzAnzeige, 'status' | 'meine_rolle' | 'org_id' | 'fuehrung' | 'spiegel'>
  | null
  | undefined;

/** System-Rolle und eigene Org des Benutzers — Gegenstück zu {@link EinsatzOrgKontext}. Die
    Org-Rolle ist optional: nur der Notweg (LLH-2283) fragt sie, und die übrigen Aufrufer reichen
    ältere Fixtures ohne sie. */
export type BenutzerOrgKontext =
  | (Pick<BenutzerAnzeige, 'system_rolle' | 'org_id'> & Partial<Pick<BenutzerAnzeige, 'org_rolle'>>)
  | null
  | undefined;

/** Modul-Overrides des Einsatzes verwalten (LFH-995): aktiver Einsatz UND (Einsatzleitung ODER
    System-Admin der Einsatz-Org) — wie der Server (`modul_override_setzen`). Der Admin einer
    fremden Org bekäme dort 403; die Einsatzleitung trägt auch über die Org-Grenze. */
export function darfModuleVerwalten(
  einsatz: EinsatzOrgKontext,
  benutzer: BenutzerOrgKontext,
): boolean {
  if (einsatz?.status !== 'aktiv' || istSpiegel(einsatz)) return false;
  if (istEinsatzLeitung(einsatz)) return true;
  return istAdmin(benutzer) && benutzer?.org_id === einsatz.org_id;
}

/**
 * Frist zum Wiederöffnen in Stunden (LLH-1814, Spec `einsatz-abschluss`): gleich der Schonfrist
 * des Servers (`NACHLAUF_STUNDEN` in `src/einsatz/berechtigung.rs`, gepinnt in
 * `schreibrecht.test.ts`). Der Server bleibt die Wahrheit; die Zahl lässt nur den Knopf rechtzeitig
 * verschwinden.
 */
export const WIEDEREROEFFNEN_STUNDEN = 24;

/** Was {@link darfEinsatzWiedereroeffnen} vom Einsatz braucht. */
export type EinsatzWiedereroeffnenKontext =
  | (Pick<EinsatzAnzeige, 'status' | 'meine_rolle' | 'org_id' | 'abgeschlossen_at'> &
      Partial<Pick<EinsatzAnzeige, 'fuehrung' | 'spiegel'>>)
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
 * kein Spiegel, Einsatzleitung ODER System-Admin der Einsatz-Org, und `jetzt` vor dem Ende der Frist
 * ({@link WIEDEREROEFFNEN_STUNDEN}) — wie der Server (`EinsatzWiedereroeffnungszugriff`). Ohne
 * lesbaren Abschlusszeitpunkt nie. Sperren der Aufbewahrung (Schwärzung, Archiv, Vormerkung) kennt
 * nur der Server; er lehnt dann ab, und der Dialog nennt den Grund.
 */
export function darfEinsatzWiedereroeffnen(
  einsatz: EinsatzWiedereroeffnenKontext,
  benutzer: BenutzerOrgKontext,
  jetzt: number,
): boolean {
  if (einsatz?.status !== 'abgeschlossen' || istSpiegel(einsatz)) return false;
  const istBerechtigt =
    istEinsatzLeitung(einsatz) || (istAdmin(benutzer) && benutzer?.org_id === einsatz.org_id);
  if (!istBerechtigt) return false;
  const abgeschlossen = alsZeitpunkt(einsatz.abgeschlossen_at);
  if (!abgeschlossen) return false;
  return jetzt < abgeschlossen.add(WIEDEREROEFFNEN_STUNDEN, 'hour').valueOf();
}

/** Verwaltungsangaben des Einsatzes ändern (LFH-1066): Kopfdaten, Einstellungen und
    Führungsstelle. Aktiver Einsatz UND (Einsatzleitung ODER Führungspersonal ODER System-Admin der
    Einsatz-Org) — wie der Server (`EinsatzVerwaltungszugriff`). Der Admin einer fremden Org liest
    nur; eine Mitgliedschaft trägt auch über die Org-Grenze. Nicht zu verwechseln mit der
    Rechtestufe „Einsatzverwaltung“ (Wire `einsatzleitung`, `istEinsatzLeitung`, LLH-2281). */
export function darfEinsatzVerwalten(
  einsatz: EinsatzOrgKontext,
  benutzer: BenutzerOrgKontext,
): boolean {
  if (einsatz?.status !== 'aktiv' || istSpiegel(einsatz)) return false;
  if (einsatz.meine_rolle === 'einsatzleitung' || einsatz.meine_rolle === 'fuehrungspersonal') {
    return true;
  }
  return istAdmin(benutzer) && benutzer?.org_id === einsatz.org_id;
}

/** Allgemeines Einsatz-Schreibrecht: aktiver Einsatz UND (Einsatzleitung ODER Führungspersonal)
    — die Norm für die Schreib-UI aller Einsatz-Module. Kein Admin-Zweig und darum kein
    Benutzer-Parameter: der Server (`EinsatzSchreibzugriff`) lehnt den Admin ohne Schreibrolle mit
    403 ab (LFH-1118). */
export function darfImEinsatzSchreiben(einsatz?: EinsatzSchreibkontext): boolean {
  return !istSpiegel(einsatz) && hasSchreibrolleImAktivenEinsatz(einsatz);
}

/**
 * Erfassen im Einsatz (LLH-1817, design.md D9): aktiver Einsatz, kein Spiegel UND (Einsatzleitung
 * ODER Führungspersonal ODER Mitarbeit). Nur an den Erfassungsorten (Chat-Eingabe und eigene
 * Nachricht, Meldung, ETB-Eintrag, Erfassungs-Anhänge); Ändern, Kanal, Bezug, Heraufstufen und alle
 * anderen Module bleiben bei {@link darfImEinsatzSchreiben}. Der Server prüft dieselbe Menge
 * (Erfassungs-Gate), und was Mitarbeit je Eintrag darf, bleibt Sache des Aufrufers (nur Eigenes).
 */
export function darfImEinsatzErfassen(einsatz?: EinsatzSchreibkontext): boolean {
  return !istSpiegel(einsatz) && hasErfassungsrolleImAktivenEinsatz(einsatz);
}

/** Aktiver Einsatz UND Erfassungsrolle (Schreibrolle oder Mitarbeit). */
function hasErfassungsrolleImAktivenEinsatz(einsatz?: EinsatzSchreibkontext): boolean {
  return (
    hasSchreibrolleImAktivenEinsatz(einsatz) ||
    (einsatz?.status === 'aktiv' && istMitarbeit(einsatz))
  );
}

/** Aktiver Einsatz UND Schreibrolle — der gemeinsame Kern von Schreiben und Beantragen. */
function hasSchreibrolleImAktivenEinsatz(einsatz?: EinsatzSchreibkontext): boolean {
  return (
    einsatz?.status === 'aktiv' &&
    (einsatz?.meine_rolle === 'einsatzleitung' || einsatz?.meine_rolle === 'fuehrungspersonal')
  );
}

/**
 * Eine beantragbare Erfassung starten (LLH-1492, design.md D13, Spec `spiegel-antraege`): ETB-Eintrag,
 * Meldung, Person, Einträge an einer Person, Stand- und Belegungsmeldung, Registrierung und
 * Abmeldung, Eintreffen, Verpflegungsausgabe, Schaden (LLH-2495) — genau die Erfassungen, die ohne Netz vormerkbar
 * sind. Ohne Spiegel gilt {@link darfImEinsatzSchreiben}. Am Spiegel dieselbe Schranke ohne den
 * Spiegel-Ausschluss (der Server prüft die gespiegelte Mitgliedschaft wie die Route); nach dem
 * Widerruf (`spiegel.beendet`) nimmt der Server keinen Antrag mehr an. Nur an den Erfassungsorten,
 * nie für Bearbeiten oder Löschen.
 */
export function darfBeantragen(einsatz?: EinsatzSchreibkontext): boolean {
  if (einsatz?.spiegel?.beendet) return false;
  return hasSchreibrolleImAktivenEinsatz(einsatz);
}

/**
 * Eine Meldung korrigieren (LLH-1817): Wer schreiben darf, an jeder; Mitarbeit nur an einer eigenen
 * (`erfasst_von_id`) und nur, solange sie weder in der Lage steht noch eine Lagemeldung ist — wie
 * der Server (`meldung_korrektur`), der sonst mit 404 bzw. 403 ablehnt. Die übrigen Objekt-Gates
 * (Status, Modul) bleiben am Aufrufort.
 */
export function darfMeldungKorrigieren(
  einsatz: EinsatzSchreibkontext,
  meldung: Pick<Meldung, 'erfasst_von_id' | 'lagerelevant' | 'meldungsart'>,
  benutzerId: number | null | undefined,
): boolean {
  if (darfImEinsatzSchreiben(einsatz)) return true;
  return (
    darfImEinsatzErfassen(einsatz) &&
    istMitarbeit(einsatz) &&
    benutzerId != null &&
    meldung.erfasst_von_id === benutzerId &&
    !meldung.lagerelevant &&
    meldung.meldungsart !== 'lagemeldung'
  );
}

/**
 * ETB-Eintrag oder Meldung erfassen bzw. am Spiegel beantragen (LLH-1817, design.md D9): wie
 * {@link darfBeantragen}, aber mit Mitarbeit. Nur an der ETB- und Meldungserfassung; alle anderen
 * beantragbaren Erfassungen (Personen, Sichtung, Verpflegung …) bleiben bei {@link darfBeantragen}.
 */
export function darfErfassungBeantragen(einsatz?: EinsatzSchreibkontext): boolean {
  if (einsatz?.spiegel?.beendet) return false;
  return hasErfassungsrolleImAktivenEinsatz(einsatz);
}

/** Nicht übernommene Erfassungen nach einer Notübernahme ablegen (LLH-1646, N6): Schreibrolle,
    auch am abgeschlossenen Einsatz und nach beendetem Abgleich (der Server prüft wie
    `EinsatzSchreibfreigabe`). */
export function darfNachreichenVerwerfen(einsatz?: EinsatzSchreibkontext): boolean {
  return einsatz?.meine_rolle === 'einsatzleitung' || einsatz?.meine_rolle === 'fuehrungspersonal';
}

/** Original eines Bild-Anhangs mit Standort- und Gerätedaten laden (LFH-747, Spec
    `anhang-metadaten`): Einsatzleitung ODER System-Admin, unabhängig vom Einsatzstatus (auch im
    abgeschlossenen Einsatz). Reine UI-Schranke: das Backend verlangt beim Admin zusätzlich die
    Org des Einsatzes und vermerkt jeden Abruf im ETB. */
export function darfOriginalLaden(
  einsatz?: EinsatzSchreibkontext,
  benutzer?: BenutzerSchreibkontext,
): boolean {
  return istEinsatzLeitung(einsatz) || istAdmin(benutzer);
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
