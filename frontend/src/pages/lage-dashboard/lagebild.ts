/**
 * Datenmodell des Lage-Dashboards: verdichtet die Queries der Seite auf ein flaches,
 * darstellungsneutrales Lagebild. Die Seite entscheidet über Form, diese Datei über Bedeutung —
 * welche Zahl alarmiert, welcher Wortlaut zu ihr gehört.
 *
 * Gefahrenmatrix, Sichtungsbild und Meldungsstrom haben eigene Ableitungen (`lageVerdichtung.ts`,
 * `meldungsstrom.ts`), weil sie an eigenen Abfragen mit eigenem Datenzustand hängen.
 */
import type {
  Einheit,
  EinsatzAnzeige,
  EinsatzFahrzeug,
  EinsatzMaterial,
  EinsatzPersonal,
  Einsatzabschnitt,
  Gefahrengebiet,
  Lagekennzahl,
  LageberichtKopf,
  LageberichtStatus,
  PegelAnzeige,
  Person,
  SchadenMarker,
  Uhs,
  Warnstufe,
} from '../../api/types';
import { dauer, minutenZwischen } from '../../anzeige/dauer';
import { DEFAULT_KONVENTIONEN, type AnzeigeKonventionen } from '../../anzeige/format';
import { STAERKE_AUSGESCHRIEBEN, STAERKE_SCHREIBWEISE, staerkeText } from '../../anzeige/staerke';
import { baueKraeftebild } from '../../kraefte/kraeftebild';
import { LAGEBERICHT_STATUS } from '../../kommunikation/phase';
import { warnstufeKennzahl } from '../../theme/statusFarben';
import type { KennzahlTon } from '../../components/instrument';
import {
  einsatzEinstellungenPfad,
  kraefteuebersichtPfad,
  personenPfad,
  schaedenPfad,
} from '../../routing/deeplinks';
import { pegelKennzahl } from '../../pegel/pegelKennzahl';
import {
  anlassbild,
  istAbgeschlossen,
  istAngetroffen,
  kontakteJeEinheit,
  transportBilanz,
  verbleibKlasse,
  versorgungsBilanz,
} from '../../personen/personenBilanz';
import { ANLASS_REIHE, ANLASS_WORT } from '../../personen/personMeta';
import type { EvakuierungKennzahl } from '../../betreuung/evakuierungKennzahl';
import type { EvakuierungKennzahlZustand } from '../../betreuung/useEvakuierungKennzahl';
import { kennzahlTeile } from '../../betreuung/betreuungText';
import {
  nachforderungenNotiz,
  type NachforderungsZaehler,
  type Zaehlstand,
} from './fuehrungsZahlen';
import {
  verdichteGefahrengebiete,
  verdichtePersonen,
  verdichteSchaeden,
  verdichteUhs,
  type SkVerteilung,
} from './lageVerdichtung';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { aktuellerLagevortrag, istLagevortrag } from '../../lageberichte/uebersicht';

/**
 * Die Datenzustände einer Fläche. `fehler` und `leer` sind bewusst getrennt: Fehler darf nicht
 * aussehen wie leer.
 */
export type Datenzustand = 'daten' | 'laden' | 'fehler' | 'leer';

/**
 * Datenzustand einer Fläche, deren Quelle an einem Modul hängt. `gesperrt` heißt: das Modul ist
 * für die Person nicht freigegeben (LFH-669, `useLagebild`). Das ist kein Ausfall und kein leerer
 * Bestand — die Fläche nennt den Grund statt einer Zahl.
 */
export type Quellzustand = Datenzustand | 'gesperrt';

/**
 * Alle Kennzahl-Etiketten, die das Band tragen kann; die Reihe eines Einsatzes wählt sechs davon
 * ({@link kennzahlReihe}).
 */
export const KENNZAHL_ETIKETTEN = [
  'Pegel',
  'Verbleib offen',
  'Betroffene',
  'Evakuiert',
  'Nachforderungen offen',
  'Schäden offen',
  'Kräfte',
  'Vermisste',
  'Einsatzdauer',
  // Reihe „Sanitätsdienst“ (LLH-1574)
  'Kontakte',
  'Letzte Stunde',
  'In Versorgung',
  'Transporte',
  'Einheiten verfügbar',
] as const;

export type KennzahlEtikett = (typeof KENNZAHL_ETIKETTEN)[number];

/**
 * Die Reihe hat immer sechs Plätze (Spec
 * `docs/superpowers/specs/2026-09-23-lfh-640-lagebezogene-kennzahlreihe-design.md`): sechs teilen
 * sich 6 → 3 → 2 Spalten ohne Rest, und die Platzzahl steht vor jeder Abfrage fest, damit die
 * Ladeplätze die Bandhöhe halten.
 */
export const KENNZAHL_PLAETZE = 6;

type Lageplatz = 'A' | 'B';

/**
 * Heimatplatz und Rang jeder Lagekennzahl. Jede Kennzahl hat genau einen Platz und rutscht nie
 * (Kriterium 9) — deshalb füllt die Reihe nicht nach Rang auf, sonst änderte eine Entscheidung zwei
 * Plätze. Konkurrieren zwei aktive Kandidaten, gewinnt der kleinere Rang. Der `Record` bricht den
 * Build bei einer neuen `Lagekennzahl`-Variante.
 *
 * „Evakuiert" ist aktiv, sobald eine Evakuierung angeordnet ist (`crates/lifeline-fachmodule/src/einsatz/lagekennzahl.rs`),
 * nie abhängig von der Zahl der Evakuierten. „Nachforderungen offen" ist aktiv, solange es am
 * Einsatz gewählt ist (LLH-1371, Einstellungen › Kennzahlen), nie abhängig von der Zahl; eine
 * angeordnete Evakuierung geht ihm auf Platz B vor (Rang).
 */
const LAGEKENNZAHL: Record<
  Exclude<Lagekennzahl, 'sanitaetsdienst'>,
  { etikett: KennzahlEtikett; platz: Lageplatz; rang: number }
> = {
  pegel: { etikett: 'Pegel', platz: 'A', rang: 0 },
  evakuiert: { etikett: 'Evakuiert', platz: 'B', rang: 0 },
  nachforderungen: { etikett: 'Nachforderungen offen', platz: 'B', rang: 1 },
};

/**
 * Was ein Lageplatz ohne aktiven Kandidaten trägt — echte Daten, nie ein Platzhalter. Platz A ist
 * frei, wenn kein Pegel festgelegt ist (MANV, Brand, Unfall): dort ist der offene Verbleib die
 * Führungsfrage. Platz B ist frei ohne Evakuierung; ein Hochwasser behält so „Schäden offen".
 */
const FUELLUNG: Record<Lageplatz, KennzahlEtikett> = {
  A: 'Verbleib offen',
  B: 'Schäden offen',
};

/**
 * Die Reihe „Sanitätsdienst“ (LLH-1574, `/mnt/project-files/llh-1574/design.md` D2): ein Zuschnitt
 * der ganzen Reihe, kein Lageplatz. Vermisste bleiben als einzige Alarmzahl (Fundkind).
 */
export const SANITAETSDIENST_REIHE: readonly KennzahlEtikett[] = [
  'Kontakte',
  'Letzte Stunde',
  'In Versorgung',
  'Transporte',
  'Einheiten verfügbar',
  'Vermisste',
];

/** Ob eine Reihe der Zuschnitt „Sanitätsdienst“ ist: dann trägt das Lagebild den Verlauf statt
 *  der Gefahrenmatrix. Hängt an der gezeigten Reihe, damit Band und Paneel gemeinsam wechseln. */
export function istSanitaetsdienstReihe(reihe: readonly KennzahlEtikett[]): boolean {
  return reihe[0] === SANITAETSDIENST_REIHE[0];
}

/**
 * Die sechs Etiketten eines Einsatzes aus seinen aktiven Lagekennzahlen. Plätze 2, 4, 5, 6 sind der
 * Kern, 1 und 3 die Lageplätze A und B. Ist die Reihe „Sanitätsdienst“ gewählt, gilt sie ganz;
 * Pegel, Evakuierung und Nachforderungen wirken dann nicht. Rein.
 */
export function kennzahlReihe(aktiv: readonly Lagekennzahl[]): KennzahlEtikett[] {
  if (aktiv.includes('sanitaetsdienst')) return [...SANITAETSDIENST_REIHE];
  const belegung = (platz: Lageplatz): KennzahlEtikett => {
    const kandidaten = aktiv
      .flatMap((k) => (k === 'sanitaetsdienst' ? [] : [LAGEKENNZAHL[k]]))
      .filter((k) => k.platz === platz)
      .sort((a, b) => a.rang - b.rang);
    return kandidaten[0]?.etikett ?? FUELLUNG[platz];
  };
  return [belegung('A'), 'Betroffene', belegung('B'), 'Kräfte', 'Vermisste', 'Einsatzdauer'];
}

/**
 * Wortlaut des Sammelbanners, wenn ein neuer Zuschnitt während der Betrachtung ankommt:
 * „Pegel statt Verbleib offen" je geändertem Platz. `null` bei gleicher Reihe. Rein.
 */
export function reihenWechsel(
  alt: readonly KennzahlEtikett[],
  neu: readonly KennzahlEtikett[],
): string | null {
  const teile = neu.flatMap((e, i) => (e === alt[i] ? [] : [`${e} statt ${alt[i]}`]));
  return teile.length > 0 ? teile.join(' · ') : null;
}

interface Kennzahl {
  etikett: KennzahlEtikett;
  wert: string;
  einheit?: string;
  notiz: string;
  /** Erklärt ein Kürzel der Notiz, etwa die Schreibweise der Stärke (LLH-1750). */
  notizBeschreibung?: string;
  ton: KennzahlTon;
  /** Modul-Route für `einsatzModulPfad` (die Seite baut den Pfad über `routing/deeplinks`). */
  route: string;
  /** Fertiger Pfad, wo das Ziel kein Modul-Einstieg ist. Hat Vorrang vor {@link Kennzahl.route}. */
  zielPfad?: string;
  /** Die Zelle führt nirgends hin — ihr Modul ist nicht frei oder das steht noch nicht fest. */
  ohneZiel?: boolean;
}

/**
 * Der Führungsstand unter den drei Paneelen, soweit er aus den Listen kommt. Aufträge und Meldungen
 * zählt er NICHT: die kommen aus dem Modulzähler (`fuehrungsZahlen.ts`, LFH-550).
 */
interface Fuehrungsstand {
  uhsAktiv: number;
  uhsGeplant: number;
  /** Kräfte an aktiven UHS (LFH-1045). */
  uhsKraefte: number;
  /** Der geltende Lagevortrag (`aktuellerLagevortrag`, LLH-2515); nie ein Freier Bericht. */
  bericht: {
    id: number;
    titel: string;
    statusLabel: string;
    /** `zeitstand` als Wirestring — formatiert wird in der Seite (Zone am Provider). */
    stand: string;
    status: LageberichtStatus;
  } | null;
  /** Liegt ein Lagevortrag als Entwurf vor? Trägt nur die Notiz, solange keiner gilt. */
  lagevortragInArbeit: boolean;
}

export interface Lagebild {
  kennzahlen: Kennzahl[];
  /** Für das Sichtungsbild: die Verteilung aus derselben Verdichtung wie die Kennzahlen. */
  sk: SkVerteilung;
  betroffeneGesamt: number;
  hoechsteWarnstufe: Warnstufe;
  /** Gebiete mit Warnstufe — aus derselben Verdichtung wie `hoechsteWarnstufe`. */
  gebieteMitWarnstufe: number;
  fuehrung: Fuehrungsstand;
}

/**
 * Warnstufe → Ton aus {@link warnstufeKennzahl} (nicht `warnstufeKarte`: „keine" ist hier „kein
 * Alarmbeitrag", nicht „vorsichtshalber Gefahr"). Trägt den Warnstufen-Hinweis im Seitenkopf. Rein.
 */
export function warnstufeTon(w: Warnstufe): KennzahlTon {
  const rolle = warnstufeKennzahl[w].rolle;
  return rolle === 'alarm' ? 'alarm' : rolle === 'achtung' ? 'achtung' : 'neutral';
}

/**
 * Ein Wirestring (UTC ohne Zonenkennung) als Epoche, `NaN` bei Unbrauchbarem. Rein — nur die
 * Differenz wird gebraucht.
 */
export function wireAlsEpoche(wire: string): number {
  return Date.parse(`${wire.trim().replace(' ', 'T')}Z`);
}

/**
 * Einsatzdauer in der Form der Dauer (LLH-1750, Spec `zeitdarstellung`, „Eine Form für Dauern“):
 * „5 h 01 min“, ab 24 h „2 d 14 h“, bis `jetzt` bzw. zum Abschluss. Ein Beginn in der Zukunft oder
 * ein unlesbarer Wert ergibt „—“. Rein.
 */
export function einsatzdauer(beginn: string, jetzt: number, ende?: string | null): string {
  const von = wireAlsEpoche(beginn);
  const bis = ende ? wireAlsEpoche(ende) : jetzt;
  if (!Number.isFinite(von) || !Number.isFinite(bis) || bis < von) return '—';
  return dauer(minutenZwischen(von, bis), { tage: true });
}

/**
 * Die Kennzahl „Einsatzdauer“ (Wert, Einheit, Notiz) — eine Heimat für Lagebild und Überblick
 * (LFH-550, LLH-1140). Rein.
 */
export function einsatzdauerKennzahl(
  einsatz: Pick<EinsatzAnzeige, 'begonnen_at'> & { abgeschlossen_at?: string | null },
  jetzt: number,
  konv: AnzeigeKonventionen = DEFAULT_KONVENTIONEN,
): { wert: string; notiz: string } {
  const abgeschlossen = einsatz.abgeschlossen_at ?? null;
  return {
    wert: einsatzdauer(einsatz.begonnen_at, jetzt, abgeschlossen),
    notiz: abgeschlossen
      ? `beendet ${zeitKurz(abgeschlossen, konv, jetzt)}`
      : `seit ${zeitKurz(einsatz.begonnen_at, konv, jetzt)}`,
  };
}

/** Schwelle der Notiz „n seit über 4 h" an „Vermisste" — gesetzt im Neuentwurf S3, keine Norm. */
export const VERMISST_LANG_MS = 4 * 60 * 60_000;

/**
 * Wie viele Vermisste sind länger als {@link VERMISST_LANG_MS} vermisst? Die Seite reicht ihren
 * Uhr-Takt durch, damit die Notiz ohne neue Daten nachzieht. Fehlendes `vermisst_seit` zählt nicht.
 * Rein.
 */
export function langeVermisst(
  personen: readonly Pick<Person, 'status' | 'vermisst_seit'>[],
  jetzt: number,
): number {
  let n = 0;
  for (const p of personen) {
    if (p.status !== 'vermisst' || !p.vermisst_seit) continue;
    const seit = wireAlsEpoche(p.vermisst_seit);
    if (Number.isFinite(seit) && jetzt - seit > VERMISST_LANG_MS) n++;
  }
  return n;
}

/** Notiz der Kennzahl „Vermisste". Rein. */
export function vermisstNotiz(vermisst: number, lang: number): string {
  if (vermisst === 0) return 'keine offenen Fälle';
  return lang > 0 ? `${lang} seit über 4 h` : 'als vermisst erfasst';
}

/**
 * Was die Seite über die Evakuierung weiß. Vier Fälle, weil der Abruf am Modulrecht hängt:
 * - `laden` / `fehler` — Zustand ihrer Abfrage; „····" bzw. „?".
 * - `kein-zugriff` — Evakuierung ist ausgeblendet oder gesperrt, es wird nicht abgerufen. Die Zelle
 *   bleibt auf ihrem Platz (Kriterium 9) und nennt den Grund statt einer Zahl.
 * - `daten` — die Kennzahl, oder `null`, wenn kein aktiver Bezirk da ist, der (nicht live
 *   gehaltene) Einsatz den Auslöser aber noch trägt.
 */
export type EvakuierungStand =
  | { zustand: 'laden' }
  | { zustand: 'fehler' }
  | { zustand: 'kein-zugriff' }
  | { zustand: 'daten'; kennzahl: EvakuierungKennzahl | null };

/**
 * Hook-Zustand → {@link EvakuierungStand}. `aus` heißt „kein Zugriff"; vor `bereit` liefert der
 * Hook `laden`. Rein.
 */
export function evakuierungStand(z: EvakuierungKennzahlZustand): EvakuierungStand {
  switch (z.zustand) {
    case 'aus':
      return { zustand: 'kein-zugriff' };
    case 'laden':
      return { zustand: 'laden' };
    case 'fehler':
      return { zustand: 'fehler' };
    case 'daten':
      return { zustand: 'daten', kennzahl: z.kennzahl };
  }
}

/** Datenzustand der Zelle „Evakuiert": `laden`/`fehler` reichen durch, sonst Daten. Rein. */
export function evakuierungDatenzustand(e: EvakuierungStand): Datenzustand {
  return e.zustand === 'laden' || e.zustand === 'fehler' ? e.zustand : 'daten';
}

/** Wert und Notiz der Zelle „Evakuiert" aus dem Stand. Rein. */
function evakuiertZelle(e: EvakuierungStand): Pick<Kennzahl, 'wert' | 'notiz'> {
  switch (e.zustand) {
    case 'laden':
    case 'fehler':
      return { wert: '', notiz: '' };
    case 'kein-zugriff':
      return { wert: '—', notiz: 'Modul Evakuierung nicht freigegeben' };
    case 'daten': {
      if (e.kennzahl == null) return { wert: '—', notiz: 'keine geplante Evakuierung' };
      // Formatierung wie der Blockkopf der Modulseite (`betreuungText.ts`). Ohne Meldung „—" statt
      // 0: „nichts gemeldet" ist nicht „niemand evakuiert".
      const { evakuiert, notiz } = kennzahlTeile(e.kennzahl);
      return { wert: evakuiert ?? '—', notiz };
    }
  }
}

/** Wert und Notiz der Zelle „Nachforderungen offen" aus dem Zählerstand. Rein. */
function nachforderungenZelle(
  z: Zaehlstand<NachforderungsZaehler> | undefined,
): Pick<Kennzahl, 'wert' | 'notiz'> {
  if (z?.zustand !== 'daten') return { wert: '', notiz: '' };
  return { wert: String(z.zahl.offen), notiz: nachforderungenNotiz(z.zahl) };
}

/** Eine Stunde in Millisekunden. */
const STUNDE_MS = 60 * 60_000;

/**
 * Kontakte, deren Erfassung in `(jetzt − 1 h, jetzt]` bzw. die Stunde davor fällt (Kennzahl „Letzte
 * Stunde“, LLH-1574). Kontakt wie {@link anlassbild}: alle außer Vermissten. Rein.
 */
export function kontakteLetzteStunde(
  personen: readonly Pick<Person, 'status' | 'erfasst_at'>[],
  jetzt: number,
): { letzte: number; davor: number } {
  let letzte = 0;
  let davor = 0;
  for (const p of personen) {
    // Ohne Erfassungszeit (Altstand, Testdaten) kein Beitrag statt eines Absturzes.
    if (p.status === 'vermisst' || !p.erfasst_at) continue;
    const t = wireAlsEpoche(p.erfasst_at);
    if (!Number.isFinite(t) || t > jetzt) continue;
    if (t > jetzt - STUNDE_MS) letzte++;
    else if (t > jetzt - 2 * STUNDE_MS) davor++;
  }
  return { letzte, davor };
}

/** Notiz der Kennzahl „Kontakte“: Kontakte ohne Anlass, sonst der häufigste Anlass. Rein. */
export function kontakteNotiz(personen: readonly Pick<Person, 'status' | 'anlass'>[]): string {
  const bild = anlassbild(personen);
  if (bild.gesamt === 0) return 'noch keine';
  if (bild.je.ohne > 0) return `${bild.je.ohne} ohne Anlass`;
  let meist = ANLASS_REIHE[0];
  for (const a of ANLASS_REIHE) if (bild.je[a] > bild.je[meist]) meist = a;
  return `meist ${ANLASS_WORT[meist]}`;
}

/**
 * „In Versorgung“: angetroffene Personen, die nicht abgeschlossen sind; davon in einer UHS und
 * unterwegs. Rein.
 */
export function inVersorgung(
  personen: readonly Pick<
    Person,
    'status' | 'versorgung' | 'aktuelle_verbleib_art' | 'aktuelle_uhs_id'
  >[],
): { gesamt: number; inUhs: number; unterwegs: number } {
  let gesamt = 0;
  let inUhs = 0;
  let unterwegs = 0;
  for (const p of personen) {
    if (!istAngetroffen(p) || istAbgeschlossen(p)) continue;
    gesamt++;
    const k = verbleibKlasse(p);
    if (k === 'uhs') inUhs++;
    else if (k === 'unterwegs') unterwegs++;
  }
  return { gesamt, inUhs, unterwegs };
}

/**
 * „Einheiten verfügbar“: aktive Einheiten, deren Status der Kategorie „verfügbar“ angehört. Es gibt
 * keinen Einheitentyp „Streife“; gezählt werden alle (design.md D2). Rein.
 */
export function einheitenVerfuegbar(
  einheiten: readonly Pick<Einheit, 'aufgeloest_at' | 'status'>[],
): { verfuegbar: number; aktiv: number } {
  let verfuegbar = 0;
  let aktiv = 0;
  for (const e of einheiten) {
    if (e.aufgeloest_at != null) continue;
    aktiv++;
    if (e.status.kategorie === 'verfuegbar') verfuegbar++;
  }
  return { verfuegbar, aktiv };
}

/** Notiz „Einheiten verfügbar“: Bestand und die Einheit mit den meisten Kontakten (LLH-1567). */
function einheitenNotiz(aktiv: number, personen: readonly Person[]): string {
  const meiste = kontakteJeEinheit(personen)[0];
  return meiste ? `von ${aktiv} · ${meiste.name}: ${meiste.wert} Kontakte` : `von ${aktiv}`;
}

export interface Rohdaten {
  einsatz: EinsatzAnzeige;
  personen: Person[];
  uhs: Uhs[];
  schaeden: SchadenMarker[];
  gefahren: Gefahrengebiet[];
  lageberichte: LageberichtKopf[];
  einheiten: Einheit[];
  personal: EinsatzPersonal[];
  fahrzeuge: EinsatzFahrzeug[];
  material: EinsatzMaterial[];
  abschnitte: Einsatzabschnitt[];
  /** Maßgebliche Pegel in Reihenfolge, erster = Leitpegel. */
  pegel: PegelAnzeige[];
  /**
   * Ziel der Pegel-Kennzahl: „Wetter & Pegel", wenn frei (`pegelZielPfad`), sonst die Pflege in
   * Einstellungen › Pegel. Entscheidet die Seite — diese Datei kennt weder Benutzer noch Modulfreigaben.
   */
  pegelZiel?: string;
  /** Stand der Evakuierungskennzahl, siehe {@link evakuierungStand}. */
  evakuierung: EvakuierungStand;
  /**
   * Ziel der Zelle „Evakuiert": die Modulseite Evakuierung, nur wenn feststeht, dass sie frei ist.
   * Ohne Angabe führt die Zelle nirgends hin, auch beim Laden.
   */
  evakuierungZiel?: string;
  /**
   * Offene Nachforderungen aus dem Modulzähler (`fuehrungsZahlen.ts:nachforderungsStand`) für die
   * Zelle „Nachforderungen offen" (LLH-1371) — dieselbe Zahl wie Modulmenü und Board (LFH-550).
   * Ohne Angabe keine Zahl; den Zustand der Zelle (auch `gesperrt`) entscheidet die Seite.
   */
  nachforderungen?: Zaehlstand<NachforderungsZaehler>;
}

/**
 * `reihe` ist die Kennzahlreihe, die die Seite gerade zeigt (sie hält ihren Zuschnitt, siehe
 * `LageDashboardPage`). Ohne Angabe gilt die Reihe des Einsatzes.
 */
export function baueLagebild(
  r: Rohdaten,
  jetzt: number,
  konv: AnzeigeKonventionen = DEFAULT_KONVENTIONEN,
  reihe: readonly KennzahlEtikett[] = kennzahlReihe(r.einsatz.lagekennzahlen),
): Lagebild {
  const kraefte = baueKraeftebild(
    r.abschnitte,
    r.einheiten,
    r.personal,
    r.fahrzeuge,
    r.material,
  ).verdichtung;
  const betroffene = verdichtePersonen(r.personen);
  const lang = langeVermisst(r.personen, jetzt);
  const uhs = verdichteUhs(r.uhs);
  const schaeden = verdichteSchaeden(r.schaeden);
  const gefahren = verdichteGefahrengebiete(r.gefahren);
  const bericht = aktuellerLagevortrag(r.lageberichte);
  const pegel = pegelKennzahl(r.pegel, jetzt, konv);
  const versorgung = versorgungsBilanz(r.personen);
  const kontakte = anlassbild(r.personen);
  const stunde = kontakteLetzteStunde(r.personen, jetzt);
  const inVers = inVersorgung(r.personen);
  const transporte = transportBilanz(r.personen);
  const einheitenFrei = einheitenVerfuegbar(r.einheiten);

  // Jede Kennzahl, die das Band tragen kann; die Reihe wählt sechs davon. Der `Record` über
  // `KennzahlEtikett` erzwingt, dass jedes Etikett gebaut wird.
  const alle: Record<KennzahlEtikett, Kennzahl> = {
    Pegel: {
      // Ziel: „Wetter & Pegel" mit Verlauf, wenn frei, sonst die Einstellungssektion. Die Lagekarte
      // taugt nicht: per Deeplink kann sie die Ebene weder einschalten noch eine Station ansteuern.
      etikett: 'Pegel',
      wert: pegel.wert,
      einheit: pegel.einheit,
      notiz: pegel.notiz,
      ton: pegel.ton,
      route: 'einstellungen',
      zielPfad: r.pegelZiel ?? einsatzEinstellungenPfad(r.einsatz.id, 'pegel'),
    },
    'Verbleib offen': {
      // Angetroffene ohne Verbleib — dieselbe Zählung wie „Unterwegs / offen / abgeschlossen“ im
      // Sichtungspaneel (LLH-1332). Die Notiz sagt, was offen ist (LLH-1750, Spec
      // `betroffene-lagedaten`).
      etikett: 'Verbleib offen',
      wert: String(versorgung.offen),
      notiz:
        versorgung.unterwegs > 0
          ? `wohin nicht erfasst · ${versorgung.unterwegs} unterwegs`
          : 'wohin nicht erfasst',
      ton: versorgung.offen > 0 ? 'achtung' : 'neutral',
      route: 'personen',
      zielPfad:
        versorgung.offen > 0
          ? personenPfad(r.einsatz.id, { ansicht: 'zeilen', verbleibOffen: true })
          : undefined,
    },
    Betroffene: {
      etikett: 'Betroffene',
      wert: String(betroffene.gesamt),
      // Abgeschlossene nennt die Notiz, damit die gesunkene Patientenzahl nicht wie ein
      // Datenverlust aussieht (LLH-1332).
      notiz:
        betroffene.abgeschlossen > 0
          ? `${betroffene.patienten} Patienten · ${betroffene.abgeschlossen} abgeschlossen`
          : `${betroffene.patienten} Patienten`,
      ton: 'neutral',
      route: 'personen',
    },
    Kräfte: {
      // Die Gesamtstärke führt; F/UF/M//Σ steht in der Notiz, damit die BOS-Schreibweise erhalten
      // bleibt, mit dem Wort „Stärke“ und ausgeschrieben als Beschreibung (LLH-1750).
      etikett: 'Kräfte',
      wert: String(kraefte.staerke.gesamt),
      notiz: `${r.einheiten.length} Einheiten · Stärke ${staerkeText(kraefte.staerke)}`,
      notizBeschreibung: `Stärke ${STAERKE_SCHREIBWEISE}: ${STAERKE_AUSGESCHRIEBEN}`,
      ton: 'neutral',
      route: 'kraefteuebersicht',
    },
    Vermisste: {
      etikett: 'Vermisste',
      wert: String(betroffene.vermisst),
      notiz: vermisstNotiz(betroffene.vermisst, lang),
      ton: betroffene.vermisst > 0 ? 'alarm' : 'neutral',
      route: 'personen',
      zielPfad:
        betroffene.vermisst > 0
          ? personenPfad(r.einsatz.id, { ansicht: 'zeilen', filter: 'vermisst' })
          : undefined,
    },
    Evakuiert: {
      // Kein Ton: für „Evakuiert" gibt es keine Schwelle; mehr als geplant ist keine Alarmlage.
      etikett: 'Evakuiert',
      ...evakuiertZelle(r.evakuierung),
      ton: 'neutral',
      route: 'evakuierung',
      zielPfad: r.evakuierungZiel,
      ohneZiel: r.evakuierungZiel == null,
    },
    'Nachforderungen offen': {
      // Kein Ton: offene Nachforderungen warten meist auf Dritte, eine Schwelle gibt es nicht
      // (LLH-1371 D7). Wert und Notiz wie die Werkzeugkachel des Boards.
      etikett: 'Nachforderungen offen',
      ...nachforderungenZelle(r.nachforderungen),
      ton: 'neutral',
      route: 'nachforderungen',
    },
    'Schäden offen': {
      etikett: 'Schäden offen',
      wert: String(schaeden.offen),
      notiz: `von ${schaeden.gesamt} gemeldet`,
      ton: schaeden.offen > 0 ? 'achtung' : 'neutral',
      route: 'schaeden',
      zielPfad: schaeden.offen > 0 ? schaedenPfad(r.einsatz.id, { sicht: 'offen' }) : undefined,
    },
    Einsatzdauer: {
      etikett: 'Einsatzdauer',
      ...einsatzdauerKennzahl(r.einsatz, jetzt, konv),
      ton: 'neutral',
      route: 'einsatzdaten',
    },
    // ── Reihe „Sanitätsdienst“ (LLH-1574, design.md D2): nur Zahlen, kein Personenbezug ──
    Kontakte: {
      // Abgeschlossene zählen mit: der versorgte und entlassene Fall ist der häufigste Kontakt.
      etikett: 'Kontakte',
      wert: String(kontakte.gesamt),
      notiz: kontakteNotiz(r.personen),
      ton: 'neutral',
      route: 'personen',
    },
    'Letzte Stunde': {
      etikett: 'Letzte Stunde',
      wert: String(stunde.letzte),
      notiz: `Stunde davor: ${stunde.davor}`,
      ton: 'neutral',
      route: 'personen',
    },
    'In Versorgung': {
      etikett: 'In Versorgung',
      wert: String(inVers.gesamt),
      notiz: `${inVers.inUhs} in UHS · ${inVers.unterwegs} unterwegs`,
      ton: 'neutral',
      route: 'personen',
    },
    Transporte: {
      // Wie der Einsatzbericht: eine Voranmeldung ist kein Transport.
      etikett: 'Transporte',
      wert: String(transporte.transportiert),
      notiz: `${versorgung.unterwegs} unterwegs`,
      ton: 'neutral',
      route: 'personen',
    },
    'Einheiten verfügbar': {
      // Achtung erst, wenn es Einheiten gibt und keine frei ist.
      etikett: 'Einheiten verfügbar',
      wert: String(einheitenFrei.verfuegbar),
      notiz: einheitenNotiz(einheitenFrei.aktiv, r.personen),
      ton: einheitenFrei.aktiv > 0 && einheitenFrei.verfuegbar === 0 ? 'achtung' : 'neutral',
      // Die Einheitenliste kennt keinen Filter; sie bleibt der Ausweichweg der Seite, wenn die
      // Kräfte nicht frei sind. Ohne freie Einheit steht die Tafel ohne Frage: „Wer ist frei“ mit
      // nichts hervorgehoben wäre eine Sackgasse.
      route: 'einheiten',
      zielPfad: kraefteuebersichtPfad(
        r.einsatz.id,
        einheitenFrei.verfuegbar > 0 ? { frage: 'frei' } : {},
      ),
    },
  };
  const kennzahlen = reihe.map((e) => alle[e]);

  return {
    kennzahlen,
    sk: betroffene.sk,
    betroffeneGesamt: betroffene.gesamt,
    hoechsteWarnstufe: gefahren.hoechste,
    gebieteMitWarnstufe: gefahren.anzahlAktiv,
    fuehrung: {
      uhsAktiv: uhs.aktiv,
      uhsGeplant: uhs.geplant,
      uhsKraefte: uhs.kraefteAktiv,
      bericht: bericht
        ? {
            id: bericht.id,
            titel: bericht.titel,
            status: bericht.status,
            statusLabel: LAGEBERICHT_STATUS[bericht.status].label,
            stand: bericht.zeitstand,
          }
        : null,
      lagevortragInArbeit: r.lageberichte.some(
        (b) => b.status !== 'freigegeben' && istLagevortrag(b),
      ),
    },
  };
}
