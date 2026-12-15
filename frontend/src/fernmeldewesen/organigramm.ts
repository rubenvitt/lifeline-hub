import type {
  Einheit,
  Einsatzabschnitt,
  KommunikationsStelle,
  KommunikationsVerbindung,
  Verbindungsmittel,
} from '../api/types';
import { VERBINDUNGSMITTEL_LABEL, verbindungsVerweis } from '../components/verbindungen';
import { einsatzleiterDarstellung, type EinsatzleiterDarstellung } from '../einsatz/einsatzleiter';
import type { FuehrungsstelleQuelle } from '../einsatz/fuehrungsstelle';
import type { Quelle } from '../api/abrufZustand';
import { STELLENART_LABEL } from './kommunikationsplan';
import type {
  ElementLueckeArt,
  Fernmeldenetz,
  NetzBaumKnoten,
  NetzSchiene,
  NetzStelle,
} from './fernmeldeskizze';
import { einheitenOhneFunkrufname, einheitenOhneTelefon } from './luecken';

/**
 * Der Kommunikationsplan als Organigramm (LLH-2601, Entwurf LLH-2309 Bild K1): alle Wege je
 * Führungsebene wie das Muster der FwDV 800 (Anlage 1). Reiner Kern ohne React.
 *
 * - **Eine Rechnung.** Aufbau und Lücken kommen aus dem Fernmeldenetz (`baueFernmeldenetz`), das die
 *   Skizze auch zeichnet; die Lücken je Element aus `luecken.ts`. Der Plan zählt nichts selbst:
 *   jede Lücke, die `countLuecken` zählt, steht hier genau einmal als Marke mit Schlüssel
 *   `<element>:<art>` (Schlüsselliste LLH-2603).
 * - **Keine zweite Datenhaltung.** Verbindungen gehören ihrem Datensatz (Abschnitt, Einheit,
 *   Führungsstelle, gepflegte Stelle); der Plan liest sie nur.
 * - **Gepflegte Führungsfunktionen** (S1–S6 mit eigener Verbindung) stehen im Kasten der
 *   Einsatzleitung unter „Stab“, nicht bei den externen Stellen (Ruben, 15.12.).
 */

/** Was am Plan als Lücke zählt: die Arten des Netzes und die zwei der Einheiten (LLH-2603). */
export type OrgLueckeArt = ElementLueckeArt | 'ohne-funkrufname' | 'ohne-telefon';

export interface OrgLuecke {
  art: OrgLueckeArt;
  /** `data-luecke`, z. B. `eh-12:ohne-telefon`. */
  schluessel: string;
  /** Bei `keine-gemeinsame`: die Bezeichnung der oberen Stelle. */
  gegenstelle?: string;
}

export interface OrgVerbindung {
  schluessel: string;
  id: number;
  mittel: Verbindungsmittel;
  mittelLabel: string;
  wert: string;
  hinweis: string | null;
  verweis: string | null;
}

/** Die Verbindungen einer Stelle nach Mittel; Fax, Messenger, Melder, Sonstiges unter `weitere`. */
export interface OrgVerbindungen {
  festnetz: OrgVerbindung[];
  mobil: OrgVerbindung[];
  email: OrgVerbindung[];
  weitere: OrgVerbindung[];
}

/** Eine Sprechgruppe als Langsechseck unter einem Kasten oder als Marke an einer Zeile. */
export interface OrgSprechgruppe {
  /** `sg-<id>`. */
  key: string;
  id: number;
  /** Inhalt des Bedingungszeichens, z. B. „TMO 311_F_EL“. */
  zeichen: string;
  geplant: boolean;
  /** Zeile unter dem Zeichen: „mit der Einsatzleitung“, „4 Teilnehmer“; sonst `null`. */
  unterzeile: string | null;
  /** Nur am ersten Vorkommen im Plan; sonst leer. */
  luecken: OrgLuecke[];
}

interface OrgStelleBasis {
  key: string;
  bezeichnung: string;
  /** Darf die Person den Datensatz ändern (Recht seines Moduls, D8 der Skizze)? */
  schreibbar: boolean;
  /** Wo der Datensatz gepflegt wird. */
  ziel: string | null;
  verbindungen: OrgVerbindungen;
  luecken: OrgLuecke[];
}

export interface OrgEinheit extends OrgStelleBasis {
  id: number;
  rufname: string | null;
  /** Nur die Sprechgruppen, die von der übergeordneten Stelle abweichen. */
  sprechgruppen: OrgSprechgruppe[];
  kinder: OrgEinheit[];
  /** Lücken dieser Einheit und ihrer Untereinheiten. */
  lueckenzahl: number;
}

export interface OrgAbschnitt extends OrgStelleBasis {
  id: number;
  kurz: string | null;
  rufname: string | null;
  leitung: string | null;
  sprechgruppen: OrgSprechgruppe[];
  unterabschnitte: OrgAbschnitt[];
  einheiten: OrgEinheit[];
  /** Lücken des Kastens samt Unterabschnitten, Einheiten und seiner Sprechgruppen. */
  lueckenzahl: number;
}

export interface OrgFunktion {
  /** `ks-<id>`. */
  key: string;
  stelle: KommunikationsStelle;
  kennung: string;
  verbindungen: OrgVerbindungen;
}

export interface OrgEinsatzleitung extends OrgStelleBasis {
  key: 'fs';
  erfasst: boolean;
  /** Bezeichnung der Führungsstelle („TEL Rathaus“), sonst `null`. */
  zusatz: string | null;
  /** Warum keine Gegenstelle dasteht, sonst `null`. Zählt nie als Lücke. */
  hinweis: string | null;
  leiter: EinsatzleiterDarstellung;
  fahrzeuge: string[];
  rufname: string | null;
  /** Sachgebiete, die ein Mitglied führt (ohne Namen). */
  stab: { schluessel: string; text: string; titel: string }[];
  funktionen: OrgFunktion[];
  sprechgruppen: OrgSprechgruppe[];
}

export interface OrgExtern extends OrgStelleBasis {
  id: number;
  stelle: KommunikationsStelle;
  artLabel: string;
  kanaele: OrgSprechgruppe[];
}

export interface Organigramm {
  einsatzleitung: OrgEinsatzleitung | null;
  extern: OrgExtern[];
  /** Keine Leitstelle im Plan, obwohl eine fehlt: „+ Leitstelle“ mit `fs:leitstelle`. */
  leitstelleFehlt: OrgLuecke | null;
  abschnitte: OrgAbschnitt[];
  /** Einheiten ohne Abschnitt in eigenem Kasten (Ruben, 15.12.); leer = kein Kasten. */
  ohneAbschnitt: OrgEinheit[];
  /** Sprechgruppen ohne Stelle im Plan (einsatzlokal ohne Zuordnung, nur an einer Komponente). */
  weitereSprechgruppen: OrgSprechgruppe[];
  /** Alle Marken; Summe für Prüfungen und die Handy-Zeile „Externe Stellen“. */
  lueckenzahl: number;
}

export interface OrganigrammQuellen {
  abschnitte: Quelle<Einsatzabschnitt>;
  einheiten: Quelle<Einheit>;
  fuehrungsstelle: FuehrungsstelleQuelle;
  stellen: Quelle<KommunikationsStelle>;
}

const LEER: OrgVerbindungen = { festnetz: [], mobil: [], email: [], weitere: [] };

export function gliedereVerbindungen(
  schluessel: string,
  verbindungen: readonly KommunikationsVerbindung[] | null | undefined,
): OrgVerbindungen {
  const g: OrgVerbindungen = { festnetz: [], mobil: [], email: [], weitere: [] };
  for (const v of verbindungen ?? []) {
    const anzeige: OrgVerbindung = {
      schluessel: `${schluessel}-v${v.id}`,
      id: v.id,
      mittel: v.mittel,
      mittelLabel: VERBINDUNGSMITTEL_LABEL[v.mittel],
      wert: v.wert,
      hinweis: v.hinweis?.trim() || null,
      verweis: verbindungsVerweis(v.mittel, v.wert),
    };
    if (v.mittel === 'festnetz' || v.mittel === 'mobil' || v.mittel === 'email') {
      g[v.mittel].push(anzeige);
    } else {
      g.weitere.push(anzeige);
    }
  }
  return g;
}

const marke = (key: string, art: OrgLueckeArt, gegenstelle?: string): OrgLuecke =>
  gegenstelle
    ? { art, schluessel: `${key}:${art}`, gegenstelle }
    : { art, schluessel: `${key}:${art}` };

/** Feste Folge der Marken an einer Stelle: Rufname, Telefon, Sprechgruppe, gemeinsame. */
const FOLGE: OrgLueckeArt[] = [
  'ohne-funkrufname',
  'ohne-telefon',
  'ohne-sprechgruppe',
  'keine-gemeinsame',
  'leitstelle',
  'ein-teilnehmer',
  'lokal-ohne-zuordnung',
];
const nachFolge = (a: OrgLuecke, b: OrgLuecke) => FOLGE.indexOf(a.art) - FOLGE.indexOf(b.art);

export function baueOrganigramm(netz: Fernmeldenetz, q: OrganigrammQuellen): Organigramm {
  const stelleJeKey = new Map(netz.stellen.map((s) => [s.key, s] as const));
  const abschnittJeId = new Map(
    (q.abschnitte.zustand === 'daten' ? q.abschnitte.daten : []).map((a) => [a.id, a] as const),
  );
  const einheitJeId = new Map(
    (q.einheiten.zustand === 'daten' ? q.einheiten.daten : []).map((e) => [e.id, e] as const),
  );
  const stelleJeId = new Map(
    (q.stellen.zustand === 'daten' ? q.stellen.daten : []).map((s) => [s.id, s] as const),
  );
  const ohneRufname = new Set(einheitenOhneFunkrufname(q.einheiten).treffer.map((e) => e.id));
  const ohneTelefon = new Set(einheitenOhneTelefon(q.einheiten).treffer.map((e) => e.id));

  const name = (key: string): string => {
    const s = stelleJeKey.get(key);
    if (!s) return key;
    if (s.art === 'abschnitt') {
      const a = abschnittJeId.get(s.id);
      return a?.kurzbezeichnung?.trim() || s.bezeichnung;
    }
    return s.bezeichnung;
  };

  const lueckenAn = (s: NetzStelle): OrgLuecke[] => {
    const liste = s.luecken.map((l) => marke(s.key, l.art, l.gegenstelle && name(l.gegenstelle)));
    if (s.art === 'einheit') {
      const hat = (art: OrgLueckeArt) => liste.some((l) => l.art === art);
      if (ohneRufname.has(s.id) && !hat('ohne-funkrufname')) {
        liste.push(marke(s.key, 'ohne-funkrufname'));
      }
      if (ohneTelefon.has(s.id) && !hat('ohne-telefon')) liste.push(marke(s.key, 'ohne-telefon'));
    }
    return liste.sort(nachFolge);
  };

  // ── Sprechgruppen: jede Lücke einer Schiene nur am ersten Vorkommen ───────────────────────────
  const schieneJeKey = new Map(netz.schienen.map((s) => [s.key, s] as const));
  const schienenJeStelle = new Map<string, NetzSchiene[]>();
  for (const s of netz.schienen) {
    for (const t of s.teilnehmer) {
      schienenJeStelle.set(t.element, [...(schienenJeStelle.get(t.element) ?? []), s]);
    }
  }
  const markiert = new Set<string>();
  const sprechgruppe = (s: NetzSchiene, stelle: string | null): OrgSprechgruppe => {
    const t = stelle ? s.teilnehmer.find((x) => x.element === stelle) : undefined;
    const andere = s.teilnehmer.filter((x) => x.element !== stelle);
    const mitFs = stelle !== 'fs' && andere.some((x) => x.element === 'fs');
    const unterzeile = mitFs
      ? 'mit der Einsatzleitung'
      : s.teilnehmer.length > 1
        ? `${s.teilnehmer.length} Teilnehmer`
        : null;
    const ersteMal = !markiert.has(s.key);
    markiert.add(s.key);
    return {
      key: s.key,
      id: s.id,
      zeichen: s.zeichen,
      geplant: t?.status === 'geplant',
      unterzeile,
      luecken: ersteMal ? s.luecken.map((l) => marke(s.key, l.art)) : [],
    };
  };
  const sprechgruppenVon = (key: string) =>
    (schienenJeStelle.get(key) ?? []).map((s) => sprechgruppe(s, key));
  const summe = (xs: { luecken: OrgLuecke[] }[]) => xs.reduce((n, x) => n + x.luecken.length, 0);

  // ── Einsatzleitung ────────────────────────────────────────────────────────────────────────────
  const fs = stelleJeKey.get('fs');
  const fsDaten = q.fuehrungsstelle.zustand === 'daten' ? q.fuehrungsstelle.daten : null;
  const funktionen: OrgFunktion[] = [...stelleJeId.values()]
    .filter((s) => s.stellenart === 'funktion')
    .map((s) => ({
      key: `ks-${s.id}`,
      stelle: s,
      kennung: [s.funktion_label, s.bezeichnung?.trim()].filter(Boolean).join(' · '),
      verbindungen: gliedereVerbindungen(`ks-${s.id}`, s.verbindungen),
    }));
  const einsatzleitung: OrgEinsatzleitung | null =
    fs && fs.art === 'fuehrungsstelle'
      ? {
          key: 'fs',
          bezeichnung: fs.bezeichnung,
          schreibbar: fs.schreibbar,
          ziel: fs.ziel,
          erfasst: fs.erfasst,
          zusatz: fs.zusatz,
          hinweis: fs.hinweis,
          leiter: einsatzleiterDarstellung(q.fuehrungsstelle),
          fahrzeuge: fs.ausstattung.filter((a) => a.art === 'fuehrungsmittel').map((a) => a.text),
          rufname: fs.rufname,
          verbindungen: fs.erfasst ? gliedereVerbindungen('fs', fsDaten?.verbindungen) : LEER,
          stab: fs.ausstattung
            .filter((a) => a.art === 'funktion')
            .map(({ schluessel, text, titel }) => ({ schluessel, text, titel })),
          funktionen,
          luecken: lueckenAn(fs),
          sprechgruppen: sprechgruppenVon('fs'),
        }
      : null;

  // ── Externe Stellen ───────────────────────────────────────────────────────────────────────────
  const extern: OrgExtern[] = netz.stellen.flatMap((s) => {
    if (s.art !== 'extern') return [];
    const stelle = stelleJeId.get(s.id);
    if (!stelle) return [];
    return [
      {
        key: s.key,
        id: s.id,
        bezeichnung: s.bezeichnung,
        schreibbar: s.schreibbar,
        ziel: s.ziel,
        stelle,
        artLabel: STELLENART_LABEL[s.stellenart],
        verbindungen: gliedereVerbindungen(s.key, stelle.verbindungen),
        luecken: lueckenAn(s),
        kanaele: sprechgruppenVon(s.key),
      },
    ];
  });
  const { leitstelle } = netz.luecken;
  const leitstelleFehlt =
    leitstelle.fehlt && leitstelle.element == null ? marke('fs', 'leitstelle') : null;

  // ── Abschnitte und Einheiten aus dem Baum des Netzes ─────────────────────────────────────────
  const sgIds = (key: string) =>
    new Set((schienenJeStelle.get(key) ?? []).map((s) => s.key).sort());
  const gleich = (a: Set<string>, b: Set<string>) =>
    a.size === b.size && [...a].every((x) => b.has(x));

  const einheit = (k: NetzBaumKnoten, oben: string | null): OrgEinheit | null => {
    const s = stelleJeKey.get(k.key);
    if (!s || s.art !== 'einheit') return null;
    const daten = einheitJeId.get(s.id);
    const eigene = sgIds(s.key);
    const abweichend = oben == null || !gleich(eigene, sgIds(oben));
    const kinder = k.kinder.flatMap((c) => einheit(c, s.key) ?? []);
    const luecken = lueckenAn(s);
    const sprechgruppen = abweichend ? sprechgruppenVon(s.key) : [];
    return {
      key: s.key,
      id: s.id,
      bezeichnung: s.bezeichnung,
      rufname: s.rufname?.trim() || null,
      schreibbar: s.schreibbar,
      ziel: s.ziel,
      verbindungen: gliedereVerbindungen(s.key, daten?.verbindungen),
      luecken,
      sprechgruppen,
      kinder,
      lueckenzahl:
        luecken.length +
        summe(sprechgruppen) +
        kinder.reduce((n, c) => n + c.lueckenzahl, 0),
    };
  };

  const abschnitt = (k: NetzBaumKnoten): OrgAbschnitt | null => {
    const s = stelleJeKey.get(k.key);
    if (!s || s.art !== 'abschnitt') return null;
    const daten = abschnittJeId.get(s.id);
    const luecken = lueckenAn(s);
    const sprechgruppen = sprechgruppenVon(s.key);
    const unterabschnitte = k.kinder.flatMap((c) =>
      c.key.startsWith('ab-') ? (abschnitt(c) ?? []) : [],
    );
    const einheiten = k.kinder.flatMap((c) =>
      c.key.startsWith('eh-') ? (einheit(c, s.key) ?? []) : [],
    );
    return {
      key: s.key,
      id: s.id,
      bezeichnung: s.bezeichnung,
      kurz: daten?.kurzbezeichnung?.trim() || null,
      rufname: daten?.rufname?.trim() || null,
      leitung: daten?.leiter_name?.trim() || null,
      schreibbar: s.schreibbar,
      ziel: s.ziel,
      verbindungen: gliedereVerbindungen(s.key, daten?.verbindungen),
      luecken,
      sprechgruppen,
      unterabschnitte,
      einheiten,
      lueckenzahl:
        luecken.length +
        summe(sprechgruppen) +
        unterabschnitte.reduce((n, c) => n + c.lueckenzahl, 0) +
        einheiten.reduce((n, c) => n + c.lueckenzahl, 0),
    };
  };

  const abschnitte: OrgAbschnitt[] = [];
  const ohneAbschnitt: OrgEinheit[] = [];
  for (const w of netz.baum) {
    if (w.key.startsWith('ab-')) {
      const a = abschnitt(w);
      if (a) abschnitte.push(a);
    } else {
      // `sammel` oder eine Einheit an der Wurzel: Einheiten ohne Abschnitt.
      for (const c of w.key === 'sammel' ? w.kinder : [w]) {
        const e = einheit(c, null);
        if (e) ohneAbschnitt.push(e);
      }
    }
  }

  // Schienen ohne Stelle im Plan (keine Teilnehmer oder nur Komponenten) und solche, deren Lücke
  // noch nirgends steht, sammelt die Leiste unter dem Organigramm.
  const weitereSprechgruppen = netz.schienen
    .filter((s) => !markiert.has(s.key))
    .map((s) => sprechgruppe(schieneJeKey.get(s.key)!, null));

  const lueckenzahl =
    (einsatzleitung ? einsatzleitung.luecken.length + summe(einsatzleitung.sprechgruppen) : 0) +
    extern.reduce((n, x) => n + x.luecken.length + summe(x.kanaele), 0) +
    (leitstelleFehlt ? 1 : 0) +
    abschnitte.reduce((n, a) => n + a.lueckenzahl, 0) +
    ohneAbschnitt.reduce((n, e) => n + e.lueckenzahl, 0) +
    summe(weitereSprechgruppen);

  return {
    einsatzleitung,
    extern,
    leitstelleFehlt,
    abschnitte,
    ohneAbschnitt,
    weitereSprechgruppen,
    lueckenzahl,
  };
}

/** Alle Lücken-Schlüssel in Planfolge (für Tests und die Prüfung „genau einmal“). */
export function lueckenSchluessel(o: Organigramm): string[] {
  const aus: string[] = [];
  const sg = (xs: OrgSprechgruppe[]) => xs.forEach((x) => aus.push(...x.luecken.map((l) => l.schluessel)));
  const eh = (e: OrgEinheit) => {
    aus.push(...e.luecken.map((l) => l.schluessel));
    sg(e.sprechgruppen);
    e.kinder.forEach(eh);
  };
  const ab = (a: OrgAbschnitt) => {
    aus.push(...a.luecken.map((l) => l.schluessel));
    a.unterabschnitte.forEach(ab);
    a.einheiten.forEach(eh);
    sg(a.sprechgruppen);
  };
  if (o.einsatzleitung) {
    aus.push(...o.einsatzleitung.luecken.map((l) => l.schluessel));
    sg(o.einsatzleitung.sprechgruppen);
  }
  for (const x of o.extern) {
    aus.push(...x.luecken.map((l) => l.schluessel));
    sg(x.kanaele);
  }
  if (o.leitstelleFehlt) aus.push(o.leitstelleFehlt.schluessel);
  o.abschnitte.forEach(ab);
  o.ohneAbschnitt.forEach(eh);
  sg(o.weitereSprechgruppen);
  return aus;
}
