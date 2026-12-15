import type { Quelle } from '../api/abrufZustand';
import type {
  Einheit,
  Einsatzabschnitt,
  KommunikationsStelle,
  KommunikationsVerbindung,
  Sprechgruppe,
} from '../api/types';
import { telefonVerbindungen } from '../components/verbindungen';
import { fuehrungsstelleErfasst, FUEHRUNGSSTELLE_STELLE } from '../einsatz/fuehrungsstelle';
import { einheitDetailPfad, einsatzabschnittePfad, einsatzdatenPfad } from '../routing/deeplinks';
import { nichtGeladen } from '../offline/lagebildKuerzung';
import type { Ausschnitt } from './ausschnitt';
import type { FunkplanQuellen } from './funkplan';
import {
  einheitenOhneFunkrufname,
  einheitenOhneTelefon,
  lokaleSprechgruppenOhneZuordnung,
  schienenMitEinemTeilnehmer,
  verbindungenOhneGemeinsameSprechgruppe,
  type SkizzenQuelle,
} from './luecken';
import {
  baueSprechgruppenplan,
  type FehlendeStruktur,
  type SprechgruppenTeilnehmer,
  type SprechgruppenZeile,
} from './sprechgruppenplan';
import { vergleicheSprechgruppen } from './sprechgruppenOrdnung';
import { kanalBedingung } from './skizzenZeichen';

/**
 * Der Funkplan als Tabelle je Sprechgruppe (LLH-2602, Muster DV 810.3 Anlage 7; Entwurf LLH-2309,
 * Bild F1): je Sprechgruppe ein Block mit laufender Nummer, darunter die Stellen, die auf ihr
 * arbeiten, mit Lfd a, b, c …; am Ende ein Block „ohne Sprechgruppe“. Reine Ableitung aus
 * denselben Quellen wie Kanalbelegung und Skizze, keine eigene Datenhaltung.
 *
 * - **Menge und Folge der Blöcke** wie die Kanalbelegung (`sprechgruppenplan.ts`, TMO vor DMO).
 *   Dazu jede Katalog-Sprechgruppe, die die Skizze als Schiene führt, ohne dass jemand auf ihr
 *   arbeitet: sie zählt als Lücke „nur ein Teilnehmer“ und braucht deshalb ihren Ort.
 * - **Zeilen** sind die Teilnehmer: wer leitet zuerst, dann Führungsstelle, Abschnitte (Baumfolge),
 *   Einheiten (nach ihrem Abschnitt, dann Baumfolge), externe Stellen, Komponenten der Skizze.
 * - **leitet** die eigene Führungsstelle, wenn sie Teilnehmer ist, sonst der eine oberste
 *   Abschnitt unter den Teilnehmern. Einheiten, externe Stellen und Komponenten leiten nie.
 * - **Lücken am Ort** nur, was `luecken.ts` zählt, und je Stelle nur am ersten Vorkommen (der
 *   Plankopf zählt eine Lücke einmal, LLH-2603).
 * - Kein Sortieren, kein Filter: die Folge ist die des Ausdrucks.
 */

export type FunkplanRolle = 'leitet' | 'teilnehmer';

/** Was an einer Zeile als Lücke steht; je Art höchstens einmal je Stelle im ganzen Plan. */
export interface ZeilenLuecken {
  /** Einheit ohne Funkrufname. */
  ohneFunkrufname: boolean;
  /** Einheit ohne Festnetz und Mobil. */
  ohneTelefon: boolean;
  /** Abschnitt oder Einheit ohne jede Sprechgruppe (nur im Block „ohne Sprechgruppe“). */
  ohneSprechgruppe: boolean;
  /** Keine gemeinsame Sprechgruppe mit der übergeordneten Stelle: deren Name. */
  keineGemeinsameMit: string | null;
}

export interface FunkplanTabellenZeile {
  /** `<block>:<stelle>`, eindeutig über die Tabelle. */
  key: string;
  /** a, b, c …; im Block „ohne Sprechgruppe“ ebenso. */
  lfd: string;
  /** Netzschlüssel wie in Skizze und Eingabe am Ort: `fs`, `ab-<id>`, `eh-<id>`, `ks-<id>`, `ko-<id>`. */
  stelle: string;
  art: SprechgruppenTeilnehmer['art'];
  /** Datenbank-ID — nur für Deeplinks, nie für die Anzeige. */
  id: number | null;
  name: string;
  /** Führungsstelle: ihre Bezeichnung („ELW 1“). */
  zusatz: string | null;
  rufname: string | null;
  /** `null` im Block „ohne Sprechgruppe“. */
  rolle: FunkplanRolle | null;
  telefon: KommunikationsVerbindung[];
  /** Ohne Netz gekürzte Führungsstelle: „nicht geladen“, nicht „—“ (LLH-2492). */
  telefonNichtGeladen?: true;
  /** Laufende Nummern der anderen Blöcke, in denen dieselbe Stelle steht. */
  auchIn: number[];
  /** Geplante Teilnahme (externe Stellen, LFH-893 D7). */
  geplant: boolean;
  /** Einheit ohne eigenes Telefon, deren Abschnitt eines hat: dessen Kurzname („EA 2“). */
  ueber: string | null;
  /** Pflegeort der Stelle; eine Komponente hat keinen. */
  ziel: string | null;
  luecken: ZeilenLuecken;
  /**
   * Der Teilnehmer der Kanalbelegung, aus dem die Zeile stammt (dasselbe Objekt): Lösen und
   * Rückgängig führen ihn (`kanalBedienung.tsx`). `null` im Block „ohne Sprechgruppe“.
   */
  teilnehmer: SprechgruppenTeilnehmer | null;
}

export type BlockTeilnehmer =
  | { art: 'vollstaendig' }
  | { art: 'unvollstaendig'; fehlend: FehlendeStruktur[] }
  | { art: 'unbekannt'; fehlend: FehlendeStruktur[] };

export interface FunkplanBlock {
  /** `sg-<id>` bzw. `ohne`. */
  key: string;
  /** Laufende Nummer ab 1; der Block „ohne Sprechgruppe“ hat keine. */
  nummer: number | null;
  /** `null` nur im Block „ohne Sprechgruppe“. */
  sprechgruppe: Sprechgruppe | null;
  /** Zweck des Kanals (Hinweis der Sprechgruppe). */
  zweck: string | null;
  /** Betriebsart, Netz und Sicherheit („TMO · Gateway“, LFH-1030). */
  bedingung: string | null;
  zeilen: FunkplanTabellenZeile[];
  teilnehmer: BlockTeilnehmer;
  /** Lücke: nur ein Teilnehmer (oder als Schiene keiner) im Netz. */
  einTeilnehmer: boolean;
  /** Lücke: einsatzlokale Sprechgruppe, die niemand trägt. */
  ohneZuordnung: boolean;
  /** Die Zeile der Kanalbelegung (Bedienung des Blocks); `null` bei „ohne“ und reiner Schiene. */
  kanal: SprechgruppenZeile | null;
}

export interface FunkplanTabelle {
  /** Je Sprechgruppe ein Block, zuletzt (wenn nicht leer) „ohne Sprechgruppe“. */
  bloecke: FunkplanBlock[];
}

export interface FunkplanTabellenQuellen extends FunkplanQuellen {
  stellen: Quelle<KommunikationsStelle>;
  skizze: SkizzenQuelle;
}

/** a … z, dann aa, ab … wie Spalten einer Tabelle. */
export function lfdBuchstabe(index: number): string {
  let n = index;
  let s = '';
  do {
    s = String.fromCharCode(97 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

const geladen = <T>(q: Quelle<T>): readonly T[] => (q.zustand === 'daten' ? q.daten : []);

/** Abschnitte in Baumfolge (Wurzeln, je mit ihren Unterabschnitten), Rang je ID. */
function abschnittRang(abschnitte: readonly Einsatzabschnitt[]): Map<number, number> {
  const ids = new Set(abschnitte.map((a) => a.id));
  const kinder = new Map<number | null, Einsatzabschnitt[]>();
  for (const a of abschnitte) {
    const oben =
      a.ueber_abschnitt_id != null && ids.has(a.ueber_abschnitt_id) ? a.ueber_abschnitt_id : null;
    kinder.set(oben, [...(kinder.get(oben) ?? []), a]);
  }
  const rang = new Map<number, number>();
  const besuche = (oben: number | null) => {
    for (const a of kinder.get(oben) ?? []) {
      if (rang.has(a.id)) continue;
      rang.set(a.id, rang.size);
      besuche(a.id);
    }
  };
  besuche(null);
  // Ringe (sollte der Server nie liefern) hängen hinten an, statt zu verschwinden.
  for (const a of abschnitte) if (!rang.has(a.id)) rang.set(a.id, rang.size);
  return rang;
}

/** Einheiten nach ihrem Abschnitt (Baumrang), dann in Baumfolge der Einheiten. */
function einheitRang(
  einheiten: readonly Einheit[],
  abschnittRaenge: Map<number, number>,
): Map<number, number> {
  const ids = new Set(einheiten.map((e) => e.id));
  const kinder = new Map<number | null, Einheit[]>();
  for (const e of einheiten) {
    const oben =
      e.ueber_einheit_id != null && ids.has(e.ueber_einheit_id) ? e.ueber_einheit_id : null;
    kinder.set(oben, [...(kinder.get(oben) ?? []), e]);
  }
  const ohneAbschnitt = Number.MAX_SAFE_INTEGER;
  const wurzeln = [...(kinder.get(null) ?? [])].sort(
    (a, b) =>
      (a.abschnitt_id != null
        ? (abschnittRaenge.get(a.abschnitt_id) ?? ohneAbschnitt)
        : ohneAbschnitt) -
      (b.abschnitt_id != null
        ? (abschnittRaenge.get(b.abschnitt_id) ?? ohneAbschnitt)
        : ohneAbschnitt),
  );
  const rang = new Map<number, number>();
  const besuche = (liste: readonly Einheit[]) => {
    for (const e of liste) {
      if (rang.has(e.id)) continue;
      rang.set(e.id, rang.size);
      besuche(kinder.get(e.id) ?? []);
    }
  };
  besuche(wurzeln);
  for (const e of einheiten) if (!rang.has(e.id)) rang.set(e.id, rang.size);
  return rang;
}

const ART_RANG: Record<SprechgruppenTeilnehmer['art'], number> = {
  fuehrungsstelle: 0,
  abschnitt: 1,
  einheit: 2,
  extern: 3,
  komponente: 4,
};

/** Kurzname eines Abschnitts für „über …“: Kurzbezeichnung, sonst Name. */
function abschnittKurz(a: Einsatzabschnitt): string {
  return a.kurzbezeichnung?.trim() || a.name;
}

/**
 * Stelle eines Abschnitts: Kurzbezeichnung vor dem Namen („EA 2 Betreuung“), außer der Name
 * beginnt schon damit.
 */
function abschnittStelle(a: Einsatzabschnitt): string {
  const kurz = a.kurzbezeichnung?.trim();
  if (!kurz || a.name.startsWith(kurz)) return a.name;
  return `${kurz} ${a.name}`;
}

/**
 * @param kanalbelegung die Kanalbelegung, wenn der Aufrufer sie schon hat — mit den gehaltenen,
 *   selbst gelösten Teilnehmern (`useKanalTeilnehmer`), damit eine gelöste Zeile ihren Platz hält.
 *   Fehlt sie, wird sie aus den Quellen gebaut.
 */
export function baueFunkplanTabelle(
  q: FunkplanTabellenQuellen,
  einsatzId: number,
  kanalbelegung?: readonly SprechgruppenZeile[],
): FunkplanTabelle {
  const abschnitte = geladen(q.abschnitte);
  const einheiten = geladen(q.einheiten);
  const stellen = geladen(q.stellen);
  const abschnittJeId = new Map(abschnitte.map((a) => [a.id, a]));
  const einheitJeId = new Map(einheiten.map((e) => [e.id, e]));
  const stelleJeId = new Map(stellen.map((s) => [s.id, s]));
  const aRang = abschnittRang(abschnitte);
  const eRang = einheitRang(einheiten, aRang);
  const fsDaten = q.fuehrungsstelle.zustand === 'daten' ? q.fuehrungsstelle.daten : null;
  const fsErfasst = fsDaten != null && fuehrungsstelleErfasst(fsDaten);

  // ── Lücken: nur die Rechnungen aus `luecken.ts` ───────────────────────────────────────────────
  const ohneFunkrufname = new Set(einheitenOhneFunkrufname(q.einheiten).treffer.map((e) => e.id));
  const ohneTelefon = new Set(einheitenOhneTelefon(q.einheiten).treffer.map((e) => e.id));
  const keineGemeinsame = new Map<string, string>();
  for (const v of verbindungenOhneGemeinsameSprechgruppe(
    q.abschnitte,
    q.einheiten,
    q.fuehrungsstelle,
  ).treffer) {
    keineGemeinsame.set(`${v.unten.art === 'abschnitt' ? 'ab' : 'eh'}-${v.unten.id}`, v.oben.name);
  }
  const kanalQuellen = {
    abschnitte: q.abschnitte,
    einheiten: q.einheiten,
    fuehrungsstelle: q.fuehrungsstelle,
    sprechgruppen: q.sprechgruppen,
    stellen: q.stellen,
    skizze: q.skizze,
  };
  const einTeilnehmer = schienenMitEinemTeilnehmer(kanalQuellen).treffer;
  const einTeilnehmerIds = new Set(einTeilnehmer.map((s) => s.id));
  const ohneZuordnung = new Set(
    lokaleSprechgruppenOhneZuordnung(
      q.sprechgruppen,
      q.abschnitte,
      q.einheiten,
      q.fuehrungsstelle,
      {
        stellen: q.stellen,
        skizze: q.skizze,
      },
    ).treffer.map((s) => s.id),
  );

  // ── Angaben je Stelle ─────────────────────────────────────────────────────────────────────────
  const angabenVon = (
    t: Pick<SprechgruppenTeilnehmer, 'art' | 'id' | 'key'>,
  ): Pick<
    FunkplanTabellenZeile,
    'name' | 'zusatz' | 'rufname' | 'telefon' | 'telefonNichtGeladen' | 'ueber' | 'ziel'
  > | null => {
    if (t.art === 'fuehrungsstelle') {
      if (!fsDaten) return null;
      return {
        name: FUEHRUNGSSTELLE_STELLE,
        zusatz: fsDaten.bezeichnung?.trim() || null,
        rufname: fsDaten.rufname?.trim() || null,
        telefon: telefonVerbindungen(fsDaten.verbindungen),
        ...(nichtGeladen(fsDaten, 'verbindungen') ? { telefonNichtGeladen: true as const } : {}),
        ueber: null,
        ziel: einsatzdatenPfad(einsatzId),
      };
    }
    if (t.art === 'abschnitt' && t.id != null) {
      const a = abschnittJeId.get(t.id);
      if (!a) return null;
      return {
        name: abschnittStelle(a),
        zusatz: null,
        rufname: a.rufname?.trim() || null,
        telefon: telefonVerbindungen(a.verbindungen),
        ueber: null,
        ziel: einsatzabschnittePfad(einsatzId, { abschnitt: a.id }),
      };
    }
    if (t.art === 'einheit' && t.id != null) {
      const e = einheitJeId.get(t.id);
      if (!e) return null;
      const telefon = telefonVerbindungen(e.verbindungen);
      const a = e.abschnitt_id != null ? abschnittJeId.get(e.abschnitt_id) : undefined;
      const ueber =
        telefon.length === 0 && a && telefonVerbindungen(a.verbindungen).length > 0
          ? abschnittKurz(a)
          : null;
      return {
        name: e.name,
        zusatz: null,
        rufname: e.funkrufname?.trim() || null,
        telefon,
        ueber,
        ziel: einheitDetailPfad(einsatzId, e.id),
      };
    }
    if (t.art === 'extern' && t.id != null) {
      const st = stelleJeId.get(t.id);
      return {
        name: '',
        zusatz: null,
        rufname: null,
        telefon: telefonVerbindungen(st?.verbindungen),
        ueber: null,
        ziel: null,
      };
    }
    return { name: '', zusatz: null, rufname: null, telefon: [], ueber: null, ziel: null };
  };

  const rangVon = (t: Pick<SprechgruppenTeilnehmer, 'art' | 'id'>): number =>
    t.id == null
      ? 0
      : t.art === 'abschnitt'
        ? (aRang.get(t.id) ?? 0)
        : t.art === 'einheit'
          ? (eRang.get(t.id) ?? 0)
          : 0;

  /** Der eine oberste Abschnitt unter den Teilnehmern, sonst `null`. */
  const obersterAbschnitt = (teilnehmer: readonly SprechgruppenTeilnehmer[]): string | null => {
    const ids = new Set(
      teilnehmer.filter((t) => t.art === 'abschnitt' && t.id != null).map((t) => t.id!),
    );
    const oberste = [...ids].filter((id) => {
      const gesehen = new Set<number>();
      let oben = abschnittJeId.get(id)?.ueber_abschnitt_id ?? null;
      while (oben != null && !gesehen.has(oben)) {
        if (ids.has(oben)) return false;
        gesehen.add(oben);
        oben = abschnittJeId.get(oben)?.ueber_abschnitt_id ?? null;
      }
      return true;
    });
    return oberste.length === 1 ? `ab-${oberste[0]}` : null;
  };

  // ── Blöcke je Sprechgruppe ────────────────────────────────────────────────────────────────────
  const plan =
    kanalbelegung ?? baueSprechgruppenplan(q, einsatzId, { stellen: q.stellen, skizze: q.skizze });
  const imPlan = new Set(plan.map((z) => z.id));
  // Schienen der Skizze ohne Teilnehmer (Lücke „nur ein Teilnehmer“) stehen als leere Blöcke da.
  const nurSchiene = einTeilnehmer.filter((s) => !imPlan.has(s.id));
  // Die volle Sprechgruppe (Ordnung, Netz, Sicherheit): aus der Liste des Einsatzes, sonst von den
  // Stellen, die sie tragen — fehlt die Liste, ordnet und beschreibt der Block trotzdem richtig.
  const sprechgruppeJeId = new Map<number, Sprechgruppe>();
  for (const s of [
    ...(fsDaten?.sprechgruppen ?? []),
    ...abschnitte.flatMap((a) => a.sprechgruppen),
    ...einheiten.flatMap((e) => e.sprechgruppen),
  ])
    sprechgruppeJeId.set(s.id, s);
  for (const s of geladen(q.sprechgruppen)) sprechgruppeJeId.set(s.id, s);
  for (const s of nurSchiene) sprechgruppeJeId.set(s.id, s);
  const alle = [
    ...plan.map((z) => ({
      sprechgruppe: sprechgruppeJeId.get(z.id) ?? {
        id: z.id,
        bezeichnung: z.bezeichnung,
        betriebsart: z.betriebsart,
        aktiv: true,
        einsatz_lokal: z.herkunft === 'einsatzlokal',
        sortier: 0,
        hinweis: z.hinweis,
      },
      zeile: z,
    })),
    ...nurSchiene.map((s) => ({ sprechgruppe: s, zeile: null })),
  ].sort((a, b) => vergleicheSprechgruppen(a.sprechgruppe, b.sprechgruppe));

  // Nummer je Stelle: wo sie überall steht (für „auch in …“).
  const nummernJeStelle = new Map<string, number[]>();
  alle.forEach(({ zeile }, i) => {
    if (!zeile || zeile.teilnehmer.art === 'unbekannt') return;
    for (const t of zeile.teilnehmer.teilnehmer) {
      nummernJeStelle.set(t.key, [...(nummernJeStelle.get(t.key) ?? []), i + 1]);
    }
  });

  // Lücken je Stelle nur am ersten Vorkommen (der Plankopf zählt jede einmal). „Ohne
  // Sprechgruppe“ steht immer im Block „ohne Sprechgruppe“, auch wenn eine gelöste, noch gehaltene
  // Zeile derselben Stelle weiter oben schon das erste Vorkommen war.
  const lueckeGezeigt = new Set<string>();
  const lueckenVon = (
    stelle: string,
    art: SprechgruppenTeilnehmer['art'],
    id: number | null,
    imOhneBlock: boolean,
  ): ZeilenLuecken => {
    const erstes = !lueckeGezeigt.has(stelle);
    lueckeGezeigt.add(stelle);
    const ohneSprechgruppe =
      imOhneBlock &&
      ((art === 'abschnitt' && q.abschnitte.zustand === 'daten') ||
        (art === 'einheit' && q.einheiten.zustand === 'daten'));
    if (!erstes) {
      return {
        ohneFunkrufname: false,
        ohneTelefon: false,
        ohneSprechgruppe,
        keineGemeinsameMit: null,
      };
    }
    return {
      ohneFunkrufname: art === 'einheit' && id != null && ohneFunkrufname.has(id),
      ohneTelefon: art === 'einheit' && id != null && ohneTelefon.has(id),
      ohneSprechgruppe,
      keineGemeinsameMit: keineGemeinsame.get(stelle) ?? null,
    };
  };

  const bloecke: FunkplanBlock[] = alle.map(({ sprechgruppe: s, zeile }, i) => {
    const nummer = i + 1;
    const angabe = zeile?.teilnehmer ?? { art: 'vollstaendig' as const, teilnehmer: [] };
    const teilnehmer = angabe.art === 'unbekannt' ? [] : angabe.teilnehmer;
    const leiter = teilnehmer.some((t) => t.art === 'fuehrungsstelle')
      ? 'fs'
      : obersterAbschnitt(teilnehmer);
    const geordnet = [...teilnehmer].sort(
      (a, b) =>
        Number(b.key === leiter) - Number(a.key === leiter) ||
        ART_RANG[a.art] - ART_RANG[b.art] ||
        rangVon(a) - rangVon(b),
    );
    const zeilen = geordnet.map((t, j): FunkplanTabellenZeile => {
      const angaben = angabenVon(t);
      return {
        key: `sg-${s.id}:${t.key}`,
        lfd: lfdBuchstabe(j),
        stelle: t.key,
        art: t.art,
        id: t.id,
        name: angaben?.name || t.name,
        zusatz: angaben?.zusatz ?? null,
        rufname: angaben ? angaben.rufname : t.rufname,
        rolle: t.key === leiter ? 'leitet' : 'teilnehmer',
        telefon: angaben?.telefon ?? [],
        ...(angaben?.telefonNichtGeladen ? { telefonNichtGeladen: true as const } : {}),
        auchIn: (nummernJeStelle.get(t.key) ?? []).filter((n) => n !== nummer),
        geplant: t.status === 'geplant',
        ueber: angaben?.ueber ?? null,
        ziel: angaben?.ziel ?? t.ziel,
        luecken: lueckenVon(t.key, t.art, t.id, false),
        teilnehmer: t,
      };
    });
    return {
      key: `sg-${s.id}`,
      nummer,
      sprechgruppe: s,
      zweck: s.hinweis?.trim() || null,
      bedingung: kanalBedingung(s.betriebsart, s.netz, s.sicherheit),
      zeilen,
      teilnehmer:
        angabe.art === 'vollstaendig'
          ? { art: 'vollstaendig' }
          : { art: angabe.art, fehlend: angabe.fehlend },
      einTeilnehmer: einTeilnehmerIds.has(s.id),
      ohneZuordnung: ohneZuordnung.has(s.id),
      kanal: zeile,
    };
  });

  // ── Block „ohne Sprechgruppe“ ─────────────────────────────────────────────────────────────────
  const ohne: Pick<SprechgruppenTeilnehmer, 'art' | 'id' | 'key' | 'name'>[] = [];
  if (fsErfasst && fsDaten && fsDaten.sprechgruppen.length === 0) {
    ohne.push({ art: 'fuehrungsstelle', id: null, key: 'fs', name: FUEHRUNGSSTELLE_STELLE });
  }
  for (const a of [...abschnitte].sort((x, y) => (aRang.get(x.id) ?? 0) - (aRang.get(y.id) ?? 0))) {
    if (a.sprechgruppen.length === 0)
      ohne.push({ art: 'abschnitt', id: a.id, key: `ab-${a.id}`, name: a.name });
  }
  for (const e of [...einheiten].sort((x, y) => (eRang.get(x.id) ?? 0) - (eRang.get(y.id) ?? 0))) {
    if (e.sprechgruppen.length === 0)
      ohne.push({ art: 'einheit', id: e.id, key: `eh-${e.id}`, name: e.name });
  }
  if (ohne.length > 0) {
    bloecke.push({
      key: 'ohne',
      nummer: null,
      sprechgruppe: null,
      zweck: null,
      bedingung: null,
      zeilen: ohne.map((t, j): FunkplanTabellenZeile => {
        const angaben = angabenVon(t);
        return {
          key: `ohne:${t.key}`,
          lfd: lfdBuchstabe(j),
          stelle: t.key,
          art: t.art,
          id: t.id,
          name: angaben?.name || t.name,
          zusatz: angaben?.zusatz ?? null,
          rufname: angaben?.rufname ?? null,
          rolle: null,
          telefon: angaben?.telefon ?? [],
          ...(angaben?.telefonNichtGeladen ? { telefonNichtGeladen: true as const } : {}),
          auchIn: [],
          geplant: false,
          ueber: angaben?.ueber ?? null,
          ziel: angaben?.ziel ?? null,
          luecken: lueckenVon(t.key, t.art, t.id, true),
          teilnehmer: null,
        };
      }),
      teilnehmer: { art: 'vollstaendig' },
      einTeilnehmer: false,
      ohneZuordnung: false,
      kanal: null,
    });
  }
  return { bloecke };
}

/** Trägt die Zeile eine Lücke am Ort? */
function hatLuecke(z: FunkplanTabellenZeile): boolean {
  const l = z.luecken;
  return l.ohneFunkrufname || l.ohneTelefon || l.ohneSprechgruppe || l.keineGemeinsameMit != null;
}

/**
 * Die Sicht aus dem gemeinsamen Kopf der Pläne (LLH-2603) auf die Tabelle. Ein Ausschnitt zeigt
 * nur seine Stellen und deren Sprechgruppen (Regel in `ausschnitt.ts`), „Nur Lücken“ nur Zeilen
 * und Blöcke mit Lücke. Laufende Nummern und „auch in“ bleiben die des ganzen Plans: der Ausdruck
 * und die Fassung sprechen dieselben Nummern.
 */
export function funkplanTabelleSicht(
  tabelle: FunkplanTabelle,
  ausschnitt: Pick<Ausschnitt, 'elemente' | 'sprechgruppen'> | null,
  nurLuecken: boolean,
): FunkplanTabelle {
  if (!ausschnitt && !nurLuecken) return tabelle;
  const bloecke = tabelle.bloecke.flatMap((b) => {
    if (ausschnitt && b.sprechgruppe && !ausschnitt.sprechgruppen.has(b.sprechgruppe.id)) return [];
    const zeilen = b.zeilen.filter(
      (z) => (!ausschnitt || ausschnitt.elemente.has(z.stelle)) && (!nurLuecken || hatLuecke(z)),
    );
    const blockLuecke = b.einTeilnehmer || b.ohneZuordnung;
    if (zeilen.length === 0 && !(blockLuecke && (nurLuecken || b.zeilen.length === 0))) return [];
    return [{ ...b, zeilen }];
  });
  return { bloecke };
}
