/**
 * Baukasten „Eigenes Zeichen“ in Wörtern (LLH-2578, Entwurf
 * `docs/superpowers/specs/2026-12-12-t2c1osq9-baukasten-eigenes-zeichen-design.md`, „Abbildung der
 * Wörter“). Rein und ohne React: welche Wörter die Schritte anbieten und wie eine Wahl den Entwurf
 * ändert.
 *
 * - **Der Entwurf ist immer eine `AnySpec`.** Jeder Schritt liest seinen Stand aus ihr
 *   (`…Von`), nie aus eigenem Zustand; so liest der Baukasten jede Vorlage zurück (Katalog,
 *   gespeichertes Zeichen, Altzeichen über `leseEntwurf`).
 * - **Angeboten wird nur, was zeichnet.** Die Werte kommen aus dem Vokabular der Bibliothek
 *   (`detailOptionen`, `vocabulary`), gefragt am Entwurf ohne den eigenen Wert des Schritts; die
 *   festen Hub-Tabellen (Funktion, Fahrzeug) filtert eine Probezeichnung. Wächter:
 *   `baukasten.test.ts`.
 * - **Aufgabe = Fachaufgabe als randbündige Körpermarke**, wie bei Fachobjekten und Katalog. Die
 *   Box (`capabilities`) ist „Mehr → freies Symbol“. Die Bibliothek zeichnet jede Fähigkeit, die
 *   sie als Box erlaubt, auch randbündig (geprüft 12.12.2026), ein Rückfall auf die Box entfällt.
 */
import { drawAnySpec, serializeAnySpec, vocabulary } from '@einsatzzeichen/core/exact';
import { ORGANIZATION_LABELS } from '@einsatzzeichen/core/blocks';
import {
  isFreestandingSpec,
  type AnySpec,
  type CapabilityId,
  type OrganizationId,
  type StateId,
  type SymbolKind,
  type SymbolSpec,
} from '@einsatzzeichen/schema';
import {
  detailOptionen,
  detailVon,
  faehigkeitName,
  grundzeichenName,
  grundzeichenOptionen,
  mitDetail,
  mitGrundzeichen,
  suchwoerter,
  zeichenTeile,
  zustandName,
} from './zeichenWahl';

export type Art =
  | 'einheit'
  | 'fahrzeug'
  | 'stelle'
  | 'person'
  | 'fuehrung'
  | 'gefahr'
  | 'ereignis'
  | 'massnahme'
  | 'gebaeude'
  | 'symbol';

/** Eine Wahl eines Schritts: `wert` ist die Kennung, `label` das Wort, `name` der volle Name. */
export interface BaukastenOption {
  wert: string;
  label: string;
  /** Zugänglicher Name, wo `label` ein Kurzwort ist („HiOrg“ → „Hilfsorganisation“). */
  name?: string;
}

const FUEHRUNG: OrganizationId = 'fuehrung-leitung';

/** Schritt 1, in der Reihenfolge des Entwurfs. */
export const ARTEN: readonly (BaukastenOption & { wert: Art })[] = [
  { wert: 'einheit', label: 'Einheit' },
  { wert: 'fahrzeug', label: 'Fahrzeug' },
  { wert: 'stelle', label: 'Stelle' },
  { wert: 'person', label: 'Person' },
  { wert: 'fuehrung', label: 'Führung' },
  { wert: 'gefahr', label: 'Gefahr' },
  { wert: 'ereignis', label: 'Ereignis' },
  { wert: 'massnahme', label: 'Maßnahme' },
  { wert: 'gebaeude', label: 'Gebäude' },
  { wert: 'symbol', label: 'nur Symbol' },
];

/** Grundzeichen je Art (ohne Führung und „nur Symbol“, die eigene Wege haben). */
const ART_BASIS: Record<Exclude<Art, 'fuehrung' | 'symbol' | 'fahrzeug'>, SymbolSpec> = {
  einheit: { kind: 'formation' },
  stelle: { kind: 'circle-12' },
  person: { kind: 'person' },
  gefahr: { kind: 'hazard' },
  ereignis: { kind: 'event' },
  massnahme: { kind: 'measure' },
  gebaeude: { kind: 'building' },
};

const ART_VON_KIND: Partial<Record<SymbolKind, Art>> = {
  formation: 'einheit',
  'vehicle-land': 'fahrzeug',
  'vehicle-water': 'fahrzeug',
  'vehicle-air': 'fahrzeug',
  trailer: 'fahrzeug',
  'motorized-two-wheeler': 'fahrzeug',
  'circle-12': 'stelle',
  person: 'person',
  hazard: 'gefahr',
  event: 'ereignis',
  measure: 'massnahme',
  building: 'gebaeude',
};

/** Die zweite Reihe unter „Fahrzeug“. */
export const FAHRZEUGE: readonly (BaukastenOption & { spec: SymbolSpec })[] = [
  {
    wert: 'kfz',
    label: 'Kfz',
    name: 'Kraftfahrzeug',
    spec: { kind: 'vehicle-land', vehicleCategory: 'kfz-kategorie-1' },
  },
  { wert: 'boot', label: 'Boot', spec: { kind: 'vehicle-water' } },
  { wert: 'hubschrauber', label: 'Hubschrauber', spec: { kind: 'vehicle-air' } },
  { wert: 'anhaenger', label: 'Anhänger', spec: { kind: 'trailer' } },
  { wert: 'krad', label: 'Krad', name: 'Kraftrad', spec: { kind: 'motorized-two-wheeler' } },
];

/**
 * Schritt 2 bei „Führung“: Führungsstelle (Formation) oder Führungskraft (Person) mit
 * Funktionsrolle. Nicht dabei: `incident-section-command-north` (die Bibliothek schreibt „Nord“
 * fest hinein) und `technical-incident-commander` (trägt zusätzlich „AW“).
 */
const FUNKTIONEN: readonly (BaukastenOption & { spec: SymbolSpec })[] = [
  {
    wert: 'einsatzleitung',
    label: 'Einsatzleitung',
    spec: { kind: 'formation', organization: FUEHRUNG, functionRole: 'incident-command' },
  },
  { wert: 'abschnitt', label: 'Abschnitt', spec: { kind: 'formation', organization: FUEHRUNG } },
  {
    wert: 'unterabschnitt',
    label: 'Unterabschnitt',
    spec: {
      kind: 'formation',
      organization: FUEHRUNG,
      functionRole: 'incident-subsection-command',
    },
  },
  {
    wert: 'einsatzleiter',
    label: 'Einsatzleiter',
    spec: { kind: 'person', organization: FUEHRUNG, functionRole: 'incident-commander' },
  },
  {
    wert: 'abschnittsleiter',
    label: 'Abschnittsleiter',
    spec: { kind: 'person', organization: FUEHRUNG, functionRole: 'incident-section-commander' },
  },
  {
    wert: 'lna',
    label: 'LNA',
    name: 'Leitender Notarzt',
    spec: { kind: 'person', organization: FUEHRUNG, functionRole: 'lead-emergency-physician' },
  },
  {
    wert: 'orgl',
    label: 'OrgL',
    name: 'Organisatorischer Leiter Rettungsdienst',
    spec: {
      kind: 'person',
      organization: FUEHRUNG,
      functionRole: 'organizational-incident-commander',
    },
  },
  {
    wert: 'fuehrungskraft',
    label: 'Einheitsführer',
    spec: { kind: 'person', organization: FUEHRUNG, functionRole: 'leader' },
  },
];
const ABSCHNITT = FUNKTIONEN.find((f) => f.wert === 'abschnitt')!;

/** Logistik (Anhang G) ist ein Fußband, keine Fähigkeit (`VERSORGUNG` in `fachobjektZeichen.ts`). */
const LOGISTIK = 'logistik';

/** Die häufigen Aufgaben als Knöpfe, in fester Reihenfolge, mit Hub-Wörtern. */
const HAEUFIGE_AUFGABEN: readonly { wert: string; label: string }[] = [
  { wert: 'medical-service', label: 'Sanität' },
  { wert: 'physician', label: 'Arzt' },
  { wert: 'care', label: 'Betreuung' },
  { wert: 'fire-fighting', label: 'Brandbekämpfung' },
  { wert: 'technical-assistance', label: 'Technische Hilfe' },
  { wert: 'recovery', label: 'Bergung' },
  { wert: 'water-rescue', label: 'Wasserrettung' },
  { wert: 'cbrn-protection', label: 'ABC' },
  { wert: 'pumping', label: 'Pumpen' },
  { wert: LOGISTIK, label: 'Logistik' },
];

/** Kurzwörter der Organisationen; der volle Name ist der zugängliche Name. Reihenfolge = Anzeige. */
const ORGANISATION_WORT: Record<OrganizationId, string> = {
  feuerwehr: 'Feuerwehr',
  hilfsorganisation: 'HiOrg',
  thw: 'THW',
  polizei: 'Polizei',
  bundeswehr: 'Bundeswehr',
  'fuehrung-leitung': 'Führung',
  'sonstige-gefahrenabwehr': 'Gefahrenabwehr',
  'zivile-einheiten': 'Zivil',
};

// ---------------------------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------------------------

function zeichnet(spec: AnySpec): boolean {
  try {
    drawAnySpec(spec);
    return true;
  } catch {
    return false;
  }
}

function ohne<T extends object>(spec: T, ...felder: string[]): T {
  const kopie = { ...spec } as Record<string, unknown>;
  for (const f of felder) delete kopie[f];
  return kopie as T;
}

/** Der Entwurf als Körper, oder `null` (leer oder freistehend). */
function koerper(spec: AnySpec | null): SymbolSpec | null {
  return spec && !isFreestandingSpec(spec) ? spec : null;
}

const MERKER = new Map<string, BaukastenOption[]>();
const MERKER_DECKEL = 400;
function gemerkt(schluessel: string, rechne: () => BaukastenOption[]): BaukastenOption[] {
  const da = MERKER.get(schluessel);
  if (da) return da;
  const wert = rechne();
  if (MERKER.size >= MERKER_DECKEL) MERKER.delete(MERKER.keys().next().value!);
  MERKER.set(schluessel, wert);
  return wert;
}

const erlaubt = <V>(optionen: readonly { value: V; status: string }[]): V[] =>
  optionen.filter((o) => o.status === 'allowed').map((o) => o.value);

// ---------------------------------------------------------------------------------------------
// Schritt 1: Was ist es?
// ---------------------------------------------------------------------------------------------

/** Die Art eines Entwurfs; `null` ohne Entwurf oder bei einer Grundform ohne Wort. */
export function artVon(spec: AnySpec | null): Art | null {
  if (!spec) return null;
  if (isFreestandingSpec(spec)) return 'symbol';
  if ((spec.kind === 'formation' || spec.kind === 'person') && spec.functionRole) return 'fuehrung';
  // Nur die nackte Führungsformation ist der Abschnitt; mit Stärke oder Aufgabe bleibt sie eine
  // Einheit der Führung (Führungstrupp), sonst kippte eine Organisationswahl die Art um.
  if (
    spec.kind === 'formation' &&
    spec.organization === FUEHRUNG &&
    !spec.strength &&
    !spec.unitGrouping &&
    !spec.bodyMarks?.length &&
    !spec.capabilities?.length &&
    !spec.bodyVariant
  ) {
    return 'fuehrung';
  }
  return ART_VON_KIND[spec.kind] ?? null;
}

/** Ein Entwurf der Führung ohne ihre Merkmale: wer die Führung verlässt, lässt sie zurück. */
function ohneFuehrung(spec: AnySpec): AnySpec {
  if (isFreestandingSpec(spec) || artVon(spec) !== 'fuehrung') return spec;
  const basis = ohne(spec, 'functionRole');
  return basis.organization === FUEHRUNG ? ohne(basis, 'organization') : basis;
}

/**
 * Lässt Stärke und Verband weg, wo der Baukasten keine anbietet (Fahrzeug, Gefahr, Gebäude …): die
 * Bibliothek trüge einen Verband dorthin mit, er bliebe sichtbar, aber ohne Schritt zum Entfernen.
 */
function ohneFremdeStaerke(spec: AnySpec): AnySpec {
  if (isFreestandingSpec(spec)) return spec;
  const art = artVon(spec);
  if (art === null || art === 'einheit' || art === 'person') return spec;
  return spec.strength || spec.unitGrouping ? ohne(spec, 'strength', 'unitGrouping') : spec;
}

/**
 * Wechselt die Art und übernimmt, was die neue zeichnet (`mitGrundzeichen`). „nur Symbol“ beginnt
 * ohne Zeichen (`null`), bis ein Symbol gewählt ist; „Führung“ beginnt beim Abschnitt.
 */
export function mitArt(spec: AnySpec | null, art: Art): AnySpec | null {
  if (art === 'symbol') return null;
  if (art === 'fuehrung') return { ...ABSCHNITT.spec };
  const alt = spec ? ohneFuehrung(spec) : null;
  const basis = art === 'fahrzeug' ? FAHRZEUGE[0].spec : ART_BASIS[art];
  return alt ? ohneFremdeStaerke(mitGrundzeichen(alt, { ...basis })) : { ...basis };
}

export function fahrzeugVon(spec: AnySpec | null): string | null {
  const k = koerper(spec);
  return k ? (FAHRZEUGE.find((f) => f.spec.kind === k.kind)?.wert ?? null) : null;
}

export function mitFahrzeug(spec: AnySpec | null, wert: string): AnySpec | null {
  const f = FAHRZEUGE.find((e) => e.wert === wert);
  if (!f) return spec;
  return spec ? ohneFremdeStaerke(mitGrundzeichen(spec, { ...f.spec })) : { ...f.spec };
}

// ---------------------------------------------------------------------------------------------
// Schritt 2: Funktion (bei Führung)
// ---------------------------------------------------------------------------------------------

let FUNKTIONEN_ZEICHNEND: BaukastenOption[] | null = null;

/** Die Funktionen der Führung, die zeichnen. */
export function funktionOptionen(spec: AnySpec | null): BaukastenOption[] {
  if (artVon(spec) !== 'fuehrung') return [];
  FUNKTIONEN_ZEICHNEND ??= FUNKTIONEN.filter((f) => zeichnet(f.spec)).map(
    ({ wert, label, name }) => ({ wert, label, ...(name ? { name } : {}) }),
  );
  return FUNKTIONEN_ZEICHNEND;
}

export function funktionVon(spec: AnySpec | null): string | null {
  const k = koerper(spec);
  if (!k || artVon(k) !== 'fuehrung') return null;
  return (
    FUNKTIONEN.find((f) => f.spec.kind === k.kind && f.spec.functionRole === k.functionRole)
      ?.wert ?? null
  );
}

/**
 * Setzt eine Funktion; `null` führt zurück zum Abschnitt. Die übrigen Merkmale fallen weg: die
 * Führungszeichen tragen die Organisation „Führung“, an ihr erkennt {@link artVon} den Abschnitt.
 */
export function mitFunktion(_spec: AnySpec | null, wert: string | null): AnySpec | null {
  const f = FUNKTIONEN.find((e) => e.wert === wert) ?? ABSCHNITT;
  return { ...f.spec };
}

// ---------------------------------------------------------------------------------------------
// Schritt 2: Aufgabe
// ---------------------------------------------------------------------------------------------

export interface AufgabeOption extends BaukastenOption {
  /** Steht als Knopf, auch ohne Suche. */
  haeufig: boolean;
  /** Weitere Suchbegriffe (Fachbezeichnung und Suchwörter der Bibliothek, Kennung). */
  suche: string;
}

const ohneFussband = (spec: SymbolSpec): SymbolSpec =>
  spec.bodyVariant === 'foot-band' ? ohne(spec, 'bodyVariant') : spec;

/**
 * Die Aufgaben, die der Entwurf trägt: die häufigen vorn in fester Folge mit Hub-Wörtern, dahinter
 * die übrigen Fachaufgaben des Vokabulars (mit Zusatz P/G der Dekontamination).
 */
export function aufgabeOptionen(spec: AnySpec | null): AufgabeOption[] {
  const k = koerper(spec);
  if (!k || artVon(k) === 'fuehrung') return [];
  const basis = ohneFussband(mitDetail(k, 'fachaufgabe', null) as SymbolSpec);
  return gemerkt(`aufgabe|${serializeAnySpec(basis)}`, () => {
    const fach = detailOptionen(basis).fachaufgabe;
    const vorhanden = new Map(fach.map((o) => [o.value, o.label]));
    const logistik = zeichnet({ ...basis, bodyVariant: 'foot-band' });
    const haeufig: AufgabeOption[] = HAEUFIGE_AUFGABEN.filter((h) =>
      h.wert === LOGISTIK ? logistik : vorhanden.has(h.wert),
    ).map((h) => ({
      wert: h.wert,
      label: h.label,
      name: h.wert === LOGISTIK ? 'Logistik (Versorgung)' : vorhanden.get(h.wert),
      haeufig: true,
      suche: [vorhanden.get(h.wert) ?? 'Versorgung', h.wert, suchwoerter('tasks', h.wert)].join(
        ' ',
      ),
    }));
    const rest: AufgabeOption[] = fach
      .filter((o) => !HAEUFIGE_AUFGABEN.some((h) => h.wert === o.value))
      .map((o) => ({
        wert: o.value,
        label: o.label,
        haeufig: false,
        // Der Wert einer Fassung mit Zusatz ist `<Fähigkeit>:<Zusatz>` (`decontamination:P`).
        suche: [o.value, suchwoerter('tasks', o.value.split(':')[0])].join(' '),
      }));
    return [...haeufig, ...rest];
  }) as AufgabeOption[];
}

export function aufgabeVon(spec: AnySpec | null): string | null {
  const k = koerper(spec);
  if (!k) return null;
  return detailVon(k, 'fachaufgabe') ?? (k.bodyVariant === 'foot-band' ? LOGISTIK : null);
}

/** Setzt die eine Aufgabe; `null` entfernt sie. Logistik ersetzt die Fachaufgabe und umgekehrt. */
export function mitAufgabe(spec: AnySpec | null, wert: string | null): AnySpec | null {
  const k = koerper(spec);
  if (!k) return spec;
  const basis = mitDetail(ohneFussband(k), 'fachaufgabe', null) as SymbolSpec;
  if (wert == null) return basis;
  if (wert === LOGISTIK) return { ...basis, bodyVariant: 'foot-band' };
  return mitDetail(basis, 'fachaufgabe', wert);
}

// ---------------------------------------------------------------------------------------------
// Schritt 3 und 4: Organisation, Stärke
// ---------------------------------------------------------------------------------------------

/**
 * Die Organisationen des Vokabulars als Kurzwörter, in fester Folge; „keine“ setzt der Dialog. Bei
 * „Führung“ keine: die Funktion legt „Führung und Leitung“ fest, eine andere machte aus dem
 * Abschnitt eine Einheit.
 */
export function organisationOptionen(spec: AnySpec | null): BaukastenOption[] {
  const k = koerper(spec);
  if (!k || artVon(k) === 'fuehrung') return [];
  const erlaubtSet = new Set(detailOptionen(k).organisation.map((o) => o.value));
  return (Object.keys(ORGANISATION_WORT) as OrganizationId[])
    .filter((o) => erlaubtSet.has(o))
    .map((o) => ({ wert: o, label: ORGANISATION_WORT[o], name: ORGANIZATION_LABELS[o] }));
}

export function organisationVon(spec: AnySpec | null): string | null {
  const k = koerper(spec);
  return k ? detailVon(k, 'organisation') : null;
}

export function mitOrganisation(spec: AnySpec | null, wert: string | null): AnySpec | null {
  const k = koerper(spec);
  return k ? mitDetail(k, 'organisation', wert) : spec;
}

/**
 * Stärke (Trupp … Zug) und Verband I–III, nur bei Einheit und Person (und Grundformen ohne Wort):
 * die Bibliothek erlaubt einen Verband auch an Fahrzeug, Gefahr oder Gebäude, gemeint ist er dort
 * nie (Entwurf, „4 Stärke“).
 */
export function staerkeOptionen(spec: AnySpec | null): BaukastenOption[] {
  const k = koerper(spec);
  const art = artVon(k);
  if (!k || (art !== null && art !== 'einheit' && art !== 'person')) return [];
  return detailOptionen(k).einheit.map((o) => ({ wert: o.value, label: o.label }));
}

export function staerkeVon(spec: AnySpec | null): string | null {
  const k = koerper(spec);
  return k ? detailVon(k, 'einheit') : null;
}

export function mitStaerke(spec: AnySpec | null, wert: string | null): AnySpec | null {
  const k = koerper(spec);
  return k ? mitDetail(k, 'einheit', wert) : spec;
}

// ---------------------------------------------------------------------------------------------
// Mehr: Zustand, Farbe, freies Symbol, Grundform
// ---------------------------------------------------------------------------------------------

/** Die Zustände, die der Entwurf (ohne seinen eigenen) trägt. */
export function zustandOptionen(spec: AnySpec | null): BaukastenOption[] {
  const k = koerper(spec);
  if (!k) return [];
  const basis = ohne(k, 'states');
  return gemerkt(`zustand|${serializeAnySpec(basis)}`, () =>
    erlaubt(vocabulary(basis, 'states')).map((s) => ({ wert: s, label: zustandName(s) })),
  );
}

export function zustandVon(spec: AnySpec | null): string | null {
  return koerper(spec)?.states?.[0] ?? null;
}

export function mitZustand(spec: AnySpec | null, wert: string | null): AnySpec | null {
  const k = koerper(spec);
  if (!k) return spec;
  const basis = ohne(k, 'states');
  return wert ? { ...basis, states: [wert as StateId] } : basis;
}

/** Freies Symbol: eine Fähigkeit als Box im Zeichen. */
export function boxSymbolOptionen(spec: AnySpec | null): BaukastenOption[] {
  const k = koerper(spec);
  if (!k) return [];
  const basis = ohne(k, 'capabilities');
  return gemerkt(`box|${serializeAnySpec(basis)}`, () =>
    erlaubt(vocabulary(basis, 'capabilities')).map((c) => ({
      wert: c,
      label: faehigkeitName(c),
    })),
  );
}

export function boxSymbolVon(spec: AnySpec | null): string | null {
  return koerper(spec)?.capabilities?.[0] ?? null;
}

export function mitBoxSymbol(spec: AnySpec | null, wert: string | null): AnySpec | null {
  const k = koerper(spec);
  if (!k) return spec;
  const basis = ohne(k, 'capabilities');
  return wert ? { ...basis, capabilities: [wert as CapabilityId] } : basis;
}

export function farbOptionen(spec: AnySpec | null): (BaukastenOption & { farbe: string })[] {
  const k = koerper(spec);
  if (!k) return [];
  return detailOptionen(k).farbe.map((o) => ({ wert: o.value, label: o.label, farbe: o.farbe }));
}

export function farbeVon(spec: AnySpec | null): string | null {
  const k = koerper(spec);
  return k ? detailVon(k, 'farbe') : null;
}

export function mitFarbe(spec: AnySpec | null, wert: string | null): AnySpec | null {
  const k = koerper(spec);
  return k ? mitDetail(k, 'farbe', wert) : spec;
}

/** Jede Grundform der Bibliothek mit ihrem Hub-Namen: der exakte DV-102-Baukasten. */
export function grundformOptionen(): BaukastenOption[] {
  return grundzeichenOptionen().map((o) => ({ wert: o.id, label: o.label }));
}

export function grundformVon(spec: AnySpec | null): string | null {
  return koerper(spec)?.kind ?? null;
}

export function mitGrundform(spec: AnySpec | null, kind: string): AnySpec {
  const basis: SymbolSpec = { kind: kind as SymbolKind };
  return spec ? ohneFremdeStaerke(mitGrundzeichen(ohneFuehrung(spec), basis)) : basis;
}

// ---------------------------------------------------------------------------------------------
// Name
// ---------------------------------------------------------------------------------------------

/**
 * Der Name eines Entwurfs in den Wörtern des Baukastens („Einheit · Wasserrettung · HiOrg ·
 * Trupp“); Grundformen ohne Wort mit ihrem Hub-Namen, freistehende mit dem Symbol.
 */
export function baukastenName(spec: AnySpec | null): string {
  if (!spec) return '';
  const k = koerper(spec);
  if (!k)
    return zeichenTeile(spec)
      .map((t) => t.name)
      .join(' · ');
  const art = artVon(k);
  const teile: string[] = [];
  if (art === 'fuehrung') {
    const f = FUNKTIONEN.find((e) => e.wert === funktionVon(k));
    teile.push(f?.name ?? f?.label ?? 'Führung');
  } else if (art === 'fahrzeug') {
    const f = FAHRZEUGE.find((e) => e.wert === fahrzeugVon(k));
    teile.push(f?.name ?? f?.label ?? 'Fahrzeug');
  } else if (art) {
    teile.push(ARTEN.find((a) => a.wert === art)!.label);
  } else {
    teile.push(grundzeichenName(k.kind));
  }
  const aufgabe = aufgabeVon(k);
  if (aufgabe) {
    const h = HAEUFIGE_AUFGABEN.find((e) => e.wert === aufgabe);
    teile.push(
      h?.label ??
        aufgabeOptionen(k).find((o) => o.wert === aufgabe)?.label ??
        faehigkeitName(aufgabe),
    );
  }
  if (k.organization && art !== 'fuehrung') teile.push(ORGANISATION_WORT[k.organization]);
  const staerke = staerkeVon(k);
  if (staerke) {
    const name = zeichenTeile(k).find((t) => t.achse === 'Einheit')?.name;
    if (name) teile.push(name);
  }
  const zustand = zustandVon(k);
  if (zustand) teile.push(zustandName(zustand));
  const box = boxSymbolVon(k);
  if (box) teile.push(faehigkeitName(box));
  const farbe = zeichenTeile(k).find((t) => t.achse === 'Farbe')?.name;
  if (farbe) teile.push(farbe);
  return teile.join(' · ');
}
