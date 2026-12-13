/**
 * Wortkatalog der taktischen Zeichen (LLH-2575, Entwurf
 * `docs/superpowers/specs/2026-12-10-o7ixajm2-zeichen-setzen-design.md`, „Wortkatalog“): wer an der
 * Lagekarte steht, denkt in Dingen („ein RTW dorthin“), nicht in DV-102-Geometrie. Jeder Eintrag
 * bildet Kürzel, Name und Suchwörter auf eine Zeichenbeschreibung ab; gebaut wird sie über dieselben
 * Bausteine wie die Fachobjekte (`fachobjektZeichen`, `funktionsZeichen`), freistehend als Spec.
 *
 * Fest im Hub, je Organisation ergänzt um eigene Begriffe aus den Stammdaten (LLH-2579,
 * `orgKatalog`). Ein Eintrag, der nicht zeichnet, fällt aus der Liste (Wächter
 * `wortkatalog.test.ts`), damit die Schnellwahl nie einen Punkt anbietet.
 */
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
  | { tz: TzProps }
  | { funktion: FunktionsZeichenEingabe }
  | { bereitstellungsraum: true }
  | { spec: AnySpec }
  | { alt: FreiesZeichenEingabe };

interface RohEintrag extends Omit<KatalogEintrag, 'zeichenSpec'> {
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
      tz: {
        grundzeichen: 'kraftfahrzeug-landgebunden',
        organisation: HIORG,
        fachaufgabe: 'rettungswesen',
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
      tz: {
        grundzeichen: 'kraftfahrzeug-landgebunden',
        organisation: HIORG,
        fachaufgabe: 'rettungswesen',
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
      tz: {
        grundzeichen: 'kraftfahrzeug-landgebunden',
        organisation: HIORG,
        fachaufgabe: 'aerztliche-versorgung',
      },
    },
  },
  {
    id: 'rth',
    kuerzel: 'RTH',
    name: 'Rettungshubschrauber',
    suchwoerter: ['Hubschrauber', 'Christoph'],
    beschreibung: 'Luftfahrzeug · Sanität',
    zeichen: { tz: { grundzeichen: 'hubschrauber', fachaufgabe: 'rettungswesen' } },
  },
  {
    id: 'seg',
    kuerzel: 'SEG',
    name: 'Schnelleinsatzgruppe',
    suchwoerter: ['Sanitätsgruppe'],
    beschreibung: 'Gruppe · Sanität · HiOrg',
    zeichen: {
      tz: {
        grundzeichen: 'taktische-formation',
        organisation: HIORG,
        fachaufgabe: 'rettungswesen',
        einheit: 'gruppe',
      },
    },
  },
  {
    id: 'uhs',
    kuerzel: 'UHS',
    name: 'Unfallhilfsstelle',
    suchwoerter: ['Behandlungsplatz', 'Verbandplatz'],
    beschreibung: 'Stelle · Sanität',
    zeichen: { tz: { grundzeichen: 'stelle', organisation: HIORG, fachaufgabe: 'rettungswesen' } },
  },
  {
    id: 'lf',
    kuerzel: 'LF',
    name: 'Löschfahrzeug',
    suchwoerter: ['HLF', 'TLF', 'Feuerwehr'],
    beschreibung: 'Fahrzeug · Brandbekämpfung · FW',
    zeichen: {
      tz: {
        grundzeichen: 'kraftfahrzeug-landgebunden',
        organisation: 'feuerwehr',
        fachaufgabe: 'brandbekaempfung',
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
      tz: {
        grundzeichen: 'taktische-formation',
        organisation: 'feuerwehr',
        fachaufgabe: 'brandbekaempfung',
        einheit: 'zug',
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
      spec: {
        kind: 'vehicle-land',
        vehicleCategory: 'kfz-kategorie-1',
        organization: 'fuehrung-leitung',
      },
    },
  },
  {
    id: 'el',
    kuerzel: 'EL',
    name: 'Einsatzleiter',
    suchwoerter: ['Einsatzleitung', 'Leitung'],
    beschreibung: 'Person · Führung',
    zeichen: { funktion: { kuerzel: 'EL' } },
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
    zeichen: { tz: { grundzeichen: 'stelle', organisation: HIORG, fachaufgabe: 'betreuung' } },
  },
  {
    id: 'thw-bergung',
    kuerzel: 'B-Gr',
    name: 'Bergungsgruppe THW',
    suchwoerter: ['THW', 'Bergung'],
    beschreibung: 'Gruppe · Bergung · THW',
    zeichen: {
      tz: {
        grundzeichen: 'taktische-formation',
        organisation: 'thw',
        fachaufgabe: 'bergung',
        einheit: 'gruppe',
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
      tz: { grundzeichen: 'wasserfahrzeug', organisation: HIORG, fachaufgabe: 'wasserrettung' },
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
  if ('tz' in q) return fachobjektZeichen(q.tz)?.spec ?? null;
  if ('funktion' in q) return funktionsZeichen(q.funktion)?.spec ?? null;
  if ('bereitstellungsraum' in q) return bereitstellungsraumZeichen()?.spec ?? null;
  if ('alt' in q) {
    const bild = freiesZeichen(q.alt);
    return bild.vereinfacht ? null : bild.spec;
  }
  return q.spec;
}

/** Die kanonische Form, wenn das Zeichen wirklich zeichnet; sonst `null`. Wirft nie. */
function zeichnendeSpec(q: Quelle): string | null {
  try {
    const spec = specVon(q);
    if (!spec) return null;
    const zeichenSpec = serializeAnySpec(spec);
    return freiesZeichen({ zeichen_spec: zeichenSpec }).vereinfacht ? null : zeichenSpec;
  } catch {
    return null;
  }
}

let katalog: readonly KatalogEintrag[] | null = null;

/** Die zeichnenden Einträge, in Katalogfolge. Gebaut beim ersten Aufruf. */
export function wortkatalog(): readonly KatalogEintrag[] {
  katalog ??= KATALOG_ROH.flatMap(({ zeichen, ...rest }) => {
    const zeichenSpec = zeichnendeSpec(zeichen);
    return zeichenSpec ? [{ ...rest, zeichenSpec }] : [];
  });
  return katalog;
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

/** Rang eines Eintrags zum Begriff; kleiner ist besser, `null` = kein Treffer. */
function rang(e: KatalogEintrag, begriff: string): number | null {
  const kuerzel = normalize(e.kuerzel);
  if (kuerzel === begriff) return 0;
  if (kuerzel.startsWith(begriff)) return 1;
  if (normalize(e.name).startsWith(begriff)) return 2;
  const texte = [e.name, ...e.suchwoerter, e.beschreibung].map(normalize);
  return texte.some((t) => t.includes(begriff)) ? 3 : null;
}

/**
 * Treffer zum Begriff, Kürzel vor Name vor Teilwort; leerer Begriff → keine Treffer. Eigene
 * Begriffe der Organisation (`org`, aus `orgKatalog`) stehen bei gleichem Rang vor den festen; ein
 * gleiches Kürzel verdrängt den festen Eintrag nicht.
 */
export function searchZeichen(
  begriff: string,
  org: readonly KatalogEintrag[] = [],
): KatalogEintrag[] {
  const b = normalize(begriff);
  if (!b) return [];
  return [...org, ...wortkatalog()]
    .map((e, i) => ({ e, i, r: rang(e, b) }))
    .filter((t): t is { e: KatalogEintrag; i: number; r: number } => t.r !== null)
    .sort((a, b2) => a.r - b2.r || a.i - b2.i)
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
 * dasselbe Zeichen tragen (RTW und KTW zeichnen gleich: „RTW/KTW“ statt eines geratenen). Die Karte
 * beschriftet damit ein Zeichen ohne Bezeichnung; `null` ohne Treffer.
 */
export function kuerzelZu(
  zeichenSpec: string | null | undefined,
  org: readonly KatalogEintrag[] = [],
): string | null {
  const treffer = katalogEintraegeZu(zeichenSpec, org);
  return treffer.length > 0 ? treffer.map((e) => e.kuerzel).join('/') : null;
}

/**
 * Alle Katalogeinträge mit diesem Zeichen, in Katalogfolge (RTW und KTW teilen eines); leer ohne
 * Treffer. Wer nur das Zeichen kennt, darf daraus keinen einzelnen Namen raten (`stempelName`).
 * Die festen Einträge zuerst, dann die eigenen der Organisation (`orgKatalog`).
 */
export function katalogEintraegeZu(
  zeichenSpec: string | null | undefined,
  org: readonly KatalogEintrag[] = [],
): KatalogEintrag[] {
  if (!zeichenSpec) return [];
  const k = kanonisch(zeichenSpec);
  return k ? [...wortkatalog(), ...org].filter((e) => e.zeichenSpec === k) : [];
}
