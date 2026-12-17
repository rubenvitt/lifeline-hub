import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { vorText } from '../../anzeige/dauer';
import { spiegelGrund } from '../../components/nurAnsicht';
import type {
  AbgelehnterAntragAnzeige,
  EinsatzSpiegelAnzeige,
  SpiegelAntragAnzeige,
} from '../../api/types';
import type { PersonEintragAktion } from '../../offline/personEintrag';
import { ANLIEGEN_LABEL } from '../../infotelefon/labels';
import { TYP_LABEL } from '../../pages/schaeden/schadenHelfer';
import { vormerkungText } from '../../personen/personEintragSpeichern';
import {
  betreuungsstellePfad,
  bereitstellungsraumDetailPfad,
  etbPfad,
  evakuierungsbezirkPfad,
  infotelefonPfad,
  meldungenPfad,
  personDetailPfad,
  personenPfad,
  schaedenPfad,
  verpflegungAusgabePfad,
} from '../../routing/deeplinks';

dayjs.extend(utc);

/**
 * Wortlaut und Ziele des Hinweisbands am Spiegel (LLH-1492, Spec `einsatz-spiegel`, „Der Spiegel
 * zeigt seine Herkunft und seinen Stand“, und `spiegel-antraege`). Rein, für die Tests exportiert.
 */

/**
 * Ab diesem Abstand zum letzten Abgleich steht „keine Verbindung seit …“. Die Spec nennt das
 * Dreifache des Takts; den Takt (`LIFELINE_INSTANZ_SPIEGEL_SEKUNDEN`, Vorgabe 5 s) kennt der Client
 * nicht, und der Kopf frischt nur mit Live-Ereignissen und dem Abruf des Bands
 * ({@link SPIEGEL_KOPF_ABRUF_MS}) auf. Eine Minute liegt über beidem.
 */
export const KEINE_VERBINDUNG_AB_MS = 60_000;

/** Abstand, in dem das Band den Einsatzkopf am Spiegel neu holt: Abgleiche ohne neue Zeile
 *  melden kein Live-Ereignis, der letzte Abgleich bliebe sonst stehen. */
export const SPIEGEL_KOPF_ABRUF_MS = 30_000;

/** Kopf des Bands: „Spiegel von ELW 1“, bei einem eingespielten Archiv „Aus dem Archiv“
 *  (LLH-1494). */
export function spiegelTitel(s: Pick<EinsatzSpiegelAnzeige, 'gegenstelle' | 'archiv_bis'>): string {
  return spiegelGrund(s);
}

/**
 * Stand des Abgleichs: bis wann ein eingespieltes Archiv bleibt, beendet (Widerruf), noch keiner,
 * zu alt oder der letzte. `zeit` formatiert
 * den Zeitpunkt in der Anzeigekonvention; `aktiv` heißt, der Einsatz ist aktiv (nur dann gilt der
 * kurze Takt, und ein Ausbleiben ist eine Störung).
 */
export function spiegelStand(
  s: Pick<EinsatzSpiegelAnzeige, 'beendet' | 'letzter_abgleich_at' | 'archiv_bis'>,
  aktiv: boolean,
  jetzt: number,
  zeit: (wert: string) => string,
): { text: string; gestoert: boolean } {
  // Ein eingespieltes Archiv bleibt bis zu seinem Abräumen (LLH-1494).
  if (s.archiv_bis) return { text: `bis ${zeit(s.archiv_bis)}`, gestoert: false };
  if (s.beendet) return { text: 'Abgleich beendet', gestoert: false };
  const letzter = s.letzter_abgleich_at;
  if (!letzter) return { text: 'noch kein Abgleich', gestoert: aktiv };
  const vor = vorText(letzter, jetzt);
  const alt = jetzt - dayjs.utc(letzter).valueOf() > KEINE_VERBINDUNG_AB_MS;
  if (aktiv && alt) {
    return { text: `keine Verbindung seit ${vor.replace(/^vor /, '')}`, gestoert: true };
  }
  return { text: `Abgleich ${zeit(letzter)}`, gestoert: false };
}

/** Zähler der eigenen Anträge: „2 ausstehend · 1 abgelehnt“; leer ohne Anträge. */
export function antragZaehler(
  s: Pick<EinsatzSpiegelAnzeige, 'antraege_ausstehend' | 'antraege_abgelehnt'>,
): string[] {
  const teile: string[] = [];
  if (s.antraege_ausstehend > 0) {
    teile.push(
      `${s.antraege_ausstehend} ${s.antraege_ausstehend === 1 ? 'Antrag' : 'Anträge'} ausstehend`,
    );
  }
  if (s.antraege_abgelehnt > 0) teile.push(`${s.antraege_abgelehnt} abgelehnt`);
  return teile;
}

/** Eigene Änderungen aus der Zeit vor dem Führungswechsel, die der neue Führer nicht kannte
 *  (Bruchstelle, LLH-1641); ohne solche nichts. */
export function bruchText(s: Pick<EinsatzSpiegelAnzeige, 'bruchstelle'>): string | null {
  if (!s.bruchstelle) return null;
  return `${s.bruchstelle} ${s.bruchstelle === 1 ? 'Änderung' : 'Änderungen'} nicht übernommen`;
}

/**
 * Marke am Zähler der Bruchstelle (LLH-2486): Die Nachbereitung ist vorbei, und nur die offenen
 * Erfassungen halten den Spiegel noch. Nach dem Nachreichen oder Verwerfen der letzten räumt die
 * Instanz ihn ab. Ohne offene Erfassung, ohne Nachbereitung, an einem beendeten Spiegel
 * (Widerruf, er bleibt ohnehin) und an einem eingespielten Archiv nichts. `jetzt` nach der
 * Serveruhr (`useMinutenTakt`).
 */
export function nachbereitungVorbei(
  s: Pick<EinsatzSpiegelAnzeige, 'bruchstelle' | 'beendet' | 'archiv_bis'>,
  nachbereitungBis: string | null | undefined,
  jetzt: number,
): boolean {
  if (!s.bruchstelle || s.beendet || s.archiv_bis || !nachbereitungBis) return false;
  const bis = dayjs.utc(nachbereitungBis);
  return bis.isValid() && jetzt >= bis.valueOf();
}

/** Was beantragt wurde, als Wort; Arten wie in der Warteschlange. */
const ART_WORT: Readonly<Record<string, string>> = {
  etb: 'ETB-Eintrag',
  meldung: 'Meldung',
  person: 'Person',
  sichtung: 'Sichtung',
  anlass: 'Anlass',
  verbleib: 'Verbleib',
  notiz: 'Notiz',
  transport: 'Transport',
  massnahme: 'Maßnahme',
  verletzung: 'Verletzung',
  stand: 'Standmeldung',
  belegung: 'Belegungsmeldung',
  registrierung: 'Registrierung',
  abmeldung: 'Abmeldung',
  eintreffen: 'Eintreffen',
  ausgabe: 'Verpflegungsausgabe',
  schaden: 'Schaden',
  anruf: 'Anruf',
};

export function antragArtWort(art: string): string {
  return ART_WORT[art] ?? art;
}

export const ANTRAG_ZUSTAND_WORT: Readonly<Record<string, string>> = {
  ausstehend: 'ausstehend',
  zugestellt: 'zugestellt',
  // Übernommen, die Zeile ist aber noch nicht im Spiegel.
  uebernommen: 'übernommen',
  abgelehnt: 'abgelehnt',
};

/** Längster Auszug eines Freitexts in der Liste. */
const AUSZUG_MAX = 80;

function zeichenkette(daten: unknown, feld: string): string | null {
  const wert =
    daten != null && typeof daten === 'object' ? (daten as Record<string, unknown>)[feld] : null;
  return typeof wert === 'string' && wert.trim() !== '' ? wert.trim() : null;
}

function zahl(daten: unknown, feld: string): number | null {
  const wert =
    daten != null && typeof daten === 'object' ? (daten as Record<string, unknown>)[feld] : null;
  return typeof wert === 'number' ? wert : null;
}

function personenAnzahl(n: number): string {
  return n === 1 ? '1 Person' : `${n} Personen`;
}

function auszug(text: string, voll = false): string {
  const eineZeile = text.replace(/\s+/g, ' ');
  return !voll && eineZeile.length > AUSZUG_MAX ? `${eineZeile.slice(0, AUSZUG_MAX)} …` : eineZeile;
}

/**
 * Die erfassten Daten in einer Zeile, soweit sie ohne Kennungen der führenden Instanz lesbar sind:
 * Wortlaut bei ETB, Meldung und Notiz, Name bei einer Person, Zahlen bei Meldungen und Ausgaben.
 * Leer, wenn nichts Lesbares da ist. `voll` kürzt Freitexte nicht (LLH-1648: Karte und Kopie
 * eines abgelehnten Antrags nach der Verwahrung).
 */
export function antragDatenText(
  a: Pick<SpiegelAntragAnzeige, 'art' | 'daten'>,
  { voll = false }: { voll?: boolean } = {},
): string {
  const d = a.daten;
  switch (a.art) {
    case 'etb':
    case 'meldung': {
      const von = zeichenkette(d, a.art === 'etb' ? 'von' : 'absender');
      const inhalt = zeichenkette(d, 'inhalt');
      return [von, inhalt ? auszug(inhalt, voll) : null].filter(Boolean).join(': ');
    }
    case 'notiz':
      return auszug(zeichenkette(d, 'text') ?? '', voll);
    case 'person':
      return [zeichenkette(d, 'name'), zeichenkette(d, 'vorname')].filter(Boolean).join(', ');
    case 'stand': {
      const n = zahl(d, 'evakuiert');
      return n == null ? '' : `${n} evakuiert`;
    }
    case 'belegung': {
      const n = zahl(d, 'belegt');
      return n == null ? '' : `${n} untergebracht`;
    }
    case 'ausgabe': {
      const n = zahl(d, 'menge');
      return n == null ? '' : `${n} EP`;
    }
    case 'sichtung':
    case 'anlass':
    case 'verbleib':
    case 'transport':
    case 'massnahme':
    case 'verletzung':
      // Derselbe Wortlaut wie „Offline vorgemerkt“ am Patientenkopf. Die Daten gingen ungeprüft
      // in den Antrag: was sich nicht lesen lässt, ergibt nichts statt eines Fehlers.
      try {
        const text = vormerkungText({
          art: a.art,
          person_id: 0,
          bezeichnung: '',
          daten: d,
        } as unknown as PersonEintragAktion);
        return text.includes('undefined') ? '' : text;
      } catch {
        return '';
      }
    case 'registrierung': {
      const liste = (d as unknown as { personen?: unknown } | null)?.personen;
      const personen: unknown[] = Array.isArray(liste) ? liste : [];
      const namen = personen
        .map((p) =>
          [zeichenkette(p, 'name'), zeichenkette(p, 'vorname')].filter(Boolean).join(', '),
        )
        .filter(Boolean);
      return personen.length === 0
        ? ''
        : [personenAnzahl(personen.length), namen.join('; ')].filter(Boolean).join(': ');
    }
    case 'abmeldung': {
      // Haushalt und Personen tragen fremde Kennungen: nur, was abgemeldet wird.
      if (
        d != null &&
        typeof d === 'object' &&
        (d as { haushalt_id?: unknown }).haushalt_id != null
      )
        return 'Haushalt';
      const ids = (d as { person_ids?: unknown } | null)?.person_ids;
      return Array.isArray(ids) && ids.length > 0 ? personenAnzahl(ids.length) : '';
    }
    case 'schaden': {
      // LLH-2495: Typ und Ort wie an der Schadenseite; ein unbekannter Typ ergibt nichts.
      const typ = zeichenkette(d, 'typ');
      const wort = typ != null ? (TYP_LABEL as Record<string, string>)[typ] : undefined;
      if (!wort) return '';
      const ort = zeichenkette(d, 'ort');
      return ort ? `${wort} · ${ort}` : wort;
    }
    case 'eintreffen':
      return d != null && typeof d === 'object' && (d as { unangemeldet?: unknown }).unangemeldet
        ? 'unangemeldete Kraft'
        : 'Kraft';
    case 'anruf': {
      // LLH-2494: Anliegen und Notiz; Name und Rückrufnummer des Anrufers nicht ins Band.
      const anliegen = zeichenkette(d, 'anliegen');
      const wort =
        anliegen != null && Object.prototype.hasOwnProperty.call(ANLIEGEN_LABEL, anliegen)
          ? ANLIEGEN_LABEL[anliegen as keyof typeof ANLIEGEN_LABEL]
          : null;
      if (wort == null) return '';
      const notiz = zeichenkette(d, 'notiz');
      return [wort, notiz ? auszug(notiz, voll) : null].filter(Boolean).join(': ');
    }
    default:
      return '';
  }
}

function zielZahl(ziel: unknown, name: string): number | null {
  const wert =
    ziel != null && typeof ziel === 'object' ? (ziel as Record<string, unknown>)[name] : null;
  if (typeof wert === 'number') return wert;
  if (typeof wert === 'string' && /^\d+$/.test(wert)) return Number(wert);
  return null;
}

/**
 * Wo die Erfassung neu beginnt („Neu erfassen“): die Seite, an der sie entstand, mit dem Ziel aus
 * `ziel` (lokale Kennungen). `null`, wenn das Ziel fehlt.
 */
export function antragErfassungsort(
  einsatzId: number,
  a: Pick<SpiegelAntragAnzeige, 'art' | 'ziel'>,
): string | null {
  switch (a.art) {
    case 'etb':
      return etbPfad(einsatzId, { neu: true });
    case 'meldung':
      return meldungenPfad(einsatzId);
    case 'person':
      return personenPfad(einsatzId, { neu: true });
    case 'sichtung':
    case 'anlass':
    case 'verbleib':
    case 'notiz':
    case 'transport':
    case 'massnahme':
    case 'verletzung': {
      const pid = zielZahl(a.ziel, 'pid');
      return pid == null ? null : personDetailPfad(einsatzId, pid);
    }
    case 'stand': {
      const bid = zielZahl(a.ziel, 'bid');
      return bid == null ? null : evakuierungsbezirkPfad(einsatzId, bid);
    }
    case 'belegung':
    case 'registrierung':
    case 'abmeldung': {
      const sid = zielZahl(a.ziel, 'sid');
      return sid == null ? null : betreuungsstellePfad(einsatzId, sid);
    }
    case 'eintreffen': {
      const bid = zielZahl(a.ziel, 'bid');
      return bid == null ? null : bereitstellungsraumDetailPfad(einsatzId, bid);
    }
    case 'schaden':
      return schaedenPfad(einsatzId, { neu: true });
    case 'ausgabe': {
      const zid = zielZahl(a.ziel, 'zid');
      return zid == null ? null : verpflegungAusgabePfad(einsatzId, zid);
    }
    case 'anruf':
      return infotelefonPfad(einsatzId, { neu: true });
    default:
      return null;
  }
}

/** Einsatz eines abgelehnten Antrags nach der Verwahrung (LLH-1648): Nummer und Stichwort. */
export function antragEinsatzText(
  a: Pick<AbgelehnterAntragAnzeige, 'einsatz_id' | 'einsatznummer' | 'stichwort'>,
): string {
  const teile = [a.einsatznummer, a.stichwort].filter(Boolean);
  return teile.length > 0 ? teile.join(' · ') : `#${a.einsatz_id}`;
}

/**
 * Was „Kopieren“ an einem abgelehnten Antrag in die Zwischenablage legt (LLH-1648): Art, Einsatz,
 * Erfassungszeit, die lesbaren Daten ungekürzt und der Grund, je eine Zeile. `zeit` formatiert in
 * der Anzeigezone.
 */
export function antragKopierText(
  a: AbgelehnterAntragAnzeige,
  zeit: (utc: string) => string,
): string {
  const daten = antragDatenText(a, { voll: true });
  return [
    `Antrag: ${antragArtWort(a.art)}`,
    `Einsatz: ${antragEinsatzText(a)}`,
    `Erfasst: ${zeit(a.erfasst_at)}`,
    ...(daten ? [`Daten: ${daten}`] : []),
    ...(a.grund ? [`Grund: ${a.grund}`] : []),
  ].join('\n');
}
