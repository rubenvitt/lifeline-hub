import { EINSATZ_KEYS } from '../api/queryKeys';
import type { Person, PersonAuswahl } from '../api/types';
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
  // Statuskategorie wie die Sichtung und warnt die Kräfte auch ohne Netz; die PAT-Nummer
  // verknüpft die Person mit der Papiertasche und bleibt vom Gerät fern.
  pat_nummer: 'auslassen',
  kontamination: 'behalten',
  // LLH-1325 (design.md D9): Priorität und Art ordnen den Abtransport auch ohne Netz; die
  // Fachrichtung ist diagnosenah, die Zeit des Stands braucht ohne Netz niemand.
  transport_prioritaet: 'behalten',
  transport_art: 'behalten',
  transport_fachrichtung: 'auslassen',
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
 * Name und Status bleiben. Die PAT-Nummer bleibt draußen wie in der Vollliste (LLH-1326, D9);
 * ohne Netz findet die Palette eine Person darum nicht über sie (Spec `sprungpalette`).
 */
export const PERSONENAUSWAHL_AUF_DER_PLATTE = {
  id: 'behalten',
  registrier_nr: 'behalten',
  status: 'behalten',
  name: 'behalten',
  vorname: 'behalten',
  pat_nummer: 'auslassen',
} as const satisfies Record<keyof PersonAuswahl, 'behalten' | 'auslassen'>;

type PersonFeld = keyof typeof PERSON_AUF_DER_PLATTE;

const BEHALTEN = (Object.keys(PERSON_AUF_DER_PLATTE) as PersonFeld[]).filter(
  (f) => PERSON_AUF_DER_PLATTE[f] === 'behalten',
);
const AUSGELASSEN = (Object.keys(PERSON_AUF_DER_PLATTE) as PersonFeld[])
  .filter((f) => PERSON_AUF_DER_PLATTE[f] === 'auslassen')
  .sort();

const AUSWAHL_BEHALTEN = (
  Object.keys(PERSONENAUSWAHL_AUF_DER_PLATTE) as (keyof typeof PERSONENAUSWAHL_AUF_DER_PLATTE)[]
).filter((f) => PERSONENAUSWAHL_AUF_DER_PLATTE[f] === 'behalten');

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
  const quelle = p as Record<string, unknown>;
  const gekuerzt: Record<string, unknown> = {};
  for (const feld of BEHALTEN) if (feld in quelle) gekuerzt[feld] = quelle[feld];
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
  const quelle = p as Record<string, unknown>;
  const gekuerzt: Record<string, unknown> = {};
  for (const feld of AUSWAHL_BEHALTEN) if (feld in quelle) gekuerzt[feld] = quelle[feld];
  return gekuerzt;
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

/** Projektion je Prefix: die Vollliste der Personen und ihre Auswahl. */
const KUERZUNG: Partial<Record<string, (p: unknown) => unknown>> = {
  [EINSATZ_KEYS.personen]: personKuerzen,
  [EINSATZ_KEYS.personenAuswahl]: auswahlKuerzen,
};

/** Projektion je Prefix für einen Eintrag, der ein einzelnes Objekt ist. */
const KUERZUNG_OBJEKT: Partial<Record<string, (d: unknown) => unknown>> = {
  [EINSATZ_KEYS.uhsDetail]: uhsDetailKuerzen,
};

/** Kürzt einen Eintrag des Lagebilds, falls sein Prefix eine Projektion hat; sonst derselbe
 *  Eintrag. Erzeugt neue Objekte, der Eingang bleibt unverändert. */
export function lagebildKuerzen<
  E extends { queryKey: readonly unknown[]; state: { data?: unknown } },
>(eintrag: E): E {
  const daten = eintrag.state.data;
  if (istSchichtplan(eintrag.queryKey)) {
    const plan = schichtplanKuerzen(daten);
    return plan === daten ? eintrag : { ...eintrag, state: { ...eintrag.state, data: plan } };
  }
  const objekt =
    typeof eintrag.queryKey[0] === 'string' ? KUERZUNG_OBJEKT[eintrag.queryKey[0]] : undefined;
  if (objekt) return { ...eintrag, state: { ...eintrag.state, data: objekt(daten) } };
  const kuerzen =
    typeof eintrag.queryKey[0] === 'string' ? KUERZUNG[eintrag.queryKey[0]] : undefined;
  if (!kuerzen || !Array.isArray(daten)) return eintrag;
  return { ...eintrag, state: { ...eintrag.state, data: daten.map(kuerzen) } };
}

/** Ist dieses Feld der Person ohne Netz nicht geladen? Dann ist es weder leer noch offen. */
export function nichtGeladen(p: object, feld: PersonFeld): boolean {
  const marke = (p as { [MARKE]?: unknown })[MARKE];
  return Array.isArray(marke) && marke.includes(feld);
}
