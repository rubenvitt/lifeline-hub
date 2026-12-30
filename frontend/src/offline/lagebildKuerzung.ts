import { EINSATZ_KEYS } from '../api/queryKeys';
import type { Fuehrungsstelle, MitgliedAnzeige, Person, PersonAuswahl } from '../api/types';
import { GAENGIGE_ARTEN } from '../nachforderungen/artVorschlaege';

/**
 * Datensparsamkeit an der Grenze zur Platte (LFH-1095, design.md D1/D2): was eine Ansicht ohne
 * Netz nicht braucht, geht nicht auf das Gerät. Fristen und Löschen greifen nur bei laufender
 * App; gegen ein ausgeschaltetes Gerät ohne Geräteverschlüsselung hilft nur, was nie dort lag.
 *
 * Gekürzt wird beim Speichern (Live und Vorrat) und vor dem `hydrate` (ein Stand aus der Zeit
 * davor). Der Live-Cache bleibt unberührt: ein Tab, dem nur das Netz wegfällt, zeigt weiter alles.
 */

/**
 * Jedes Feld der Personenantwort, eingeordnet. Ein neues Feld im generierten Typ bricht den
 * Typcheck, bis es hier steht; kopiert wird nur `behalten` (Positivliste). Ausgelassen sind die
 * Freitexte und der Fundort samt Koordinate (Entscheidung Ruben 09.10.2026: eine
 * Fundkoordinate ist oft die Wohnadresse). Sichtung, Verbleib und UHS/Platz bleiben: die UHS
 * arbeitet ohne Netz mit ihnen.
 */
export const PERSON_AUF_DER_PLATTE = {
  id: 'behalten',
  einsatz_id: 'behalten',
  registrier_nr: 'behalten',
  status: 'behalten',
  name: 'behalten',
  vorname: 'behalten',
  geschlecht: 'behalten',
  geburtsdatum: 'behalten',
  alter_geschaetzt: 'behalten',
  herkunft_adresse: 'auslassen',
  antreff_ort: 'auslassen',
  melder_kontakt: 'auslassen',
  notiz: 'auslassen',
  erfasst_at: 'behalten',
  erfasst_von: 'behalten',
  // LLH-2718: die Marke „gespielt“ (Rolle der Übung) ist kein Personendatum; ohne Netz soll
  // Gespieltes nicht wie Echtes aussehen.
  played_by: 'behalten',
  geaendert_at: 'behalten',
  geaendert_von: 'behalten',
  storniert_at: 'behalten',
  // LLH-1832: wer storniert hat, braucht nur das Banner der offenen Detailseite; die Listen führen
  // stornierte Personen ohnehin nicht.
  storniert_von: 'auslassen',
  storniert_von_name: 'auslassen',
  aktuelle_sichtung: 'behalten',
  aktuelle_sichtung_at: 'behalten',
  aktueller_verbleib: 'behalten',
  aktuelle_uhs_id: 'behalten',
  aktueller_platz_id: 'behalten',
  zustand: 'auslassen',
  antreff_lat: 'auslassen',
  antreff_lon: 'auslassen',
  vermisst_seit: 'behalten',
  aktuelle_verbleib_art: 'behalten',
  aktuelles_verbleib_ziel: 'behalten',
  aktueller_verbleib_status: 'behalten',
  aktuelle_verbleib_betreuungsstelle_id: 'behalten',
  // LLH-1326 (Change y18v58dt-pat-kern, design.md D9): die Kontamination ist eine
  // Statuskategorie wie die Sichtung und warnt die Kräfte auch ohne Netz.
  // LLH-2492 (Entscheidung Ruben 05.12.2026, LLH-2315; ersetzt D9 aus `y18v58dt-pat-kern`): die
  // PAT-Nummer ist ein Pseudonym und bleibt auf dem Gerät, damit die Suche über die
  // Patiententasche auch nach einem Neustart ohne Netz findet. Die Fachrichtung bleibt draußen.
  pat_nummer: 'behalten',
  kontamination: 'behalten',
  // LLH-1325 (design.md D9): Priorität und Art ordnen den Abtransport auch ohne Netz; die
  // Fachrichtung ist diagnosenah, die Zeit des Stands braucht ohne Netz niemand.
  transport_prioritaet: 'behalten',
  transport_art: 'behalten',
  transport_fachrichtung: 'auslassen',
  // LLH-2550: der PZC ist diagnosenah wie die Fachrichtung (Indikation „STEMI“, Dringlichkeit);
  // ohne Indikation sagt die Liste nichts.
  transport_pzc_indikation: 'auslassen',
  transport_pzc_dringlichkeit: 'auslassen',
  transport_pzc_liste: 'auslassen',
  // LLH-2552: die Marke „aus Sichtung“ fällt mit der Dringlichkeit. Die Zielklinik ist ein
  // Krankenhausname wie das Ziel des Verbleibs (oben behalten), das sie vorbelegt.
  transport_pzc_dringlichkeit_aus_sk: 'auslassen',
  transport_zielklinik: 'behalten',
  transport_at: 'auslassen',
  // LLH-1332: wer fährt, das Fahrzeug und der Versorgungszustand halten „Unterwegs“ und das
  // Ausblenden der Abgeschlossenen auch ohne Netz.
  aktueller_transport_durch: 'behalten',
  aktuelles_einsatz_fahrzeug_id: 'behalten',
  versorgung: 'behalten',
  // LLH-1567: versorgende Einheit und Herkunftsmeldung sind Verweise ohne Gesundheitsdatum; der
  // Patientenkopf nennt sie auch ohne Netz.
  versorgende_einheit_id: 'behalten',
  versorgende_einheit_name: 'behalten',
  versorgende_einheit_abschnitt_id: 'behalten',
  versorgende_einheit_abschnitt_name: 'behalten',
  meldung_id: 'behalten',
  meldung_lfd_nr: 'behalten',
  rtw_angefordert: 'behalten',
  // LLH-1566: der Anlass ist ein Katalogwert und bleibt ohne Netz wie die Sichtung (LLH-1109:
  // ohne Netz nur Katalogwerte); seine Zeit braucht ohne Netz niemand.
  anlass: 'behalten',
  anlass_at: 'auslassen',
  // LLH-1573: der Stand des angeforderten Rettungsmittels hält die Marke „RTW unterwegs“ an der
  // UHS auch ohne Netz. Behalten werden nur Art, Status und Zeit (`rettungsmittelKuerzen`): die
  // Rufnamen sind Freitext, die Einsatznummer der Leitstelle hängt an der Person.
  rettungsmittel: 'behalten',
  // LLH-1612: Haushalt und Kostform sind Verweis bzw. Katalogwert und halten die Registrierliste
  // ohne Netz lesbar; die Unverträglichkeiten sind Freitext und Gesundheitsangabe.
  haushalt_id: 'behalten',
  haushalt_nummer: 'behalten',
  haushalt_bezugsperson: 'behalten',
  kostform: 'behalten',
  unvertraeglichkeiten: 'auslassen',
} as const satisfies Record<keyof Person, 'behalten' | 'auslassen'>;

/**
 * Die Personenauswahl (LFH-940) hält Sprungpalette und Auswahlfelder ohne Netz am Leben: Nummer,
 * Name und Status bleiben, seit LLH-2492 auch die PAT-Nummer wie in der Vollliste (Entscheidung
 * Ruben 05.12.2026, LLH-2315; ersetzt D9 aus `y18v58dt-pat-kern`): die Palette findet eine Person
 * nach einem Neustart ohne Netz über die Patiententasche (Spec `sprungpalette`).
 */
export const PERSONENAUSWAHL_AUF_DER_PLATTE = {
  id: 'behalten',
  registrier_nr: 'behalten',
  status: 'behalten',
  name: 'behalten',
  vorname: 'behalten',
  pat_nummer: 'behalten',
} as const satisfies Record<keyof PersonAuswahl, 'behalten' | 'auslassen'>;

/**
 * Die eigene Führungsstelle (LLH-2492, Entscheidung Ruben 05.12.2026, LLH-2315): Funkplan,
 * Kommunikationsplan, Skizze, Organigramm und Lagekarte brauchen sie ohne Netz. Behalten wird,
 * was die Stelle als Ort und im Funk beschreibt; ausgelassen sind Adresse und Verbindungen
 * (LFH-849: Telefon und Adresse sind personenbezogen, sie werden geschwärzt) und die
 * Änderungsvermerke (Namen). Der gekürzte Datensatz trägt `verbindungen: []`, weil das Feld
 * Pflicht ist; die Marke (`nichtGeladen`) nennt die ausgelassenen Felder, die Inhalt hatten
 * (`fuehrungsstelleKuerzen`). Nur ohne Marke heißt die leere Liste „keine“.
 */
export const FUEHRUNGSSTELLE_AUF_DER_PLATTE = {
  art: 'behalten',
  bezeichnung: 'behalten',
  rufname: 'behalten',
  standort_lat: 'behalten',
  standort_lon: 'behalten',
  sprechgruppen: 'behalten',
  fahrzeug_ids: 'behalten',
  einsatzleiter: 'behalten',
  standort_adresse: 'auslassen',
  verbindungen: 'auslassen',
  vermerke: 'auslassen',
} as const satisfies Record<keyof Fuehrungsstelle, 'behalten' | 'auslassen'>;

/**
 * Die Führungsstelle im Dokument einer Fassung der Fernmeldepläne (LLH-2606, Entscheidung Ruben
 * 16.12.2026, Variante A): eine ausgegebene Fassung ist ein verteiltes Papier, ihr Ausdruck ohne
 * Netz soll derselbe sein wie mit Netz. Darum bleiben hier die Verbindungen (Telefon in Funkplan
 * und Kommunikationsplan); weg ist nur, was kein Plan zeigt: Adresse und Änderungsvermerke.
 */
export const FUEHRUNGSSTELLE_IN_DER_FASSUNG = {
  ...FUEHRUNGSSTELLE_AUF_DER_PLATTE,
  verbindungen: 'behalten',
} as const satisfies Record<keyof Fuehrungsstelle, 'behalten' | 'auslassen'>;

/**
 * Die Mitglieder des Einsatzes (LLH-2492): die Besetzung in Kommunikationsplan, Organigramm und
 * Skizze lebt davon. Ausgelassen ist nur der Benutzername, die Anmeldekennung; der Anzeigename
 * bleibt.
 */
export const MITGLIED_AUF_DER_PLATTE = {
  aktiv: 'behalten',
  anzeigename: 'behalten',
  benutzer_id: 'behalten',
  benutzername: 'auslassen',
  einsatz_rolle: 'behalten',
  fuehrungsfunktion: 'behalten',
  fuehrungsstelle: 'behalten',
  fuehrungsstelle_anzeige: 'behalten',
  rolle_id: 'behalten',
  rolle_name: 'behalten',
  rechte: 'behalten',
  zugewiesen_at: 'behalten',
} as const satisfies Record<keyof MitgliedAnzeige, 'behalten' | 'auslassen'>;

type Positivliste = Readonly<Record<string, 'behalten' | 'auslassen'>>;

function felder(liste: Positivliste, wert: 'behalten' | 'auslassen'): string[] {
  return Object.keys(liste)
    .filter((f) => liste[f] === wert)
    .sort();
}

const BEHALTEN = felder(PERSON_AUF_DER_PLATTE, 'behalten');
const AUSGELASSEN = felder(PERSON_AUF_DER_PLATTE, 'auslassen');
const AUSWAHL_BEHALTEN = felder(PERSONENAUSWAHL_AUF_DER_PLATTE, 'behalten');
const FS_BEHALTEN = felder(FUEHRUNGSSTELLE_AUF_DER_PLATTE, 'behalten');
const FS_AUSGELASSEN = felder(FUEHRUNGSSTELLE_AUF_DER_PLATTE, 'auslassen');
const FS_FASSUNG_BEHALTEN = felder(FUEHRUNGSSTELLE_IN_DER_FASSUNG, 'behalten');
const FS_FASSUNG_AUSGELASSEN = felder(FUEHRUNGSSTELLE_IN_DER_FASSUNG, 'auslassen');
const MITGLIED_BEHALTEN = felder(MITGLIED_AUF_DER_PLATTE, 'behalten');
const MITGLIED_AUSGELASSEN = felder(MITGLIED_AUF_DER_PLATTE, 'auslassen');

/** Nur die Felder der Positivliste, als neues Objekt. */
function nurBehaltene(quelle: Record<string, unknown>, behalten: readonly string[]) {
  const gekuerzt: Record<string, unknown> = {};
  for (const feld of behalten) if (feld in quelle) gekuerzt[feld] = quelle[feld];
  return gekuerzt;
}

/**
 * Marke am gekürzten Datensatz (D3): die Felder, die ohne Netz nicht geladen sind. Am Datensatz
 * statt an der Query, weil `setQueryData`-Updater neue Listen bauen, Datensätze aber per Spread
 * übernehmen. Der nächste Abruf mit Netz ersetzt die Liste, und die Marke ist weg.
 */
const MARKE = 'nicht_geladen';

/**
 * Rettungsmittel ohne Netz (LLH-1573): eine Positivliste wie die Person selbst. Behalten werden
 * Kennung, Status und erwartetes Eintreffen; die Art nur als gängiges Kürzel (`GAENGIGE_ARTEN`),
 * sonst neutral „Rettungsmittel“, denn „Was“ ist Freitext. Ohne Rufnamen (Freitext) und ohne
 * Einsatznummer der Leitstelle (personengebunden). Die Marke an der UHS braucht nur Art und
 * Status. Die Marke `nicht_geladen` am Stand nennt die ausgelassenen Felder: aus ihm belegt der
 * Verbleib nichts vor (`rettungsmittelGekuerzt`). Wiederholt angewandt gleich.
 */
function rettungsmittelKuerzen(r: unknown): unknown {
  if (r === null || typeof r !== 'object') return r;
  const quelle = r as Record<string, unknown>;
  const gekuerzt: Record<string, unknown> = { rufnamen: [], [MARKE]: RETTUNGSMITTEL_AUSGELASSEN };
  for (const feld of ['nachforderung_id', 'status', 'eintreffen_erwartet_at']) {
    if (feld in quelle) gekuerzt[feld] = quelle[feld];
  }
  gekuerzt.art =
    typeof quelle.art === 'string' && GAENGIGE_ARTEN.includes(quelle.art)
      ? quelle.art
      : RETTUNGSMITTEL_NEUTRAL;
  return gekuerzt;
}

/** Art eines Rettungsmittels ohne Netz, wenn „Was“ kein gängiges Kürzel ist. */
const RETTUNGSMITTEL_AUSGELASSEN = ['leitstelle_einsatznummer', 'rufnamen'];

/**
 * Ist dieser Rettungsmittel-Stand der gekürzte von der Platte (ohne Rufnamen und Einsatznummer)?
 * Dann taugt er nicht als Vorbelegung des Verbleibs: leere Rufnamen hieße sonst „keine zugesagt“.
 */
export function rettungsmittelGekuerzt(r: object | null | undefined): boolean {
  return r != null && MARKE in r;
}

export const RETTUNGSMITTEL_NEUTRAL = 'Rettungsmittel';

function personKuerzen(p: unknown): unknown {
  if (p === null || typeof p !== 'object') return p;
  const gekuerzt = nurBehaltene(p as Record<string, unknown>, BEHALTEN);
  if ('rettungsmittel' in gekuerzt) {
    gekuerzt.rettungsmittel = rettungsmittelKuerzen(gekuerzt.rettungsmittel);
  }
  gekuerzt[MARKE] = [...AUSGELASSEN];
  return gekuerzt;
}

/** Ein Eintrag der Personenauswahl, nur mit den Feldern der Positivliste; ohne Marke, denn die
 *  Auswahl zeigt kein ausgelassenes Feld an. */
function auswahlKuerzen(p: unknown): unknown {
  if (p === null || typeof p !== 'object') return p;
  return nurBehaltene(p as Record<string, unknown>, AUSWAHL_BEHALTEN);
}

/** Trägt dieses ausgelassene Feld der Führungsstelle Inhalt? Nur dann kommt es in die Marke. */
function hatInhalt(wert: unknown): boolean {
  if (typeof wert === 'string') return wert.trim() !== '';
  if (Array.isArray(wert)) return wert.length > 0;
  if (wert !== null && typeof wert === 'object') return Object.keys(wert).length > 0;
  return false;
}

/**
 * Die Führungsstelle; `verbindungen: []`, weil das Feld Pflicht ist. Die Marke nennt nur die
 * ausgelassenen Felder, die Inhalt hatten (LLH-2492): ein leeres `verbindungen` heißt dann
 * wahrheitsgemäß „keine“, und `fuehrungsstelleErfasst` erkennt eine Stelle, die nur Adresse oder
 * Telefon trug. Ohne solches Feld keine Marke. Wiederholt angewandt gleich: eine vorhandene Marke
 * bleibt, auch wenn das Feld dann leer ist.
 */
function fuehrungsstelleKuerzen(fs: unknown): unknown {
  return fsNachListe(fs, FS_BEHALTEN, FS_AUSGELASSEN);
}

function fsNachListe(
  fs: unknown,
  behalten: readonly string[],
  ausgelassen: readonly string[],
): unknown {
  if (fs === null || typeof fs !== 'object') return fs;
  const quelle = fs as Record<string, unknown>;
  const alteMarke = Array.isArray(quelle[MARKE]) ? (quelle[MARKE] as unknown[]) : [];
  const marke = ausgelassen.filter((f) => hatInhalt(quelle[f]) || alteMarke.includes(f));
  return {
    verbindungen: [],
    ...nurBehaltene(quelle, behalten),
    ...(marke.length > 0 ? { [MARKE]: marke } : {}),
  };
}

/** Ist dieser Key das Dokument einer Fassung (`[fernmeldewesen, id, 'fassungen', nummer]`)? */
function istFassungsDokument(key: readonly unknown[]): boolean {
  return (
    key.length === 4 &&
    key[0] === EINSATZ_KEYS.fernmeldewesen &&
    key[2] === 'fassungen' &&
    typeof key[3] === 'number'
  );
}

/**
 * Das Dokument einer Fassung (LLH-2606): die eingefrorenen Quellen unter `daten` wie live gekürzt,
 * nur die Führungsstelle nach {@link FUEHRUNGSSTELLE_IN_DER_FASSUNG} (Verbindungen bleiben).
 * Mitglieder ohne Benutzernamen. Ein geschwärztes Dokument (`daten: {}`) bleibt, wie es ist.
 * Wiederholt angewandt gleich.
 */
function fassungsDokumentKuerzen(dok: unknown): unknown {
  if (dok === null || typeof dok !== 'object') return dok;
  const daten = (dok as { daten?: unknown }).daten;
  if (daten === null || typeof daten !== 'object' || Array.isArray(daten)) return dok;
  const d = daten as Record<string, unknown>;
  const neu: Record<string, unknown> = { ...d };
  if ('fuehrungsstelle' in d) {
    neu.fuehrungsstelle = fsNachListe(
      d.fuehrungsstelle,
      FS_FASSUNG_BEHALTEN,
      FS_FASSUNG_AUSGELASSEN,
    );
  }
  if (Array.isArray(d.mitglieder)) neu.mitglieder = d.mitglieder.map(mitgliedKuerzen);
  return { ...dok, daten: neu };
}

function mitgliedKuerzen(m: unknown): unknown {
  if (m === null || typeof m !== 'object') return m;
  return {
    ...nurBehaltene(m as Record<string, unknown>, MITGLIED_BEHALTEN),
    [MARKE]: [...MITGLIED_AUSGELASSEN],
  };
}

/**
 * Schichtplan ohne Netz (LLH-2491): die Helferliste bleibt lesbar, ihre Rufnummern bleiben vom
 * Gerät fern wie jede andere Rufnummer im Lagebild (Kontaktdaten, nicht Lage). Name,
 * Organisation, Kennung und Qualifikationen bleiben: die Ablösung plant ohne Netz mit ihnen.
 * Die Marke `nicht_geladen` am Helfer nennt die Rufnummer. Wiederholt angewandt gleich.
 */
function schichtplanKuerzen(plan: unknown): unknown {
  if (plan === null || typeof plan !== 'object') return plan;
  const helfer = (plan as { helfer?: unknown }).helfer;
  if (!Array.isArray(helfer)) return plan;
  return {
    ...plan,
    helfer: helfer.map((h: unknown) => {
      if (h === null || typeof h !== 'object') return h;
      const rest: Record<string, unknown> = { ...h };
      delete rest.telefon;
      return { ...rest, [MARKE]: ['telefon'] };
    }),
  };
}

/** Ist die Rufnummer dieses Helfers ohne Netz nicht geladen? Dann ist sie weder leer noch offen. */
export function helferTelefonNichtGeladen(h: object): boolean {
  const marke = (h as { [MARKE]?: unknown })[MARKE];
  return Array.isArray(marke) && marke.includes('telefon');
}

/** Ist dieser Key der Schichtplan selbst (nicht ein Wechsel darunter)? */
function istSchichtplan(key: readonly unknown[]): boolean {
  return key.length === 3 && key[0] === EINSATZ_KEYS.abloesungen && key[2] === 'schichtplan';
}

/**
 * Das UHS-Detail am gekoppelten Gerät (LLH-2493, Review): jede Belegung ohne ihre Notiz, einen
 * Freitext zur Person (Zuweisungsdialog, Austrittsgrund). Was eine Person auf der Platte nicht
 * trägt, trägt auch ihre Belegung nicht. Markiert wie eine Person, damit die Anzeige
 * „nicht geladen“ statt eines Strichs zeigt ({@link belegungNotizNichtGeladen}).
 */
function uhsDetailKuerzen(d: unknown): unknown {
  if (d === null || typeof d !== 'object') return d;
  const quelle = d as { belegungen?: unknown };
  if (!Array.isArray(quelle.belegungen)) return d;
  return {
    ...quelle,
    belegungen: quelle.belegungen.map((b: unknown) =>
      b !== null && typeof b === 'object' ? { ...b, notiz: null, [MARKE]: ['notiz'] } : b,
    ),
  };
}

/** Ist die Notiz dieser Belegung ohne Netz nicht geladen? Dann ist sie weder leer noch „—“. */
export function belegungNotizNichtGeladen(b: object): boolean {
  const marke = (b as { [MARKE]?: unknown })[MARKE];
  return Array.isArray(marke) && marke.includes('notiz');
}

/** Projektion je Prefix einer Liste: sie gilt je Element. */
const KUERZUNG: Partial<Record<string, (p: unknown) => unknown>> = {
  [EINSATZ_KEYS.personen]: personKuerzen,
  [EINSATZ_KEYS.personenAuswahl]: auswahlKuerzen,
  [EINSATZ_KEYS.mitglieder]: mitgliedKuerzen,
};

/** Projektion je Prefix eines einzelnen Objekts: sie gilt dem Objekt selbst. */
const KUERZUNG_EINZELN: Partial<Record<string, (d: unknown) => unknown>> = {
  [EINSATZ_KEYS.fuehrungsstelle]: fuehrungsstelleKuerzen,
  [EINSATZ_KEYS.uhsDetail]: uhsDetailKuerzen,
};

/** Kürzt einen Eintrag des Lagebilds, falls sein Prefix eine Projektion hat; sonst derselbe
 *  Eintrag. Listen je Element, Einzelobjekte als Ganzes; `null`/`undefined` bleiben, wie sie
 *  sind. Erzeugt neue Objekte, der Eingang bleibt unverändert. */
export function lagebildKuerzen<
  E extends { queryKey: readonly unknown[]; state: { data?: unknown } },
>(eintrag: E): E {
  const daten = eintrag.state.data;
  if (istFassungsDokument(eintrag.queryKey)) {
    return { ...eintrag, state: { ...eintrag.state, data: fassungsDokumentKuerzen(daten) } };
  }
  if (istSchichtplan(eintrag.queryKey)) {
    const plan = schichtplanKuerzen(daten);
    return plan === daten ? eintrag : { ...eintrag, state: { ...eintrag.state, data: plan } };
  }
  const prefix = eintrag.queryKey[0];
  if (typeof prefix !== 'string') return eintrag;
  const jeElement = KUERZUNG[prefix];
  if (jeElement && Array.isArray(daten)) {
    return { ...eintrag, state: { ...eintrag.state, data: daten.map(jeElement) } };
  }
  const einzeln = KUERZUNG_EINZELN[prefix];
  if (einzeln && daten != null && typeof daten === 'object' && !Array.isArray(daten)) {
    return { ...eintrag, state: { ...eintrag.state, data: einzeln(daten) } };
  }
  return eintrag;
}

/** Was eine Anzeige an einem ausgelassenen Feld zeigt (`offline/NichtGeladen.tsx`). */
export const NICHT_GELADEN = 'nicht geladen';

/** Ist dieses Feld des Datensatzes ohne Netz nicht geladen? Dann ist es weder leer noch offen. */
export function nichtGeladen<T extends object>(datensatz: T, feld: keyof T & string): boolean {
  const marke = (datensatz as { [MARKE]?: unknown })[MARKE];
  return Array.isArray(marke) && marke.includes(feld);
}
