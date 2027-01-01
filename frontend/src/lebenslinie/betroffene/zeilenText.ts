import { formatKalenderdatum } from '../../anzeige/kalenderdatum';
import { registrierAnzeige } from '../../api/einsatzPerson';
import type { Person } from '../../api/types';
import { NICHT_GELADEN, nichtGeladen } from '../../offline/lagebildKuerzung';
import { hatKoordinate } from '../../personen/koordinate';
import { istAngetroffen, lueckenVon, verbleibKlasse } from '../../personen/personenBilanz';
import { GESCHLECHT_KURZ } from '../../personen/personBefehl';
import { HILFSSTELLE } from './gruppen';

/** Das schreibt der Server in ein geschwärztes Pflichtfeld; die übrigen leert er. */
const GESCHWAERZT = '[geschwärzt]';

export interface Umfeld {
  /** Der Name einer Hilfsstelle; fehlt er, heißt sie nur so. */
  uhsName: (id: number) => string | undefined;
  /** Eine Zeit des Servers als Uhrzeit. */
  zeit: (utc: string) => string;
  /**
   * In diesem Einsatz ist schon jemand geschwärzt. Wer, sagt der Server nicht: Ein leeres Feld
   * kann dann leer oder geschwärzt sein.
   */
  hasGeschwaerztes: boolean;
}

export interface PersonText {
  name: string;
  /** „R-012, w ~41“. */
  angaben: string;
  zustand: string;
  /** Es steht kein Zustand da, sondern warum nicht. */
  isOhneZustand: boolean;
  /** Leer, wenn es nichts zu sagen gibt: Zu Vermissten fehlt kein Ort. */
  ort: string;
  isVerbleibOffen: boolean;
  isKontaminiert: boolean;
  /** „gesichtet 1816“. */
  seit: string;
}

const zeige = (wert: string) => (wert === GESCHWAERZT ? 'geschwärzt' : wert);

/** „Muster, Ida“. Name und Vorname sind je für sich geschwärzt oder leer. */
const buildName = ({ name, vorname }: Person, ohne: string): string =>
  [
    ...new Set([name, vorname].filter((t) => t != null && t.trim() !== '').map((t) => zeige(t!))),
  ].join(', ') || ohne;

function buildAngaben(p: Person): string {
  const alter = p.geburtsdatum
    ? formatKalenderdatum(p.geburtsdatum)
    : p.alter_geschaetzt != null
      ? `~${p.alter_geschaetzt}`
      : null;
  const wer = [p.geschlecht && GESCHLECHT_KURZ[p.geschlecht], alter].filter(Boolean).join(' ');
  return [registrierAnzeige(p.registrier_nr), wer].filter(Boolean).join(', ');
}

/** Was in einem leeren Feld steht: Ohne Beleg behauptet es nicht, es sei nichts bekannt. */
const fehlt = (was: string, { hasGeschwaerztes }: Umfeld) =>
  `${was} fehlt${hasGeschwaerztes ? ' oder geschwärzt' : ''}`;

function buildZustand(p: Person, umfeld: Umfeld): Pick<PersonText, 'zustand' | 'isOhneZustand'> {
  const ohne = (zustand: string) => ({ zustand, isOhneZustand: true });
  if (nichtGeladen(p, 'zustand')) return ohne(`Zustand ${NICHT_GELADEN}`);
  if (p.zustand === GESCHWAERZT) return ohne('Zustand geschwärzt');
  if (p.zustand?.trim()) return { zustand: p.zustand, isOhneZustand: false };
  return ohne(umfeld.hasGeschwaerztes ? fehlt('Zustand', umfeld) : 'kein Zustand eingetragen');
}

function buildFundort(p: Person, umfeld: Umfeld): string {
  if (nichtGeladen(p, 'antreff_ort')) return `Fundort ${NICHT_GELADEN}`;
  if (p.antreff_ort?.trim()) return `Fundort ${zeige(p.antreff_ort)}`;
  if (hatKoordinate(p)) return 'Fundort auf der Karte';
  return istAngetroffen(p) ? fehlt('Fundort', umfeld) : '';
}

/** Wo jemand jetzt ist: der Verbleib, sonst die Hilfsstelle, sonst der Fundort. */
function buildOrt(p: Person, umfeld: Umfeld): string {
  const ziel = p.aktuelles_verbleib_ziel ? zeige(p.aktuelles_verbleib_ziel) : null;
  const nach = ziel ? ` nach ${ziel}` : '';
  switch (verbleibKlasse(p)) {
    case 'unterwegs':
      return `unterwegs${nach}`;
    case 'transport':
      return `Transport${nach}${p.aktueller_verbleib_status === 'angemeldet' ? ' angemeldet' : ''}`;
    case 'notunterkunft':
      return ziel ? `Notunterkunft ${ziel}` : 'Notunterkunft';
    case 'entlassung':
      return 'entlassen';
    case 'vor_ort':
      return 'bleibt vor Ort';
    case 'verstorben':
      return 'Verbleib des Leichnams';
    case 'uhs':
      return umfeld.uhsName(p.aktuelle_uhs_id!) ?? HILFSSTELLE;
    case 'offen':
      return buildFundort(p, umfeld);
  }
}

function buildSeit(p: Person, { zeit }: Umfeld): string {
  if (p.status === 'vermisst')
    return p.vermisst_seit ? `seit ${zeit(p.vermisst_seit)}` : `gemeldet ${zeit(p.erfasst_at)}`;
  return p.aktuelle_sichtung_at
    ? `gesichtet ${zeit(p.aktuelle_sichtung_at)}`
    : `erfasst ${zeit(p.erfasst_at)}`;
}

/** Was in der Zeile einer Person steht, alles aus der Liste: Ihre Akte lädt dafür niemand. */
export function buildPersonText(p: Person, umfeld: Umfeld): PersonText {
  return {
    name: buildName(p, umfeld.hasGeschwaerztes ? 'Unbekannt oder geschwärzt' : 'Unbekannt'),
    angaben: buildAngaben(p),
    ...buildZustand(p, umfeld),
    ort: buildOrt(p, umfeld),
    isVerbleibOffen: lueckenVon(p).verbleib,
    isKontaminiert: p.kontamination === true,
    seit: buildSeit(p, umfeld),
  };
}
