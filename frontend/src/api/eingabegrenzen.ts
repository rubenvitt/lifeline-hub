/**
 * Spiegel der Grenzen des Servers (LFH-937); tests/eingabegrenzen_spiegel.rs vergleicht jede
 * Konstante mit dem Backend.
 *
 * Jede Grenze steht als eigene Zeile „export const“, Name, „=“, Zahl (Unterstriche erlaubt),
 * Semikolon; der Spiegeltest liest die Datei zeilenweise mit einem Muster. Gezählt wird
 * wie beim Server in Unicode-Skalarwerten nach dem Trimmen (`components/zeichenGrenze.tsx`);
 * Grenzen mit „in Bytes“ im Kommentar zählen UTF-8-Bytes (Archiv einspielen, LLH-1711).
 * Herleitung: design.md der Change `lfh-937-eingabegrenzen` (D6, D8).
 */

/**
 * Dateiname eines Uploads (LLH-2188, `anhang::DATEINAME_MAX`); gezählt in Zeichen ohne Trimmen.
 */
export const DATEINAME_MAX = 255;
/** Name eines Kartenhintergrunds (LLH-2188, `karte_hintergrundbild::NAME_MAX`). */
export const KARTE_BILD_NAME_MAX = 200;
/** ETB-Inhalt; ebenso Chat-Nachricht, Heraufstufen, Meldungsinhalt und Vollzugsmeldung. */
export const ETB_INHALT_MAX = 20_000;
/** ETB von/an/veranlassung, Meldung absender/empfaenger, Nachforderung adressat/begründung. */
export const ETB_PARTEI_MAX = 500;
/** Volltextsuche im ETB (`q` an Liste und Zählungen, LLH-2196); darüber 400. */
export const ETB_SUCHE_MAX = 200;
/** Auftragstext. */
export const AUFTRAG_TEXT_MAX = 10_000;
/** Jedes Feld des Befehlsschemas (absicht, lage, ort, zeit, mittel, verbindung, sicherheit, weg). */
export const AUFTRAG_BEFEHLSFELD_MAX = 2_000;
/** Empfänger eines Auftrags im Request (vor dem Entdoppeln). */
export const AUFTRAG_EMPFAENGER_MAX = 50;
/** Bezeichnung eines externen Empfängers. */
export const AUFTRAG_EXTERN_BEZEICHNUNG_MAX = 200;
/** Grund beim Aufheben eines Auftrags (LLH-1098); steht wörtlich in der ETB-Anordnung. */
export const AUFTRAG_AUFHEBUNGSGRUND_MAX = 2_000;
/** Entschluss einer Lagebesprechung (LLH-1111); steht samt Kopf im ETB-Eintrag. */
export const LAGEBESPRECHUNG_ENTSCHLUSS_MAX = 10_000;
/** Verteiler eines Befehls oder Lageberichts im Request (LLH-1172, vor dem Entdoppeln). */
export const VERTEILER_MAX = 50;
/** Bezeichnung einer externen Stelle im Verteiler (LLH-1172). */
export const VERTEILER_BEZEICHNUNG_MAX = 200;
/** Freier Empfänger-Tag eines Auftrags (`funktion_text`). */
export const FUNKTION_TEXT_MAX = 200;
/** PAT-Nummer einer Person, die Nummer der Papier-Patientenanhängetasche (LLH-1326). */
export const PAT_NUMMER_MAX = 32;
/**
 * Einsatznummer der Leitstelle an einem Transport durch ein fremdes Rettungsmittel (LLH-1568) und
 * an der Zusage eines Rettungsmittels für einen Patienten (LLH-1573).
 */
export const EINSATZNUMMER_MAX = 50;
/** Zielklinik am Transportstand (LLH-2552), die Zuweisung der Leitstelle. */
export const ZIELKLINIK_MAX = 200;
/** Kurze Notiz einer Verletzung am Körperschema (LLH-1113). */
export const VERLETZUNG_NOTIZ_MAX = 200;
/** Name und Vorname einer Person (LLH-1329). */
export const PERSON_NAME_MAX = 200;
/** Herkunft / Adresse, Fundort und Melder / Kontakt einer Person (LLH-1329). */
export const PERSON_ANGABE_MAX = 500;
/** „Zustand / Verdacht“ einer Person (LLH-1329). */
export const PERSON_ZUSTAND_MAX = 500;
/** Notiz in den Personendaten (LLH-1329). */
export const PERSON_NOTIZ_MAX = 2_000;
/** Verlaufsnotiz einer Person (`POST …/notizen`, LLH-1329). */
export const VERLAUFSNOTIZ_MAX = 2_000;
/** Name, Qualifikation und Träger einer Ad-hoc-Kraft (UHS LFH-1045, Personal LLH-1067). */
export const PERSONAL_ADHOC_TEXT_MAX = 200;
/** Einsatzfunktion einer Kraft (LLH-1067). */
export const PERSONAL_EINSATZFUNKTION_MAX = 200;
/** Bemerkung zu einer Kraft im Einsatz (LLH-1067). */
export const PERSONAL_BEMERKUNG_MAX = 2_000;
/** Bezeichnung, Kategorie, Bestandsnummer und Träger eines Ad-hoc-Postens (LLH-1093). */
export const MATERIAL_ADHOC_TEXT_MAX = 200;
/** Bemerkung zu einem Material-Posten im Einsatz (LLH-1093). */
export const MATERIAL_BEMERKUNG_MAX = 2_000;
/** Bezeichnung, Kategorie, Bestandsnummer, Träger und Standort eines Materials im Stamm (LLH-1258). */
export const MATERIAL_STAMM_TEXT_MAX = 200;
/** Bemerkung eines Materials im Stamm (LLH-1258). */
export const MATERIAL_STAMM_BEMERKUNG_MAX = 2_000;
/** Funkrufname, Typ, Kennzeichen, Träger und OPTA eines Ad-hoc-Fahrzeugs (LLH-1073). */
export const FAHRZEUG_ADHOC_TEXT_MAX = 200;
/** Bemerkung zu einem Fahrzeug im Einsatz (LLH-1073). */
export const FAHRZEUG_BEMERKUNG_MAX = 2_000;
/** Details/Zweck einer Nachforderung (Wire-Name `bezeichnung`). */
export const NACHFORDERUNG_BEZEICHNUNG_MAX = 200;
/** Art einer Nachforderung (Freitext, landet im ETB-Inhalt). */
export const NACHFORDERUNG_ART_MAX = 200;
/** Ziel einer Nachforderung als Freitext (Meldeort, LLH-1089; landet im ETB-Inhalt). */
export const NACHFORDERUNG_ZIEL_TEXT_MAX = 200;
/** Ein Rufname bzw. eine freie Angabe unter „Wer“ einer Zusage (LLH-1097). */
export const NACHFORDERUNG_ZUSAGE_RUFNAME_MAX = 100;
/** Höchstzahl der Einträge unter „Wer“ einer Zusage (LLH-1097). */
export const NACHFORDERUNG_ZUSAGE_RUFNAMEN_MAX = 20;
/** Grund beim Zurückziehen einer Nachforderung (LLH-1097; landet im ETB-Inhalt). */
export const NACHFORDERUNG_ZURUECKZIEHEN_GRUND_MAX = 200;
/** Grund beim Ablehnen einer Nachforderung (LLH-1385; landet im ETB-Inhalt). */
export const NACHFORDERUNG_ABLEHNEN_GRUND_MAX = 200;
/** Höchstzahl der Einheiten einer Übernahme aus einer Nachforderung (LLH-1383). */
export const NACHFORDERUNG_UEBERNAHME_EINHEITEN_MAX = 20;
/** Notiz eines Anrufs am Infotelefon. */
export const INFOTELEFON_NOTIZ_MAX = 2_000;
/** Kurzfelder des Infotelefons (anrufer_name, rueckruf). */
export const INFOTELEFON_KURZ_MAX = 200;
/** Ort und Kontakt des Geschädigten eines Schadens. */
export const SCHADEN_ORT_MAX = 500;
/** Ortstext der Verortung einer Lagemeldung (LLH-2307). */
export const MELDUNG_LAGE_ORT_MAX = 500;
/** Einsatzort als Text (Adresse oder Freitext, LFH-1175). */
export const EINSATZORT_MAX = 500;
/** Beschreibung eines Schadens. */
export const SCHADEN_BESCHREIBUNG_MAX = 8_000;
/** Erläuterung einer Zelle der Gefahrenmatrix (LLH-1366). */
export const GEFAHR_BESCHREIBUNG_MAX = 2_000;
/** „Gemeldet von“ einer Zelle der Gefahrenmatrix (LLH-1366). */
export const GEFAHR_GEMELDET_VON_MAX = 200;
/** Bezeichnung eines Gefahrengebiets (LLH-1531); steht wörtlich im ETB der Beurteilung. */
export const GEFAHR_GEBIET_LABEL_MAX = 200;
/** Bezeichnung einer Zone der Lagekarte (LLH-1531); steht wörtlich im ETB. */
export const ZONE_LABEL_MAX = 200;
/** Notiz einer Zone der Lagekarte (LLH-1559). */
export const ZONE_NOTIZ_MAX = 2_000;
/** Stützpunkte einer Zone oder Abschnittsfläche (alle Ringe zusammen). */
export const GEOMETRIE_STUETZPUNKTE_MAX = 5_000;
/** Höchster Radius eines Kreises um einen Punkt in Metern (LLH-1043). */
export const KREIS_RADIUS_M_MAX = 50_000;
/** Netz und Sicherheit einer Sprechgruppe (Bedingungszeichen, LFH-1030). */
export const SPRECHGRUPPE_BEDINGUNG_MAX = 40;
/** Bezeichnung der eigenen Führungsstelle (LFH-1181). */
export const FUEHRUNGSSTELLE_BEZEICHNUNG_MAX = 200;
/** Adresse des Standorts der eigenen Führungsstelle (LFH-1181). */
export const FUEHRUNGSSTELLE_ADRESSE_MAX = 500;
/** Bezeichnung einer externen Stelle (Katalog, LFH-1194). */
export const EXTERNE_STELLE_BEZEICHNUNG_MAX = 200;
/** Rufnummer und Funkrufname einer externen Stelle. */
export const EXTERNE_STELLE_KURZ_MAX = 100;
/** Meldende Stelle eines Einsatzes (LFH-1194). */
export const MELDENDE_STELLE_MAX = 200;
/** Grund des Notwegs zur Einsatzleitung (LLH-2283). */
export const NOTWEG_GRUND_MAX = 500;
/** Grund einer Notübernahme der Führung (LLH-1491). */
export const FUEHRUNG_GRUND_MAX = 500;
/** Freitext eines externen Einsatzleiters an der eigenen Führungsstelle (LFH-1199). */
export const EINSATZLEITER_NAME_MAX = 200;
/** Bezeichnung eines Programmpunkts der Veranstaltung (LLH-1570). */
export const PROGRAMMPUNKT_BEZEICHNUNG_MAX = 100;
/** Name einer Einheiten-Vorlage (LLH-1042). */
export const EINHEIT_VORLAGE_NAME_MAX = 200;
/** Funkrufname einer Einheiten-Vorlage. */
export const EINHEIT_VORLAGE_FUNKRUFNAME_MAX = 100;
/** Bemerkung einer Einheiten-Vorlage. */
export const EINHEIT_VORLAGE_BEMERKUNG_MAX = 2_000;
/** Fahrzeuge je Einheiten-Vorlage. */
export const EINHEIT_VORLAGE_FAHRZEUGE_MAX = 50;
/** Personen der Stammbesetzung je Einheiten-Vorlage. */
export const EINHEIT_VORLAGE_PERSONAL_MAX = 200;
/** Kräfte je Sammel-Disposition im Request (LLH-1100, vor dem Entdoppeln). */
export const SAMMEL_MAX = 50;
/** Name der obersten Einheit beim Bilden aus einer Vorlage (LLH-1049). */
export const EINHEIT_NAME_MAX = 200;
/** Bemerkung einer Einheit im Einsatz (LLH-1075, LLH-1242). */
export const EINHEIT_BEMERKUNG_MAX = 2_000;
/** Funkrufname einer Einheit im Einsatz (LLH-1242). */
export const EINHEIT_FUNKRUFNAME_MAX = 200;
/** Verbindungen (Telefon, E-Mail …) je Abschnitt, Einheit, Führungsstelle (LLH-1134). */
export const VERBINDUNGEN_MAX = 10;
/** Nummer bzw. Adresse und Hinweis einer Verbindung (LLH-1134), wie im Kommunikationsplan. */
export const VERBINDUNG_TEXT_MAX = 200;
/** Funkrufname der Abschnittsleitung (LLH-1134), wie der Funkrufname einer Einheit. */
export const ABSCHNITT_RUFNAME_MAX = 200;
/** Erwähnungen je Chat-Nachricht im Request (LLH-1220, vor dem Entdoppeln). */
export const ERWAEHNUNGEN_MAX = 20;
/** Name eines Chat-Kanals (LLH-2195). */
export const CHAT_KANAL_NAME_MAX = 100;
/** Beschreibung eines Chat-Kanals (LLH-2195). */
export const CHAT_KANAL_BESCHREIBUNG_MAX = 2_000;
/**
 * Anhänge je ETB-Eintrag und je Chat-Nachricht (`MAX_ANHAENGE_JE_EINTRAG` in
 * `src/routes/etb.rs`; LLH-2195).
 */
export const ETB_ANHAENGE_MAX = 10;
/** Bezeichnung eines Verpflegungszeitfensters (LLH-1040). */
export const VERPFLEGUNG_ZEITFENSTER_BEZEICHNUNG_MAX = 200;
/** Bezeichnung einer Verpflegungsstelle. */
export const VERPFLEGUNG_STELLE_BEZEICHNUNG_MAX = 200;
/** Standort einer Verpflegungsstelle. */
export const VERPFLEGUNG_STANDORT_MAX = 500;
/** Bezeichnung eines Bereitstellungsraums (LLH-1302). */
export const BR_BEZEICHNUNG_MAX = 200;
/** Standort eines Bereitstellungsraums (LLH-1302). */
export const BR_STANDORT_MAX = 500;
/** Notiz eines Bereitstellungsraums (LLH-1302). */
export const BR_NOTIZ_MAX = 2_000;
/** Ort (Zuführungsziel) einer Verpflegungsausgabe. */
export const VERPFLEGUNG_ORT_MAX = 500;
/** Bemerkung einer Verpflegungsausgabe. */
export const VERPFLEGUNG_BEMERKUNG_MAX = 2_000;
/** Stellen je Verpflegungszeitfenster im Request (vor dem Entdoppeln). */
export const VERPFLEGUNG_STELLEN_JE_ZEITFENSTER_MAX = 20;
/** Bezeichnung einer Mahlzeit im Verpflegungsplan (LLH-1058). */
export const VERPFLEGUNG_VORLAGE_BEZEICHNUNG_MAX = 200;
/** Zeitfenster je Anfrage „Tag aus der Vorlage anlegen“ (LLH-1058). */
export const VERPFLEGUNG_AUS_VORLAGE_MAX = 24;
/** Menge einer Verpflegungsausgabe in EP (LLH-1032); ebenso jede Kostform darin. */
export const VERPFLEGUNG_EP_MAX = 100_000;
/** Bezeichnung eines Schichtmodells (LLH-1122). */
export const SCHICHTMODELL_BEZEICHNUNG_MAX = 100;
/** Bezeichnung einer Einsatz-Vorlage (LLH-1375). */
export const EINSATZ_VORLAGE_BEZEICHNUNG_MAX = 100;
/** Wechselzeiten je Schichtmodell, gezählt vor dem Entdoppeln. */
export const SCHICHTMODELL_WECHSELZEITEN_MAX = 24;
/** Mindestdauer bei Wechselzeiten in Minuten: ein Tag. */
export const SCHICHTMODELL_MINDESTDAUER_MAX_MINUTEN = 1_440;
/** Vorwarnung und Planungsvorlauf eines Schichtmodells in Minuten: ein Tag. */
export const SCHICHTMODELL_VORLAUF_MAX_MINUTEN = 1_440;
/** Rhythmus einer Schicht und eines Schichtmodells in Minuten: sieben Tage (LFH-635). */
export const ABLOESUNG_RHYTHMUS_MAX_MINUTEN = 10_080;
/** Höchstdienst des Einsatzes in Minuten, untere Grenze (LLH-1552, Schichtplan-Grenzwerte). */
export const SCHICHTPLAN_MAX_DIENST_MIN_MINUTEN = 60;
/** Höchstdienst des Einsatzes in Minuten, obere Grenze: ein Tag. */
export const SCHICHTPLAN_MAX_DIENST_MAX_MINUTEN = 1_440;
/** Mindestruhe des Einsatzes in Minuten, obere Grenze: ein Tag (die untere ist 0). */
export const SCHICHTPLAN_MIN_RUHE_MAX_MINUTEN = 1_440;
/** Ablöser je Schicht im Request, gezählt vor dem Entdoppeln (LLH-1132). */
export const ABLOESUNG_ABLOESER_MAX = 8;
/** Neue Besatzung beim Besatzungswechsel im Request, gezählt vor dem Entdoppeln (LLH-1150). */
export const ABLOESUNG_BESATZUNG_MAX = 50;
/** Bezeichnung einer Betreuungsstelle (LLH-1582); steht wörtlich im ETB. */
export const BETREUUNG_STELLE_BEZEICHNUNG_MAX = 200;
/** Standort einer Betreuungsstelle (LLH-1582), Ortstext wie die übrigen Orte. */
export const BETREUUNG_STELLE_STANDORT_MAX = 500;
/** Notiz einer Betreuungsstelle (LLH-1582). */
export const BETREUUNG_STELLE_NOTIZ_MAX = 2_000;
/** Personen je Schicht des Schichtplans im Request, gezählt vor dem Entdoppeln (LLH-1552). */
export const SCHICHTPLAN_PERSONEN_MAX = 50;
/** Soll-Anzahl eines Postens oder Blocks im Schichtplan (Spiegel `abloesung::schichtplan::SOLL_ANZAHL_MAX`, LLH-1586). */
export const SCHICHTPLAN_SOLL_ANZAHL_MAX = 200;
/** Schichten, die „Schichten erzeugen“ auf einmal anlegt (LLH-1552). */
export const SCHICHTPLAN_ERZEUGEN_MAX = 100;
/**
 * Bis zu dieser Dauer in Minuten ist ein Block des Schichtplans üblich; darüber fragt die
 * Oberfläche einmal nach, statt zu sperren (Spiegel
 * `abloesung::schichtplan::BLOCK_UEBLICH_MAX_MINUTEN`, LLH-2424).
 */
export const SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN = 1_440;
/** Notiz einer Schicht des Schichtplans (LLH-1552). */
export const SCHICHTPLAN_NOTIZ_MAX = 500;
/** Größte Schichtplan-Datei zum Einlesen in Bytes, 2 MiB (LLH-1556). */
export const SCHICHTPLAN_DATEI_MAX_BYTES = 2_097_152;
/** Größte Stammdaten-Datei zum Einlesen in Bytes, 2 MiB (LLH-1633). */
export const STAMMDATEN_DATEI_MAX_BYTES = 2_097_152;
/** Name und Organisation eines Helfers des Schichtplans (LLH-1552). */
export const SCHICHTPLAN_HELFER_TEXT_MAX = 200;
/** Telefon eines Helfers des Schichtplans (LLH-1552). */
export const SCHICHTPLAN_HELFER_TELEFON_MAX = 50;
/** Qualifikationen eines Helfers im Request, gezählt vor dem Entdoppeln (LLH-1552). */
export const SCHICHTPLAN_HELFER_QUALIFIKATIONEN_MAX = 20;
/** Bezeichnung einer Planung und eines Postens der Vorplanung (LLH-1585). */
export const PLANUNG_BEZEICHNUNG_MAX = 200;
/** Abschnitt eines Postens der Vorplanung, Freitext (LLH-1585). */
export const PLANUNG_ABSCHNITT_MAX = 200;
/** Ort einer Planung, wie der Einsatzort (LLH-1585). */
export const PLANUNG_ORT_MAX = 500;
/** Posten je Planung (LLH-1585). */
export const PLANUNG_POSTEN_MAX = 100;
/** Name einer Skizze an der Karte ohne Einsatz (LLH-2583). */
export const SKIZZE_NAME_MAX = 200;
/**
 * Höchstens so viele Tage zwischen Beginn und Ende einer Planung (LLH-1585; seit LLH-2425 366,
 * über 14 Tagen fragt die Oberfläche einmal nach, `planung/planungRegeln.ts`).
 */
export const PLANUNG_ZEITRAUM_MAX_TAGE = 366;
/** Leitung einer Betreuungsstelle (LLH-1044). */
export const BETREUUNG_LEITUNG_MAX = 200;
/** Kontakt der Leitung einer Betreuungsstelle (LLH-1044, Spalte `kontaktweg`). */
export const BETREUUNG_KONTAKTWEG_MAX = 200;
/** Unverträglichkeiten einer Person, Gesundheitsangabe (LLH-1612). */
export const PERSON_UNVERTRAEGLICHKEITEN_MAX = 200;
/** Personen je Registrierung an einer Betreuungsstelle (LLH-1612). */
export const REGISTRIERUNG_PERSONEN_MAX = 30;
/** Personen-Kennungen je Abmeldung an einer Betreuungsstelle (LLH-1612). */
export const ABMELDUNG_PERSONEN_MAX = 50;
/** Ziel beim Abmelden von der Betreuungsstelle, Freitext (LLH-1612); nie im ETB. */
export const BETREUUNG_ABMELDUNG_ZIEL_MAX = 200;
/**
 * Bezeichnung eines Evakuierungsbezirks (LLH-1560); die Lagekarte übernimmt sie beim Zeichnen als
 * Bezeichnung der Zone, darf also nie über `ZONE_LABEL_MAX` liegen.
 */
export const EVAKUIERUNG_BEZIRK_BEZEICHNUNG_MAX = 200;
/** Sammelstelle eines Evakuierungsbezirks (LLH-1560), Ortstext wie die übrigen Orte. */
export const EVAKUIERUNG_BEZIRK_SAMMELSTELLE_MAX = 500;
/** Notiz eines Evakuierungsbezirks (LLH-1560). */
export const EVAKUIERUNG_BEZIRK_NOTIZ_MAX = 2_000;
/** Grund einer Streichung oder Berichtigung in der Kräfte-Zeitachse (LLH-1455); steht im ETB. */
export const ZEITACHSE_GRUND_MAX = 500;
/** Einträge eines Qualifikationssolls (LLH-1553). */
export const QUALI_SOLL_MAX = 10;
/** Anzahl je Qualifikation im Qualifikationssoll (LLH-1553). */
export const QUALI_SOLL_ANZAHL_MAX = 50;
/** Soll-Anzahl der Kräfte einer UHS (LLH-1553). */
export const UHS_SOLL_ANZAHL_MAX = 200;
/** Notiz eines Nachtrags oder einer nachgetragenen Periode in der Kräfte-Zeitachse (LLH-1538). */
export const ZEITACHSE_NOTIZ_MAX = 500;
/** Empfänger eines Links auf das Lagebild für Externe (LLH-1496). */
export const LAGEBILD_EMPFAENGER_MAX = 80;
/** Bezeichnung eines Archiv-Schlüssels der Organisation (LLH-1494). */
export const ARCHIV_SCHLUESSEL_BEZEICHNUNG_MAX = 100;
/** Archiv-Schlüssel je Organisation (LLH-1494). */
export const ARCHIV_SCHLUESSEL_MAX = 10;
/** Name einer Anbindung (Maschinenzugang eines Fremdsystems, LLH-1652). */
export const ANBINDUNG_NAME_MAX = 80;
/** Ziel-URL eines Webhooks (LLH-1656), `public_api::webhook::URL_MAX`. */
export const WEBHOOK_URL_MAX = 2048;
/** Stelle der Freigabe an einem Zugang für Alarmmeldungen (LLH-1192), `routes::einwurf_zugaenge::FREIGABE_STELLE_MAX`. */
export const EINWURF_FREIGABE_STELLE_MAX = 200;
/** Name eines Adapters (LLH-2017), `routes::adapter::NAME_MAX`. */
export const ADAPTER_NAME_MAX = 80;
/** Geheimnis eines Adapters in Zeichen (LLH-2017), `adapter::geheimnis::GEHEIMNIS_MAX`. */
export const ADAPTER_GEHEIMNIS_MAX = 4096;
/** Anzeigename eines Kontos (LLH-1702); steht als Unterzeichner in der Erklärung einer Notübernahme. */
export const ANZEIGENAME_MAX = 200;
/** Bezeichnung eines Passkeys (LLH-2174), `routes::auth::PASSKEY_LABEL_MAX`. */
export const PASSKEY_LABEL_MAX = 80;
/** Größter Archivblock zum Einspielen in Bytes, 256 MiB (Spiegel `transfer::ARCHIV_BLOCK_MAX`, LLH-1711). */
export const ARCHIV_BLOCK_MAX_BYTES = 268_435_456;
/** Eingefügter oder gewählter privater Archiv-Schlüssel in Bytes (LLH-1711). */
export const ARCHIV_PRIVATSCHLUESSEL_MAX = 65_536;
/** Passphrase einer geschützten Schlüsseldatei in Bytes (LLH-1711). */
export const ARCHIV_PASSPHRASE_MAX = 1_024;
/** Name einer Fremdebene der Lagekarte (LLH-2099), `karte_fremdebene::NAME_MAX`. */
export const FREMDEBENE_NAME_MAX = 120;
/** Name einer Einsatzrolle (LLH-2282), `einsatzrolle::NAME_MAX`. */
export const EINSATZROLLE_NAME_MAX = 60;
/** Kurzbeschreibung einer Einsatzrolle (LLH-2282), `einsatzrolle::BESCHREIBUNG_MAX`. */
export const EINSATZROLLE_BESCHREIBUNG_MAX = 200;
