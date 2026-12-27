import { EINHEIT_NAME_MAX } from '../../api/eingabegrenzen';
import type {
  AusVorlageErgebnis,
  Einheit,
  EinsatzPersonal,
  Staerke,
  VorlageVorschau,
  VorschauFahrzeug,
  VorschauMaterial,
  VorschauPersonal,
} from '../../api/types';
import {
  alleFahrzeuge,
  alleMaterial,
  allePersonen,
  anDerEinheit,
  gewaehlteZeilen,
  isGesperrt,
  isMaterialGesperrt,
  isNameVergeben,
  kommtMit,
  LEERE_WAHL,
  materialZustandWort,
  offersUmhaengen,
  ohneFahrzeug,
  setMaterialWahl,
  setWahl,
  verlaesstFahrzeug,
  zeilenSchluessel,
  type Wahl,
  type WahlEintrag,
} from '../../einheit/ausVorlageKern';
import { ENDGUELTIG } from './zuordnen';

/** Was das Formular „Einheit bilden“ sagt: die Taste, die Folge, die Gruppen und der Name. */

/** Eine Zeile des Formulars, die sich mitnehmen lässt oder sagt, warum nicht. */
export interface BildenZeile {
  /** Wie in den Gründen des Servers: „fahrzeug-102“. */
  key: string;
  name: string;
  /** Was dazu zu wissen ist, bevor jemand sie wählt. */
  neben: string;
  /** Wo sie eingesetzt ist, wenn `neben` das schon sagt. */
  wo?: string;
  /** Wo sie seit der Wahl in derselben Einheit sitzt: „auf 83-2“. */
  umgestiegen?: string;
  an: boolean;
  /** Warum sie sich nicht abwählen oder nicht wählen lässt. */
  fest?: string;
  set: (wahl: Wahl, an: boolean) => Wahl;
}

export interface BildenKnoten {
  id: number;
  name: string;
  typ: string;
  soll: Staerke | null;
  /** Eine Einheit dieses Namens gibt es im Einsatz schon. */
  isNameVergeben: boolean;
  zeilen: BildenZeile[];
}

export interface BildenGruppen {
  kommtMit: BildenKnoten[];
  personen: BildenZeile[];
  woanders: BildenZeile[];
  gehtNicht: BildenZeile[];
}

const anzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;

const aufzaehlung = (teile: readonly string[]) =>
  teile.length < 2
    ? teile.join('')
    : `${teile.slice(0, -1).join(', ')} und ${teile[teile.length - 1]}`;

const buildTastenText = (
  v: VorlageVorschau,
  fahrzeuge: number,
  kraefte: number,
  isBesatzungOffen: boolean,
) => {
  const unter = v.knoten.length - 1;
  const teile = [
    unter > 0 && anzahl(unter, 'Untereinheit', 'Untereinheiten'),
    fahrzeuge > 0 &&
      `${anzahl(fahrzeuge, 'Fahrzeug', 'Fahrzeugen')}${isBesatzungOffen ? ' samt Besatzung' : ''}`,
    kraefte > 0 && anzahl(kraefte, 'Kraft', 'Kräften'),
  ].filter((teil) => teil !== false);
  const mit = teile.length > 0 ? ` mit ${aufzaehlung(teile)}` : '';
  return `${v.knoten[0].typ_label}${mit} bilden`;
};

/** Wer dabei ist, gewählt oder auf einem Fahrzeug, das mitkommt; niemand zählt doppelt. */
const countKraefte = (
  v: VorlageVorschau,
  wahl: Wahl,
  mitkommende: readonly EinsatzPersonal[] | null,
) => {
  const gewaehlt = gewaehlteZeilen(v, wahl).personal;
  const schon = new Set(gewaehlt.map((p) => p.ep_id));
  return gewaehlt.length + (mitkommende ?? []).filter((p) => !schon.has(p.id)).length;
};

/**
 * Was entsteht: „Zug mit 2 Untereinheiten, 3 Fahrzeugen und 6 Kräften bilden“. `mitkommende` aus
 * {@link findMitkommende}.
 */
export const bildenText = (
  v: VorlageVorschau,
  wahl: Wahl,
  mitkommende: readonly EinsatzPersonal[] | null,
): string =>
  buildTastenText(
    v,
    gewaehlteZeilen(v, wahl).fahrzeuge.length,
    countKraefte(v, wahl, mitkommende),
    mitkommende === null,
  );

/**
 * Der längste Text, den die Taste mit dieser Vorlage annimmt: der mit allem, was sich wählen lässt, und
 * wer dann als Besatzung mitkommt. So bleibt sie bei jeder Wahl gleich groß.
 */
export const groessterText = (
  v: VorlageVorschau,
  personal: readonly EinsatzPersonal[] | null,
  einheiten: readonly Einheit[],
): string => {
  let wahl = LEERE_WAHL;
  for (const f of alleFahrzeuge(v))
    if (!isGesperrt('fahrzeug', f.zustand)) wahl = setWahl(wahl, 'fahrzeug', f, true);
  for (const p of allePersonen(v))
    if (!isGesperrt('personal', p.zustand)) wahl = setWahl(wahl, 'personal', p, true);
  return bildenText(v, wahl, findMitkommende(v, wahl, personal, einheiten));
};

/**
 * Wer auf einem gewählten Fahrzeug sitzt, das schon im Einsatz ist, geht mit ihm: wer zu keiner
 * Einheit gehört oder zu der des Fahrzeugs, außer deren Führer (`mitnehmen_besatzung_tx`). `null`,
 * wenn das Personal nicht zu lesen ist und es deshalb niemand weiß.
 */
export function findMitkommende(
  v: VorlageVorschau,
  wahl: Wahl,
  personal: readonly EinsatzPersonal[] | null,
  einheiten: readonly Einheit[],
): EinsatzPersonal[] | null {
  const imEinsatz = gewaehlteZeilen(v, wahl).fahrzeuge.filter((f) => f.ef_id != null);
  if (imEinsatz.length === 0) return [];
  if (!personal) return null;
  return imEinsatz.flatMap((f) => {
    const fuehrer = einheiten.find((e) => e.id === f.einheit_id)?.fuehrer_id;
    return personal.filter(
      (p) =>
        p.fahrzeug_id === f.ef_id &&
        (p.einheit_id == null || (p.einheit_id === f.einheit_id && p.id !== fuehrer)),
    );
  });
}

const vonWo = (z: VorschauFahrzeug | VorschauPersonal) =>
  z.einheit_name
    ? `bei ${z.einheit_name}`
    : 'fahrzeug_name' in z && z.fahrzeug_name
      ? `auf ${z.fahrzeug_name}`
      : 'woanders eingesetzt';

/**
 * Wohin eine gewählte Kraft umgestiegen ist, ohne ihre Einheit zu verlassen. `undefined`, wenn sie
 * nicht gewählt war oder jetzt woanders steht.
 */
const umgestiegen = (z: VorschauFahrzeug | VorschauPersonal, eintrag: WahlEintrag | undefined) =>
  z.zustand === 'gebunden' &&
  'personal_id' in z &&
  eintrag?.erwartet_einheit_id !== undefined &&
  eintrag.erwartet_einheit_id === (z.einheit_id ?? null)
    ? z.fahrzeug_name
      ? `auf ${z.fahrzeug_name}`
      : 'ohne Fahrzeug'
    : undefined;

const ortName = (z: VorschauFahrzeug | VorschauPersonal) =>
  z.zustand !== 'gebunden'
    ? undefined
    : (z.einheit_name ?? ('fahrzeug_name' in z ? z.fahrzeug_name : undefined) ?? undefined);

/** Der Grund des Servers an der Zeile. Den Ort nennt sie einmal: Steht er schon da, sagt er nur, seit wann. */
export const zeilenGrund = (
  grund: string,
  { wo, umgestiegen: platz }: Pick<BildenZeile, 'wo' | 'umgestiegen'>,
): string =>
  wo !== undefined && (grund === `in «${wo}»` || grund === `auf «${wo}»`)
    ? platz
      ? `inzwischen ${platz}`
      : 'inzwischen vergeben'
    : grund;

const zustandNeben = (z: VorschauFahrzeug | VorschauPersonal) =>
  z.zustand === 'frei'
    ? 'schon im Einsatz'
    : z.zustand === 'entlassen'
      ? 'entlassen, wird wieder aufgenommen'
      : null;

const neben = (teile: readonly (string | null | undefined | false)[]) =>
  teile.filter(Boolean).join(', ');

/**
 * Teilt, was die Vorlage nennt, nach der Folge statt nach dem Baum: Was frei ist, kommt mit; wer
 * woanders eingesetzt ist, würde dort fehlen; der Rest geht nicht. `wahl` kommt aus
 * {@link reconcileGueltig}.
 */
export function buildGruppen(
  v: VorlageVorschau,
  wahl: Wahl,
  mitkommende: readonly EinsatzPersonal[] | null,
  einheiten: readonly Einheit[],
): BildenGruppen {
  const gruppen: BildenGruppen = { kommtMit: [], personen: [], woanders: [], gehtNicht: [] };
  const aufFahrzeug = new Set((mitkommende ?? []).map((p) => p.id));

  const fahrzeugZeile = (f: VorschauFahrzeug): BildenZeile => ({
    key: zeilenSchluessel('fahrzeug', f.fahrzeug_id),
    name: f.funkrufname,
    neben: isGesperrt('fahrzeug', f.zustand)
      ? 'außer Dienst'
      : neben([
          f.fahrzeugtyp,
          zustandNeben(f),
          f.zustand === 'gebunden' && `ist ${vonWo(f)}, würde dort fehlen`,
        ]),
    wo: ortName(f),
    an: kommtMit(f, wahl),
    set: (alt, an) => setWahl(alt, 'fahrzeug', f, an),
  });
  const materialZeile = (m: VorschauMaterial): BildenZeile => ({
    key: zeilenSchluessel('material', m.vorlage_material_id),
    name: m.menge > 1 ? `${m.menge} ${m.bezeichnung}` : m.bezeichnung,
    neben: isMaterialGesperrt(m.zustand)
      ? materialZustandWort(m)
      : neben([
          m.bestandsnummer,
          anDerEinheit(m, v, wahl) && 'ohne Fahrzeug, liegt bei der Einheit',
        ]),
    an: wahl.material.get(m.vorlage_material_id) === true,
    set: (alt, an) => setMaterialWahl(alt, m, an),
  });
  const personZeile = (p: VorschauPersonal, knoten: string): BildenZeile => {
    const sitztAuf = alleFahrzeuge(v).find((f) => f.fahrzeug_id === p.fahrzeug_id)?.funkrufname;
    const verlaesst = verlaesstFahrzeug(p, v, wahl);
    const isFest = p.ep_id != null && aufFahrzeug.has(p.ep_id);
    const platz = verlaesst
      ? `verlässt ${verlaesst}`
      : ohneFahrzeug(p, v, wahl)
        ? 'ohne Fahrzeug'
        : sitztAuf && `auf ${sitztAuf}`;
    return {
      key: zeilenSchluessel('personal', p.personal_id),
      name: p.name,
      neben: isGesperrt('personal', p.zustand)
        ? 'außer Dienst'
        : p.zustand === 'gebunden'
          ? `${p.einheitsfuehrer && p.einheit_name ? `führt ${p.einheit_name}` : `ist ${vonWo(p)}`}, würde dort fehlen`
          : neben([knoten, platz, zustandNeben(p)]),
      wo: ortName(p),
      umgestiegen: umgestiegen(p, wahl.personal.get(p.personal_id)),
      an: isFest || wahl.personal.get(p.personal_id)?.an === true,
      fest: isFest ? `kommt mit ${p.fahrzeug_name ?? 'dem Fahrzeug'} mit` : undefined,
      set: (alt, an) => setWahl(alt, 'personal', p, an),
    };
  };

  for (const k of v.knoten) {
    const zeilen: BildenZeile[] = [];
    for (const f of k.fahrzeuge) {
      const ziel = isGesperrt('fahrzeug', f.zustand)
        ? gruppen.gehtNicht
        : f.zustand === 'gebunden'
          ? gruppen.woanders
          : zeilen;
      ziel.push(fahrzeugZeile(f));
    }
    for (const m of k.material)
      (isMaterialGesperrt(m.zustand) ? gruppen.gehtNicht : zeilen).push(materialZeile(m));
    for (const p of k.personal) {
      const ziel = isGesperrt('personal', p.zustand)
        ? gruppen.gehtNicht
        : p.zustand === 'gebunden'
          ? gruppen.woanders
          : gruppen.personen;
      ziel.push(personZeile(p, k.name));
    }
    gruppen.kommtMit.push({
      id: k.vorlage_id,
      name: k.name,
      typ: k.typ_label,
      soll: k.soll ?? null,
      // Die oberste heißt, wie es im Feld „Name“ steht.
      isNameVergeben: k !== v.knoten[0] && isNameVergeben(k.name, einheiten),
      zeilen,
    });
  }
  return gruppen;
}

/**
 * Die Wahl, wie sie jetzt gilt. Wen seit dem Wählen jemand woanders eingesetzt oder außer Dienst
 * gestellt hat, fällt heraus: Niemand hat gewählt, ihn dort wegzunehmen. `verloren` nennt es.
 */
export function reconcileGueltig(
  v: VorlageVorschau,
  wahl: Wahl,
): { wahl: Wahl; verloren: string[] } {
  const verloren: string[] = [];
  const fahrzeuge = new Map(wahl.fahrzeuge);
  const personal = new Map(wahl.personal);
  const material = new Map(wahl.material);
  const check = (
    karte: typeof fahrzeuge,
    id: number,
    name: string,
    z: VorschauFahrzeug | VorschauPersonal,
  ) => {
    const eintrag = karte.get(id);
    if (!eintrag?.an) return;
    const isAusserDienst = z.zustand === 'ausser_dienst';
    if (!isAusserDienst && !offersUmhaengen(z, eintrag)) return;
    // Wo sie beim Wählen stand, bleibt: Daran sagt die Zeile, ob sie nur umgestiegen ist.
    karte.set(id, { ...eintrag, an: false, umhaengen: false });
    verloren.push(
      `${name}, inzwischen ${isAusserDienst ? 'außer Dienst' : (umgestiegen(z, eintrag) ?? vonWo(z))}`,
    );
  };
  for (const f of alleFahrzeuge(v)) check(fahrzeuge, f.fahrzeug_id, f.funkrufname, f);
  for (const p of allePersonen(v)) check(personal, p.personal_id, p.name, p);
  for (const m of alleMaterial(v)) {
    if (!material.get(m.vorlage_material_id) || !isMaterialGesperrt(m.zustand)) continue;
    material.set(m.vorlage_material_id, false);
    verloren.push(`${m.bezeichnung}, inzwischen ${materialZustandWort(m)}`);
  }
  return { wahl: { fahrzeuge, personal, material }, verloren };
}

/** Was außer der Einheit noch geschieht. Ohne Vorlage nur der Eintrag. */
export function bildenFolge(
  v: VorlageVorschau | undefined,
  wahl: Wahl,
  mitkommende: readonly EinsatzPersonal[] | null,
): string {
  const saetze: string[] = [];
  if (v) {
    const g = gewaehlteZeilen(v, wahl);
    const gewaehlt = new Set(g.personal.map((p) => p.ep_id));
    const nurMit = (mitkommende ?? []).filter((p) => !gewaehlt.has(p.id));
    if (nurMit.length > 0)
      saetze.push(
        `Als Besatzung ${nurMit.length === 1 ? 'kommt' : 'kommen'} mit: ${nurMit.map((p) => p.name).join(', ')}.`,
      );
    const fehlt = new Map<string, string[]>();
    for (const z of [...g.fahrzeuge, ...g.personal]) {
      if (z.zustand !== 'gebunden') continue;
      const wo = z.einheit_name ? `bei ${z.einheit_name}` : vonWo(z);
      const wer =
        'funkrufname' in z
          ? z.funkrufname
          : `${z.name}${z.einheitsfuehrer ? ' (Führung endet)' : ''}`;
      fehlt.set(wo, [...(fehlt.get(wo) ?? []), wer]);
    }
    fehlt.forEach((wer, wo) => saetze.push(`Fehlt dann ${wo}: ${wer.join(', ')}.`));
    if (g.material.length > 0)
      saetze.push(`Dazu ${anzahl(g.material.length, 'Posten', 'Posten')} Material.`);
  }
  return [...saetze, 'Ein ETB-Eintrag.', ENDGUELTIG].join(' ');
}

/** Der Name aus der Vorlage; gibt es ihn im Einsatz schon, mit der nächsten freien Nummer. */
export function suggestName(name: string, einheiten: readonly Einheit[]): string {
  if (!isNameVergeben(name, einheiten)) return name.slice(0, EINHEIT_NAME_MAX);
  for (let nr = 2; ; nr++) {
    const zusatz = ` ${nr}`;
    const neu = name.slice(0, EINHEIT_NAME_MAX - zusatz.length) + zusatz;
    if (!isNameVergeben(neu, einheiten)) return neu;
  }
}

/** Die Quittung: gezählt, was der Server gebildet hat, nicht was gewählt war. */
export function gebildetText(name: string, antwort?: AusVorlageErgebnis): string {
  const unter = (antwort?.einheit_ids.length ?? 1) - 1;
  const zahlen = antwort && [
    unter > 0 && anzahl(unter, 'Untereinheit', 'Untereinheiten'),
    antwort.fahrzeuge.length > 0 && anzahl(antwort.fahrzeuge.length, 'Fahrzeug', 'Fahrzeuge'),
    antwort.personal.length > 0 && anzahl(antwort.personal.length, 'Kraft', 'Kräfte'),
    antwort.material.length > 0 && `${antwort.material.length} Material`,
  ];
  return neben([`${name} gebildet`, ...(zahlen ?? [])]);
}
