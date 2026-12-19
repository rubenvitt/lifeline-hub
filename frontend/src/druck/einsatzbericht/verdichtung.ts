import { serverText } from '../../anzeige/serverText';
import dayjs from 'dayjs';
import type { Zeile } from '../ZeilenListe';
import utc from 'dayjs/plugin/utc';
import type {
  BetreuungUebersicht,
  EvakuierungUebersicht,
  Einheit,
  EinheitPerioden,
  EinsatzAnzeige,
  EinsatzPersonal,
  Einsatzperiode,
  EtbEintragAnzeige,
  EtbZaehler,
  LageberichtAnzeige,
  LageberichtKopf,
  Lagebesprechung,
  Fuehrungsstelle,
  EinsatzMaterial,
  MitgliedAnzeige,
  Person,
  PersonPerioden,
  Schaden,
  VerbleibAngaben,
  Verpflegung,
} from '../../api/types';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { staerkeText, summiereStaerke } from '../../anzeige/staerke';
import { evakuierungKennzahl } from '../../betreuung/evakuierungKennzahl';
import { dauer, dauerZwischen } from '../../anzeige/dauer';
import { EINSATZART_LABELS } from '../../einsatz/einsatzart';
import { typBilanz } from '../../etb/zeitachseModell';
import { fuehrungsfunktionZeilen } from '../../fuehrung/besetzungAusMitgliedern';
import { kraftDauern } from '../../kraefte/zeitachse';
import { kraefteBilanz } from '../../kraefte/kraefteBilanz';
import { ART_WORT } from '../../kraefte/zeitachse';
import {
  ablesestellen,
  bildeVerlauf,
  einheitenAn,
  hoechststand,
  msWire,
  staerkeAn,
  verlaufFenster,
  type Kraefteverlauf,
} from '../../kraefte/verlauf/verlaufKern';
import type { Zeitfenster } from '../../components/instrument/diagramm';
import type { BilanzTon, Bilanzschritt } from '../../components/instrument/diagramm/bilanzKern';
import { funktionText } from '../../kraefte/einsatzfunktionKern';
import { kettenKoepfe } from '../../lageberichte/ketten';
import { vorlage } from '../../lageberichte/vorlagen';
import {
  SICHTUNGSBILD_REIHE,
  anlassbild,
  ausserhalbSatz,
  betroffenenBilanz,
  istAngetroffen,
  istTransportiert,
  kontakteJeEinheit,
  kontakteJeStunde,
  sichtungsbild,
  transportBilanz,
  verbleibKlasse,
  verbleibZaehlung,
} from '../../personen/personenBilanz';
import {
  ANLASS_REIHE,
  ANLASS_WORT,
  ENTLASSEN_AN_WORT,
  GEGEN_RAT_WORT,
  UNTERSCHRIFT_WORT,
} from '../../personen/personMeta';
import { einsatzleiterDarstellung, einsatzleiterKurz } from '../../einsatz/einsatzleiter';
import { GEFAHR_LABEL, GEFAHRENARTEN, SCHADENSGRAD_LABEL } from '../../pages/schaeden/gefahrWorte';
import {
  etbTyp,
  personStatus,
  schadenAusmass,
  schadenStatus,
  sichtung,
} from '../../theme/statusFarben';
import type { BerichtQuellen, EinsatzberichtRoh, QuellenErgebnis } from './abruf';
import { BLOECKE, STANDARDUMFANG, ordneAuswahl, type BlockSchluessel } from './auswahl';
import { zeitpunkt } from '../../anzeige/zeitDarstellung';

dayjs.extend(utc);

/**
 * Verdichtung des Einsatzberichts (LFH-726, design.md D5): aus den Rohdaten der Quellen ein
 * Objekt, das die Darstellung nur noch abbildet.
 *
 * **Kein Personenbezug Betroffener** (Spec „Keine personenbezogenen Daten Betroffener“): aus
 * Personen und Schäden gelangen nur Zählungen hierher, nie Name, Vorname, Geburtsdatum,
 * Registriernummer oder Angaben zu Geschädigten. Die Darstellung bekommt nur dieses Objekt und
 * kann deshalb nichts davon zeigen. Freitext (Lagebericht, ETB-Entscheidung) steht, wie ihn die
 * Führung geschrieben hat (design.md, Risiken).
 *
 * **Keine erfundenen Zahlen:** ein lesbarer, leerer Bestand sagt „keine Einträge“, ein im Einsatz
 * ausgeblendetes Modul „In diesem Einsatz nicht genutzt“, eine Kraft ohne Zeitachse geht nicht
 * mit 0 in die Helferstunden ein.
 *
 * Aufgerufen wird nur, wenn jede Quelle `daten` oder `nicht-genutzt` ist (`berichtZustand`).
 */

export const KEINE_EINTRAEGE = 'keine Einträge';
export const NICHT_GENUTZT = 'In diesem Einsatz nicht genutzt';
const KEINE_ZEITACHSE = 'keine Zeitachse erfasst';
/** Kräfteverlauf ohne Stärke: das Modul Personal ist im Einsatz ausgeblendet (LLH-2546). */
const OHNE_PERSONAL = 'Personal in diesem Einsatz nicht genutzt';
const LEER = '—';

/** Eine Angabe einer Etikett-Wert-Liste; der Typ gehört der Liste (`druck/ZeilenListe.tsx`). */
export type { Zeile };

export type Inhalt =
  /** `titel` gliedert einen Abschnitt in Gruppen („Nach Sichtung“, LFH-956). */
  | { art: 'zeilen'; titel?: string; zeilen: Zeile[] }
  | { art: 'tabelle'; kopf: string[]; zeilen: string[][] }
  | { art: 'vermerk'; text: string }
  | { art: 'markdown'; abschnitte: { titel: string; text: string }[] }
  /** Bilanz-Wasserfall (LLH-2361): Schritte mit Wort und Zahl, `satz` darunter. */
  | { art: 'bilanz'; titel: string; schritte: Bilanzschritt<BilanzTon>[]; satz?: string | null }
  /**
   * Bild des Kräfteverlaufs (LLH-2546) über `fenster`. `ohneStaerke`: Grund, warum die Stärke fehlt
   * (Personal nicht genutzt); `null`, wenn sie gezeichnet wird. `vorlaeufig`: der Einsatz läuft,
   * offene Perioden reichen bis zum Stand.
   */
  | {
      art: 'kraefteverlauf';
      verlauf: Kraefteverlauf;
      fenster: Zeitfenster;
      ohneStaerke: string | null;
      vorlaeufig: boolean;
    };

export interface Abschnitt {
  /** Fehlt bei Blöcken mit genau einem Abschnitt (Stammdaten, Zeiten). */
  titel?: string;
  inhalt: Inhalt[];
}

export interface Block {
  schluessel: BlockSchluessel;
  titel: string;
  abschnitte: Abschnitt[];
}

export interface Einsatzbericht {
  /** Der Einsatz läuft: Kopf und Zeiten tragen den Vorläufig-Vermerk. */
  vorlaeufig: boolean;
  /** Stand des Schnappschusses, taktische DTG in der Zone der Organisation. */
  stand: string;
  bloecke: Block[];
}

// ── Hilfen ─────────────────────────────────────────────────────────────────────────

/** Die Daten einer Quelle oder `null` für „nicht genutzt“. Andere Zustände sind ein Aufruffehler. */
function daten<T>(q: QuellenErgebnis<T>): T | null {
  if (q.zustand === 'daten') return q.daten;
  if (q.zustand === 'nicht-genutzt') return null;
  throw new Error(`Einsatzbericht: Quelle im Zustand ${q.zustand} verdichtet`);
}

/**
 * Etiketten im Bericht beginnen groß (LFH-956): die Kataloge der Anzeige (`sichtung`,
 * `personStatus`, …) schreiben klein, weil sie als Etikett im Satz stehen; im Bericht stehen sie
 * am Zeilenanfang neben handgesetzten Etiketten. Die Kataloge selbst bleiben unverändert.
 */
const gross = (s: string): string => s.charAt(0).toLocaleUpperCase('de') + s.slice(1);
const zeilen = (z: Zeile[], titel?: string): Inhalt => ({
  art: 'zeilen',
  ...(titel ? { titel } : {}),
  zeilen: z.map((x) => ({ ...x, etikett: gross(x.etikett) })),
});
const vermerk = (text: string): Inhalt => ({ art: 'vermerk', text });
const textOder = (s: string | null | undefined): string => (s && s.trim() ? s : LEER);
const zahl = (n: number): string => String(n);

/**
 * Zeitangabe im Berichtstext wie im ETB-Druck: die Rolle „Zeitpunkt“ in der Darstellung von
 * Einsatz bzw. Organisation (LLH-1061; `290130mrz26` bzw. `29.03.26 01:30`), nie die Gerätewahl.
 */
function zeit(wire: string | null | undefined, konv: AnzeigeKonventionen): string {
  if (!wire) return LEER;
  return zeitpunkt(wire, konv);
}

/** Ein Abschnitt, dessen Quelle ausgeblendet ist oder leer: dann nur der Vermerk. */
function abschnittAus<T>(
  titel: string | undefined,
  quelle: T | null,
  leer: (d: T) => boolean,
  bauen: (d: T) => Inhalt[],
): Abschnitt {
  if (quelle == null) return { titel, inhalt: [vermerk(NICHT_GENUTZT)] };
  if (leer(quelle)) return { titel, inhalt: [vermerk(KEINE_EINTRAEGE)] };
  return { titel, inhalt: bauen(quelle) };
}

// ── Blöcke ─────────────────────────────────────────────────────────────────────────

function stammdaten(e: EinsatzAnzeige): Abschnitt[] {
  return [
    {
      inhalt: [
        zeilen([
          { etikett: 'Bezeichnung', wert: e.bezeichnung },
          { etikett: 'Einsatznummer', wert: textOder(e.einsatznummer_intern) },
          { etikett: 'Leitstellennummer', wert: textOder(e.leitstellen_nr) },
          { etikett: 'Einsatzart', wert: EINSATZART_LABELS[e.einsatzart] ?? e.einsatzart },
          { etikett: 'Stichwort', wert: textOder(e.stichwort) },
          { etikett: 'Einsatzort', wert: textOder(e.einsatzort) },
          { etikett: 'Meldende Stelle', wert: textOder(e.meldende_stelle) },
          { etikett: 'Sachverhalt', wert: textOder(e.sachverhalt) },
        ]),
      ],
    },
  ];
}

function zeiten(e: EinsatzAnzeige, standMs: number, konv: AnzeigeKonventionen): Abschnitt[] {
  const laeuft = e.status === 'aktiv';
  const ende = laeuft ? null : (e.abgeschlossen_at ?? null);
  const einsatzDauer = dauerZwischen(e.begonnen_at, ende, standMs);
  return [
    {
      inhalt: [
        zeilen([
          { etikett: 'Beginn', wert: zeit(e.begonnen_at, konv) },
          { etikett: 'Ende', wert: laeuft ? 'läuft' : zeit(ende, konv) },
          {
            etikett: 'Dauer',
            wert:
              einsatzDauer == null ? LEER : laeuft ? `${einsatzDauer} (bis Stand)` : einsatzDauer,
          },
        ]),
      ],
    },
  ];
}

function fuehrung(
  fuehrungsstelle: Fuehrungsstelle | null,
  mitglieder: MitgliedAnzeige[] | null,
  besprechungen: Lagebesprechung[] | null,
  konv: AnzeigeKonventionen,
): Abschnitt[] {
  // Der Einsatzleiter der Führungsstelle (LFH-1199), dargestellt wie in Kopfleiste und
  // Organigramm; nie die Konten mit der App-Rolle `einsatzleitung`.
  const leiter = einsatzleiterDarstellung({ zustand: 'daten', daten: fuehrungsstelle });
  return [
    {
      titel: 'Einsatzleitung',
      inhalt:
        leiter.art === 'erfasst'
          ? [
              zeilen([
                { etikett: 'Einsatzleiter', wert: einsatzleiterKurz(leiter) },
                { etikett: 'Seit', wert: zeit(leiter.seit, konv) },
              ]),
            ]
          : [vermerk(einsatzleiterKurz(leiter))],
    },
    // EL und S1–S7 aus der Mitgliedschaft (i6k6mzed, D7; Spec `einsatzbericht`), mehrere
    // Träger alphabetisch. S7 steht nur, wenn es jemand trägt.
    abschnittAus(
      'Führungsfunktionen',
      mitglieder,
      () => false,
      (m) => [
        zeilen(
          fuehrungsfunktionZeilen(m, true).map((z) => ({
            etikett: z.kuerzel,
            wert: z.namen || 'nicht vergeben',
          })),
        ),
      ],
    ),
    abschnittAus(
      'Lagebesprechungen',
      besprechungen,
      (b) => b.length === 0,
      (b) => [
        {
          art: 'tabelle',
          kopf: ['Nr.', 'Zeit', 'Entschluss'],
          zeilen: [...b]
            .sort((x, y) => x.lfd_nr - y.lfd_nr)
            .map((x) => [zahl(x.lfd_nr), zeit(x.abgehalten_at, konv), x.entschluss]),
        },
      ],
    ),
  ];
}

/**
 * Helferstunden: Summe der Einsatzzeit aller Personen mit Periode (design.md D6 von LFH-726). EINE
 * Rechnung für den Block Kräfte und die Personal-Anlage (LFH-902): beide Zahlen stimmen überein.
 */
function helferMinuten(personalPerioden: readonly PersonPerioden[], bisMs: number): number {
  let minuten = 0;
  for (const p of personalPerioden) minuten += kraftDauern(p.perioden, bisMs).gesamtMinuten ?? 0;
  return minuten;
}

function kraefte(
  einheiten: Einheit[] | null,
  einheitenPerioden: EinheitPerioden[] | null,
  personal: EinsatzPersonal[] | null,
  entlassen: EinsatzPersonal[] | null,
  personalPerioden: PersonPerioden[] | null,
  fahrzeuge: unknown[] | null,
  bisMs: number,
): Abschnitt[] {
  const jetzt: Zeile[] = [
    {
      etikett: 'Stärke',
      wert: einheiten == null ? NICHT_GENUTZT : staerkeText(summiereStaerke(einheiten)),
    },
    { etikett: 'Einheiten', wert: einheiten == null ? NICHT_GENUTZT : zahl(einheiten.length) },
    { etikett: 'Fahrzeuge', wert: fahrzeuge == null ? NICHT_GENUTZT : zahl(fahrzeuge.length) },
  ];

  const einheitenMit = einheitenPerioden?.filter((e) => e.perioden.length > 0).length ?? null;
  const personenMit = personalPerioden?.filter((p) => p.perioden.length > 0) ?? null;
  const minuten = helferMinuten(personenMit ?? [], bisMs);

  const insgesamt: Zeile[] = [
    {
      etikett: 'Einheiten',
      wert:
        einheitenMit == null
          ? NICHT_GENUTZT
          : einheitenMit === 0
            ? KEINE_ZEITACHSE
            : zahl(einheitenMit),
    },
    {
      etikett: 'Personen',
      wert:
        personenMit == null
          ? NICHT_GENUTZT
          : personenMit.length === 0
            ? KEINE_ZEITACHSE
            : zahl(personenMit.length),
    },
    {
      etikett: 'Helferstunden',
      wert:
        personenMit == null
          ? NICHT_GENUTZT
          : personenMit.length === 0
            ? KEINE_ZEITACHSE
            : dauer(minuten),
    },
  ];
  const insgesamtInhalt: Inhalt[] = [zeilen(insgesamt)];
  // Geführt sind aktive und entlassene Personen, nie stornierte (LLH-1079).
  const gefuehrt =
    personal != null && entlassen != null ? personal.length + entlassen.length : null;
  if (personenMit != null && gefuehrt != null && personenMit.length > 0) {
    insgesamtInhalt.push(
      vermerk(`Zeitachse für ${personenMit.length} von ${gefuehrt} Personen erfasst`),
    );
  }
  const abschnitte: Abschnitt[] = [
    { titel: 'Stärke zum Druckzeitpunkt', inhalt: [zeilen(jetzt)] },
    { titel: 'Insgesamt eingesetzt', inhalt: insgesamtInhalt },
  ];
  if (personal != null && entlassen != null) {
    // „Stärke“ oben ist die der Einheiten; die Bilanz zählt Personen und sagt es (LLH-2361).
    const schritte = kraefteBilanz(personal, entlassen, personalPerioden, bisMs).map((s) =>
      s.art === 'ende' ? { ...s, wort: 'Personen im Einsatz' } : s,
    );
    abschnitte.push({
      titel: 'Bilanz der Personen',
      inhalt: [{ art: 'bilanz', titel: 'Kräfte', schritte }],
    });
  }
  return abschnitte;
}

/**
 * Block Kräfteverlauf (LLH-2546, Entwurf
 * `docs/superpowers/specs/2026-12-19-w115aoeg-kraefteverlauf-einsatzbericht-design.md`): Stärke
 * über den ganzen Einsatz und das Kommen und Gehen der Einheiten. Gerechnet nur im Kern der
 * Darstellung „Verlauf“ (`kraefte/verlauf/verlaufKern.ts`), damit die Zahlen dort, in der
 * Kräfte-Zeitachse und hier übereinstimmen. Das Fenster endet wie die Helferstunden am Abschluss,
 * höchstens am Stand (`bisMs`). Aufgelöste Einheiten stehen mit Namen, anders als am Bildschirm.
 */
function kraefteverlaufBlock(
  aktive: Einheit[] | null,
  aufgeloeste: Einheit[] | null,
  einheitenPerioden: EinheitPerioden[] | null,
  personalPerioden: PersonPerioden[] | null,
  bisMs: number,
  vorlaeufig: boolean,
  konv: AnzeigeKonventionen,
): Abschnitt[] {
  const einheiten = aktive != null && aufgeloeste != null ? [...aktive, ...aufgeloeste] : null;
  if (einheiten == null || einheitenPerioden == null) return [{ inhalt: [vermerk(NICHT_GENUTZT)] }];
  const verlauf = bildeVerlauf({ einheiten, einheitenPerioden, personen: personalPerioden });
  const fenster = verlaufFenster(verlauf.beginn, bisMs);
  if (fenster == null) return [{ inhalt: [vermerk(KEINE_ZEITACHSE)] }];
  const namen = new Map(einheiten.map((e) => [e.id, einheitName(e)]));
  const wann = (t: number) => zeit(msWire(t), konv);
  const stufen = verlauf.stufen;
  const spitze = stufen ? hoechststand(stufen, fenster.bis) : null;
  const ohneStaerke = stufen ? null : OHNE_PERSONAL;

  const ueberblick: Zeile[] = [
    {
      etikett: 'Zeitraum',
      wert: `${wann(verlauf.beginn ?? fenster.von)} bis ${vorlaeufig ? `${wann(fenster.bis)} (Stand)` : wann(fenster.bis)}`,
    },
    {
      etikett: 'Höchststand',
      wert: stufen == null ? NICHT_GENUTZT : spitze ? `${spitze.wert} um ${wann(spitze.t)}` : '0',
    },
    { etikett: 'Einheiten', wert: zahl(verlauf.zeilen.length) },
  ];

  const stunden: Inhalt =
    stufen == null
      ? vermerk(OHNE_PERSONAL)
      : {
          art: 'tabelle',
          kopf: ['Zeit', 'Stärke', 'vor Ort', 'alarmiert', 'Einheiten'],
          zeilen: ablesestellen(fenster, konv).map((t) => {
            const s = staerkeAn(stufen, t);
            return [
              wann(t),
              zahl(s.imEinsatz),
              zahl(s.vorOrt),
              zahl(s.imEinsatz - s.vorOrt),
              zahl(einheitenAn(verlauf.zeilen, t)),
            ];
          }),
        };

  const ereignisse: Inhalt =
    verlauf.ereignisse.length === 0
      ? vermerk(KEINE_EINTRAEGE)
      : {
          art: 'tabelle',
          kopf: ['Zeit', 'Einheit', 'Ereignis', 'Personen', 'Stärke danach'],
          zeilen: verlauf.ereignisse.map((e) => [
            wann(e.t),
            `${namen.get(e.einheitId) ?? e.name}${e.aufgeloest ? ' (aufgelöst)' : ''}`,
            ART_WORT[e.art],
            e.personen == null
              ? LEER
              : `${e.personen > 0 ? '+' : e.personen < 0 ? '−' : '±'}${Math.abs(e.personen)}`,
            e.staerkeDanach == null ? LEER : zahl(e.staerkeDanach),
          ]),
        };

  return [
    {
      titel: 'Stärke über die Zeit',
      inhalt: [
        zeilen(ueberblick),
        { art: 'kraefteverlauf', verlauf, fenster, ohneStaerke, vorlaeufig },
      ],
    },
    { titel: 'Stärke je Stunde', inhalt: [stunden] },
    { titel: 'Kommen und Gehen der Einheiten', inhalt: [ereignisse] },
  ];
}

/** Abschnitte eines Lageberichts in der Reihenfolge seiner Vorlage, leere ausgelassen. */
function lageberichtText(b: LageberichtAnzeige): { titel: string; text: string }[] {
  const defs = vorlage(b.vorlage)?.abschnitte ?? [];
  const nachSchluessel = new Map(b.abschnitte.map((a) => [a.schluessel, a.text]));
  const bekannt = defs
    .map((d) => ({ titel: d.label, text: nachSchluessel.get(d.schluessel) ?? '' }))
    .filter((a) => a.text.trim());
  const fremd = b.abschnitte
    .filter((a) => !defs.some((d) => d.schluessel === a.schluessel) && a.text.trim())
    .map((a) => ({ titel: a.schluessel, text: a.text }));
  return [...bekannt, ...fremd];
}

/** Quelle `lageberichte`: die Kopfliste und der Volltext des zuletzt freigegebenen (LFH-931). */
export interface LageberichtQuelle {
  liste: LageberichtKopf[];
  letzter: LageberichtAnzeige | null;
}

/**
 * Köpfe der freigegebenen Ketten, nach Zeitstand. Erst filtern, dann Köpfe bilden: ein Entwurf v2
 * über einer freigegebenen v1 ließe sonst die Kette mit dem Entwurf als Kopf aus dem Verzeichnis
 * fallen (design.md D7).
 */
function freigegebeneKoepfe(berichte: readonly LageberichtKopf[]): LageberichtKopf[] {
  return kettenKoepfe(berichte.filter((b) => b.status === 'freigegeben'))
    .map((k) => k.kopf)
    .sort((a, b) => a.zeitstand.localeCompare(b.zeitstand));
}

/** Der zuletzt freigegebene Kettenkopf; seinen Text lädt der Abruf aus dem Detail. */
export function letzterFreigegebenerLagebericht(
  berichte: readonly LageberichtKopf[],
): LageberichtKopf | null {
  const koepfe = freigegebeneKoepfe(berichte);
  if (koepfe.length === 0) return null;
  return koepfe.reduce((a, b) => ((b.freigegeben_at ?? '') > (a.freigegeben_at ?? '') ? b : a));
}

function lage(quelle: LageberichtQuelle | null, konv: AnzeigeKonventionen): Abschnitt[] {
  if (quelle == null) return [{ inhalt: [vermerk(NICHT_GENUTZT)] }];
  const koepfe = freigegebeneKoepfe(quelle.liste);
  const letzter = quelle.letzter;
  if (koepfe.length === 0 || letzter == null) return [{ inhalt: [vermerk(KEINE_EINTRAEGE)] }];
  return [
    {
      titel: 'Verzeichnis der Lageberichte',
      inhalt: [
        {
          art: 'tabelle',
          kopf: ['Zeitstand', 'Titel', 'Version', 'Freigegeben von'],
          zeilen: koepfe.map((b) => [
            zeit(b.zeitstand, konv),
            b.titel,
            `v${b.version}`,
            textOder(b.freigegeben_von_name),
          ]),
        },
      ],
    },
    {
      titel: `Letzter Lagebericht: ${letzter.titel}`,
      inhalt: [{ art: 'markdown', abschnitte: lageberichtText(letzter) }],
    },
  ];
}

/**
 * Verbleib der angetroffenen Personen nach Art, für Bilanz und Hilfeleistungen dieselbe Zählung.
 * Je UHS ein Posten wäre ein Name der Einrichtung; im Bericht genügt die Art des Verbleibs. Der
 * Verbleib „verstorben“ hieße wie der Status und trägt deshalb seine Achse im Etikett.
 */
function nachVerbleib(personen: readonly Person[]): Zeile[] {
  const verbleib = new Map<string, number>();
  for (const p of verbleibZaehlung(personen, () => undefined)) {
    const label = p.schluessel.startsWith('uhs:')
      ? 'Unfallhilfsstelle'
      : p.schluessel === 'verstorben'
        ? 'verstorben (Verbleib)'
        : p.label;
    verbleib.set(label, (verbleib.get(label) ?? 0) + p.wert);
  }
  return [...verbleib].map(([etikett, n]) => ({ etikett, wert: zahl(n) }));
}

/**
 * Personenbilanz in drei Achsen mit Überschrift (LFH-956): Sichtung, Personenstatus und Verbleib
 * zählen dieselben Personen je nach eigener Achse und dürfen sich nicht zu widersprechen
 * scheinen. Kein Etikett steht zweimal (auch nicht in anderer Schreibweise); die Summe heißt
 * „Personen gesamt“, damit sie nicht mit dem Status „Erfasst“ verwechselt wird.
 */
function personenBilanz(personen: Person[]): Inhalt[] {
  const bild = sichtungsbild(personen);
  const transport = transportBilanz(personen);
  const status = { erfasst: 0, vermisst: 0, betroffen: 0, verstorben: 0, abgemeldet: 0 };
  for (const p of personen) status[p.status] += 1;
  const patienten = bild.je.sk1 + bild.je.sk2 + bild.je.sk3 + bild.je.sk4;
  const bilanz = betroffenenBilanz(personen);
  return [
    {
      art: 'bilanz',
      titel: 'Betroffene',
      schritte: bilanz.schritte,
      satz: ausserhalbSatz(bilanz.ausserhalb),
    },
    zeilen([
      { etikett: 'Personen gesamt', wert: zahl(personen.length) },
      { etikett: 'Transportiert', wert: zahl(transport.transportiert) },
    ]),
    zeilen(
      [
        { etikett: 'Patienten (SK I–IV)', wert: zahl(patienten) },
        ...SICHTUNGSBILD_REIHE.map((k) => ({
          etikett: k === 'ohne' ? 'ohne Sichtung' : sichtung[k].label,
          wert: zahl(bild.je[k]),
        })),
      ],
      'Nach Sichtung',
    ),
    zeilen(
      (Object.keys(status) as (keyof typeof status)[]).map((k) => ({
        etikett: personStatus[k].label,
        wert: zahl(status[k]),
      })),
      'Nach Personenstatus',
    ),
    zeilen(nachVerbleib(personen), 'Nach Verbleib'),
    vermerk(
      '„Tot“ (Sichtung), „Verstorben“ (Personenstatus) und „Verstorben (Verbleib)“ werden getrennt geführt und müssen nicht übereinstimmen. „Transportiert“ ohne Voranmeldung; Verbleib nur angetroffene Personen (nicht vermisst, nicht abgemeldet).',
    ),
  ];
}

/**
 * Zählung einer optionalen Angabe in fester Reihenfolge, nur Werte, die vorkommen: ein Schaden
 * ohne Angabe zählt nirgends, ein unbekannter gespeicherter Wert fällt weg (wie `gefahrText`).
 */
function vorkommende<K extends string>(
  reihe: readonly K[],
  label: Record<K, string>,
  werte: (K | null | undefined)[],
): Zeile[] {
  return reihe.flatMap((k) => {
    const n = werte.filter((w) => w === k).length;
    return n > 0 ? [{ etikett: label[k], wert: zahl(n) }] : [];
  });
}

/**
 * Schadensbilanz (LFH-726). Gefahr und Schadensgrad (LLH-1342) sind optional: jede Gruppe nennt
 * nur, was vorkommt, und fehlt ganz, wenn kein Schaden die Angabe trägt.
 */
function schadenBilanz(schaeden: Schaden[]): Inhalt[] {
  const status = { offen: 0, uebergeben: 0, abgeschlossen: 0 };
  const ausmass = { gering: 0, mittel: 0, gross: 0, katastrophal: 0 };
  for (const s of schaeden) {
    status[s.status] += 1;
    ausmass[s.ausmass] += 1;
  }
  const gefahr = vorkommende(
    GEFAHRENARTEN,
    GEFAHR_LABEL,
    schaeden.map((s) => s.gefahrenart),
  );
  const grad = vorkommende(
    Object.keys(SCHADENSGRAD_LABEL) as (keyof typeof SCHADENSGRAD_LABEL)[],
    SCHADENSGRAD_LABEL,
    schaeden.map((s) => s.schadensgrad),
  );
  return [
    zeilen([{ etikett: 'Schäden gesamt', wert: zahl(schaeden.length) }]),
    zeilen(
      (Object.keys(status) as (keyof typeof status)[]).map((k) => ({
        etikett: schadenStatus[k].label,
        wert: zahl(status[k]),
      })),
      'Nach Status',
    ),
    zeilen(
      (Object.keys(ausmass) as (keyof typeof ausmass)[]).map((k) => ({
        etikett: schadenAusmass[k].label,
        wert: zahl(ausmass[k]),
      })),
      'Nach Ausmaß',
    ),
    ...(gefahr.length > 0 ? [zeilen(gefahr, 'Nach Gefahr')] : []),
    ...(grad.length > 0 ? [zeilen(grad, 'Nach Schadensgrad')] : []),
  ];
}

function evakuierungBilanz(e: EvakuierungUebersicht): Inhalt[] {
  const evak = evakuierungKennzahl(e.bezirke);
  const evakZeilen: Zeile[] = evak
    ? [
        {
          etikett: 'Evakuiert',
          wert: `${evak.evakuiert == null ? LEER : zahl(evak.evakuiert)} von ${zahl(evak.geplant)} geplant${evak.geschaetzt ? ' (teils geschätzt)' : ''}`,
        },
        { etikett: 'Bezirke', wert: zahl(evak.bezirke) },
        { etikett: 'Bezirke ohne Standmeldung', wert: zahl(evak.ohneMeldung) },
      ]
    : [{ etikett: 'Aktive Bezirke', wert: 'keiner' }];
  return [zeilen(evakZeilen)];
}

function betreuungBilanz(b: BetreuungUebersicht): Inhalt[] {
  const stellen = b.stellen.filter((s) => !s.storniert_at);
  const kapazitaet = stellen.reduce((n, s) => n + (s.kapazitaet_personen ?? 0), 0);
  const belegt = stellen.reduce((n, s) => n + (s.belegung?.belegt ?? 0), 0);
  return [
    zeilen([
      { etikett: 'Betreuungsstellen', wert: zahl(stellen.length) },
      {
        etikett: 'Belegt',
        wert: kapazitaet > 0 ? `${zahl(belegt)} von ${zahl(kapazitaet)} Plätzen` : zahl(belegt),
      },
    ]),
  ];
}

function verpflegungBilanz(v: Verpflegung): Inhalt[] {
  const summe = (f: (z: Verpflegung['zeitfenster'][number]) => number) =>
    v.zeitfenster.reduce((n, z) => n + f(z), 0);
  return [
    zeilen([
      { etikett: 'Zeitfenster', wert: zahl(v.zeitfenster.length) },
      { etikett: 'Bedarf (Portionen)', wert: zahl(summe((z) => z.bedarf.gesamt)) },
      { etikett: 'Ausgegeben', wert: zahl(summe((z) => z.ausgegeben.gesamt)) },
      { etikett: 'Fehlmenge', wert: zahl(summe((z) => z.fehlmenge.gesamt)) },
    ]),
  ];
}

function etbAuszug(
  zaehler: EtbZaehler | null,
  entscheidungen: { eintraege: EtbEintragAnzeige[]; berichtigungen: EtbEintragAnzeige[] } | null,
  konv: AnzeigeKonventionen,
): Abschnitt[] {
  return [
    abschnittAus(
      'Einträge je Typ',
      zaehler,
      (z) => z.gesamt === 0,
      (z) => [
        zeilen([
          { etikett: 'Gesamt', wert: zahl(z.gesamt) },
          ...typBilanz(z.je_typ).map((b) => ({
            etikett: etbTyp[b.typ].label,
            wert: zahl(b.anzahl),
          })),
        ]),
      ],
    ),
    abschnittAus(
      'Entscheidungen',
      entscheidungen,
      (e) => e.eintraege.length === 0,
      (e) => {
        const alle = [...e.eintraege, ...e.berichtigungen];
        const berichtigtDurch = (id: number) =>
          alle
            .filter((x) => x.typ === 'berichtigung' && x.berichtigt_eintrag_id === id)
            .map((x) => x.lfd_nr)
            .sort((a, b) => a - b);
        return [
          {
            art: 'tabelle',
            kopf: ['Nr.', 'Zeit', 'Inhalt', 'Hinweis'],
            zeilen: [...e.eintraege]
              .sort((a, b) => a.lfd_nr - b.lfd_nr)
              .map((x) => {
                const durch = berichtigtDurch(x.id);
                return [
                  zahl(x.lfd_nr),
                  zeit(x.ereigniszeit, konv),
                  serverText(x.inhalt, x.zeitstellen, konv),
                  durch.length > 0 ? `berichtigt durch Nr. ${durch.join(', ')}` : '',
                ];
              }),
          },
        ];
      },
    ),
  ];
}

// ── Hilfeleistungen (LLH-1575, design.md D2) ───────────────────────────────────────

const OHNE_ANGABE = 'ohne Angabe';

/**
 * Zählung von Freitexten (Rettungsmittel, Ziel): absteigend nach Zahl, dann nach Wortlaut; Groß
 * und Klein sowie Ränder zählen nicht als Unterschied, angezeigt wird die erste Schreibweise.
 * Leeres steht als „ohne Angabe“ zuletzt.
 */
function nachText(werte: readonly (string | null | undefined)[]): Zeile[] {
  const je = new Map<string, { text: string; n: number }>();
  let ohne = 0;
  for (const w of werte) {
    const text = w?.trim();
    if (!text) {
      ohne++;
      continue;
    }
    const k = text.toLocaleLowerCase('de');
    const bisher = je.get(k);
    if (bisher) bisher.n++;
    else je.set(k, { text, n: 1 });
  }
  const posten = [...je.values()]
    .sort((a, b) => b.n - a.n || a.text.localeCompare(b.text, 'de'))
    .map((x) => ({ etikett: x.text, wert: zahl(x.n) }));
  return ohne > 0 ? [...posten, { etikett: OHNE_ANGABE, wert: zahl(ohne) }] : posten;
}

/**
 * Block Hilfeleistungen: nur Zählungen über die Kontakte (alle gelieferten Personen außer den
 * vermissten, wie `anlassbild`). Die Verbleib-Angaben (D3) werden über die Kennung zugeordnet;
 * die Kennung verlässt diese Funktion nicht. Das Ziel zählt nur bei Transporten: bei einer
 * Entlassung kann dort eine Anschrift stehen.
 */
function hilfeleistungen(
  personen: Person[] | null,
  angabenListe: VerbleibAngaben[] | null,
  konv: AnzeigeKonventionen,
): Abschnitt[] {
  if (personen == null || angabenListe == null) return [{ inhalt: [vermerk(NICHT_GENUTZT)] }];
  const kontakte = personen.filter((p) => p.status !== 'vermisst');
  if (kontakte.length === 0) return [{ inhalt: [vermerk(KEINE_EINTRAEGE)] }];
  const angaben = new Map(angabenListe.map((a) => [a.person_id, a]));
  const angabe = (p: Person) => angaben.get(p.id);

  const anlass = anlassbild(kontakte);
  const nachAnlass: Zeile[] = [
    ...ANLASS_REIHE.filter((k) => anlass.je[k] > 0).map((k) => ({
      etikett: ANLASS_WORT[k],
      wert: zahl(anlass.je[k]),
    })),
    { etikett: 'ohne Anlass', wert: zahl(anlass.je.ohne) },
  ];

  const stunden = kontakteJeStunde(kontakte, konv);

  const entlassenAn = (Object.keys(ENTLASSEN_AN_WORT) as (keyof typeof ENTLASSEN_AN_WORT)[])
    .map((k) => ({
      k,
      n: kontakte.filter(
        (p) =>
          istAngetroffen(p) && verbleibKlasse(p) === 'entlassung' && angabe(p)?.entlassen_an === k,
      ).length,
    }))
    .filter((x) => x.n > 0)
    .map((x) => ({ etikett: ENTLASSEN_AN_WORT[x.k], wert: zahl(x.n) }));

  const transportiert = kontakte.filter(istTransportiert);
  const transporte: Inhalt[] = [
    zeilen([{ etikett: 'Transporte gesamt', wert: zahl(transportiert.length) }]),
  ];
  if (transportiert.length > 0) {
    transporte.push(
      zeilen(nachText(transportiert.map((p) => angabe(p)?.transportmittel)), 'Nach Rettungsmittel'),
      zeilen(nachText(transportiert.map((p) => p.aktuelles_verbleib_ziel)), 'Nach Ziel'),
    );
  }

  const verweigert = kontakte.map(angabe).filter((a) => a?.gegen_rat != null);
  const unterschriftVerweigert = verweigert.filter((a) => a?.unterschrift === 'verweigert').length;
  const verweigerungen: Zeile[] = [
    ...(['behandlung', 'transport'] as const).map((k) => ({
      etikett: GEGEN_RAT_WORT[k],
      wert: zahl(verweigert.filter((a) => a?.gegen_rat === k).length),
    })),
    ...(unterschriftVerweigert > 0
      ? [{ etikett: UNTERSCHRIFT_WORT.verweigert, wert: zahl(unterschriftVerweigert) }]
      : []),
  ];

  const einheiten = kontakteJeEinheit(kontakte);
  const ohneEinheit = kontakte.filter((p) => p.versorgende_einheit_id == null).length;
  const jeEinheit: Inhalt[] =
    einheiten.length > 0
      ? [
          {
            art: 'tabelle',
            kopf: ['Einheit', 'Abschnitt', 'Kontakte'],
            zeilen: einheiten.map((e) => [e.name, textOder(e.abschnitt), zahl(e.wert)]),
          },
        ]
      : [];
  if (ohneEinheit > 0) jeEinheit.push(vermerk(`Ohne versorgende Einheit: ${ohneEinheit}`));

  return [
    {
      titel: 'Kontakte',
      inhalt: [
        zeilen([{ etikett: 'Kontakte gesamt', wert: zahl(kontakte.length) }]),
        zeilen(nachAnlass, 'Nach Anlass'),
      ],
    },
    {
      titel: 'Kontakte nach Stunde',
      inhalt: [
        {
          art: 'tabelle',
          kopf: ['Stunde ab', 'Kontakte'],
          zeilen: stunden.map((s) => [zeit(s.beginn, konv), zahl(s.wert)]),
        },
      ],
    },
    {
      titel: 'Verbleib',
      inhalt: [
        zeilen(nachVerbleib(kontakte), 'Nach Verbleib'),
        ...(entlassenAn.length > 0 ? [zeilen(entlassenAn, 'Entlassen an')] : []),
      ],
    },
    { titel: 'Transporte', inhalt: transporte },
    { titel: 'Verweigerungen gegen Rat', inhalt: [zeilen(verweigerungen)] },
    { titel: 'Kontakte je Einheit', inhalt: jeEinheit },
  ];
}

// ── Anlagen (LFH-902, design.md D5) ────────────────────────────────────────────────

const OHNE_ZEITACHSE = 'keine Zeitachse';

/** Beginn, Ende und Einsatzzeit einer Kraft aus ihren Perioden, als Tabellenzellen. */
function zeitenDerKraft(
  perioden: readonly Einsatzperiode[],
  bisMs: number,
  abgeschlossen: boolean,
  konv: AnzeigeKonventionen,
): [string, string, string] {
  const dauern = kraftDauern(perioden, bisMs);
  if (dauern.gesamtMinuten == null) return [LEER, LEER, OHNE_ZEITACHSE];
  const letzte = perioden[perioden.length - 1];
  // Offen in einem laufenden Einsatz heißt „läuft“; offen nach dem Abschluss hat niemand das Ende
  // erfasst — gezählt wird bis zum Abschluss, aber kein Ende behauptet.
  const ende = letzte.ende_at
    ? zeit(letzte.ende_at, konv)
    : abgeschlossen
      ? 'nicht erfasst'
      : 'läuft';
  return [zeit(perioden[0].beginn_at, konv), ende, dauer(dauern.gesamtMinuten)];
}

/** Anzeigename einer Einheit: Name, der Funkrufname in Klammern, wenn er etwas hinzufügt. */
function einheitName(e: Einheit): string {
  return e.funkrufname && e.funkrufname !== e.name ? `${e.name} (${e.funkrufname})` : e.name;
}

function einheitenZeiten(
  aktive: Einheit[] | null,
  aufgeloeste: Einheit[] | null,
  einheitenPerioden: EinheitPerioden[] | null,
  bisMs: number,
  abgeschlossen: boolean,
  konv: AnzeigeKonventionen,
): Abschnitt[] {
  // Eine aufgelöste Einheit bleibt mit ihrer Zeitachse im Nachweis (LLH-1079).
  const einheiten = aktive != null && aufgeloeste != null ? [...aktive, ...aufgeloeste] : null;
  if (einheiten == null || einheitenPerioden == null) return [{ inhalt: [vermerk(NICHT_GENUTZT)] }];
  if (einheiten.length === 0) return [{ inhalt: [vermerk(KEINE_EINTRAEGE)] }];
  const perioden = new Map(einheitenPerioden.map((e) => [e.einheit_id, e.perioden]));
  const mit = einheiten
    .map((e) => ({ e, p: perioden.get(e.id) ?? [] }))
    .filter((x) => x.p.length > 0)
    .sort((a, b) => a.p[0].beginn_at.localeCompare(b.p[0].beginn_at));
  const ohne = einheiten.length - mit.length;
  const inhalt: Inhalt[] = [];
  if (mit.length > 0) {
    inhalt.push({
      art: 'tabelle',
      kopf: ['Einheit', 'Beginn', 'Ende', 'Einsatzzeit'],
      zeilen: mit.map(({ e, p }) => [
        einheitName(e),
        ...zeitenDerKraft(p, bisMs, abgeschlossen, konv),
      ]),
    });
  }
  // Ohne Zeitachse keine Zeile mit 0 (Spec „Anlage Einheiten mit Einsatzzeiten“), aber gezählt.
  if (ohne > 0) {
    inhalt.push(
      vermerk(`Für ${ohne} ${ohne === 1 ? 'Einheit' : 'Einheiten'} keine Zeitachse erfasst`),
    );
  }
  return [{ inhalt }];
}

/**
 * Personal je Kopf als Helfernachweis. **Feld-Whitelist:** aus `EinsatzPersonal` gelangen nur Name,
 * Funktion und die Zuordnung zur Einheit hierher; Bemerkung, Trägerorganisation, Stamm-Kennung und
 * Status nicht. Es sind Einsatzkräfte, nie Betroffene (Spec „Anlage Personal je Kopf“).
 */
function personalJeKopf(
  aktive: EinsatzPersonal[] | null,
  entlassen: EinsatzPersonal[] | null,
  personalPerioden: PersonPerioden[] | null,
  einheiten: Einheit[] | null,
  bisMs: number,
  abgeschlossen: boolean,
  konv: AnzeigeKonventionen,
): Abschnitt[] {
  // Entlassene sind geführt und stehen im Helfernachweis, ohne Einheit (LLH-1079).
  const personal = aktive != null && entlassen != null ? [...aktive, ...entlassen] : null;
  if (personal == null || entlassen == null || personalPerioden == null)
    return [{ inhalt: [vermerk(NICHT_GENUTZT)] }];
  if (personal.length === 0) return [{ inhalt: [vermerk(KEINE_EINTRAEGE)] }];
  const perioden = new Map(personalPerioden.map((p) => [p.personal_id, p.perioden]));
  const namen = new Map((einheiten ?? []).map((e) => [e.id, einheitName(e)]));
  const weg = new Set(entlassen.map((k) => k.id));
  const tabellenZeilen = personal
    .map((k) => ({
      name: k.name,
      // Einsatzfunktion vor Qualifikation (LLH-1067, D2).
      funktion: textOder(funktionText(k)),
      einheit: k.einheit_id != null ? namen.get(k.einheit_id) : undefined,
      entlassen: weg.has(k.id),
      zeiten: zeitenDerKraft(perioden.get(k.id) ?? [], bisMs, abgeschlossen, konv),
    }))
    // Nach Einheit, dann Name; Kräfte ohne (lesbare) Einheit am Ende, Entlassene ganz unten.
    .sort(
      (a, b) =>
        Number(a.entlassen) - Number(b.entlassen) ||
        Number(a.einheit == null) - Number(b.einheit == null) ||
        (a.einheit ?? '').localeCompare(b.einheit ?? '', 'de') ||
        a.name.localeCompare(b.name, 'de'),
    )
    .map((z) => [z.name, z.funktion, z.einheit ?? LEER, ...z.zeiten]);
  const mitZeitachse = personalPerioden.filter((p) => p.perioden.length > 0);
  return [
    {
      inhalt: [
        {
          art: 'tabelle',
          kopf: ['Name', 'Funktion', 'Einheit', 'Beginn', 'Ende', 'Einsatzzeit'],
          zeilen: tabellenZeilen,
        },
        zeilen([
          { etikett: 'Personen', wert: zahl(personal.length) },
          ...(entlassen.length > 0
            ? [{ etikett: 'davon entlassen', wert: zahl(entlassen.length) }]
            : []),
          {
            etikett: 'Helferstunden',
            wert:
              mitZeitachse.length === 0
                ? KEINE_ZEITACHSE
                : dauer(helferMinuten(mitZeitachse, bisMs)),
          },
        ]),
      ],
    },
  ];
}

/**
 * Anlage Materialverbrauch (LLH-1575, design.md D6): ausgegebene Mengen der Verbrauchsgüter, auch
 * aus dem Einsatz genommener Posten, je Stammeintrag zusammengefasst (Ad-hoc-Posten je
 * Bezeichnung und Kategorie). Geräte werden nicht verbraucht und stehen nicht darin.
 */
function materialverbrauch(
  aktiv: EinsatzMaterial[] | null,
  entlassen: EinsatzMaterial[] | null,
): Abschnitt[] {
  if (aktiv == null || entlassen == null) return [{ inhalt: [vermerk(NICHT_GENUTZT)] }];
  const je = new Map<string, { bezeichnung: string; kategorie: string | null; menge: number }>();
  for (const m of [...aktiv, ...entlassen]) {
    if (m.art !== 'verbrauchsgut' || m.ausgegeben <= 0) continue;
    const kategorie = m.kategorie?.trim() || null;
    const k =
      m.material_id != null
        ? `stamm:${m.material_id}`
        : `adhoc:${m.bezeichnung.trim().toLocaleLowerCase('de')}|${(kategorie ?? '').toLocaleLowerCase('de')}`;
    const bisher = je.get(k);
    if (bisher) bisher.menge += m.ausgegeben;
    else je.set(k, { bezeichnung: m.bezeichnung.trim(), kategorie, menge: m.ausgegeben });
  }
  if (je.size === 0) return [{ inhalt: [vermerk(KEINE_EINTRAEGE)] }];
  const zeilenListe = [...je.values()]
    .sort(
      (a, b) =>
        Number(a.kategorie == null) - Number(b.kategorie == null) ||
        (a.kategorie ?? '').localeCompare(b.kategorie ?? '', 'de') ||
        a.bezeichnung.localeCompare(b.bezeichnung, 'de'),
    )
    .map((x) => [x.bezeichnung, textOder(x.kategorie), zahl(x.menge)]);
  return [
    {
      inhalt: [
        { art: 'tabelle', kopf: ['Material', 'Kategorie', 'Ausgegeben'], zeilen: zeilenListe },
      ],
    },
  ];
}

// ── Gesamt ─────────────────────────────────────────────────────────────────────────

/**
 * Baut die gewählten Blöcke in Druckreihenfolge (LFH-902). Ein abgewählter Block entsteht gar
 * nicht, und seine Quellen werden nicht gelesen — sie sind `nicht-gewaehlt` und nicht abgerufen.
 */
export function verdichteEinsatzbericht(
  roh: EinsatzberichtRoh,
  konv: AnzeigeKonventionen,
  auswahl: readonly BlockSchluessel[] = STANDARDUMFANG,
): Einsatzbericht {
  const q: BerichtQuellen = roh.quellen;
  const einsatz = daten(q.einsatz);
  if (!einsatz) throw new Error('Einsatzbericht: Einsatz fehlt');
  const standMs = Date.parse(roh.geladenAt);
  // Helferstunden zählen höchstens bis zum Abschluss (design.md D6). Wirestrings ohne Zone sind
  // UTC und werden ausdrücklich so gelesen (wie `anzeige/dauer.ts:dauerZwischen`).
  const abschluss = einsatz.abgeschlossen_at ? dayjs.utc(einsatz.abgeschlossen_at) : null;
  const bisMs = abschluss?.isValid() ? Math.min(standMs, abschluss.valueOf()) : standMs;
  const abgeschlossen = einsatz.status !== 'aktiv';

  const bauen: Record<BlockSchluessel, () => Abschnitt[]> = {
    stammdaten: () => stammdaten(einsatz),
    zeiten: () => zeiten(einsatz, standMs, konv),
    fuehrung: () =>
      fuehrung(daten(q.fuehrungsstelle), daten(q.mitglieder), daten(q.lagebesprechungen), konv),
    kraefte: () =>
      kraefte(
        daten(q.einheiten),
        daten(q.einheitenPerioden),
        daten(q.personal),
        daten(q.personalEntlassen),
        daten(q.personalPerioden),
        daten(q.fahrzeuge),
        bisMs,
      ),
    kraefteverlauf: () =>
      kraefteverlaufBlock(
        daten(q.einheiten),
        daten(q.einheitenAufgeloest),
        daten(q.einheitenPerioden),
        daten(q.personalPerioden),
        bisMs,
        einsatz.status === 'aktiv',
        konv,
      ),
    lage: () => lage(daten(q.lageberichte), konv),
    bilanz: () => [
      abschnittAus('Personen', daten(q.personen), (p) => p.length === 0, personenBilanz),
      abschnittAus('Schäden', daten(q.schaeden), (s) => s.length === 0, schadenBilanz),
      // Zwei Module seit LLH-1034: je Modul ein Abschnitt, jeder mit eigenem Rechtevermerk.
      abschnittAus(
        'Evakuierung',
        daten(q.evakuierung),
        (e) => e.bezirke.length === 0,
        evakuierungBilanz,
      ),
      abschnittAus('Betreuung', daten(q.betreuung), (b) => b.stellen.length === 0, betreuungBilanz),
      abschnittAus(
        'Verpflegung',
        daten(q.verpflegung),
        (v) => v.zeitfenster.length === 0,
        verpflegungBilanz,
      ),
    ],
    hilfeleistungen: () =>
      hilfeleistungen(daten(q.personen), daten(q.personenVerbleibAngaben), konv),
    etb: () => etbAuszug(daten(q.etbZaehler), daten(q.etbEntscheidungen), konv),
    'einheiten-zeiten': () =>
      einheitenZeiten(
        daten(q.einheiten),
        daten(q.einheitenAufgeloest),
        daten(q.einheitenPerioden),
        bisMs,
        abgeschlossen,
        konv,
      ),
    'personal-kopf': () =>
      personalJeKopf(
        daten(q.personal),
        daten(q.personalEntlassen),
        daten(q.personalPerioden),
        daten(q.einheiten),
        bisMs,
        abgeschlossen,
        konv,
      ),
    materialverbrauch: () => materialverbrauch(daten(q.material), daten(q.materialEntlassen)),
  };

  const gewaehlt = ordneAuswahl(auswahl);
  return {
    vorlaeufig: einsatz.status === 'aktiv',
    stand: zeitpunkt(roh.geladenAt, konv),
    bloecke: BLOECKE.filter((b) => gewaehlt.includes(b.schluessel)).map((b) => ({
      schluessel: b.schluessel,
      titel: b.titel,
      abschnitte: bauen[b.schluessel](),
    })),
  };
}
