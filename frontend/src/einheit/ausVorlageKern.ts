import { ApiError } from '../api/client';
import { SAMMEL_MAX } from '../api/eingabegrenzen';
import type {
  AusVorlageEingabe,
  Einheit,
  EinsatzAnzeige,
  ModulFreigaben,
  VorlageVorschau,
  VorschauFahrzeug,
  VorschauMaterial,
  VorschauMaterialZustand,
  VorschauPersonal,
  VorschauZustand,
  ZeilenArt,
} from '../api/types';
import {
  MODUL_FAHRZEUGE_GESPERRT,
  MODUL_MATERIAL_GESPERRT,
  MODUL_PERSONAL_GESPERRT,
  zielmodulGrund,
} from '../components/nurAnsicht';

/**
 * Reiner Kern der Seite „Einheit aus Vorlage bilden“ (LLH-1049, Spec `einheit-vorlagen`, „Seite
 * zum Bilden aus der Vorlage“, Change `h997wi4l-einheit-aus-vorlage` D4, D7, D14, D15): Vorgaben
 * der Häkchen je Zustand, die Wahl je Stamm-ID über Abgleiche hinweg, „ohne Fahrzeug“, die
 * Zusammenfassung am Knopf, Deckel, Namenswarnung, der Anfrage-Body und die Gründe je Zeile.
 *
 * Maßgeblich ist der Server: er plant beim Absenden neu und lehnt mit Gründen je Zeile ab. Der
 * Kern entscheidet nichts, was der Server anders sähe; er zeigt nur vorab, was kommt.
 *
 * Material der Vorlage (LLH-1261, Change `k22fpk5p-vorlage-material` D3, D4, D8): Häkchen je
 * Position, Vorgabe an, gesperrt „außer Dienst“ und „schon im Einsatz“, kein „umhängen“; eine
 * Position, deren Fahrzeug nicht mitkommt, liegt „an der Einheit“.
 */

/** Wahl einer Zeile: angehakt, und ob das Häkchen an einer gebundenen Kraft gesetzt wurde. */
export interface WahlEintrag {
  an: boolean;
  /**
   * Nur wahr, wenn das Häkchen gesetzt wurde, während die Kraft gebunden war (D3, D14): eine
   * erst danach gebunden gewordene Kraft wird nicht still umgehängt, der Server nennt den Grund.
   */
  umhaengen: boolean;
  /**
   * Mit `umhaengen`: Einheit und bei Personen Fahrzeug, bei denen die Kraft beim Wählen stand, `null`
   * für keines. Zieht sie danach um, gilt die Wahl nicht mehr, und der Server nimmt sie niemandem weg.
   */
  erwartet_einheit_id?: number | null;
  erwartet_ef_id?: number | null;
}

/**
 * Wahl je Stamm-ID; Fahrzeug- und Personen-IDs kollidieren, deshalb getrennte Karten. Material je
 * Position (`vorlage_material_id`), nur angehakt oder nicht.
 */
export interface Wahl {
  fahrzeuge: ReadonlyMap<number, WahlEintrag>;
  personal: ReadonlyMap<number, WahlEintrag>;
  material: ReadonlyMap<number, boolean>;
}

export const LEERE_WAHL: Wahl = { fahrzeuge: new Map(), personal: new Map(), material: new Map() };

type Zeile = VorschauFahrzeug | VorschauPersonal;

/**
 * Gesperrt: außer Dienst. Eine entlassene Kraft nimmt der Server beim Bilden wieder auf, auch ein
 * Fahrzeug (LLH-1236).
 */
export function isGesperrt(_art: ZeilenArt, zustand: VorschauZustand): boolean {
  return zustand === 'ausser_dienst';
}

/**
 * Vorgabe des Häkchens (D4): Fahrzeuge „neu“, „im Einsatz“ und „entlassen“ an, Personen nie
 * (Vorschlag).
 */
export function vorgabeAn(art: ZeilenArt, zustand: VorschauZustand): boolean {
  return art === 'fahrzeug' && (zustand === 'neu' || zustand === 'frei' || zustand === 'entlassen');
}

export function alleFahrzeuge(v: VorlageVorschau): VorschauFahrzeug[] {
  return v.knoten.flatMap((k) => k.fahrzeuge);
}

export function allePersonen(v: VorlageVorschau): VorschauPersonal[] {
  return v.knoten.flatMap((k) => k.personal);
}

export function alleMaterial(v: VorlageVorschau): VorschauMaterial[] {
  return v.knoten.flatMap((k) => k.material);
}

/** Gesperrt: außer Dienst oder ein Stück, das schon im Einsatz steht (D4). */
export function isMaterialGesperrt(zustand: VorschauMaterialZustand): boolean {
  return zustand !== 'neu';
}

/**
 * Gleicht die Wahl mit einer (neuen) Vorschau ab: getroffene Wahl bleibt, eine neu erscheinende
 * Zeile bekommt ihre Vorgabe (D14).
 */
export function reconcileWahl(wahl: Wahl, v: VorlageVorschau): Wahl {
  const ergaenze = <T extends Zeile>(
    alt: ReadonlyMap<number, WahlEintrag>,
    zeilen: T[],
    art: ZeilenArt,
    id: (z: T) => number,
  ) => {
    const neu = new Map(alt);
    for (const z of zeilen) {
      if (!neu.has(id(z))) neu.set(id(z), { an: vorgabeAn(art, z.zustand), umhaengen: false });
    }
    return neu;
  };
  const material = new Map(wahl.material);
  for (const m of alleMaterial(v)) {
    if (!material.has(m.vorlage_material_id)) {
      material.set(m.vorlage_material_id, !isMaterialGesperrt(m.zustand));
    }
  }
  return {
    fahrzeuge: ergaenze(wahl.fahrzeuge, alleFahrzeuge(v), 'fahrzeug', (f) => f.fahrzeug_id),
    personal: ergaenze(wahl.personal, allePersonen(v), 'personal', (p) => p.personal_id),
    material,
  };
}

/** Setzt das Häkchen einer Material-Position. */
export function setMaterialWahl(wahl: Wahl, m: VorschauMaterial, an: boolean): Wahl {
  return { ...wahl, material: new Map(wahl.material).set(m.vorlage_material_id, an) };
}

function idVon(art: ZeilenArt, z: Zeile): number {
  return art === 'fahrzeug'
    ? (z as VorschauFahrzeug).fahrzeug_id
    : (z as VorschauPersonal).personal_id;
}

/**
 * Woher die Kraft käme, wie sie dasteht: immer die Einheit, bei Personen auch das Fahrzeug. `null` heißt
 * „ohne“: Der Server lehnt dann ab, wenn sie inzwischen zu einer Einheit gehört.
 */
function herkunftVon(zeile: Zeile): Pick<WahlEintrag, 'erwartet_einheit_id' | 'erwartet_ef_id'> {
  return {
    erwartet_einheit_id: zeile.einheit_id ?? null,
    ...('personal_id' in zeile && { erwartet_ef_id: zeile.ef_id ?? null }),
  };
}

/** Ist die Kraft umzuhängen, und zwar von dort, wo sie beim Wählen stand? */
function isUmgehaengt(zeile: Zeile, eintrag: WahlEintrag): boolean {
  if (!eintrag.umhaengen) return false;
  const jetzt = herkunftVon(zeile);
  return (
    eintrag.erwartet_einheit_id === jetzt.erwartet_einheit_id &&
    eintrag.erwartet_ef_id === jetzt.erwartet_ef_id
  );
}

/** Setzt das Häkchen einer Zeile; an einer gebundenen Kraft heißt es „umhängen“. */
export function setWahl(wahl: Wahl, art: ZeilenArt, zeile: Zeile, an: boolean): Wahl {
  const umhaengen = an && zeile.zustand === 'gebunden';
  const eintrag: WahlEintrag = { an, umhaengen, ...(umhaengen && herkunftVon(zeile)) };
  const id = idVon(art, zeile);
  if (art === 'fahrzeug') return { ...wahl, fahrzeuge: new Map(wahl.fahrzeuge).set(id, eintrag) };
  return { ...wahl, personal: new Map(wahl.personal).set(id, eintrag) };
}

/**
 * Trägt die Zeile das Häkchen „umhängen“? Ja bei einer gebundenen Kraft, außer sie wurde erst
 * nach dem Anhaken gebunden: dann steht das alte Häkchen, und der Server nennt den Grund (D14).
 */
export function showsUmhaengen(zeile: Zeile, eintrag: WahlEintrag | undefined): boolean {
  return zeile.zustand === 'gebunden' && (!eintrag?.an || isUmgehaengt(zeile, eintrag));
}

/**
 * Braucht die Zeile den Griff „umhängen“ (LLH-1237)? Ja, wenn die Kraft erst nach dem Anhaken
 * gebunden wurde oder inzwischen woanders steht: das Häkchen steht ohne gültiges „umhängen“, und das Bilden würde wieder abgelehnt. Ein
 * Klick auf den Griff ist die ausdrückliche Wahl (`setWahl`), nichts wird still umgehängt (D14).
 */
export function offersUmhaengen(zeile: Zeile, eintrag: WahlEintrag | undefined): boolean {
  return zeile.zustand === 'gebunden' && eintrag?.an === true && !isUmgehaengt(zeile, eintrag);
}

/** „umhängen aus «2. Zug»“ bzw. „umhängen von «83-4»“; `null` an einer nicht gebundenen Kraft. */
export function umhaengenText(_art: ZeilenArt, zeile: Zeile): string | null {
  if (zeile.zustand !== 'gebunden') return null;
  if (zeile.einheit_name) return `umhängen aus «${zeile.einheit_name}»`;
  const fahrzeug = (zeile as VorschauPersonal).fahrzeug_name;
  return fahrzeug ? `umhängen von «${fahrzeug}»` : 'umhängen';
}

/** Der Zustand einer Zeile als Wort (D4). */
export function zustandWort(_art: ZeilenArt, zeile: Zeile): string {
  switch (zeile.zustand) {
    case 'neu':
      return 'neu';
    case 'frei':
      return 'im Einsatz';
    case 'ausser_dienst':
      return 'außer Dienst';
    case 'entlassen':
      return 'entlassen, wird wieder aufgenommen';
    case 'gebunden': {
      if (zeile.einheit_name) return `in «${zeile.einheit_name}»`;
      const fahrzeug = (zeile as VorschauPersonal).fahrzeug_name;
      return fahrzeug ? `auf «${fahrzeug}»` : 'gebunden';
    }
  }
}

/** Der Zustand einer Material-Position als Wort (D4); „schon im Einsatz“ wie in der Auswahl. */
export function materialZustandWort(m: VorschauMaterial): string {
  switch (m.zustand) {
    case 'neu':
      return 'neu';
    case 'ausser_dienst':
      return 'außer Dienst';
    case 'im_einsatz':
      return 'schon im Einsatz';
  }
}

/** Kommt das Fahrzeug mit? Angehakt, nicht gesperrt, und gebunden nur mit „umhängen“. */
export function kommtMit(f: VorschauFahrzeug, wahl: Wahl): boolean {
  const e = wahl.fahrzeuge.get(f.fahrzeug_id);
  if (!e?.an || isGesperrt('fahrzeug', f.zustand)) return false;
  return f.zustand !== 'gebunden' || isUmgehaengt(f, e);
}

function fahrzeugKommtMit(v: VorlageVorschau, fahrzeugId: number, wahl: Wahl): boolean {
  const f = alleFahrzeuge(v).find((x) => x.fahrzeug_id === fahrzeugId);
  return f != null && kommtMit(f, wahl);
}

/** „ohne Fahrzeug“: die Person hat in der Vorlage ein Fahrzeug, und es kommt nicht mit (D4). */
export function ohneFahrzeug(p: VorschauPersonal, v: VorlageVorschau, wahl: Wahl): boolean {
  return p.fahrzeug_id != null && !fahrzeugKommtMit(v, p.fahrzeug_id, wahl);
}

/**
 * „an der Einheit“: die Position liegt in der Vorlage auf einem Fahrzeug, das nicht mitkommt; der
 * Server legt sie dann an die Einheit (D3).
 */
export function anDerEinheit(m: VorschauMaterial, v: VorlageVorschau, wahl: Wahl): boolean {
  return m.fahrzeug_id != null && !fahrzeugKommtMit(v, m.fahrzeug_id, wahl);
}

/**
 * Eine gewählte Person ohne Einheit, die schon auf ihrem Vorlagen-Fahrzeug sitzt („im
 * Einsatz“), verlässt es, wenn es nicht mitkommt (Entscheidung 14.10.2026; das ETB nennt „von
 * «…»“). Liefert den Funkrufnamen, sonst `null`.
 */
export function verlaesstFahrzeug(
  p: VorschauPersonal,
  v: VorlageVorschau,
  wahl: Wahl,
): string | null {
  if (p.zustand !== 'frei' || p.ef_id == null || !p.fahrzeug_name) return null;
  if (!wahl.personal.get(p.personal_id)?.an) return null;
  return ohneFahrzeug(p, v, wahl) ? p.fahrzeug_name : null;
}

/** Gewählte Zeilen der Vorschau je Art; ein gesperrtes Modul zählt nichts. */
export function gewaehlteZeilen(v: VorlageVorschau, wahl: Wahl) {
  return {
    fahrzeuge: v.fahrzeuge_gesperrt
      ? []
      : alleFahrzeuge(v).filter((f) => wahl.fahrzeuge.get(f.fahrzeug_id)?.an),
    personal: v.personal_gesperrt
      ? []
      : allePersonen(v).filter((p) => wahl.personal.get(p.personal_id)?.an),
    material: v.material_gesperrt
      ? []
      : alleMaterial(v).filter((m) => wahl.material.get(m.vorlage_material_id) === true),
  };
}

const zahlWort = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;

/**
 * „1 Zug, 1 Staffel, 3 Fahrzeuge, 6 Kräfte, 2 Material“: Einheiten je Typ in Baumfolge, mehrere
 * eines Typs mit „×“ (den Plural eines Typnamens kennt der Kern nicht); ein gesperrter Teil fehlt,
 * Material nur, wenn die Vorlage welches führt.
 */
export function zusammenfassung(v: VorlageVorschau, wahl: Wahl): string {
  const typen = new Map<string, number>();
  for (const k of v.knoten) typen.set(k.typ_label, (typen.get(k.typ_label) ?? 0) + 1);
  const teile = [...typen].map(([typ, n]) => (n === 1 ? `1 ${typ}` : `${n} × ${typ}`));
  const g = gewaehlteZeilen(v, wahl);
  if (!v.fahrzeuge_gesperrt) teile.push(zahlWort(g.fahrzeuge.length, 'Fahrzeug', 'Fahrzeuge'));
  if (!v.personal_gesperrt) teile.push(zahlWort(g.personal.length, 'Kraft', 'Kräfte'));
  if (!v.material_gesperrt && alleMaterial(v).length > 0) {
    teile.push(`${g.material.length} Material`);
  }
  return teile.join(', ');
}

/** Deckel je Bildung (D7, `SAMMEL_MAX`): Grund in Worten des Servers, sonst `null`. */
export function deckelGrund(v: VorlageVorschau, wahl: Wahl): string | null {
  const g = gewaehlteZeilen(v, wahl);
  if (g.fahrzeuge.length > SAMMEL_MAX) return `Höchstens ${SAMMEL_MAX} Fahrzeuge je Bildung`;
  if (g.personal.length > SAMMEL_MAX) return `Höchstens ${SAMMEL_MAX} Personen je Bildung`;
  if (g.material.length > SAMMEL_MAX) {
    return `Höchstens ${SAMMEL_MAX} Material-Positionen je Bildung`;
  }
  return null;
}

/** Woran zwei Namen als derselbe gelten: ohne Rand und Groß- und Kleinschreibung. */
export const vergleichsName = (s: string) => s.trim().toLocaleLowerCase('de');

/** Trägt eine aktive Einheit des Einsatzes schon diesen Namen (D15)? Warnt, sperrt nicht. */
export function isNameVergeben(name: string, einheiten: readonly Einheit[]): boolean {
  const n = vergleichsName(name);
  if (n === '') return false;
  return einheiten.some((e) => e.aufgeloest_at == null && vergleichsName(e.name) === n);
}

export interface AnfrageEingabe {
  vorlageId: number;
  name: string;
  abschnittId: number | null | undefined;
  vorschau: VorlageVorschau;
  wahl: Wahl;
}

/** Body des Bildens (D3): gewählte Zeilen der Vorschau in Baumfolge, Kräfte je mit „umhängen“ und woher. */
export function buildAnfrage({
  vorlageId,
  name,
  abschnittId,
  vorschau,
  wahl,
}: AnfrageEingabe): AusVorlageEingabe {
  const g = gewaehlteZeilen(vorschau, wahl);
  const umhaengen = (eintrag: WahlEintrag | undefined) => ({
    umhaengen: eintrag?.umhaengen === true,
    ...(eintrag?.umhaengen && {
      erwartet_einheit_id: eintrag.erwartet_einheit_id,
      erwartet_ef_id: eintrag.erwartet_ef_id,
    }),
  });
  return {
    vorlage_id: vorlageId,
    erwartet_stand: vorschau.stand,
    name: name.trim(),
    abschnitt_id: abschnittId ?? null,
    fahrzeuge: g.fahrzeuge.map((f) => ({
      fahrzeug_id: f.fahrzeug_id,
      ...umhaengen(wahl.fahrzeuge.get(f.fahrzeug_id)),
    })),
    personal: g.personal.map((p) => ({
      personal_id: p.personal_id,
      ...umhaengen(wahl.personal.get(p.personal_id)),
    })),
    material: g.material.map((m) => ({ vorlage_material_id: m.vorlage_material_id })),
  };
}

/** Schlüssel einer Zeile für Gründe und Testkennungen. */
export function zeilenSchluessel(art: ZeilenArt, id: number): string {
  return `${art}-${id}`;
}

/** Gründe je Zeile aus einer Ablehnung (`ApiError.zeilen`, 422), in der Folge der Antwort. */
export function gruendeJeZeile(fehler: unknown): Map<string, string> {
  if (!(fehler instanceof ApiError)) return new Map();
  return new Map(fehler.zeilen.map((z) => [zeilenSchluessel(z.art, z.id), z.grund]));
}

/**
 * Gesperrte Teile der Vorlage je mit Grund; ein fehlender Schlüssel heißt frei (LLH-2525). Der
 * Server lehnt Fahrzeuge, Personen und Material ohne Schreibrecht in deren Modul mit 403 ab
 * (`einsatz_einheit::aus_vorlage`, nur wenn welche mitkommen); die Vorschau meldet nur die
 * gesperrte Freigabe (`*_gesperrt`, dann ohne Zeilen).
 */
export interface VorlageSperren {
  fahrzeuge?: string;
  personal?: string;
  material?: string;
}

/**
 * Die Sperren aus Vorschau, Rechten und Freigaben: die Freigabe der Vorschau zuerst, sonst
 * `zielmodulGrund` für einen Teil, der Zeilen hat. Status und Spiegel prüft der Aufrufer (das
 * Schreibrecht Einheiten trägt die ganze Seite); `einsatz` `null` heißt: nur die Freigabe der
 * Vorschau, denn wer die Seite nur liest, sieht alle Zeilen.
 */
export function vorlageSperren(
  v: VorlageVorschau,
  einsatz: Partial<Pick<EinsatzAnzeige, 'meine_rechte'>> | null,
  freigaben: ModulFreigaben | undefined,
): VorlageSperren {
  const teil = (
    gesperrt: boolean,
    freigabeGrund: string,
    ziel: 'fahrzeuge' | 'personal' | 'material',
    zeilen: number,
  ) =>
    gesperrt
      ? freigabeGrund
      : einsatz != null && zeilen > 0
        ? zielmodulGrund(einsatz, ziel, freigaben)
        : undefined;
  const fahrzeuge = teil(
    v.fahrzeuge_gesperrt,
    MODUL_FAHRZEUGE_GESPERRT,
    'fahrzeuge',
    alleFahrzeuge(v).length,
  );
  const personal = teil(
    v.personal_gesperrt,
    MODUL_PERSONAL_GESPERRT,
    'personal',
    allePersonen(v).length,
  );
  const material = teil(
    v.material_gesperrt,
    MODUL_MATERIAL_GESPERRT,
    'material',
    alleMaterial(v).length,
  );
  return {
    ...(fahrzeuge != null ? { fahrzeuge } : {}),
    ...(personal != null ? { personal } : {}),
    ...(material != null ? { material } : {}),
  };
}

/**
 * Die Vorschau, wie die Seite sie zeigt: ein gesperrter Teil steht wie eine gesperrte Freigabe
 * (`*_gesperrt`, ohne Zeilen), zählt nicht und geht nicht hinaus (LLH-2525). Ohne Sperre dieselbe
 * Vorschau.
 */
export function ohneGesperrteTeile(v: VorlageVorschau, sperren: VorlageSperren): VorlageVorschau {
  const fahrzeuge = sperren.fahrzeuge != null;
  const personal = sperren.personal != null;
  const material = sperren.material != null;
  if (
    fahrzeuge === v.fahrzeuge_gesperrt &&
    personal === v.personal_gesperrt &&
    material === v.material_gesperrt
  ) {
    return v;
  }
  return {
    ...v,
    fahrzeuge_gesperrt: fahrzeuge,
    personal_gesperrt: personal,
    material_gesperrt: material,
    knoten: v.knoten.map((k) => ({
      ...k,
      fahrzeuge: fahrzeuge ? [] : k.fahrzeuge,
      personal: personal ? [] : k.personal,
      material: material ? [] : k.material,
    })),
  };
}
