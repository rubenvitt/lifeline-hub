import type {
  Anlass,
  Bestaetiger,
  EntlassenAn,
  Fachrichtung,
  KrankenhausAuswahl,
  GegenRat,
  KoerperRegion,
  Massnahme,
  MassnahmeArt,
  PassZeile,
  Person,
  PersonAnhang,
  PersonAnlass,
  PersonAuswahl,
  PersonDetail,
  StornoStand,
  PersonKostform,
  PersonStatus,
  PersonZugriff,
  Sichtung,
  Sichtungskategorie,
  Transport,
  TransportArt,
  TransportPrioritaet,
  TransportDurch,
  TransportmittelAuswahl,
  VerbleibAngaben,
  Unterschrift,
  UhsZielAuswahl,
  VersorgendeEinheitAuswahl,
  Verbleib,
  VerbleibArt,
  VerbleibStatus,
  Verlaufsnotiz,
  Verletzung,
  VerletzungAnsicht,
  VerletzungArt,
  VerletzungSchwere,
  Abgleich,
} from './types';
import {
  apiDatei,
  apiGet,
  apiSend,
  apiUploadMitFortschritt,
  type ApiSendOptionen,
  type UploadFortschritt,
} from './client';
import { UPLOAD_TIMEOUT_MS } from './upload';
import { EXPORT_TIMEOUT_MS } from './exportTimeout';
import { patchBody } from './patchTriState';
import { registrierNummer } from '../anzeige/registrierNummer';

/** Felder, die beim Anlegen/Bearbeiten gesetzt werden können (alle optional). */
export interface PersonEingabe {
  name?: string | null;
  vorname?: string | null;
  geschlecht?: string | null;
  geburtsdatum?: string | null;
  alter_geschaetzt?: number | null;
  herkunft_adresse?: string | null;
  antreff_ort?: string | null;
  melder_kontakt?: string | null;
  notiz?: string | null;
  /** Zustand in Kurzform (Freitext). `null` leert im PATCH. */
  zustand?: string | null;
  /**
   * Fundort-Koordinate (WGS84). Nur als Paar: eine halbe Koordinate ist 422, im PATCH gegen den
   * Bestand geprüft; `{ antreff_lon: null }` allein scheitert also.
   */
  antreff_lat?: number | null;
  antreff_lon?: number | null;
  /**
   * „vermisst seit“ als `YYYY-MM-DD HH:MM:SS` in UTC. Nur bei Status `vermisst` (sonst 422),
   * höchstens 5 min in der Zukunft (sonst 400). Beim Anlegen ohne Angabe setzt der Server die
   * Meldezeit. Im PATCH ist `null` ein 400; das Feld darf deshalb nie über die Formular-Lesart
   * (`undefined` → `null`) mitlaufen, wenn es nicht gesetzt werden soll.
   */
  vermisst_seit?: string | null;
  /** PAT-Nummer (LLH-1326), höchstens `PAT_NUMMER_MAX` Zeichen; `null` leert. Nur im PATCH. */
  pat_nummer?: string | null;
  /** Kontamination: `true`/`false`, `null` = keine Angabe (nicht „nein“). Nur im PATCH. */
  kontamination?: boolean | null;
  /**
   * Versorgende Einheit (LLH-1567, design.md D4): aktiv und im Einsatz (sonst 422); `null` leert
   * im PATCH.
   */
  versorgende_einheit_id?: number | null;
  /** Meldung, aus der die Person angelegt wird (LLH-1567, D5). Nur beim Anlegen. */
  meldung_id?: number;
  /** Kostform (LLH-1612); `null` leert. Nur im PATCH, angelegt wird sie an der Registrierstelle. */
  kostform?: PersonKostform | null;
  /** Unverträglichkeiten, höchstens `PERSON_UNVERTRAEGLICHKEITEN_MAX`; `null` leert. Nur im PATCH. */
  unvertraeglichkeiten?: string | null;
}

/**
 * Feld-CAS im PATCH (LLH-1103, design.md D1 der Change `f8218h1i-personendaten-feldweise`): je
 * geändertem Feld der Wert beim Öffnen, unter demselben Namen wie die Änderung. `null` heißt
 * „leer erwartet“, die Koordinate steht nur als Paar (`antreff_lat` und `antreff_lon`). Weicht
 * der gespeicherte Wert ab, antwortet der Server mit 409 und schreibt nichts; ein Feld hier, das
 * die Änderung nicht nennt, ist 400. Ohne `erwartet` schreibt der PATCH ohne Vergleich.
 */
export type PersonErwartet = PersonEingabe;

/** Offline-/Fastpath-fähige Anlage. `client_id` macht einen Replay nach
 * verloren gegangener Antwort idempotent; `status` vermeidet den unsicheren
 * zweiten Request bei „Vermisst“/„Betroffen“. */
export interface PersonAnlegenEingabe extends PersonEingabe {
  status?: Extract<PersonStatus, 'erfasst' | 'vermisst' | 'betroffen'>;
  client_id?: string;
  /**
   * Erst-Sichtung in derselben Anlage: das Backend schreibt sie in DERSELBEN Transaktion und hebt
   * `erfasst → betroffen`; die Antwort trägt bereits `aktuelle_sichtung`. Kein nachgeschobener
   * POST auf `/sichtung`: der liefe an der `client_id`-Idempotenz der Offline-Queue vorbei. Mit
   * `status: 'vermisst'` ist das 422.
   */
  sichtung?: Sichtungskategorie;
  /** Wer die Erst-Sichtung am Gerät namentlich bestätigt (LFH-1046): Kennung im Einsatzpersonal.
   * Nur mit `sichtung` und nur an einem gekoppelten Gerät, sonst 422. */
  bestaetigt_personal_id?: number | null;
  /** Wartebereich-Eintritt in derselben Transaktion wie die Anlage (bleibt beim Offline-Replay an
   * der client_id); `vermisst` + UHS ist 422. */
  uhs_id?: number | null;
  /** Anlass der Hilfeleistung in derselben Anlage (LLH-1566); mit `status: 'vermisst'` 422. */
  anlass?: PersonAnlass;
  /** Erfassungszeit einer ohne Netz vorgemerkten Aufnahme (`YYYY-MM-DD HH:MM:SS`, UTC; LLH-1330):
   * Anlage, Erst-Sichtung, Eintritt in den UHS-Eingang (LLH-1515) und ihre ETB-Einträge tragen sie.
   * Fehlt sie, gilt die Serverzeit. Setzt nur die Warteschlange. */
  zeitpunkt_at?: string | null;
  /** Maßnahmen in derselben Anlage (LLH-1572), ohne Doppelte; mit `status: 'vermisst'` 422. */
  massnahmen?: MassnahmeArt[];
  /**
   * Der leichte Fall, versorgt und entlassen (LLH-1572, design.md D1): Verbleib „Entlassung“ im
   * selben Schritt, an einer UHS mit Austritt, und EIN ETB-Eintrag.
   */
  entlassen?: boolean;
  /**
   * „RTW nötig“ am Einheitengerät (LLH-1580, K1/K2): der Server legt im selben Schritt eine
   * bestätigungspflichtige Sofortmeldung der eigenen Einheit an und verknüpft sie als `meldung_id`.
   * Nur mit Netz: nie über die Warteschlange senden (dort 422), sondern {@link legePersonAn}.
   */
  rtw?: boolean;
}

export function listePersonen(
  einsatzId: number,
  filter: { status?: PersonStatus; betreuungsstelleId?: number } = {},
): Promise<Person[]> {
  const q = new URLSearchParams();
  if (filter.status) q.set('status', filter.status);
  // LLH-1044: nur Personen, deren aktueller Verbleib diese Betreuungsstelle ist (Serverfilter,
  // dasselbe Recht wie die Liste, nicht protokolliert).
  if (filter.betreuungsstelleId != null) {
    q.set('betreuungsstelle_id', String(filter.betreuungsstelleId));
  }
  const qs = q.toString();
  return apiGet<Person[]>(`/api/incidents/${einsatzId}/persons${qs ? `?${qs}` : ''}`);
}

/**
 * Schlanke Auswahl je nicht stornierter Person (`id`, `registrier_nr`, `name`, `vorname`,
 * `status`) ohne Freitexte, für Picker, Sprungpalette und Chat-Bezug (LFH-940). Hinter
 * demselben Recht wie die Liste, ohne Zugriffsprotokoll.
 */
export function listePersonenAuswahl(einsatzId: number): Promise<PersonAuswahl[]> {
  return apiGet<PersonAuswahl[]>(`/api/incidents/${einsatzId}/persons/selection`);
}

/**
 * Ordnung der Personenliste und der Auswahl, wie `ORDER BY registrier_nr` im Server
 * (`crates/lifeline-einsatz/src/person/repo.rs`); die Nummer ist je Einsatz eindeutig.
 */
export function comparePersonen(
  a: { registrier_nr: number },
  b: { registrier_nr: number },
): number {
  return a.registrier_nr - b.registrier_nr;
}

/** Eine Zeile der Liste in der Form der Personenauswahl; eine stornierte gehört nicht hinein. */
export function toPersonAuswahl(p: Person): PersonAuswahl | null {
  if (p.storniert_at != null) return null;
  return {
    id: p.id,
    registrier_nr: p.registrier_nr,
    status: p.status,
    name: p.name,
    vorname: p.vorname,
    pat_nummer: p.pat_nummer,
  };
}

/**
 * Eine Person in der Form der Liste, auch storniert, für den Zeilenabgleich (LLH-1682). Wie die
 * Liste nicht protokolliert; das Detail (`ladePerson`) schreibt je Abruf eine Audit-Zeile und
 * ist deshalb keine Zeilenquelle.
 */
export function loadPersonZeile(einsatzId: number, personId: number): Promise<Person> {
  return apiGet<Person>(`/api/incidents/${einsatzId}/persons/${personId}/row`);
}

/**
 * Personenliste für die Druckansicht (LFH-727). Schreibt serverseitig EINEN `druck`-Eintrag ins
 * Zugriffsprotokoll und liefert sonst dieselbe Menge wie `listePersonen`. Deshalb nie still
 * wiederholen und nie aus dem Cache der Liste ersetzen (`frontend/src/druck/AGENTS.md`).
 */
export function ladePersonenDruck(einsatzId: number): Promise<Person[]> {
  return apiGet<Person[]>(`/api/incidents/${einsatzId}/persons/print`);
}

/**
 * Zeilen der PASS-Liste für ihre Druckansicht (LLH-1198). Nur für die Einsatzleitung; schreibt
 * serverseitig EINEN `pass_druck`-Eintrag ins Zugriffsprotokoll. Nie still wiederholen.
 */
export function loadPassListeDruck(einsatzId: number): Promise<PassZeile[]> {
  return apiGet<PassZeile[]>(`/api/incidents/${einsatzId}/persons/print?profile=pass`);
}

/** PASS-Liste als CSV für Excel (LLH-1198). Nur für die Einsatzleitung; schreibt serverseitig
 *  JE ABRUF einen `pass_export`-Eintrag. */
export function loadPassListeExport(einsatzId: number): Promise<Blob> {
  return apiDatei(`/api/incidents/${einsatzId}/persons/export?profile=pass`, {
    timeoutMs: EXPORT_TIMEOUT_MS,
  });
}

/** CSV aller nicht stornierten Personen des Einsatzes (`routes/einsatz_person.rs`, `export`).
 *  Schreibt serverseitig JE ABRUF einen `export`-Audit-Eintrag. */
export function ladePersonenExport(einsatzId: number): Promise<Blob> {
  return apiDatei(`/api/incidents/${einsatzId}/persons/export`, { timeoutMs: EXPORT_TIMEOUT_MS });
}

export function ladePerson(einsatzId: number, personId: number): Promise<PersonDetail> {
  // Schreibt serverseitig EINEN detail-Audit-Eintrag.
  return apiGet<PersonDetail>(`/api/incidents/${einsatzId}/persons/${personId}`);
}

/**
 * Storno-Stand einer Person für ihre offene Detailseite (LLH-1832, Spec `storno-sperre`): nur
 * `storniert_at` und der Name des Stornierenden. Schreibt KEINEN Audit-Eintrag, deshalb darf ihn
 * der Live-Abgleich bei jedem `person`-Ereignis abrufen; das Detail nicht.
 */
export function loadPersonStand(einsatzId: number, personId: number): Promise<StornoStand> {
  return apiGet<StornoStand>(`/api/incidents/${einsatzId}/persons/${personId}/state`);
}

/**
 * Druckansicht einer Person (LLH-1120, Spec `druck-dokumente`): dasselbe Detail, aber
 * serverseitig als `druck`-Eintrag mit Person im Zugriffsprotokoll. Nie still wiederholen und nie
 * aus dem Cache des Details ersetzen (`frontend/src/druck/AGENTS.md`, Personendruck).
 */
export function loadPersonDruck(einsatzId: number, personId: number): Promise<PersonDetail> {
  return apiGet<PersonDetail>(`/api/incidents/${einsatzId}/persons/${personId}/print`);
}

export function legePersonAn(
  einsatzId: number,
  daten: PersonAnlegenEingabe,
  optionen?: ApiSendOptionen,
): Promise<Person> {
  return apiSend<Person>(`/api/incidents/${einsatzId}/persons`, 'POST', daten, optionen);
}

/** Bearbeitet die Identitäts-/Kontextfelder. `basisGeaendertAt` aktiviert das optimistische
 *  Lock (stimmt der Stand nicht mehr → 409); ohne ihn (Overwrite aus dem Konfliktdialog) wird
 *  bewusst blind überschrieben.
 *
 *  `daten` kommt aus EINEM Formular, deshalb die Formular-Lesart (`undefined` = geleert =
 *  löschen, siehe `api/patchTriState.ts`). Beim POST (`legePersonAn`) heißt `null` dagegen
 *  „nicht gesetzt“. */
export function aktualisierePerson(
  einsatzId: number,
  personId: number,
  daten: PersonEingabe,
  basisGeaendertAt?: string,
): Promise<Person> {
  const body = patchBody(daten, basisGeaendertAt);
  return apiSend<Person>(`/api/incidents/${einsatzId}/persons/${personId}`, 'PATCH', body);
}

/**
 * Die einzeln schreibbaren Personendaten (LLH-1103, Spec `personendaten-bearbeiten`) mit ihrem
 * Wire-Wert; `null` leert. Die Koordinate ist EIN Feld und geht als Paar `antreff_lat`/`antreff_lon`.
 * „vermisst seit“ lässt sich nicht leeren (`null` ist am Server 400).
 */
export interface PersonFeldEingabe {
  name: string | null;
  vorname: string | null;
  geschlecht: string | null;
  geburtsdatum: string | null;
  alter_geschaetzt: number | null;
  herkunft_adresse: string | null;
  antreff_ort: string | null;
  melder_kontakt: string | null;
  notiz: string | null;
  koordinate: { lat: number; lon: number } | null;
  vermisst_seit: string;
  /** LLH-1612. */
  kostform: PersonKostform | null;
  unvertraeglichkeiten: string | null;
  /** Kopf und Liste (LLH-1945): Zustand / Verdacht, PAT-Nummer und Kontamination. */
  zustand: string | null;
  pat_nummer: string | null;
  kontamination: boolean | null;
}
export type PersonFeld = keyof PersonFeldEingabe;

function feldAufWire<K extends PersonFeld>(feld: K, wert: PersonFeldEingabe[K]): PersonEingabe {
  if (feld === 'koordinate') {
    const k = wert as PersonFeldEingabe['koordinate'];
    return { antreff_lat: k?.lat ?? null, antreff_lon: k?.lon ?? null };
  }
  return { [feld]: wert } as PersonEingabe;
}

/**
 * Ein Feld der Personendaten schreiben, mit Feld-CAS (design.md D1): `erwartet` ist der Wert beim
 * Öffnen (`null` = leer); weicht der gespeicherte ab, antwortet der Server mit 409 und schreibt
 * nichts. `erwartet` `undefined` schreibt ohne Vergleich („Meine Änderung übernehmen“ nach der Rückfrage).
 * Der Body nennt nur dieses Feld, kein anderes wird geleert. Auch Zustand, PAT-Nummer und
 * Kontamination gehen hierüber (LLH-1945); `aktualisierePerson` bleibt für andere Aufrufer.
 */
export function savePersonFeld<K extends PersonFeld>(
  einsatzId: number,
  personId: number,
  feld: K,
  wert: PersonFeldEingabe[K],
  erwartet: PersonFeldEingabe[K] | undefined,
): Promise<Person> {
  const body: PersonEingabe & { erwartet?: PersonErwartet } = feldAufWire(feld, wert);
  if (erwartet !== undefined) body.erwartet = feldAufWire(feld, erwartet);
  return apiSend<Person>(`/api/incidents/${einsatzId}/persons/${personId}`, 'PATCH', body);
}

export function setzePersonStatus(
  einsatzId: number,
  personId: number,
  status: PersonStatus,
): Promise<Person> {
  return apiSend<Person>(`/api/incidents/${einsatzId}/persons/${personId}/status`, 'POST', {
    status,
  });
}

export function stornierePerson(einsatzId: number, personId: number): Promise<void> {
  return apiSend<void>(`/api/incidents/${einsatzId}/persons/${personId}`, 'DELETE');
}

export function ladePersonAudit(einsatzId: number, personId: number): Promise<PersonZugriff[]> {
  return apiGet<PersonZugriff[]>(`/api/incidents/${einsatzId}/persons/${personId}/audit`);
}

/**
 * Zugriffe auf die ganze Personenliste (Export, Druck), neueste zuerst (LFH-916). Nur die
 * Einsatzleitung (sonst 403); der Abruf wird selbst nicht protokolliert.
 */
export function ladePersonenListenzugriffe(einsatzId: number): Promise<PersonZugriff[]> {
  return apiGet<PersonZugriff[]>(`/api/incidents/${einsatzId}/persons/list-accesses`);
}

/** Registriernummer-Anzeige wie im Backend (R-042). */
export function registrierAnzeige(nr: number): string {
  return registrierNummer('R', nr);
}

/**
 * Ohne Netz vormerkbar (LLH-1138, Spec `personen-verlauf`): jeder medizinische Eintrag einer
 * Person nimmt `client_id` (Replay ohne zweiten Eintrag) und `zeitpunkt_at` (Erfassungszeit,
 * serverseitig gekappt). Gesetzt werden beide nur über `offline/schreiben.ts`.
 */
export interface OfflineEintragEingabe {
  client_id?: string | null;
  zeitpunkt_at?: string | null;
}

/** Eine Nachsichtung. `bestaetigt_personal_id` nennt am Gerät die bestätigende Person (LFH-1046);
 * eine Person schickt es nie (422). */
export interface SichtungEingabe extends OfflineEintragEingabe {
  kategorie: Sichtungskategorie;
  notiz?: string | null;
  bestaetigt_personal_id?: number | null;
}

/** Sichtung (Triage) erfassen. Hebt erfasst→betroffen serverseitig an. */
export function erfasseSichtung(
  einsatzId: number,
  personId: number,
  eingabe: SichtungEingabe,
  optionen?: ApiSendOptionen,
): Promise<Sichtung> {
  const { bestaetigt_personal_id, notiz, ...rest } = eingabe;
  return apiSend<Sichtung>(
    `/api/incidents/${einsatzId}/persons/${personId}/triage`,
    'POST',
    {
      ...rest,
      notiz: notiz ?? null,
      ...(bestaetigt_personal_id != null ? { bestaetigt_personal_id } : {}),
    },
    optionen,
  );
}

/** Auswahl „Bestätigt von“ am UHS-Gerät (LFH-1046): das Personal des Einsatzes. Eine Person und
 * der Lagemonitor bekommen 403. */
export function ladeBestaetiger(einsatzId: number): Promise<Bestaetiger[]> {
  return apiGet<Bestaetiger[]>(`/api/incidents/${einsatzId}/persons/confirmers`);
}

/**
 * Wahl der versorgenden Einheit (LLH-1567, design.md D4): aktive Einheiten des Einsatzes mit
 * Abschnitt, am Modul Personen. Nicht am gekoppelten Gerät.
 */
/** Aktive UHS als Ziel „Zur UHS“ am Einheitengerät (LLH-1580, K3): nur Kennung und Bezeichnung. */
export function ladeUhsZiele(einsatzId: number): Promise<UhsZielAuswahl[]> {
  return apiGet<UhsZielAuswahl[]>(`/api/incidents/${einsatzId}/persons/uhs`);
}

export function ladeVersorgendeEinheiten(einsatzId: number): Promise<VersorgendeEinheitAuswahl[]> {
  return apiGet<VersorgendeEinheitAuswahl[]>(`/api/incidents/${einsatzId}/persons/units`);
}

/**
 * Die versorgende Einheit setzen oder leeren (LLH-1567, D4), mit Feld-CAS wie die Personendaten:
 * `erwartet` ist die Einheit beim Öffnen (`null` = keine); weicht sie ab, antwortet der Server 409.
 */
export function savePersonEinheit(
  einsatzId: number,
  personId: number,
  einheitId: number | null,
  erwartet: number | null,
): Promise<Person> {
  return apiSend<Person>(`/api/incidents/${einsatzId}/persons/${personId}`, 'PATCH', {
    versorgende_einheit_id: einheitId,
    erwartet: { versorgende_einheit_id: erwartet },
  });
}

/** Vorschläge zum Rettungsmittel der Verbleib-Maske (LLH-1332, Spec `patienten-uebergabe`). */
export function ladeTransportmittel(einsatzId: number): Promise<TransportmittelAuswahl> {
  return apiGet<TransportmittelAuswahl>(`/api/incidents/${einsatzId}/persons/transport-means`);
}

/**
 * Die aktiven Krankenhäuser aus dem Katalog „Externe Stellen“ als Vorschläge für das Ziel eines
 * Transports (LLH-2551); einsatzbezogen, damit auch das UHS-Gerät sie liest.
 */
export function ladeKrankenhaeuser(einsatzId: number): Promise<KrankenhausAuswahl[]> {
  return apiGet<KrankenhausAuswahl[]>(`/api/incidents/${einsatzId}/persons/hospitals`);
}

/**
 * Angaben des maßgeblichen Verbleibs je Person für den Einsatzbericht (LLH-1575, design.md D3):
 * Rettungsmittel, „Entlassen an“, „gegen Rat“, Unterschrift. Nur Personen mit Angabe.
 */
export function ladeVerbleibAngaben(einsatzId: number): Promise<VerbleibAngaben[]> {
  return apiGet<VerbleibAngaben[]>(`/api/incidents/${einsatzId}/persons/whereabouts-details`);
}

export interface VerbleibEingabe extends OfflineEintragEingabe {
  art: VerbleibArt;
  transportmittel?: string | null;
  ziel?: string | null;
  status?: VerbleibStatus | null;
  notiz?: string | null;
  /**
   * Betreuungsstelle, nur bei `art: 'notunterkunft'` (sonst 422) und nur mit Lesezugriff auf das
   * Modul Betreuung (sonst 403). Der Server kopiert keinen Namen ins Ziel.
   */
  betreuungsstelle_id?: number | null;
  /** Wer den Verbleib am Gerät namentlich bestätigt (LFH-1046); eine Person schickt es nie. */
  bestaetigt_personal_id?: number | null;
  /** Wer fährt (LLH-1332), nur bei `art: 'transport'`. */
  transport_durch?: TransportDurch | null;
  /** Disposition des Fahrzeugs eines Eigentransports (LLH-1332), Pflicht bei `eigen`. */
  einsatz_fahrzeug_id?: number | null;
  /** Einsatznummer der Leitstelle (LLH-1568), nur beim fremden Transport. */
  leitstelle_einsatznummer?: string | null;
  /** An wen entlassen wurde (LLH-1568), nur bei `entlassung`. */
  entlassen_an?: EntlassenAn | null;
  /** Was gegen Rat abgelehnt wurde (LLH-1568), bei Entlassung und Transport. */
  gegen_rat?: GegenRat | null;
  /** Unterschrift zur Ablehnung (LLH-1568), nur mit `gegen_rat`. */
  unterschrift?: Unterschrift | null;
}
export function erfasseVerbleib(
  einsatzId: number,
  personId: number,
  daten: VerbleibEingabe,
  optionen?: ApiSendOptionen,
): Promise<Verbleib> {
  return apiSend<Verbleib>(
    `/api/incidents/${einsatzId}/persons/${personId}/whereabouts`,
    'POST',
    daten,
    optionen,
  );
}

/** Eine Verlaufsnotiz; ihr Text liegt ohne Netz in der Warteschlange (design.md D8). */
export interface NotizEingabe extends OfflineEintragEingabe {
  text: string;
}

/** Befund-/Verlaufsnotiz (append-only, KEIN ETB-Eintrag). */
export function legeNotizAn(
  einsatzId: number,
  personId: number,
  eingabe: NotizEingabe,
  optionen?: ApiSendOptionen,
): Promise<Verlaufsnotiz> {
  return apiSend<Verlaufsnotiz>(
    `/api/incidents/${einsatzId}/persons/${personId}/notes`,
    'POST',
    eingabe,
    optionen,
  );
}

// ---------- PAT-Kern: Transport, Maßnahmen, Verletzungen (Change `y18v58dt-pat-kern`) ----------
//
// Je Schreibweg GENAU EINE Funktion, und jede Oberfläche ruft sie nur über ihre eine Mutation im
// Patientenkopf, dort über `offline/schreiben.ts` (`savePersonEintragOfflineCapable`, design.md
// D8). Das Aufheben bleibt online: seine Route kennt weder `client_id` noch Erfassungszeit.

/** Ein Anlass der Hilfeleistung (LLH-1566): ein Katalogwert, `null` hebt ihn auf. Kein ETB. */
export interface AnlassEingabe extends OfflineEintragEingabe {
  anlass: PersonAnlass | null;
}

/** Anlass festlegen: ein neuer Eintrag im Verlauf, der jüngste gilt. */
export function saveAnlass(
  einsatzId: number,
  personId: number,
  eingabe: AnlassEingabe,
  optionen?: ApiSendOptionen,
): Promise<Anlass> {
  return apiSend<Anlass>(
    `/api/incidents/${einsatzId}/persons/${personId}/reason`,
    'POST',
    eingabe,
    optionen,
  );
}

/** Ein voller Transportstand (Spec `personen-transport`): jedes Feld einzeln leer, alle leer
 * heben den Transport auf. Am Gerät optional „Bestätigt von“ (LFH-1046). */
export interface TransportEingabe extends OfflineEintragEingabe {
  prioritaet: TransportPrioritaet | null;
  art: TransportArt | null;
  fachrichtung: Fachrichtung | null;
  /** PZC (LLH-2550): Rückmeldeindikation aus der Liste `pzc_liste`. */
  pzc_indikation?: string | null;
  /** 1 Notfall, 2 stationär, 3 ambulant. */
  pzc_dringlichkeit?: 1 | 2 | 3 | null;
  /** Kennung der Liste der Indikation; fehlt = die Liste, die im Einsatz gilt. */
  pzc_liste?: string | null;
  /** Die Dringlichkeit ist der unveränderte Vorschlag aus der Sichtung. */
  pzc_dringlichkeit_aus_sk?: boolean;
  /**
   * Zuweisung der Leitstelle (LLH-2552), Text. Teil des vollen Stands: wer einen Stand sendet,
   * trägt sie mit, sonst hebt er sie auf.
   */
  zielklinik?: string | null;
  bestaetigt_personal_id?: number | null;
  /**
   * Der Stand beim Öffnen (LLH-2744): der Server übernimmt jede Angabe, die gegen ihn nicht
   * geändert ist, aus dem aktuellen Stand; ändern zwei dieselbe Angabe, ist das 409 `veraltet`
   * (vorgemerkt ohne Netz gilt die eigene Erfassung). Fehlt er, gilt der Stand wie gesendet.
   */
  erwartet?: TransportErwartetEingabe;
}

/** Ein Transportstand je Angabe in Wire-Form, leer = `null` (LLH-2744). */
export interface TransportErwartetEingabe {
  prioritaet: TransportPrioritaet | null;
  art: TransportArt | null;
  fachrichtung: Fachrichtung | null;
  pzc_indikation: string | null;
  /** Nur mit Indikation. */
  pzc_liste: string | null;
  pzc_dringlichkeit: 1 | 2 | 3 | null;
  /** Nur mit Dringlichkeit `true`. */
  pzc_dringlichkeit_aus_sk: boolean;
  zielklinik: string | null;
}

/** Transport festlegen: ein neuer Eintrag im Verlauf; ETB nur beim Wechsel der Priorität. */
export function saveTransport(
  einsatzId: number,
  personId: number,
  eingabe: TransportEingabe,
  optionen?: ApiSendOptionen,
): Promise<Transport> {
  return apiSend<Transport>(
    `/api/incidents/${einsatzId}/persons/${personId}/transport`,
    'POST',
    eingabe,
    optionen,
  );
}

/** Eine Maßnahme aus dem festen Katalog (Spec `personen-massnahmen`); ohne `zeitpunkt_at` gilt die
 * Erfassung als Durchführung (vorgemerkt: die Zeit des Vormerkens). Kein ETB. */
export interface MassnahmeEingabe extends OfflineEintragEingabe {
  art: MassnahmeArt;
  bestaetigt_personal_id?: number | null;
  /** Erfassung am Gerät (LLH-2466); `zeitpunkt_at` ist hier die Durchführung. Der Server prüft
   *  damit nur „Bestätigt von“ einer inzwischen entlassenen Person und speichert sie nicht. */
  erfasst_at?: string | null;
}

export function createMassnahme(
  einsatzId: number,
  personId: number,
  eingabe: MassnahmeEingabe,
  optionen?: ApiSendOptionen,
): Promise<Massnahme> {
  return apiSend<Massnahme>(
    `/api/incidents/${einsatzId}/persons/${personId}/interventions`,
    'POST',
    eingabe,
    optionen,
  );
}

/** Hebt eine Maßnahme genau einmal auf (zweites Aufheben 409). */
export function revokeMassnahme(
  einsatzId: number,
  personId: number,
  massnahmeId: number,
): Promise<Massnahme> {
  return apiSend<Massnahme>(
    `/api/incidents/${einsatzId}/persons/${personId}/interventions/${massnahmeId}/void`,
    'POST',
  );
}

/** Eine Verletzung am Körperschema (Spec `personen-verletzungen`): Region muss in der Ansicht
 * liegen (sonst 422), die Lage `x`/`y` nur als Paar, je 0..1. Kein ETB. */
export interface VerletzungEingabe extends OfflineEintragEingabe {
  ansicht: VerletzungAnsicht;
  region: KoerperRegion;
  art: VerletzungArt;
  schwere?: VerletzungSchwere | null;
  x?: number;
  y?: number;
  notiz?: string | null;
  bestaetigt_personal_id?: number | null;
}

export function createVerletzung(
  einsatzId: number,
  personId: number,
  eingabe: VerletzungEingabe,
  optionen?: ApiSendOptionen,
): Promise<Verletzung> {
  return apiSend<Verletzung>(
    `/api/incidents/${einsatzId}/persons/${personId}/injuries`,
    'POST',
    eingabe,
    optionen,
  );
}

/** Hebt eine Verletzung genau einmal auf; die Nummer am Schema bleibt frei (Lücke). */
export function revokeVerletzung(
  einsatzId: number,
  personId: number,
  verletzungId: number,
): Promise<Verletzung> {
  return apiSend<Verletzung>(
    `/api/incidents/${einsatzId}/persons/${personId}/injuries/${verletzungId}/void`,
    'POST',
  );
}

/** Vermisstenabgleich vorschlagen (Verdacht). `vermisstPersonId` ist :pid. */
export function schlageAbgleichVor(
  einsatzId: number,
  vermisstPersonId: number,
  gefundenPersonId: number,
): Promise<Abgleich> {
  return apiSend<Abgleich>(
    `/api/incidents/${einsatzId}/persons/${vermisstPersonId}/matches`,
    'POST',
    { gefunden_person_id: gefundenPersonId },
  );
}

/** Abgleich entscheiden, nur Einsatzleitung. */
export function entscheideAbgleich(
  einsatzId: number,
  vermisstPersonId: number,
  abgleichId: number,
  entscheidung: 'bestaetigt' | 'verworfen',
): Promise<Abgleich> {
  return apiSend<Abgleich>(
    `/api/incidents/${einsatzId}/persons/${vermisstPersonId}/matches/${abgleichId}/decision`,
    'POST',
    { entscheidung },
  );
}

// ---------- Fotos und Dateien (LFH-757) ----------

const anhangBasis = (einsatzId: number, personId: number) =>
  `/api/incidents/${einsatzId}/persons/${personId}/attachments`;

/** Lebende Anhänge einer Person, neueste zuerst. Die Liste schreibt serverseitig KEIN Audit. */
export function listePersonAnhaenge(einsatzId: number, personId: number): Promise<PersonAnhang[]> {
  return apiGet<PersonAnhang[]>(anhangBasis(einsatzId, personId));
}

/** Legt EINE Datei an der Person ab (Feld `datei`), Timeout und Fortschritt wie die übrigen Uploads. */
export function legePersonAnhangAb(
  einsatzId: number,
  personId: number,
  datei: File,
  onFortschritt?: (stand: UploadFortschritt) => void,
): Promise<PersonAnhang> {
  const fd = new FormData();
  fd.append('datei', datei);
  return apiUploadMitFortschritt<PersonAnhang>(anhangBasis(einsatzId, personId), fd, {
    timeoutMs: UPLOAD_TIMEOUT_MS,
    onFortschritt,
  });
}

/** Entfernt einen Anhang (Soft-Delete mit ETB-Nachweis); `anhangId` ist die Linker-id. */
export function entfernePersonAnhang(
  einsatzId: number,
  personId: number,
  anhangId: number,
): Promise<void> {
  return apiSend<void>(`${anhangBasis(einsatzId, personId)}/${anhangId}`, 'DELETE');
}

/**
 * Download über die Personenroute, nie über `/attachments/{aid}` des Einsatzes (dort 404). Jeder
 * Abruf — auch die Revalidierung mit 304 — schreibt serverseitig eine Zeile ins Zugriffsprotokoll
 * der Person; deshalb nur als Verweis, den eine Person bewusst auslöst, nie als Vorschau.
 */
export function personAnhangDownloadPfad(
  einsatzId: number,
  personId: number,
  anhangId: number,
): string {
  return `${anhangBasis(einsatzId, personId)}/${anhangId}/file`;
}
