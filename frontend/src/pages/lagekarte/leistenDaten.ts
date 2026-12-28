import type {
  Betreuungsstelle,
  BrListenEintrag,
  Evakuierungsbezirk,
  Fuehrungsstelle,
  Einheit,
  Einsatzabschnitt,
  EinsatzFahrzeug,
  FahrzeugStatus,
  FuehrungskraftKarte,
  Rueckmeldungen,
  SchadenMarker,
  Uhs,
} from '../../api/types';
import type { OnlineStyle } from '../../api/karte';
import type { FachebeneQuelle } from '../../api/fachebenen';
import type { Farbrollen } from '../../theme/tokens';
import {
  auslastung,
  betreuungsstelleStatus,
  brStatus,
  fahrzeugStatusRolle,
  raeumungszustand,
  schadenAusmass,
  schadenStatus,
  type Statusrolle,
  uhsStatus,
  uhsTyp,
} from '../../theme/statusFarben';
import { MELDEWEG_WORT, rueckmeldungJeEinheit } from '../../meldungen/rueckmeldung';
import { einheitStatusAnzeige } from '../../kraefte/meldebildRaster';
import type { KarteMarker, MarkerTyp } from './marker';
import { positionsHinweisText } from './geortet';
import type { BasemapModus } from './basemapStil';
import type { LayerSichtbar } from './Sidebar';
import { PERSONEN_SPERRGRUND, type PersonenZugriff } from './personenEbene';
import { BETREUUNG_SPERRGRUND, type BetreuungZugriff } from './betreuungEbene';
import { BR_SPERRGRUND, type BrZugriff } from './brEbene';
import { TIER_SPERRGRUND, type TierZugriff } from './tierEbene';
import type { TierKartenEintrag } from './tierMarker';
import { NICHT_GELADEN, nichtGeladen } from '../../offline/lagebildKuerzung';
import { SPEZIES_META, TIER_STATUS } from '../tiere/tierHelfer';
import { staerkeImRaum } from '../../bereitstellungsraum/brZahlen';
import { ART_LABEL, evakuiertText, personenZahl } from '../../betreuung/betreuungText';
import type { Kuerzel } from '../../anzeige/kuerzel';
import { staerkeText } from '../../anzeige/staerke';
import { funktionText } from '../../kraefte/einsatzfunktionKern';
import { GEFAHR_LABEL, SCHADENSGRAD_LABEL } from '../schaeden/gefahrWorte';
import { einheitenImAbschnitt } from '../einsatzabschnitte/abschnittStaerke';

/**
 * Reine Ableitungen der rechten Kartenleiste — getrennt von `Sidebar.tsx`, damit Zähler,
 * Datenraster und Kartengrundlage ohne Rendern prüfbar sind.
 */

// ── Ebenen ─────────────────────────────────────────────────────────────────────────────

/**
 * Reihenfolge und Wortlaut der Ebenen-Zeilen, mit „Betreuungsstellen" neben der UHS und
 * „Betroffene" am Ende. Beide tragen eine Zugriffsgrenze; „Betroffene" ist die einzige Ebene mit
 * Vorgabe aus.
 */
export const EBENEN: readonly { key: keyof LayerSichtbar; name: string }[] = [
  { key: 'einsatzort', name: 'Einsatzort' },
  { key: 'fuehrungsstelle', name: 'Führungsstelle' },
  { key: 'einheit', name: 'Einheiten' },
  { key: 'fahrzeug', name: 'Fahrzeuge' },
  { key: 'fuehrung', name: 'Personal' },
  { key: 'abschnitt', name: 'Abschnitte' },
  { key: 'zone', name: 'Zonen' },
  { key: 'uhs', name: 'UHS' },
  { key: 'betreuungsstelle', name: 'Betreuungsstellen' },
  { key: 'sammelstelle', name: 'Sammelstellen' },
  { key: 'bereitstellungsraum', name: 'Bereitstellungsräume' },
  { key: 'tier', name: 'Tiere' },
  { key: 'schaden', name: 'Schäden' },
  { key: 'lagemeldung', name: 'Lagemeldungen' },
  { key: 'freies_zeichen', name: 'Taktische Zeichen' },
  { key: 'person', name: 'Betroffene' },
];

/**
 * Signaturfarbe je Ebene für das 14-px-Farbfeld, aus den Rollen. Wo die Karte eine Rollenfarbe
 * zeichnet (Einsatzort `marke`, UHS `bedien`), ist es dieselbe; sonst die nächste Rolle — das Feld
 * ist ein Wiedererkennungszeichen, keine Legende. Der zweite Kanal ist der Name der Zeile.
 */
export function ebenenFarbe(key: keyof LayerSichtbar, rollen: Farbrollen): string {
  switch (key) {
    case 'einsatzort':
    case 'fuehrungsstelle':
      return rollen.marke;
    case 'zone':
    case 'schaden':
      return rollen.alarm;
    case 'abschnitt':
      return rollen.normal;
    case 'lagemeldung':
      return rollen.achtung;
    case 'freies_zeichen':
      return rollen.gedaempft;
    // Die Personen-Marker tragen Sichtungsfarben, die ein Farbfeld nicht erklären kann (das tut die
    // Sichtungslegende). Deshalb eine neutrale Textstufe, nicht der Default: Blau ist Bedienung.
    case 'person':
      return rollen.text2;
    default:
      return rollen.bedien;
  }
}

export interface EbenenZeile {
  key: keyof LayerSichtbar;
  name: string;
  /** Zahl der Objekte — oder „—", wenn die Lagebild-Quellen nicht vollständig geladen sind.
   *  `null` an einer gesperrten Zeile: dort steht der Grund, und eine Zahl verriete die Menge. */
  anzahl: number | '—' | null;
  sichtbar: boolean;
  /** Gesetzt = die Zeile ist nicht schaltbar und sagt, warum (nur „Betroffene"). */
  sperrgrund?: string;
  /**
   * Die Ebene ist aus, wird aber für einen Verortungsauftrag gezeichnet (LLH-1125): die Zeile trägt
   * den Zusatz „eingeblendet“, der Schalter bleibt die Wahl.
   */
  eingeblendet?: boolean;
}

/**
 * Zugriffsangabe der Ebene „Betroffene" — ihre Marker laufen getrennt von `alleVerortet`, die Zahl
 * kommt deshalb von außen.
 */
export interface PersonenEbenenAngabe {
  zugriff: PersonenZugriff;
  anzahl: number;
  /** Die Personenliste scheiterte: „—" an dieser Zeile, die übrigen zählen weiter. */
  fehler?: boolean;
  /** Ohne Netz liegen die Fundorte nicht vor (LFH-1095): „—" statt einer ungeprüften Zahl. */
  nichtGeladen?: boolean;
}

/**
 * Zugriffsangabe der Ebene „Betreuungsstellen". Die Marker stehen in `alleVerortet` wie die UHS;
 * von außen kommt nur die Grenze.
 */
export interface BetreuungEbenenAngabe {
  zugriff: BetreuungZugriff;
}

/** Zugriffsangabe der Ebene „Bereitstellungsräume" (LLH-1107), wie bei den Betreuungsstellen. */
export interface BrEbenenAngabe {
  zugriff: BrZugriff;
}

/** Zugriffsangabe der Ebene „Tiere" (LLH-1123), wie bei den Bereitstellungsräumen. */
export interface TierEbenenAngabe {
  zugriff: TierZugriff;
}

/**
 * Zugriffsangabe der Ebene „Sammelstellen" (LLH-1393): die Grenze des Moduls Evakuierung, dieselbe
 * wie die der Bezirksbeschriftung an den Flächen.
 */
export interface SammelstelleEbenenAngabe {
  zugriff: BetreuungZugriff;
}

/**
 * Die Zeilen des Paneels „Ebenen".
 *
 * `zonenAnzahl` ist die ungegatterte Zonenliste (`useLagekarteDaten().zonen`), nicht
 * `zonenFeatures` — die hängen am Zonen-Schalter, eine abgeschaltete Ebene zeigte sonst „0". Die
 * übrigen Zählungen kommen aus `alleVerortet` (jeder verortete Marker mit seinem Ebenen-`typ`).
 *
 * Im Fehlerfall steht „—" statt einer Zahl: „UHS 0" wäre eine ungeprüfte Aussage über die Lage.
 */
export function ebenenZeilen(
  verortet: readonly Pick<KarteMarker, 'typ'>[],
  zonenAnzahl: number,
  layer: LayerSichtbar,
  quellenFehler: boolean,
  personen: PersonenEbenenAngabe = { zugriff: 'ausgeblendet', anzahl: 0 },
  betreuung: BetreuungEbenenAngabe = { zugriff: 'ausgeblendet' },
  br: BrEbenenAngabe = { zugriff: 'ausgeblendet' },
  /** Die Ebene, die nur der Verortungsauftrag zeichnet (`ebeneMitVorrang`, LLH-1125). */
  eingeblendet: keyof LayerSichtbar | null = null,
  tier: TierEbenenAngabe = { zugriff: 'ausgeblendet' },
  sammelstelle: SammelstelleEbenenAngabe = { zugriff: 'ausgeblendet' },
): EbenenZeile[] {
  const zaehlung = new Map<MarkerTyp, number>();
  for (const m of verortet) zaehlung.set(m.typ, (zaehlung.get(m.typ) ?? 0) + 1);
  const zeilen = EBENEN.flatMap(({ key, name }): EbenenZeile[] => {
    if (key === 'person') return personenZeile(name, layer.person, quellenFehler, personen);
    // Wie „Betroffene": ausgeblendet → keine Zeile, gesperrt → Grund statt Zahl, nie „an". Die Zahl
    // kommt aus `alleVerortet`.
    if (key === 'betreuungsstelle') {
      if (betreuung.zugriff === 'ausgeblendet') return [];
      if (betreuung.zugriff === 'gesperrt') {
        return [{ key, name, anzahl: null, sichtbar: false, sperrgrund: BETREUUNG_SPERRGRUND }];
      }
    }
    // Bereitstellungsräume ebenso (LLH-1107).
    if (key === 'bereitstellungsraum') {
      if (br.zugriff === 'ausgeblendet') return [];
      if (br.zugriff === 'gesperrt') {
        return [{ key, name, anzahl: null, sichtbar: false, sperrgrund: BR_SPERRGRUND }];
      }
    }
    // Tiere ebenso (LLH-1123).
    if (key === 'tier') {
      if (tier.zugriff === 'ausgeblendet') return [];
      if (tier.zugriff === 'gesperrt') {
        return [{ key, name, anzahl: null, sichtbar: false, sperrgrund: TIER_SPERRGRUND }];
      }
    }
    // Sammelstellen ebenso, an der Grenze des Moduls Evakuierung (LLH-1393).
    if (key === 'sammelstelle') {
      if (sammelstelle.zugriff === 'ausgeblendet') return [];
      if (sammelstelle.zugriff === 'gesperrt') {
        return [{ key, name, anzahl: null, sichtbar: false, sperrgrund: BETREUUNG_SPERRGRUND }];
      }
    }
    const n = key === 'zone' ? zonenAnzahl : (zaehlung.get(key) ?? 0);
    return [{ key, name, anzahl: quellenFehler ? '—' : n, sichtbar: layer[key] }];
  });
  // Eine gesperrte Zeile blendet nichts ein: ohne Zugriff zeichnet die Karte die Ebene nicht.
  return zeilen.map((z) =>
    z.key === eingeblendet && !z.sichtbar && !z.sperrgrund ? { ...z, eingeblendet: true } : z,
  );
}

/**
 * Die Zeile „Betroffene" folgt der Einsatz-Navigation (`einsatz/ModulPanel.tsx`): ein
 * ausgeblendetes Modul erscheint nicht, ein gesperrtes steht gesperrt da — mit Grund, ohne Zahl
 * (die wäre die Menge, die der Benutzer nicht sehen darf). Eine gesperrte Zeile ist nie „an".
 */
function personenZeile(
  name: string,
  an: boolean,
  quellenFehler: boolean,
  { zugriff, anzahl, fehler, nichtGeladen }: PersonenEbenenAngabe,
): EbenenZeile[] {
  if (zugriff === 'ausgeblendet') return [];
  if (zugriff === 'frei') {
    const ungeprueft = quellenFehler || fehler || nichtGeladen;
    return [{ key: 'person', name, anzahl: ungeprueft ? '—' : anzahl, sichtbar: an }];
  }
  return [
    {
      key: 'person',
      name,
      anzahl: null,
      sichtbar: false,
      sperrgrund: PERSONEN_SPERRGRUND[zugriff],
    },
  ];
}

/** Zahl der verorteten Objekte für den Seitenkopf (ohne die Anker Einsatzort und Führungsstelle). */
export function verortetAnzahl(verortet: readonly Pick<KarteMarker, 'typ'>[]): number {
  return verortet.filter((m) => m.typ !== 'einsatzort' && m.typ !== 'fuehrungsstelle').length;
}

// ── Ebenenbaum ──

/** Kennungen der Gruppen eigener Ebenen. */
export type EbenenGruppeKennung = 'kraefte' | 'lage' | 'betroffene';

/**
 * Gruppen der eigenen Ebenen im Ebenenbaum, Reihenfolge des Entwurfs (Zielgliederung der Leiste):
 * Kräfte, Lage, Betroffene & Versorgung. Jede Ebene steht in genau einer Gruppe (Vitest-Wächter).
 */
export const EBENEN_GRUPPEN: readonly {
  kennung: EbenenGruppeKennung;
  name: string;
  ebenen: readonly (keyof LayerSichtbar)[];
}[] = [
  {
    kennung: 'kraefte',
    name: 'Kräfte',
    ebenen: ['einheit', 'fahrzeug', 'fuehrung', 'abschnitt', 'bereitstellungsraum'],
  },
  {
    kennung: 'lage',
    name: 'Lage',
    ebenen: ['einsatzort', 'fuehrungsstelle', 'zone', 'schaden', 'lagemeldung', 'freies_zeichen'],
  },
  {
    kennung: 'betroffene',
    name: 'Betroffene & Versorgung',
    ebenen: ['person', 'uhs', 'betreuungsstelle', 'sammelstelle', 'tier'],
  },
];

/** Kennungen der Fachebenen-Untergruppen. */
export type FachebenenGruppeKennung =
  'warnungen' | 'wasser' | 'umwelt' | 'verkehr' | 'satellit' | 'drohne';

/** Untergruppen der Fachebenen — jede Quelle in genau einer (Vitest-Wächter). */
export const FACHEBENEN_GRUPPEN: readonly {
  kennung: FachebenenGruppeKennung;
  name: string;
  ebenen: readonly FachebeneQuelle[];
}[] = [
  { kennung: 'warnungen', name: 'Warnungen', ebenen: ['nina', 'dwd'] },
  { kennung: 'wasser', name: 'Wasser', ebenen: ['pegelonline', 'hochwasser'] },
  { kennung: 'umwelt', name: 'Umwelt', ebenen: ['luftqualitaet', 'odl'] },
  {
    kennung: 'verkehr',
    name: 'Verkehr & Infrastruktur',
    ebenen: ['autobahn', 'autobahn_parken', 'kritis', 'energie'],
  },
  // LLH-1200: Auswertungen von Satellitenbildern, später auch deren Rasterbilder.
  {
    kennung: 'satellit',
    name: 'Satellitenauswertung',
    ebenen: ['copernicus', 'copernicus_bilder'],
  },
  // LLH-2106: das Drohnenbild aus Suchlage; die Zeile der Quelle schaltet die Einsatzleitung zu.
  { kennung: 'drohne', name: 'Drohne', ebenen: ['drohne'] },
];

export interface EbenenGruppe {
  kennung: EbenenGruppeKennung;
  name: string;
  zeilen: EbenenZeile[];
  /** Eingeschaltete Ebenen der Gruppe. */
  an: number;
  /** Alle Zeilen der Gruppe, gesperrte eingeschlossen (die sind nie an). */
  gesamt: number;
}

/**
 * Die Zeilen von {@link ebenenZeilen} je Gruppe. Eine ausgeblendete Ebene (ohne Modulzugriff) hat
 * keine Zeile und fehlt deshalb auch hier; eine gesperrte zählt zu „gesamt“, nie zu „an“.
 */
export function ebenenGruppen(zeilen: readonly EbenenZeile[]): EbenenGruppe[] {
  return EBENEN_GRUPPEN.map(({ kennung, name, ebenen }) => {
    const inGruppe = ebenen.flatMap((key) => zeilen.filter((z) => z.key === key));
    return {
      kennung,
      name,
      zeilen: inGruppe,
      an: inGruppe.filter((z) => z.sichtbar && !z.sperrgrund).length,
      gesamt: inGruppe.length,
    };
  });
}

export type GruppenZustand = 'an' | 'aus' | 'teilweise';

/**
 * Zustand des Gruppenschalters über die frei zugänglichen Ebenen. Gesperrte zählen nicht — der
 * Gruppenschalter schaltet sie nicht. `null`: keine schaltbare Ebene, also kein Schalter.
 */
export function gruppenZustand(
  zeilen: readonly { sichtbar: boolean; sperrgrund?: string }[],
): GruppenZustand | null {
  const frei = zeilen.filter((z) => !z.sperrgrund);
  if (frei.length === 0) return null;
  const an = frei.filter((z) => z.sichtbar).length;
  if (an === frei.length) return 'an';
  return an === 0 ? 'aus' : 'teilweise';
}

/** Wohin der Gruppenschalter schaltet: aus und teilweise → alles an, an → alles aus. */
export function gruppenZiel(zustand: GruppenZustand): boolean {
  return zustand !== 'an';
}

/**
 * Filter „Ebene suchen“: Treffer im Namen der Ebene oder im Namen einer umfassenden Gruppe (dann
 * steht die ganze Gruppe). Ohne Groß-/Kleinschreibung, Leerraum am Rand zählt nicht.
 */
export function filtereGruppe<Z extends { name: string }>(
  begriff: string,
  gruppenNamen: readonly string[],
  zeilen: readonly Z[],
): Z[] {
  const b = begriff.trim().toLocaleLowerCase('de');
  if (!b) return [...zeilen];
  if (gruppenNamen.some((n) => n.toLocaleLowerCase('de').includes(b))) return [...zeilen];
  return zeilen.filter((z) => z.name.toLocaleLowerCase('de').includes(b));
}

/**
 * Klappbare Knoten des Ebenenbaums: Gruppen, Fachebenen-Untergruppen, Fremdebenen (LLH-2099),
 * Hintergrund-Untergruppen.
 */
export type BaumKnoten =
  | EbenenGruppeKennung
  | 'fachebenen'
  | FachebenenGruppeKennung
  | 'fremdebenen'
  | 'hintergrund'
  | 'grundlage'
  | 'bilder';

/**
 * Vorgabe: offen, was im Einsatz laufend geschaltet wird (Kräfte, Lage); zu, was man einmal
 * einstellt (Betroffene, Fachebenen, Hintergrund). Innerhalb einer Gruppe stehen die Warnungen und
 * beide Hintergrund-Untergruppen offen — wer die Gruppe öffnet, sieht sie sofort. Fremdebenen
 * (LLH-2099) stehen offen: wer eine hinzufügt, sucht sie dort.
 */
export const BAUM_KLAPP_VORGABE: Record<BaumKnoten, boolean> = {
  kraefte: true,
  lage: true,
  betroffene: false,
  fachebenen: false,
  warnungen: true,
  wasser: false,
  umwelt: false,
  verkehr: false,
  satellit: false,
  fremdebenen: true,
  drohne: true,
  hintergrund: false,
  grundlage: true,
  bilder: true,
};

/** Gespeicherten Klappzustand lesen — ungültige oder fehlende Einträge fallen auf die Vorgabe. */
export function baumKlappLesen(roh: string | null): Record<BaumKnoten, boolean> {
  const zustand = { ...BAUM_KLAPP_VORGABE };
  if (!roh) return zustand;
  try {
    const gelesen = JSON.parse(roh) as Record<string, unknown>;
    if (!gelesen || typeof gelesen !== 'object') return zustand;
    for (const k of Object.keys(BAUM_KLAPP_VORGABE) as BaumKnoten[]) {
      if (typeof gelesen[k] === 'boolean') zustand[k] = gelesen[k];
    }
  } catch {
    // Kaputter Eintrag: Vorgabe — eine Bequemlichkeit darf die Leiste nicht brechen.
  }
  return zustand;
}

// ── Ausgewählt ──

export interface AuswahlRoh {
  einheiten: readonly Einheit[];
  fahrzeuge: readonly EinsatzFahrzeug[];
  fuehrungskraefte: readonly FuehrungskraftKarte[];
  uhs: readonly Uhs[];
  schaeden: readonly SchadenMarker[];
  abschnitte: readonly Einsatzabschnitt[];
  /** Betreuungsstellen — leer ohne Modulrecht. */
  betreuungsstellen: readonly Betreuungsstelle[];
  /** Bereitstellungsräume (LLH-1107) — leer ohne Modulrecht. */
  bereitstellungsraeume: readonly BrListenEintrag[];
  /** Tiere (LLH-1123) — leer ohne Modulrecht. */
  tiere: readonly TierKartenEintrag[];
  /** Evakuierungsbezirke, für die Auswahl einer Sammelstelle (LLH-1393) — leer ohne Modulrecht. */
  bezirke: readonly Evakuierungsbezirk[];
  /** Eigene Führungsstelle (LFH-1181); fehlt sie, zeigt der Inspector nur den Sprung. */
  fuehrungsstelle?: Fuehrungsstelle | null;
  /**
   * Letzte Rückmeldung je Einheit. Optional und bewusst ohne Leerwert: fehlt sie (lädt, 403,
   * Fehler, Historien-Modus), zeigt das Paneel den Block gar nicht — eine leere Menge hieße „nie
   * gemeldet".
   */
  rueckmeldungen?: Rueckmeldungen;
  /**
   * Fahrzeugstatus-Katalog, für den FMS-Anker eines Fahrzeugs: ein Sprechwunsch (S5, S0) ist gelb
   * (Spec `statusrollen`). Fehlt er, nimmt der Status die Rolle seiner Kategorie.
   */
  fahrzeugStati?: readonly FahrzeugStatus[];
}

export const LEERE_ROHDATEN: AuswahlRoh = {
  einheiten: [],
  fahrzeuge: [],
  fuehrungskraefte: [],
  uhs: [],
  schaeden: [],
  abschnitte: [],
  betreuungsstellen: [],
  bereitstellungsraeume: [],
  tiere: [],
  bezirke: [],
};

/** Ein Feld des Datenrasters: Augenbraue + Wert, optional mit Statusrolle (getönter Chip). */
export interface RasterFeld {
  label: string;
  /** Ein eingeführtes Kürzel hinter dem Etikett, antippbar erklärt (LLH-1825). */
  labelKuerzel?: Kuerzel;
  wert: string;
  rolle?: Statusrolle;
  /** Wert in Mono (Zahlen, Zeiten, Kennungen) — Vorgabe ja. */
  mono?: boolean;
}

export const OBJEKTART: Record<MarkerTyp, string> = {
  uhs: 'Unfallhilfsstelle',
  schaden: 'Schaden',
  einheit: 'Einheit',
  fahrzeug: 'Fahrzeug',
  fuehrung: 'Personal',
  abschnitt: 'Einsatzabschnitt',
  einsatzort: 'Einsatzort',
  fuehrungsstelle: 'Führungsstelle',
  lagemeldung: 'Lagemeldung',
  freies_zeichen: 'Taktisches Zeichen',
  // Objektart-Wort für Personen-Marker.
  person: 'Person',
  betreuungsstelle: 'Betreuungsstelle',
  bereitstellungsraum: 'Bereitstellungsraum',
  tier: 'Tier',
  sammelstelle: 'Sammelstelle',
};

export { staerkeText };

const text = (w: string | null | undefined): string => (w && w.trim() ? w : '—');

/**
 * Mono-Unterzeile unter dem Namen: Objektart plus, wo die Daten es tragen, die Art im
 * Einzelnen (Einheitstyp, Fahrzeugtyp, Funktion). Für Personal steht dort die eine
 * Funktionsangabe, Einsatzfunktion vor Qualifikation (LLH-1239).
 */
export function auswahlUnterzeile(marker: KarteMarker, roh: AuswahlRoh): string {
  const art = OBJEKTART[marker.typ];
  const zusatz = (() => {
    switch (marker.typ) {
      case 'einheit':
        return roh.einheiten.find((e) => e.id === marker.id)?.typ_label;
      case 'fahrzeug':
        return roh.fahrzeuge.find((f) => f.id === marker.id)?.fahrzeugtyp;
      case 'fuehrung': {
        const p = roh.fuehrungskraefte.find((x) => x.id === marker.id);
        return p ? funktionText(p) : undefined;
      }
      case 'uhs': {
        const u = roh.uhs.find((x) => x.id === marker.id);
        return u ? uhsTyp[u.typ]?.label : undefined;
      }
      // Die Einrichtungsstufe — das Zeichen ist für alle vier dasselbe.
      case 'betreuungsstelle': {
        const s = roh.betreuungsstellen.find((x) => x.id === marker.id);
        return s ? ART_LABEL[s.art] : undefined;
      }
      // Der Freitext der Sammelstelle (LLH-1393); der Bezirk steht schon im Namen.
      case 'sammelstelle':
        return roh.bezirke.find((b) => b.id === marker.id)?.sammelstelle ?? undefined;
      default:
        return undefined;
    }
  })();
  return zusatz && zusatz.trim() ? `${art} · ${zusatz}` : art;
}

/**
 * Das Datenraster des Paneels „Ausgewählt" — nur Felder mit Datenquelle. Status und „Seit" einer
 * Einheit und „Seit" eines Fahrzeugs kommen aus dem DTO (der Einheitenstatus ist aus den Fahrzeugen
 * abgeleitet oder von Hand gesetzt); ein unbekannter Zeitpunkt bleibt „—". „Letzte Meldung" steht
 * als eigener Block darunter ({@link letzteMeldungBlock}).
 *
 * `zeit` formatiert einen UTC-Zeitstempel nach den Anzeigekonventionen des Einsatzes.
 */
export function auswahlRaster(
  marker: KarteMarker,
  roh: AuswahlRoh,
  zeit: (utc: string | null | undefined) => string,
): RasterFeld[] {
  const abschnittName = (id: number | null | undefined) =>
    id == null ? '—' : text(roh.abschnitte.find((a) => a.id === id)?.name);
  switch (marker.typ) {
    case 'fuehrungsstelle': {
      const fs = roh.fuehrungsstelle;
      if (!fs) return [];
      return [
        { label: 'Art', wert: fs.art, mono: false },
        {
          label: 'Adresse',
          // Ohne Netz nicht geladen ist nicht leer (LLH-2492, gekürzte Führungsstelle).
          wert: nichtGeladen(fs, 'standort_adresse') ? NICHT_GELADEN : text(fs.standort_adresse),
          mono: false,
        },
        { label: 'Rufname', wert: text(fs.rufname) },
      ];
    }
    case 'einheit': {
      const e = roh.einheiten.find((x) => x.id === marker.id);
      if (!e) return [];
      const st = einheitStatusAnzeige(e.status);
      const statusText = st.code ? `${st.code} · ${st.wort}` : st.wort;
      return [
        { label: 'Stärke', labelKuerzel: 'F/UF/M//Σ', wert: staerkeText(e.ist) },
        {
          label: 'Status',
          wert: st.verteilung ? `${statusText} (${st.verteilung})` : statusText,
          rolle: e.status.kategorie
            ? fahrzeugStatusRolle(e.status.kategorie, e.status.status?.fms_anker)
            : undefined,
          mono: false,
        },
        { label: 'Seit', wert: e.status.seit ? zeit(e.status.seit) : '—' },
        { label: 'Abschnitt', wert: text(e.abschnitt_name), mono: false },
        { label: 'Führer', wert: text(e.fuehrer_name), mono: false },
      ];
    }
    case 'fahrzeug': {
      const f = roh.fahrzeuge.find((x) => x.id === marker.id);
      if (!f) return [];
      const einheit =
        f.einheit_id != null ? roh.einheiten.find((e) => e.id === f.einheit_id) : null;
      const felder: RasterFeld[] = [
        {
          label: 'Status',
          wert: text(f.status_label),
          rolle: f.status_kategorie
            ? fahrzeugStatusRolle(
                f.status_kategorie,
                roh.fahrzeugStati?.find((s) => s.id === f.status_id)?.fms_anker,
              )
            : undefined,
          mono: false,
        },
        { label: 'Seit', wert: f.status_seit ? zeit(f.status_seit) : '—' },
        { label: 'Disponiert', wert: f.disponiert_at ? zeit(f.disponiert_at) : '—' },
        { label: 'Einheit', wert: text(einheit?.name), mono: false },
      ];
      // Quelle und Alter der Position (LLH-2091): wie der Marker und die Liste „Geortet“ (gegen
      // den Minutentakt, im Lagestand gegen dessen Stand); eine Handposition heißt „manuell“.
      const hinweis = positionsHinweisText(marker);
      if (hinweis)
        felder.push({
          label: 'Position',
          wert: hinweis.text,
          rolle: hinweis.veraltet ? 'achtung' : undefined,
          mono: false,
        });
      else if (f.position_quelle === 'manuell' && f.lat != null)
        felder.push({ label: 'Position', wert: 'manuell', mono: false });
      if (f.kennzeichen) felder.push({ label: 'Kennzeichen', wert: f.kennzeichen });
      return felder;
    }
    case 'fuehrung': {
      const p = roh.fuehrungskraefte.find((x) => x.id === marker.id);
      if (!p) return [];
      // Getrennt wie in der Vorschau der Sprungpalette (LLH-1239, Spec `personal-einsatzangaben`).
      return [
        { label: 'Funktion', wert: text(p.einsatzfunktion), mono: false },
        { label: 'Qualifikation', wert: text(p.funktion), mono: false },
      ];
    }
    case 'uhs': {
      const u = roh.uhs.find((x) => x.id === marker.id);
      if (!u) return [];
      const st = uhsStatus[u.status];
      return [
        { label: 'Status', wert: st?.label ?? u.status, rolle: st?.rolle, mono: false },
        { label: 'Abschnitt', wert: abschnittName(u.abschnitt_id), mono: false },
      ];
    }
    case 'betreuungsstelle': {
      const s = roh.betreuungsstellen.find((x) => x.id === marker.id);
      if (!s) return [];
      const st = betreuungsstelleStatus[s.status];
      const belegt = s.belegung?.belegt;
      const kap = s.kapazitaet_personen;
      // „89 / 150" — ohne Meldung „—" (keine Meldung ist nicht 0), ohne Kapazität nur die Zahl.
      const belegung =
        belegt == null
          ? '—'
          : kap == null
            ? personenZahl(belegt)
            : `${personenZahl(belegt)} / ${personenZahl(kap)}`;
      return [
        { label: 'Status', wert: st?.label ?? s.status, rolle: st?.rolle, mono: false },
        { label: 'Belegung', wert: belegung, rolle: auslastung(belegt, kap)?.rolle },
        { label: 'Abschnitt', wert: abschnittName(s.abschnitt_id), mono: false },
      ];
    }
    // Sammelstelle (LLH-1393): Räumung und Stand des Bezirks, wie auf seiner Karte im Modul.
    case 'sammelstelle': {
      const b = roh.bezirke.find((x) => x.id === marker.id);
      if (!b) return [];
      const r = raeumungszustand[b.raeumung];
      return [
        { label: 'Räumung', wert: r?.label ?? b.raeumung, rolle: r?.rolle, mono: false },
        { label: 'Evakuiert', wert: evakuiertText(b), mono: false },
        { label: 'Abschnitt', wert: text(b.abschnitt_name), mono: false },
      ];
    }
    // Tier (LLH-1123): der Rufname steht hier, nicht auf der Karte; „vermisst" trägt die Rolle.
    case 'tier': {
      const t = roh.tiere.find((x) => x.id === marker.id);
      if (!t) return [];
      return [
        {
          label: 'Status',
          wert: TIER_STATUS[t.status].label,
          rolle: t.status === 'vermisst' ? 'achtung' : undefined,
          mono: false,
        },
        { label: 'Tierart', wert: SPEZIES_META[t.spezies], mono: false },
        { label: 'Rufname', wert: text(t.rufname), mono: false },
      ];
    }
    // Bereitstellungsraum (LLH-1107): Zahlen nur aus `belegung` des Servers, Stärke nur über
    // `staerkeImRaum` („Eine Heimat je Zahl"); unvollständig „—" statt einer zu kleinen Summe.
    case 'bereitstellungsraum': {
      const r = roh.bereitstellungsraeume.find((x) => x.id === marker.id);
      if (!r) return [];
      const st = brStatus[r.status];
      const { staerke, unvollstaendig } = staerkeImRaum(r.einheit_ids, roh.einheiten);
      return [
        { label: 'Status', wert: st?.label ?? r.status, rolle: st?.rolle, mono: false },
        {
          label: 'Stärke',
          labelKuerzel: 'F/UF/M//Σ',
          wert: unvollstaendig ? '—' : staerkeText(staerke),
        },
        { label: 'Fahrzeuge', wert: String(r.belegung.fahrzeuge) },
        { label: 'Einheiten', wert: String(r.belegung.einheiten) },
        {
          label: 'Wartet seit',
          wert: r.belegung.laengste_seit_at ? zeit(r.belegung.laengste_seit_at) : '—',
        },
        { label: 'Abschnitt', wert: text(r.abschnitt_name), mono: false },
      ];
    }
    case 'schaden': {
      const s = roh.schaeden.find((x) => x.id === marker.id);
      if (!s) return [];
      const st = schadenStatus[s.status];
      const am = s.ausmass ? schadenAusmass[s.ausmass] : undefined;
      return [
        { label: 'Status', wert: st?.label ?? s.status, rolle: st?.rolle, mono: false },
        {
          label: 'Ausmaß',
          wert: am?.label ?? text(s.ausmass),
          rolle: am?.rolle,
          mono: false,
        },
        // In Worten, wie im Gefahrengebiet (LLH-1115): das Zeichen sagt es nur dem Geübten.
        {
          label: 'Gefahr',
          wert: s.gefahrenart ? (GEFAHR_LABEL[s.gefahrenart] ?? s.gefahrenart) : '—',
          mono: false,
        },
        {
          label: 'Schadensgrad',
          wert: s.schadensgrad ? (SCHADENSGRAD_LABEL[s.schadensgrad] ?? s.schadensgrad) : '—',
          mono: false,
        },
      ];
    }
    case 'abschnitt': {
      const a = roh.abschnitte.find((x) => x.id === marker.id);
      if (!a) return [];
      // Wer im Abschnitt steht, wie Gliederung und Stärke (LLH-1744, `einheitenImAbschnitt`).
      const einheiten = einheitenImAbschnitt(roh.einheiten, a.id).length;
      return [
        { label: 'Leiter', wert: text(a.leiter_name), mono: false },
        { label: 'Einheiten', wert: String(einheiten) },
      ];
    }
    case 'lagemeldung':
      return marker.lageMeldung
        ? [{ label: 'Absender', wert: text(marker.lageMeldung.absender), mono: false }]
        : [];
    default:
      return [];
  }
}

interface LetzteMeldungBlock {
  /** Wortlaut der Meldung. */
  text: string;
  /** Mono-Zeile „14:11 · Funk" — Zeit nach Anzeigekonvention · Meldeweg. */
  meta: string;
}

/**
 * Block „Letzte Meldung" einer ausgewählten Einheit: die jüngste an sie gebundene Meldung. `null` —
 * und damit kein Block —, wenn der Marker keine Einheit ist, die Rückmeldungen nicht vorliegen oder
 * die Einheit nie gemeldet hat. Ein „—" wäre für die ersten beiden Fälle eine unbelegte Aussage.
 */
export function letzteMeldungBlock(
  marker: Pick<KarteMarker, 'typ' | 'id'>,
  roh: AuswahlRoh,
  zeit: (utc: string | null | undefined) => string,
): LetzteMeldungBlock | null {
  if (marker.typ !== 'einheit' || !roh.rueckmeldungen) return null;
  const r = rueckmeldungJeEinheit(roh.rueckmeldungen).get(marker.id);
  if (!r) return null;
  return { text: r.inhalt, meta: `${zeit(r.ereigniszeit)} · ${MELDEWEG_WORT[r.meldeweg]}` };
}

// ── Kartengrundlage ──

/** Wert eines Segments: `online:<Stilname>` · `offline` · `blind`. */
export type GrundlageWert = string;

export interface GrundlageOption {
  wert: GrundlageWert;
  label: string;
  /**
   * Gesetzt = nicht wählbar, mit Grund — statt still zu fehlen. Die Leiste nennt ihn beim
   * Antippen als Text und als Beschreibung (`GrundlageLeiste`, LFH-971).
   */
  gesperrt?: string;
}

/** Wo eine Kartengrundlage eingerichtet wird — sagt dem Bediener, wer die Sperre lösen kann. */
const EINRICHTEN = 'Verwaltung › Karten';

/**
 * Sperrgrund der Online-Karte auf einem Server ohne Internet (`ohne_internet` in
 * `/api/map/config`, LLH-2738): kein Verweis auf die Verwaltung, dort lässt es sich nicht ändern.
 */
export const ONLINE_OHNE_INTERNET = 'Online-Karte auf diesem Server abgeschaltet';

/**
 * Hinweis zur Grundlage „Ohne Karte" (Wert `blind`) — EINE Quelle für Karte und Leiste (LFH-971).
 * Ist keine andere Grundlage wählbar, ist die schwarze Karte keine Wahl, sondern die Installation:
 * dann sagt der Hinweis, wo man das ändert.
 */
export function blindHinweis(optionen: readonly GrundlageOption[]): string {
  const andereWaehlbar = optionen.some((o) => o.wert !== 'blind' && o.gesperrt == null);
  return andereWaehlbar
    ? 'Ohne Hintergrundkarte'
    : `Keine Kartengrundlage konfiguriert (${EINRICHTEN})`;
}

/**
 * Die Segmente der Kartengrundlage — was es gibt, sonst nichts. Je Online-Stil aus
 * `config.online_styles` ein Segment; ohne konfigurierten Stil ein gesperrtes „Online". Die
 * Stilnamen sind die Namen der Quellen, keine festen Rollen. Offline ist gesperrt, wenn es nicht
 * verfügbar ist — gesperrt statt ausgeblendet, weil eine fehlende Grundlage eine Aussage über die
 * Installation ist. Ohne Internet (LLH-2738) sagt das gesperrte „Online" das statt
 * „nicht konfiguriert".
 */
export function grundlageOptionen(
  onlineStyles: readonly OnlineStyle[],
  offlineVerfuegbar: boolean,
  ohneInternet = false,
): GrundlageOption[] {
  const online: GrundlageOption[] =
    onlineStyles.length > 0
      ? onlineStyles.map((s) => ({ wert: `online:${s.name}`, label: s.name }))
      : [
          {
            wert: 'online:',
            label: 'Online',
            gesperrt: ohneInternet
              ? ONLINE_OHNE_INTERNET
              : `Online-Karte nicht konfiguriert (${EINRICHTEN})`,
          },
        ];
  return [
    ...online,
    {
      wert: 'offline',
      label: 'Offline',
      gesperrt: offlineVerfuegbar ? undefined : `Offline-Karte nicht konfiguriert (${EINRICHTEN})`,
    },
    // Der Wert bleibt `blind` (Ansicht, Gedächtnis), nur das Wort ist für den Bediener (LFH-971).
    { wert: 'blind', label: 'Ohne Karte' },
  ];
}

/** Der aktive Segmentwert aus Modus und Online-Stil (ohne gewählten Stil: der erste). */
export function grundlageWert(
  basemap: BasemapModus,
  onlineStilName: string | null,
  onlineStyles: readonly OnlineStyle[],
): GrundlageWert {
  if (basemap !== 'online') return basemap;
  return `online:${onlineStilName ?? onlineStyles[0]?.name ?? ''}`;
}

/** Segmentwert → Modus und (bei Online) Stilname. */
export function grundlageAufloesen(wert: GrundlageWert): {
  basemap: BasemapModus;
  stilName: string | null;
} {
  if (wert.startsWith('online:')) {
    const name = wert.slice('online:'.length);
    return { basemap: 'online', stilName: name || null };
  }
  return { basemap: wert === 'offline' ? 'offline' : 'blind', stilName: null };
}
