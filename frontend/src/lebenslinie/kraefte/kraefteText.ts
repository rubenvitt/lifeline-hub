import { dauer } from '../../anzeige/dauer';
import type { AbrufZustand } from '../../api/abrufZustand';
import type {
  EinheitStatus,
  EinsatzPersonal,
  Einsatzperiode,
  PersonPerioden,
  SchichtplanGrenzwerte,
} from '../../api/types';
import { kraefteBilanz } from '../../kraefte/kraefteBilanz';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import { funkrufKurz } from '../../kraefte/meldebild/einheitenliste';
import type { Hinweis } from '../../kraefte/meldebild/hinweise';
import { lagewort } from '../../kraefte/meldebild/lagewort';
import type { AuftragKurz, RasterZeile, RueckmeldungAnzeige } from '../../kraefte/meldebildRaster';
import { dienststrecke, kraftDauern } from '../../kraefte/zeitachse';
import { istRueckmeldungAlarm } from '../../meldungen/rueckmeldung';

/**
 * Die Wortlaute der Kräftetafel und ihrer Akte, ohne Oberfläche. Eine Uhrzeit kommt fertig aus
 * `zeit`, in der Schreibweise des Einsatzes.
 */

type Zeit = (utc: string) => string;

/** Eine Zeile, die ab der Fälligkeit das Zeichen trägt (`Stand` mit `handeln`). */
export interface FaelligText {
  text: string;
  isFaellig: boolean;
  /** Das Ende von `text`, das am Handy genügt: „fällig 2015“, leer, wo niemand wartet. */
  kurz?: string;
}

export const UNBEKANNT: Record<Exclude<AbrufZustand, 'daten'>, string> = {
  laden: 'lädt',
  fehler: 'nicht geladen',
  gesperrt: 'keine Freigabe',
};

/** Warum etwas fehlt, an der Stelle der Sache: „Fahrzeuge: keine Freigabe“. */
export const unbekanntText = (sache: string, zustand: Exclude<AbrufZustand, 'daten'>): string =>
  `${sache}: ${UNBEKANNT[zustand]}`;

/** „Am Einsatzort, 1 Fahrzeug auf Anfahrt“. */
export function standText(status: EinheitStatus | null): string {
  const { wort, zusatz } = lagewort(status);
  if (!zusatz) return wort;
  return `${wort}, ${zusatz.replace(/\b(\d+) Fz\b/g, (_, n) => `${n} ${n === '1' ? 'Fahrzeug' : 'Fahrzeuge'}`)}`;
}

/** Der jüngste offene Auftrag: „Nr. 5 Erkundung Turnhalle“. „überfällig“ steht als `Stand` davor. */
export function auftragText(auftrag: AuftragKurz | null, zustand: AbrufZustand): string {
  if (zustand !== 'daten') return unbekanntText('Aufträge', zustand);
  if (!auftrag) return 'ohne Auftrag';
  return `${auftrag.nr === null ? 'Auftrag' : `Nr. ${auftrag.nr}`} ${auftrag.text}`;
}

/**
 * Letzte Rückmeldung und die nächste Fälligkeit. `erste` ist die Frist ab dem Eintreffen, solange
 * sich die Einheit noch nie gemeldet hat. Wartet niemand, etwa nach der Ablösung, sagt die Zeile auch
 * das: Fehlte sie, bliebe offen, ob jemand sie vergessen hat.
 */
export function rueckmeldungText(
  r: RueckmeldungAnzeige | undefined,
  erste: string | undefined,
  zustand: AbrufZustand,
  zeit: Zeit,
): FaelligText {
  if (zustand !== 'daten')
    return { text: unbekanntText('Rückmeldungen', zustand), isFaellig: false };
  if (!r || r.zustand === 'ohne_pflicht' || r.letzte?.ruht) {
    const zuletzt = r?.letzte ? `, zuletzt ${zeit(r.letzte.ereigniszeit)}` : '';
    return { text: `Rückmeldung nicht erwartet${zuletzt}`, kurz: '', isFaellig: false };
  }
  const isFaellig = r.zustand === 'ueberfaellig';
  const frist = r.letzte?.faellig_at ?? erste;
  const letzte = r.letzte ? zeit(r.letzte.ereigniszeit) : 'noch keine Rückmeldung';
  if (!frist) return { text: letzte, isFaellig };
  const kurz = `fällig ${isFaellig ? 'seit ' : ''}${zeit(frist)}`;
  return { text: `${letzte}, ${kurz}`, kurz, isFaellig };
}

/**
 * „seit 1413, 4 h 47 min von 12 h“: die Strecke, gegen die der Höchstdienst zählt, nicht die letzte
 * Periode. Ist sie zu lang, sagt es der Hinweis daneben.
 */
export function dienstText(
  {
    zustand,
    perioden,
    grenzwerte,
    jetztMs,
  }: {
    zustand: AbrufZustand;
    perioden: readonly Einsatzperiode[] | undefined;
    grenzwerte: SchichtplanGrenzwerte | undefined;
    jetztMs: number;
  },
  zeit: Zeit,
): string {
  if (zustand !== 'daten') return unbekanntText('Dienstzeiten', zustand);
  const strecke = dienststrecke(perioden, grenzwerte, jetztMs);
  if (strecke)
    return `seit ${zeit(strecke.streckeBeginnAt)}, ${dauer(strecke.streckeMinuten)} von ${dauer(grenzwerte!.max_dienst_minuten)}`;
  const { ruheMinuten } = kraftDauern(perioden, jetztMs);
  return ruheMinuten === null ? 'ohne Zeitangabe' : `in Ruhe seit ${dauer(ruheMinuten)}`;
}

const isRueckmeldung = (h: Hinweis) => h.art.startsWith('rueckmeldung');

const eigeneFahrzeuge = (zeile: RasterZeile): RasterZeile[] =>
  (zeile.children ?? []).filter((z) => z.art === 'fahrzeug');

/** „83-1“, „44/1“: nur so ist das letzte Wort allein eine Kennung. „RTW 1“ hieße sonst „1“. */
const ZIFFERNFORM = /^\d+([-/]\d+)+$/;

/**
 * Die kurze Kennung je Schlüssel eines Fahrzeugs, für die Tafel. Tragen zwei Fahrzeuge dieselbe, hat
 * keines eine: Dann steht überall der ganze Funkrufname, wie immer in der Akte.
 */
export function buildKurznamen(raster: readonly RasterZeile[]): ReadonlyMap<string, string> {
  const kurz = raster
    .flatMap((z) => [z, ...nachfahren(z)])
    .filter((z) => z.art === 'fahrzeug')
    .map((z) => [z.key, funkrufKurz(z.bezeichnung)] as const)
    .filter(([, name]) => ZIFFERNFORM.test(name));
  return new Map(kurz.filter(([, name]) => kurz.filter(([, n]) => n === name).length === 1));
}

/**
 * Wer sprechen will: die einzige Farbe eines Fahrzeugs außer dem Ausfall (`theme/statusFarben.ts`,
 * `fahrzeugStatusRolle`). Der Code „S5“ allein sagt es nicht jedem.
 */
const mitSprechwunsch = (zeile: RasterZeile): RasterZeile[] =>
  eigeneFahrzeuge(zeile).filter((f) => f.status?.ton === 'achtung');

/**
 * Was der Einheit sonst fehlt, zuerst wer auf Antwort wartet. Die Rückmeldung hat ihre eigene Zeile.
 * Ohne `kurznamen` heißt jedes Fahrzeug mit ganzem Funkrufnamen. Wer ausfiel, nennt nur die Akte
 * (`isMitNamen`): Namen der Besatzung stehen nicht auf der Tafel.
 */
export function hinweisTexte(
  zeile: RasterZeile,
  hinweise: readonly Hinweis[],
  kurznamen: ReadonlyMap<string, string> = new Map(),
  isMitNamen = false,
): string[] {
  const texte = mitSprechwunsch(zeile).map(
    (f) => `${kurznamen.get(f.key) ?? f.bezeichnung} ${f.status!.wort}`,
  );
  return [...texte, ...mangelTexte(zeile, hinweise, kurznamen, isMitNamen)];
}

/** Die Hinweise der Einheit als Text, Personen ohne `isMitNamen` nur als Zahl. */
export function mangelTexte(
  zeile: RasterZeile,
  hinweise: readonly Hinweis[],
  kurznamen: ReadonlyMap<string, string>,
  isMitNamen = false,
): string[] {
  const personen = hinweise.filter((h) => h.art === 'ausfall_person').length;
  const ausfall = (h: Hinweis): string => {
    const fahrzeug = eigeneFahrzeuge(zeile).find((f) => f.key === h.mittelKey);
    if (!fahrzeug) return h.text;
    const kurz = kurznamen.get(fahrzeug.key);
    const typ = kurz && fahrzeug.zusatz ? `${fahrzeug.zusatz} ` : '';
    return `${typ}${kurz ?? fahrzeug.bezeichnung} nicht einsatzbereit`;
  };
  const texte: string[] = [];
  for (const h of hinweise) {
    if (isRueckmeldung(h)) continue;
    const text =
      h.art === 'ausfall_fahrzeug'
        ? ausfall(h)
        : h.art !== 'ausfall_person' || isMitNamen
          ? h.text
          : personen === 1
            ? '1 Person ausgefallen'
            : `${personen} Personen ausgefallen`;
    if (!texte.includes(text) || h.art !== 'ausfall_person') texte.push(text);
  }
  return texte;
}

/**
 * Was an einer Einheit zu tun ist und nur an ihrem Block steht, nicht über der Tafel: je Sache der
 * Stand, den sie dort trägt. Danach bleibt der Block ganz, und danach zählt der Kopf des Abschnitts.
 */
export function blockStaende(zeile: RasterZeile): ('handeln' | 'beachten')[] {
  return [
    ...(zeile.auftrag?.ueberfaellig ? (['handeln'] as const) : []),
    ...(zeile.isNichtUebernommen ? (['beachten'] as const) : []),
    ...mitSprechwunsch(zeile).map(() => 'beachten' as const),
  ];
}

/**
 * Bleibt der Block auch in einer vollen Spalte ganz? Ja bei allem, was die alte Karte rot oder gelb
 * zeigte, auch unter der Einheit: Kurz stünde es nirgends.
 */
export function hasHandlungsbedarf(
  zeile: RasterZeile,
  lage: {
    rueckmeldung: ReadonlyMap<string, RueckmeldungAnzeige>;
    hinweise: ReadonlyMap<string, readonly Hinweis[]>;
  },
): boolean {
  const rueckmeldung = lage.rueckmeldung.get(zeile.key);
  return (
    blockStaende(zeile).length > 0 ||
    (rueckmeldung !== undefined && istRueckmeldungAlarm(rueckmeldung.zustand)) ||
    (lage.hinweise.get(zeile.key) ?? []).length > 0 ||
    untereinheiten(zeile).some((z) => hasHandlungsbedarf(z, lage))
  );
}

export const untereinheiten = (zeile: RasterZeile): RasterZeile[] =>
  (zeile.children ?? []).filter((z) => z.art === 'einheit');

/** „2 passen“ zur gestellten Frage, auch „0 passen“. */
export const passenText = (zahl: number): string => `${zahl} ${zahl === 1 ? 'passt' : 'passen'}`;

/** Wann eine Nachforderung kommt. Erst wenn die Zeit verstrichen ist, ist etwas zu tun. */
export function erwartetText(zeile: ErwarteteZeile, zeit: Zeit): FaelligText {
  if (zeile.eintreffen === null) return { text: 'kommt, Zeit offen', isFaellig: false };
  const um = zeit(zeile.eintreffen);
  return zeile.ueberfaellig
    ? { text: `erwartet ${um}, überfällig`, isFaellig: true }
    : { text: `kommt ${um}`, isFaellig: false };
}

/** Alle Zeilen darunter, auf jeder Ebene. */
export const nachfahren = (zeile: RasterZeile): RasterZeile[] =>
  (zeile.children ?? []).flatMap((z) => [z, ...nachfahren(z)]);

/** Was ohne Einheit da ist: „2 Personen, 1 Fahrzeug“. */
export function mittelText(zeile: RasterZeile): string {
  const alle = nachfahren(zeile);
  const zaehle = (art: RasterZeile['art'], eins: string, viele: string) => {
    const n = alle.filter((z) => z.art === art).length;
    return n > 0 ? [`${n} ${n === 1 ? eins : viele}`] : [];
  };
  return [
    ...zaehle('person', 'Person', 'Personen'),
    ...zaehle('fahrzeug', 'Fahrzeug', 'Fahrzeuge'),
    ...zaehle('material', 'Posten Material', 'Posten Material'),
  ].join(', ');
}

/** Warum „vor Ort“ keine Zahl hat (Regel: Unbekannt ist nie 0, was fehlt, nennt den Grund). */
export type VorOrtGrund = 'laedt' | 'nichtGeladen' | 'ohneZeitachse' | 'keineFreigabe';

export interface PersonenZahlen {
  imEinsatz: number | null;
  vorOrt: number | null;
  ohneAngabe: number;
  /** Nur, wenn `vorOrt` fehlt und der Grund bekannt ist. */
  grund?: VorOrtGrund;
}

/**
 * „19 im Einsatz, 1 vor Ort, 18 ohne Angabe“: im Einsatz ab der Alarmierung bis entlassen, vor Ort
 * ab dem Eintreffen, ohne Angabe, wer keine Zeitachse hat. Trägt niemand eine, ist „vor Ort“
 * unbekannt und nicht 0. Fehlt die Zahl, sagt `grund` warum: Die Zeitachse lädt, kam nicht, ist
 * nicht freigegeben, oder niemand hat eine.
 */
export function imEinsatzUndVorOrt(
  personal: readonly Pick<EinsatzPersonal, 'id' | 'beendet_at'>[] | undefined,
  perioden: readonly PersonPerioden[] | undefined,
  jetztMs: number,
  periodenZustand: AbrufZustand = 'daten',
): PersonenZahlen {
  if (periodenZustand === 'gesperrt') {
    return { imEinsatz: null, vorOrt: null, ohneAngabe: 0, grund: 'keineFreigabe' };
  }
  if (!personal) return { imEinsatz: null, vorOrt: null, ohneAngabe: 0 };
  const ende = kraefteBilanz(personal, [], perioden ?? null, jetztMs).find(
    (s) => s.art === 'ende',
  )!;
  if (!perioden) {
    const grund = periodenZustand === 'fehler' ? 'nichtGeladen' : 'laedt';
    return { imEinsatz: ende.wert, vorOrt: null, ohneAngabe: 0, grund };
  }
  const teil = (wort: string) => ende.teile?.find((t) => t.wort === wort)?.wert ?? 0;
  const ohneAngabe = teil('ohne Zeitachse');
  return ende.wert === 0 || ohneAngabe < ende.wert
    ? { imEinsatz: ende.wert, vorOrt: teil('vor Ort'), ohneAngabe }
    : { imEinsatz: ende.wert, vorOrt: null, ohneAngabe, grund: 'ohneZeitachse' };
}
