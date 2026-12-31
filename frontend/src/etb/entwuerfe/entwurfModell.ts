import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { EtbEintragAnzeige, EtbTyp, MeldeWeg } from '../../api/types';
import type { MetadatenWerte } from '../schnellerfassungModell';

dayjs.extend(utc);

/** Was am Eintrag stand, als jemand „Berichtigen“ wählte: Nur Geändertes geht hinaus. */
type Original = Pick<EtbEntwurf, 'inhalt' | 'von' | 'an' | 'meldeweg'>;

/** Welchen Eintrag eine Berichtigung berichtigt. */
interface Bezug {
  id: number;
  laufende_nummer: number;
  original: Original;
}

/** Eine Datei des Entwurfs, die schon beim Server liegt, unter ihrer Nummer dort. */
export interface HochgeladeneDatei extends Pick<File, 'name' | 'size' | 'lastModified'> {
  anhang_id: number;
}

/** Serialisierbarer Entwurf, wie er in IndexedDB liegt. `ereigniszeit` ist ISO-String. */
export interface EtbEntwurf {
  id: string;
  /** Wer den Entwurf geschrieben hat (LFH-767): nur diese Person sieht ihn. */
  benutzer_id: number;
  /** Speicherkennung der Instanz, an der er entstand (LLH-2205, ADR-0128): `benutzer_id` allein
   *  ist nur je Datenbank eindeutig. Fehlt bei Entwürfen von vor LLH-2205 (Altbestand). */
  instanz?: string;
  einsatz_id: number;
  inhalt: string;
  typ: EtbTyp;
  von?: string;
  an?: string;
  meldeweg?: MeldeWeg;
  veranlassung?: string;
  ereigniszeit?: string;
  /**
   * Handwahl des Schalters „Auch in den Meldungseingang“ (LLH-1037, Change
   * `kwc2yszv-etb-neuentwurf` D4), dreiwertig: `true` = von Hand aus, `false` = von Hand an,
   * fehlt = Vorgabe (`auchInMeldungseingang` in `standardRufname.ts`). Der Schlüssel bleibt, kein
   * Versionssprung (`offline/AGENTS.md`); ein alter Entwurf mit `true` bleibt „aus“.
   */
  nur_protokollieren?: boolean;
  /**
   * Berichtigt der Entwurf einen Eintrag? Nur die Schreibzeile der Lebenslinie schreibt und zeigt
   * solche; `typ` ist dann `berichtigung`. Fehlt bei älteren Entwürfen, wie auch alle Felder danach.
   */
  berichtigt?: Bezug | null;
  /** Liegt er beiseite, seit wann; `wartet`: Er kommt nach dem Senden von selbst zurück. */
  beiseite?: { seit: string; wartet: boolean } | null;
  /** Die Namen aller seiner Dateien. Sie selbst liegen nur im Speicher der Seite. */
  datei_namen?: string[];
  /**
   * Welche davon schon oben sind. Mit denselben Nummern gesendet, erkennt der Server nach einem Neuladen
   * denselben Eintrag wieder (`ist_derselbe_eintrag` in `crates/lifeline-einsatz/src/etb/repo.rs`).
   */
  hochgeladen?: HochgeladeneDatei[];
  /** Aus ihm steht schon ein Eintrag im ETB, mit anderem Inhalt (409). Noch einmal gesendet, sind es zwei. */
  schon_im_etb?: boolean;
  /**
   * Wechselt mit jeder Änderung an Wortlaut und Angaben, zufällig. Entfernt wird nur die Fassung, die
   * jemand sah (`isGesehen` in `entwurfStore.ts`). Fehlt an älteren Entwürfen.
   */
  fassung?: string;
  erstellt_at: string;
  geaendert_at: string;
}

/**
 * Zustand am Entwurf, neben Wortlaut und Angaben. Er wird für sich gespeichert (`patchZustand` in
 * `entwurfStore.ts`), damit ein zweites Fenster mit älterem Wortlaut ihn ändern kann, ohne diesen
 * zurückzuschreiben.
 */
export const ZUSTANDSFELDER = ['beiseite', 'datei_namen', 'hochgeladen'] as const;
export type EntwurfZustand = Pick<EtbEntwurf, (typeof ZUSTANDSFELDER)[number]>;

/** Compose-Werte, wie die Schnellerfassung sie intern hält (mit dayjs). */
export interface EntwurfWerte {
  inhalt: string;
  typ: EtbTyp;
  metadaten: MetadatenWerte;
  /**
   * Handwahl „Auch in den Meldungseingang“, dreiwertig wie {@link EtbEntwurf.nur_protokollieren}.
   * Kein Inhalt: zählt nicht für {@link istLeer}.
   */
  nurProtokollieren?: boolean;
}

export function zuWerte(e: EtbEntwurf): EntwurfWerte {
  return {
    inhalt: e.inhalt,
    typ: e.typ,
    metadaten: {
      von: e.von,
      an: e.an,
      meldeweg: e.meldeweg,
      veranlassung: e.veranlassung,
      ereigniszeit: e.ereigniszeit ? dayjs.utc(e.ereigniszeit) : undefined,
    },
    nurProtokollieren: e.nur_protokollieren,
  };
}

type EntwurfPatch = Pick<
  EtbEntwurf,
  | 'inhalt'
  | 'typ'
  | 'von'
  | 'an'
  | 'meldeweg'
  | 'veranlassung'
  | 'ereigniszeit'
  | 'nur_protokollieren'
>;

export function werteZuPatch(w: EntwurfWerte): EntwurfPatch {
  const m = w.metadaten;
  return {
    inhalt: w.inhalt,
    typ: w.typ,
    von: m.von || undefined,
    an: m.an || undefined,
    meldeweg: m.meldeweg || undefined,
    veranlassung: m.veranlassung || undefined,
    ereigniszeit: m.ereigniszeit ? m.ereigniszeit.utc().toISOString() : undefined,
    nur_protokollieren: w.nurProtokollieren,
  };
}

const LABEL_MAX = 30;

export function entwurfLabel(e: EtbEntwurf): string {
  const ersteZeile = e.inhalt
    .split('\n')
    .map((z) => z.trim())
    .find((z) => z.length > 0);
  if (!ersteZeile) return 'Neuer Eintrag';
  return ersteZeile.length > LABEL_MAX ? `${ersteZeile.slice(0, LABEL_MAX)} …` : ersteZeile;
}

export function istLeer(w: EntwurfWerte): boolean {
  const m = w.metadaten;
  const hatMeta = Boolean(m.von || m.an || m.meldeweg || m.veranlassung || m.ereigniszeit);
  return w.inhalt.trim() === '' && !hatMeta;
}

/** Trägt der Entwurf etwas? Eine Berichtigung immer, auch wenn ihr Text gerade leer ist. */
export const isBegonnen = (e: EtbEntwurf): boolean => Boolean(e.berichtigt) || !istLeer(zuWerte(e));

/** Bleibt er gespeichert? Auch ohne Text, solange eine Datei an ihm hängt oder ihm fehlt. */
export const isBehaltenswert = (e: EtbEntwurf): boolean =>
  isBegonnen(e) || Boolean(e.datei_namen?.length);

const describeFehlt = (namen: readonly string[]) => (namen.length === 1 ? 'fehlt' : 'fehlen');
/** Der Satz zu Dateien, die der Entwurf nach dem Neuladen nicht mehr hat, für beide Erfassungen. */
export const describeFehlende = (namen: readonly string[]): string =>
  `Nach dem Neuladen ${describeFehlt(namen)}: ${namen.join(', ')}`;
/** Und warum er so nicht hinausgeht. `nicht`: „Nicht eingetragen“ oder „Nicht erfasst“. */
export const describeDateiHalt = (nicht: string, namen: readonly string[]): string =>
  `${nicht}: ${namen.join(', ')} ${describeFehlt(namen)}`;

/**
 * Der Entwurf einer Berichtigung: Wortlaut, Von, An und Weg des Eintrags. Zeit und Veranlassung
 * gehören zum neuen Eintrag und beginnen leer, wie in der `Schnellerfassung`.
 */
export function buildBerichtigung(
  e: Pick<EtbEintragAnzeige, 'id' | 'lfd_nr' | 'inhalt' | 'von' | 'an' | 'meldeweg'>,
) {
  const original: Original = {
    inhalt: e.inhalt,
    von: e.von ?? undefined,
    an: e.an ?? undefined,
    meldeweg: e.meldeweg ?? undefined,
  };
  return {
    ...original,
    typ: 'berichtigung' as const,
    berichtigt: { id: e.id, laufende_nummer: e.lfd_nr, original },
  };
}

/** Eine Berichtigung, an der noch nichts anders ist als am Eintrag. Dateien zählt der Aufrufer. */
export function isUnveraendert(e: EtbEntwurf): boolean {
  if (!e.berichtigt) return false;
  const { original } = e.berichtigt;
  return (
    e.inhalt.trim() === original.inhalt.trim() &&
    (['von', 'an', 'meldeweg'] as const).every((f) => (e[f] || '') === (original[f] || '')) &&
    !e.veranlassung &&
    !e.ereigniszeit
  );
}

/** Welche `gemerkt`en Namen unter den gewählten fehlen. Gleiche Namen zählen einzeln (`image.jpg`). */
export function findVermisste(gemerkt: readonly string[] = [], gewaehlt: readonly string[]) {
  const da = [...gewaehlt];
  return gemerkt.filter((name) => {
    const i = da.indexOf(name);
    if (i >= 0) da.splice(i, 1);
    return i < 0;
  });
}
