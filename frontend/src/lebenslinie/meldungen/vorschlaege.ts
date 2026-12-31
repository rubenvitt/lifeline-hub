import type { Meldung, NeueMeldung, ReportSuggestion } from '../../api/types';
import { alsBackendZeit, alsZeitpunkt } from '../../anzeige/zeitEingabe';
import { normalisiere } from '../../command-palette/fuzzy';
import type { StandardRufname } from '../../etb/standardRufname';
import {
  getHerkunftTeile,
  herkunftAbsender,
  type Herkunft,
} from '../../meldungen/maschinenHerkunft';

/**
 * Ungeprüfte Eingänge: Texte, die ein Fremdsystem schickt und die erst jemand als Meldung übernimmt. Am
 * Server heißen sie Vorschläge, am Schirm Eingänge.
 */

const STUNDE_MS = 3_600_000;
/** So lange hält der Server einen offen (`ABLAUF_STUNDEN` in `meldung/vorschlag.rs`). */
export const VERFALL_STUNDEN = 12;
/** So weit darf die Uhr der Quelle vorgehen. */
const VORLAUF_MS = 5 * 60_000;

const toMs = (utc: string): number => alsZeitpunkt(utc)?.valueOf() ?? NaN;

export const isAbgelaufen = ({ received_at }: ReportSuggestion, jetzt: Date): boolean =>
  jetzt.getTime() - toMs(received_at) >= VERFALL_STUNDEN * STUNDE_MS;

/**
 * Wann es geschah: nach der Quelle, solange deren Uhr stimmen kann. Ein Gerät ohne Uhrzeit nennt auch
 * das Jahr 2000, und die Meldung stünde damit falsch im Einsatztagebuch.
 */
export function zeitVon({ sent_at, received_at }: ReportSuggestion): string {
  if (!sent_at) return received_at;
  const alter = toMs(received_at) - toMs(sent_at);
  return alter >= -VORLAUF_MS && alter <= VERFALL_STUNDEN * STUNDE_MS ? sent_at : received_at;
}

/** Die Teile einer Herkunft in Worten. Den Namen wählt die Quelle: Er steht immer als Zitat da. */
export function describeHerkunft(h: Herkunft) {
  const { adapterName, wort, kennung, name, signiert } = getHerkunftTeile(h);
  return {
    /** Worüber es kam: „Mesh“. */
    weg: adapterName,
    wer: name ? `${wort} „${name}“` : `${wort} ${kennung}`,
    /** Nur neben einem Namen: Ohne ihn nennt sie schon `wer`. */
    kennung: name ? kennung : null,
    // Der Server prüft es nicht nach.
    signatur: signiert ? 'laut Quelle signiert' : 'nicht signiert',
  };
}

/** Was als Meldung hinausgeht: dasselbe, womit das Formular der alten Seite aufgeht. */
export const toNeueMeldung = (
  v: ReportSuggestion,
  eigeneStelle: StandardRufname | null,
  client_id: string,
): NeueMeldung => ({
  absender: herkunftAbsender(v.source),
  ...(eigeneStelle && { empfaenger: eigeneStelle.an }),
  inhalt: v.text.trim(),
  meldeweg: 'funk',
  meldungsart: 'sonstige',
  prioritaet: 'normal',
  richtung: 'intern',
  ereigniszeit: alsBackendZeit(alsZeitpunkt(zeitVon(v))!),
  bestaetigung_pflicht: false,
  client_id,
});

/**
 * Unter dieser Kennung wird ein nicht mehr offener neu erfasst. Sie ist auf jedem Gerät dieselbe: Tun es
 * zwei im selben Augenblick, nimmt der Server nur eine Meldung an. Die Nummer allein reicht nicht, der
 * Server vergibt eine gelöschte wieder.
 */
export const toErsatzClientId = ({ id, received_at }: ReportSuggestion): string =>
  `eingang-${id}-${received_at.replace(/\D/g, '')}`;

/** Was aus einem nicht mehr offenen wurde. */
export interface Verbleib {
  meldung: Meldung;
  /** Sonst kann sie es sein: dieselbe Quelle, aber Zeit oder Wortlaut sind anders. */
  isSicher: boolean;
}

/**
 * Sucht die Meldung, die aus dem Eingang wurde. Der Server sagt nur, dass er nicht mehr offen ist; er
 * schreibt der Meldung aber Quelle, Zeit und Wortlaut mit. Nur wenn alles davon passt, ist es sicher:
 * Dieselbe Quelle schickt denselben Text auch zweimal.
 */
export function findVerbleib(v: ReportSuggestion, meldungen: readonly Meldung[]): Verbleib | null {
  const { adapter, kennung } = getHerkunftTeile(v.source);
  const absender = herkunftAbsender(v.source);
  const text = v.text.trim();
  const zeiten = [zeitVon(v), v.sent_at, v.received_at].filter((z) => !!z).map((z) => toMs(z!));
  let moeglich: Meldung | undefined;
  for (const m of meldungen) {
    const h = m.maschinen_herkunft;
    // Ohne Herkunft: Jemand hat den verfallenen als neue Meldung erfasst.
    const isQuelle = h
      ? h.adapter === adapter && h.kennung === kennung
      : m.absender === absender && m.meldeweg === 'funk';
    if (!isQuelle) continue;
    const isZeit = zeiten.includes(toMs(m.ereigniszeit));
    const isText = m.inhalt.trim() === text;
    if (isZeit && isText) return { meldung: m, isSicher: true };
    if (h && (isZeit || isText)) moeglich ??= m;
  }
  return moeglich ? { meldung: moeglich, isSicher: false } : null;
}

/** So viele stehen höchstens vor den neuen Meldungen. */
export const VORNE_MAX = 3;

/**
 * Was von einer Flut dasteht: die ältesten, dazu `geoeffnet`, der zuletzt geöffnete. Zu seiner Zeile
 * geht der Fokus zurück, wenn die Akte zugeht.
 */
export const cutFlut = (
  liste: readonly ReportSuggestion[],
  geoeffnet: number | null,
): ReportSuggestion[] => liste.filter((v, i) => i < VORNE_MAX || v.id === geoeffnet);

export interface ZugangGruppe {
  zugang: NonNullable<ReportSuggestion['access']>;
  vorschlaege: ReportSuggestion[];
}

/** Von welchem Zugang mehrere dastehen: Eine Flut verwirft man am Stück. */
export function groupByZugang(vorschlaege: readonly ReportSuggestion[]): ZugangGruppe[] {
  const je = new Map<string, ZugangGruppe>();
  for (const v of vorschlaege) {
    if (!v.access) continue;
    const gruppe = je.get(v.access.id) ?? { zugang: v.access, vorschlaege: [] };
    gruppe.vorschlaege.push(v);
    je.set(v.access.id, gruppe);
  }
  return [...je.values()].filter((g) => g.vorschlaege.length > 1);
}

/** Ein kürzeres Wort trifft keine Kennung: „2“ soll nicht jede bringen, in der eine 2 steht. */
const KENNUNG_MIN = 4;

/** Sucht in Wortlaut, Absender und Quelle, jedes Wort muss vorkommen, wie bei den Meldungen. */
export function findVorschlaege(
  vorschlaege: readonly ReportSuggestion[],
  text: string,
): ReportSuggestion[] {
  const worte = normalisiere(text.trim()).split(/\s+/).filter(Boolean);
  return vorschlaege.filter((v) => {
    const { adapterName, name, kennung } = getHerkunftTeile(v.source);
    const ganz = normalisiere([v.text, name, adapterName].join(' '));
    return worte.every(
      (wort) =>
        ganz.includes(wort) || (wort.length >= KENNUNG_MIN && normalisiere(kennung).includes(wort)),
    );
  });
}
