/**
 * Wortkatalog der taktischen Zeichen (LLH-2575, Entwurf
 * `docs/superpowers/specs/2026-12-10-o7ixajm2-zeichen-setzen-design.md`, „Wortkatalog“): wer an der
 * Lagekarte steht, denkt in Dingen („ein RTW dorthin“), nicht in DV-102-Geometrie. Jeder Eintrag
 * bildet Kürzel, Name und Suchwörter auf eine Zeichenbeschreibung ab.
 *
 * Woher das Zeichen kommt (LLH-2650, Entscheidung ESZ-158): Was die Bibliothek als benanntes Zeichen
 * führt (RTW, KTW, LF 20 …), zeichnet sie über die Katalog-ID (`@einsatzzeichen/core/catalog`), mit
 * Name, Kürzel und Suchwörtern von dort; RTW und KTW tragen so ihr Kürzel oben links wie DV 102
 * F.2.3/F.2.1. Im Hub bleiben die Auswahl und Reihenfolge der Kurzliste, das Ranking der Suche,
 * die Beschreibung in der Trefferliste und die Hub-eigenen Einträge (BR, Brand, Gefahr, Person, EA),
 * gebaut über dieselben Bausteine wie die Fachobjekte (`fachobjektZeichen`).
 *
 * Hinter der Kurzliste sucht die Schnellwahl den übrigen Katalog der Bibliothek (`weitereEintraege`),
 * je Organisation ergänzt um eigene Begriffe aus den Stammdaten (LLH-2579, `orgKatalog`). Ein
 * Eintrag, der nicht zeichnet, fällt aus der Liste (Wächter `wortkatalog.test.ts`), damit die
 * Schnellwahl nie einen Punkt anbietet.
 */
import { CATALOG_GROUP_TITLES, SIGN_CATALOG, catalogEntry } from '@einsatzzeichen/core/catalog';
import { parseAnySpec, serializeAnySpec } from '@einsatzzeichen/core/exact';
import type { AnySpec } from '@einsatzzeichen/schema';
import type { TzProps } from '../pages/lagekarte/taktischesZeichen';
import {
  bereitstellungsraumZeichen,
  fachobjektZeichen,
  funktionsZeichen,
  type FunktionsZeichenEingabe,
} from './fachobjektZeichen';
import { freiesZeichen, type FreiesZeichenEingabe } from './freiesZeichen';

export interface KatalogEintrag {
  id: string;
  kuerzel: string;
  name: string;
  suchwoerter: readonly string[];
  /** Kurzbeschreibung in der Trefferliste („Fahrzeug · Sanität · HiOrg“). */
  beschreibung: string;
  /** Kanonische Serialisierung (`serializeAnySpec`), wie sie ein freies Zeichen speichert. */
  zeichenSpec: string;
  /** Ein eigener Begriff der Organisation (LLH-2579); fehlt beim festen Katalog. */
  org?: true;
  /** ID im Katalog der Bibliothek (`rettungsdienst.rettungswagen`), wenn sie das Zeichen führt. */
  katalogId?: string;
  /**
   * Die Form, die der Hub vor LLH-2650 für diesen Eintrag gesetzt hat. Schon gesetzte Zeichen
   * bleiben so gespeichert; `katalogEintraegeZu` erkennt sie weiter (Kürzel auf der Karte).
   */
  fruehereSpec?: string;
  /** Aus dem übrigen Katalog der Bibliothek, nicht aus der Kurzliste (`weitereEintraege`). */
  weitere?: true;
}

/** Ein eigener Begriff der Organisation, wie `GET /api/symbol-terms` ihn liefert. */
export interface OrgBegriff {
  id: number;
  kuerzel: string;
  name: string;
  suchwoerter: readonly string[];
  beschreibung?: string | null;
  zeichen_spec: string;
}

/** Beschreibung in der Trefferliste, wenn ein eigener Begriff keine trägt. */
export const ORG_BESCHREIBUNG_ERSATZ = 'Eigener Begriff';

type Quelle =
  /** Ein benanntes Zeichen der Bibliothek; `frueher` ist die bis LLH-2650 gesetzte Form. */
  | { katalog: string; frueher: Quelle }
  | { tz: TzProps }
  | { funktion: FunktionsZeichenEingabe }
  | { bereitstellungsraum: true }
  | { spec: AnySpec }
  | { alt: FreiesZeichenEingabe };

/**
 * Ein Eintrag der Kurzliste. Bei `katalog` sind `kuerzel` und `name` die bisherigen des Hubs: Die
 * Bibliothek ersetzt sie, wo sie eigene führt, und sie bleiben als Suchwörter erhalten.
 */
interface RohEintrag extends Omit<
  KatalogEintrag,
  'zeichenSpec' | 'katalogId' | 'fruehereSpec' | 'weitere' | 'org'
> {
  zeichen: Quelle;
}

const HIORG = 'hilfsorganisation' as const;

/** Erster Umfang laut Entwurf; Feinabstimmung an der Übungslage. Reihenfolge = Rang bei Gleichstand. */
export const KATALOG_ROH: readonly RohEintrag[] = [
  {
    id: 'rtw',
    kuerzel: 'RTW',
    name: 'Rettungswagen',
    suchwoerter: ['Rettungsdienst', 'Sanka'],
    beschreibung: 'Fahrzeug · Sanität · HiOrg',
    zeichen: {
      katalog: 'rettungsdienst.rettungswagen',
      frueher: {
        tz: {
          grundzeichen: 'kraftfahrzeug-landgebunden',
          organisation: HIORG,
          fachaufgabe: 'rettungswesen',
        },
      },
    },
  },
  {
    id: 'ktw',
    kuerzel: 'KTW',
    name: 'Krankentransportwagen',
    suchwoerter: ['Krankentransport'],
    beschreibung: 'Fahrzeug · Sanität · HiOrg',
    zeichen: {
      katalog: 'rettungsdienst.krankentransportwagen',
      frueher: {
        tz: {
          grundzeichen: 'kraftfahrzeug-landgebunden',
          organisation: HIORG,
          fachaufgabe: 'rettungswesen',
        },
      },
    },
  },
  {
    id: 'nef',
    kuerzel: 'NEF',
    name: 'Notarzteinsatzfahrzeug',
    suchwoerter: ['Notarzt', 'NA'],
    beschreibung: 'Fahrzeug · Arzt · HiOrg',
    zeichen: {
      katalog: 'rettungsdienst.notarzteinsatzfahrzeug',
      frueher: {
        tz: {
          grundzeichen: 'kraftfahrzeug-landgebunden',
          organisation: HIORG,
          fachaufgabe: 'aerztliche-versorgung',
        },
      },
    },
  },
  {
    id: 'rth',
    kuerzel: 'RTH',
    name: 'Rettungshubschrauber',
    suchwoerter: ['Hubschrauber', 'Christoph'],
    beschreibung: 'Luftfahrzeug · Sanität',
    zeichen: {
      katalog: 'rettungsdienst.rettungstransporthubschrauber',
      frueher: { tz: { grundzeichen: 'hubschrauber', fachaufgabe: 'rettungswesen' } },
    },
  },
  {
    id: 'seg',
    kuerzel: 'SEG',
    name: 'Schnelleinsatzgruppe',
    suchwoerter: ['Sanitätsgruppe'],
    beschreibung: 'Gruppe · Sanität · HiOrg',
    zeichen: {
      katalog: 'sanitaet.schnelleinsatzgruppe-sanitaet',
      frueher: {
        tz: {
          grundzeichen: 'taktische-formation',
          organisation: HIORG,
          fachaufgabe: 'rettungswesen',
          einheit: 'gruppe',
        },
      },
    },
  },
  {
    id: 'uhs',
    kuerzel: 'UHS',
    name: 'Unfallhilfsstelle',
    suchwoerter: ['Behandlungsplatz', 'Verbandplatz'],
    beschreibung: 'Stelle · Sanität',
    zeichen: {
      // DV 102 F.3.3; die „Unfallhilfsstelle“ der Bibliothek ist der Anhänger (F.2.9).
      katalog: 'sanitaet.unfallhilfsstelle-sanitaetsstation',
      frueher: {
        tz: { grundzeichen: 'stelle', organisation: HIORG, fachaufgabe: 'rettungswesen' },
      },
    },
  },
  {
    id: 'lf',
    kuerzel: 'LF',
    name: 'Löschfahrzeug',
    suchwoerter: ['HLF', 'TLF', 'Feuerwehr'],
    beschreibung: 'Fahrzeug · Brandbekämpfung · FW',
    zeichen: {
      katalog: 'feuerwehr.loeschfahrzeug-20',
      frueher: {
        tz: {
          grundzeichen: 'kraftfahrzeug-landgebunden',
          organisation: 'feuerwehr',
          fachaufgabe: 'brandbekaempfung',
        },
      },
    },
  },
  {
    id: 'lz',
    kuerzel: 'LZ',
    name: 'Löschzug',
    suchwoerter: ['Feuerwehr'],
    beschreibung: 'Zug · Brandbekämpfung · FW',
    zeichen: {
      katalog: 'feuerwehr.loeschzug-einer-feuerwehr',
      frueher: {
        tz: {
          grundzeichen: 'taktische-formation',
          organisation: 'feuerwehr',
          fachaufgabe: 'brandbekaempfung',
          einheit: 'zug',
        },
      },
    },
  },
  {
    id: 'elw',
    kuerzel: 'ELW',
    name: 'Einsatzleitwagen',
    suchwoerter: ['Führungsfahrzeug', 'KdoW'],
    beschreibung: 'Fahrzeug · Führung',
    zeichen: {
      // ELW der Feuerwehr (C.2.2) führt die Bibliothek noch nicht (ESZ-18).
      katalog: 'fuehrung.elw-1',
      frueher: {
        spec: {
          kind: 'vehicle-land',
          vehicleCategory: 'kfz-kategorie-1',
          organization: 'fuehrung-leitung',
        },
      },
    },
  },
  {
    id: 'el',
    kuerzel: 'EL',
    name: 'Einsatzleiter',
    suchwoerter: ['Einsatzleitung', 'Leitung'],
    beschreibung: 'Person · Führung',
    // Funktionszeichen nach DV 102 D.3.2. Die frühere Form trug „EL“ als Beschriftung; die nimmt
    // der Server nicht an, gesetzt werden konnte sie nie. Erkannt wird sie trotzdem.
    zeichen: { katalog: 'fuehrung.einsatzleiter', frueher: { funktion: { kuerzel: 'EL' } } },
  },
  {
    id: 'br',
    kuerzel: 'BR',
    name: 'Bereitstellungsraum',
    suchwoerter: ['Bereitstellung', 'Sammelraum'],
    beschreibung: 'Raum',
    zeichen: { bereitstellungsraum: true },
  },
  {
    id: 'brand',
    kuerzel: 'Brand',
    name: 'Brand',
    suchwoerter: ['Feuer', 'Entwickelter Brand'],
    beschreibung: 'Ereignis · entwickelter Brand',
    // Über die Altfelder des Pickers: dort steht die eine geprüfte Abbildung von „Brand“.
    zeichen: { alt: { grundzeichen: 'anlass', symbol: 'fortentwickelter-brand' } },
  },
  {
    id: 'gefahr',
    kuerzel: 'Gefahr',
    name: 'Gefahr',
    suchwoerter: ['Gefährdung', 'Achtung'],
    beschreibung: 'Gefahr, allgemein',
    zeichen: { tz: { grundzeichen: 'gefahr' } },
  },
  {
    id: 'bts',
    kuerzel: 'BtS',
    name: 'Betreuungsstelle',
    suchwoerter: ['Betreuung', 'Notunterkunft'],
    beschreibung: 'Stelle · Betreuung',
    zeichen: {
      katalog: 'betreuung.betreuungsstelle',
      frueher: {
        tz: { grundzeichen: 'stelle', organisation: HIORG, fachaufgabe: 'betreuung' },
      },
    },
  },
  {
    id: 'thw-bergung',
    kuerzel: 'B-Gr',
    name: 'Bergungsgruppe THW',
    suchwoerter: ['THW', 'Bergung'],
    beschreibung: 'Gruppe · Bergung · THW',
    zeichen: {
      katalog: 'thw.bergungsgruppe',
      frueher: {
        tz: {
          grundzeichen: 'taktische-formation',
          organisation: 'thw',
          fachaufgabe: 'bergung',
          einheit: 'gruppe',
        },
      },
    },
  },
  {
    id: 'boot',
    kuerzel: 'Boot',
    name: 'Rettungsboot',
    suchwoerter: ['Wasserrettung', 'MZB'],
    beschreibung: 'Wasserfahrzeug · Wasserrettung',
    zeichen: {
      // DV 102 I.3.1; Rettungsboot und Mehrzweckboot findet die Suche im übrigen Katalog.
      katalog: 'fachdienste.boot-allgemein',
      frueher: {
        tz: { grundzeichen: 'wasserfahrzeug', organisation: HIORG, fachaufgabe: 'wasserrettung' },
      },
    },
  },
  {
    id: 'person',
    kuerzel: 'Person',
    name: 'Person',
    suchwoerter: ['Betroffener', 'Verletzter'],
    beschreibung: 'Person',
    zeichen: { tz: { grundzeichen: 'person' } },
  },
  {
    id: 'abschnitt',
    kuerzel: 'EA',
    name: 'Einsatzabschnitt',
    suchwoerter: ['Abschnitt', 'Abschnittsleitung'],
    beschreibung: 'Führung · Abschnitt',
    zeichen: { spec: { kind: 'formation', organization: 'fuehrung-leitung' } },
  },
];

function specVon(q: Quelle): AnySpec | null {
  if ('katalog' in q) return catalogEntry(q.katalog)?.spec ?? null;
  if ('tz' in q) return fachobjektZeichen(q.tz)?.spec ?? null;
  if ('funktion' in q) return funktionsZeichen(q.funktion)?.spec ?? null;
  if ('bereitstellungsraum' in q) return bereitstellungsraumZeichen()?.spec ?? null;
  if ('alt' in q) {
    const bild = freiesZeichen(q.alt);
    return bild.vereinfacht ? null : bild.spec;
  }
  return q.spec;
}

/** Die kanonische Form, wenn die Spec wirklich zeichnet; sonst `null`. Wirft nie. */
function zeichnend(spec: AnySpec | null): string | null {
  try {
    if (!spec) return null;
    const zeichenSpec = serializeAnySpec(spec);
    return freiesZeichen({ zeichen_spec: zeichenSpec }).vereinfacht ? null : zeichenSpec;
  } catch {
    return null;
  }
}

/** Die kanonische Form, wenn das Zeichen wirklich zeichnet; sonst `null`. Wirft nie. */
function zeichnendeSpec(q: Quelle): string | null {
  try {
    return zeichnend(specVon(q));
  } catch {
    return null;
  }
}

/** Ohne Dubletten (nach `normalize`), in erster Fundfolge; leere fallen weg. */
function eindeutig(woerter: readonly string[]): string[] {
  const gesehen = new Set<string>();
  return woerter.filter((w) => {
    const n = normalize(w);
    if (!n || gesehen.has(n)) return false;
    gesehen.add(n);
    return true;
  });
}

function ausRoh({ zeichen, ...rest }: RohEintrag): KatalogEintrag | null {
  if (!('katalog' in zeichen)) {
    const zeichenSpec = zeichnendeSpec(zeichen);
    return zeichenSpec ? { ...rest, zeichenSpec } : null;
  }
  const k = catalogEntry(zeichen.katalog);
  const zeichenSpec = zeichnend(k?.spec ?? null);
  if (!k || !zeichenSpec) return null;
  const kuerzel = k.abbreviation ?? rest.kuerzel;
  const fruehereSpec = zeichnendeSpec(zeichen.frueher);
  return {
    ...rest,
    kuerzel,
    name: k.name,
    // Hub-Suchwörter zuerst, dann die bisherigen Kürzel und Namen, dann die der Bibliothek.
    suchwoerter: eindeutig([...rest.suchwoerter, rest.kuerzel, rest.name, ...k.terms]).filter(
      (w) => normalize(w) !== normalize(kuerzel) && normalize(w) !== normalize(k.name),
    ),
    zeichenSpec,
    katalogId: k.id,
    ...(fruehereSpec && fruehereSpec !== zeichenSpec ? { fruehereSpec } : {}),
  };
}

let katalog: readonly KatalogEintrag[] | null = null;

/** Die zeichnenden Einträge der Kurzliste, in Katalogfolge. Gebaut beim ersten Aufruf. */
export function wortkatalog(): readonly KatalogEintrag[] {
  katalog ??= KATALOG_ROH.flatMap((roh) => {
    const e = ausRoh(roh);
    return e ? [e] : [];
  });
  return katalog;
}

/**
 * Felder, die der Server in einer Zeichenbeschreibung sperrt (`zeichen_werte.json`, Form
 * `verboten`): Ein Katalogzeichen damit ließe sich nicht speichern und fehlt in der Suche
 * (Rettungshundetrupps mit `designation`, Nachzug LLH-2666).
 */
const VOM_SERVER_GESPERRT = ['designation'] as const;

let weitere: readonly KatalogEintrag[] | null = null;

/**
 * Der übrige Katalog der Bibliothek hinter der Kurzliste (LLH-2650, Entscheidung „B“), in der
 * Folge der Bibliothek: Name, Kürzel (sonst der Name) und Suchwörter von dort, als Beschreibung
 * das Sachgebiet. Ohne die Einträge der Kurzliste und ohne die, die der Server nicht annähme.
 */
export function weitereEintraege(): readonly KatalogEintrag[] {
  weitere ??= (() => {
    const inKurzliste = new Set(wortkatalog().flatMap((e) => (e.katalogId ? [e.katalogId] : [])));
    return Object.values(SIGN_CATALOG).flatMap((k): KatalogEintrag[] => {
      if (inKurzliste.has(k.id)) return [];
      if (VOM_SERVER_GESPERRT.some((feld) => feld in k.spec)) return [];
      // Ohne Zeichenprobe: knapp 500 Zeichen zu zeichnen kostete die erste Suche eine spürbare
      // Pause. Dass jedes zeichnet, hält der Wächter `wortkatalog.test.ts` je Bibliotheksstand fest.
      let zeichenSpec: string;
      try {
        zeichenSpec = serializeAnySpec(k.spec);
      } catch {
        return [];
      }
      return [
        {
          id: k.id,
          kuerzel: k.abbreviation ?? k.name,
          name: k.name,
          suchwoerter: k.terms,
          beschreibung: CATALOG_GROUP_TITLES[k.group],
          zeichenSpec,
          katalogId: k.id,
          weitere: true as const,
        },
      ];
    });
  })();
  return weitere;
}

/** Ein Eintrag der Kurzliste oder des übrigen Katalogs nach seiner `id`. */
export function eintragZuId(id: string): KatalogEintrag | undefined {
  return wortkatalog().find((e) => e.id === id) ?? weitereEintraege().find((e) => e.id === id);
}

/**
 * Die zeichnenden eigenen Begriffe der Organisation als Katalogeinträge, in der gelieferten Folge.
 * Die Spec wird kanonisiert, damit ein Begriff und ein gesetztes Zeichen dasselbe Zeichen erkennen;
 * ein Begriff, der (etwa nach einem Bibliothekswechsel) nicht mehr zeichnet, fällt heraus.
 */
export function orgKatalog(begriffe: readonly OrgBegriff[]): KatalogEintrag[] {
  return begriffe.flatMap((b) => {
    const zeichenSpec = orgSpec(b.zeichen_spec);
    if (!zeichenSpec) return [];
    return [
      {
        id: `org-${b.id}`,
        kuerzel: b.kuerzel,
        name: b.name,
        suchwoerter: b.suchwoerter,
        beschreibung: b.beschreibung?.trim() || ORG_BESCHREIBUNG_ERSATZ,
        zeichenSpec,
        org: true as const,
      },
    ];
  });
}

/** Kanonische Spec eines eigenen Begriffs, wenn sie zeichnet; sonst `null`. Wirft nie. */
export function orgSpec(zeichenSpec: string): string | null {
  const k = kanonisch(zeichenSpec);
  if (!k) return null;
  try {
    return freiesZeichen({ zeichen_spec: k }).vereinfacht ? null : k;
  } catch {
    return null;
  }
}

/** Klein, Umlaute wie Grundbuchstaben, ohne Trennzeichen am Rand. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ß/g, 'ss')
    .trim();
}

/**
 * Teilwort-Treffer im übrigen Katalog erst ab so vielen Zeichen: sonst überschwemmen „a“ oder „rt“
 * die Liste mit Hunderten Zeichen.
 */
export const TEILWORT_AB = 3;

/** Rang eines Eintrags zum Begriff; kleiner ist besser, `null` = kein Treffer. */
function rang(e: KatalogEintrag, begriff: string): number | null {
  const kuerzel = normalize(e.kuerzel);
  if (kuerzel === begriff) return 0;
  if (kuerzel.startsWith(begriff)) return 1;
  if (normalize(e.name).startsWith(begriff)) return 2;
  if (e.weitere && begriff.length < TEILWORT_AB) return null;
  const texte = [e.name, ...e.suchwoerter, e.beschreibung].map(normalize);
  return texte.some((t) => t.includes(begriff)) ? 3 : null;
}

/**
 * Treffer zum Begriff, Kürzel vor Name vor Teilwort; leerer Begriff → keine Treffer. Erst die
 * Kurzliste mit den eigenen Begriffen der Organisation (`org`, aus `orgKatalog`; bei gleichem Rang
 * die eigenen vorn), dahinter der übrige Katalog (`weitereEintraege`, Entscheidung „B“, LLH-2650):
 * Wer „ELW“ tippt, bekommt den ELW 1 der Kurzliste vor einem gleichnamigen der Bibliothek. Ein
 * gleiches Kürzel verdrängt keinen Eintrag.
 */
export function searchZeichen(
  begriff: string,
  org: readonly KatalogEintrag[] = [],
): KatalogEintrag[] {
  const b = normalize(begriff);
  if (!b) return [];
  return [...org, ...wortkatalog(), ...weitereEintraege()]
    .map((e, i) => ({ e, i, r: rang(e, b) }))
    .filter((t): t is { e: KatalogEintrag; i: number; r: number } => t.r !== null)
    .sort((a, b2) => Number(!!a.e.weitere) - Number(!!b2.e.weitere) || a.r - b2.r || a.i - b2.i)
    .map((t) => t.e);
}

function kanonisch(zeichenSpec: string): string | null {
  try {
    return serializeAnySpec(parseAnySpec(zeichenSpec));
  } catch {
    return null;
  }
}

/**
 * Die Kürzel eines gespeicherten Zeichens aus dem Katalog, mit „/“ verbunden, wenn mehrere Einträge
 * dasselbe Zeichen tragen (vor LLH-2650 gesetzte RTW und KTW zeichnen gleich: „RTW/KTW“ statt eines
 * geratenen). Die Karte beschriftet damit ein Zeichen ohne Bezeichnung; `null` ohne Treffer.
 */
export function kuerzelZu(
  zeichenSpec: string | null | undefined,
  org: readonly KatalogEintrag[] = [],
): string | null {
  const treffer = katalogEintraegeZu(zeichenSpec, org);
  return treffer.length > 0 ? treffer.map((e) => e.kuerzel).join('/') : null;
}

/**
 * Alle Katalogeinträge mit diesem Zeichen, in Katalogfolge (früher gesetzte RTW und KTW teilen
 * eines); leer ohne Treffer. Wer nur das Zeichen kennt, darf daraus keinen einzelnen Namen raten
 * (`stempelName`). Die Kurzliste zuerst, auch in ihrer früheren Form (`fruehereSpec`), dann die
 * eigenen Begriffe der Organisation (`orgKatalog`); erst ohne Treffer dort der übrige Katalog.
 */
export function katalogEintraegeZu(
  zeichenSpec: string | null | undefined,
  org: readonly KatalogEintrag[] = [],
): KatalogEintrag[] {
  if (!zeichenSpec) return [];
  const k = kanonisch(zeichenSpec);
  if (!k) return [];
  const treffer = [...wortkatalog(), ...org].filter(
    (e) => e.zeichenSpec === k || e.fruehereSpec === k,
  );
  return treffer.length > 0 ? treffer : weitereEintraege().filter((e) => e.zeichenSpec === k);
}
