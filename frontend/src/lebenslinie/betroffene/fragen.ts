import type { AbrufZustand } from '../../api/abrufZustand';
import { registrierAnzeige } from '../../api/einsatzPerson';
import type { Person } from '../../api/types';
import { nichtGeladen } from '../../offline/lagebildKuerzung';
import { istAbgeschlossen, istAngetroffen, lueckenVon } from '../../personen/personenBilanz';
import {
  filterPersonen,
  FILTER_OPTIONEN,
  SICHT_VORGABE,
  type PersonenFilter,
} from '../../personen/personenFilter';
import { SK_REIHE } from '../../personen/personMeta';
import { isVerbleibOffen, parsePersonenSicht } from '../../routing/deeplinks';
import { sichtungKurz } from '../bausteine/sichtungText';
import { toFrage, toGezaehlt, type Frage } from '../liste/frage';
import { matchText } from '../liste/suche';
import { getSichtungszahlen, type Sichtungszahlen } from './gruppen';

/** Die Frage nach allen, die noch niemand gesichtet hat; sonst ist ein Schlüssel die Kategorie. */
export const OHNE_SICHTUNG = 'ohne';

/** Was ein Link der alten Seite eingrenzt; die neue setzt davon nur „Abgeschlossene zeigen“. */
export interface Eingrenzung {
  filter: PersonenFilter;
  /** „Nur Lücken zeigen“: ohne Verbleib oder ohne Fundort; `verbleib` allein die ohne Verbleib. */
  luecken: 'verbleib' | 'alle' | null;
  isMitAbgeschlossenen: boolean;
}

/** Unter diesen Namen steht sie in der Adresse. */
export const EINGRENZUNG_ANGABEN = ['filter', 'luecken', 'f.verbleib'] as const;

export function readEingrenzung(params: URLSearchParams): Eingrenzung {
  const { filter = 'alle', abgeschlossen = false } = parsePersonenSicht(params);
  const verbleib = isVerbleibOffen(params) ? 'verbleib' : null;
  return {
    filter,
    luecken: verbleib ?? (params.get('luecken') === '1' ? 'alle' : null),
    isMitAbgeschlossenen: abgeschlossen,
  };
}

const matchesSichtung = (p: Person, sichtung: string): boolean =>
  istAngetroffen(p) &&
  (sichtung === OHNE_SICHTUNG ? !p.aktuelle_sichtung : p.aktuelle_sichtung === sichtung);

/** Sucht in Nummern, Name und Fundort. Nur ohne Netz geladen, fehlt der Fundort. */
function matchSuche(suche: string): (p: Person) => boolean {
  const match = matchText(suche);
  return (p) =>
    match(
      [registrierAnzeige(p.registrier_nr), p.pat_nummer, p.name, p.vorname, p.antreff_ort]
        .filter(Boolean)
        .join(' '),
      p.registrier_nr,
    );
}

interface Wahl {
  eingrenzung: Eingrenzung;
  /** `OHNE_SICHTUNG`, eine Kategorie oder `null`. */
  sichtung: string | null;
  suche: string;
}

export interface Liste {
  gezeigt: Person[];
  /** Alle, aus denen Filter und Suche wählen. */
  gesamt: number;
  /** Was ein Link eingrenzt, mit Zahl: „4 von 12: Verbleib offen“. */
  hinweis: string | null;
  /** Abgeschlossene, die zu Filter und Suche passen, auch wenn sie nicht gezeigt sind. */
  abgeschlossene: number;
  /** Die Zahlen der Leiste: Sie hängen weder an der Suche noch an dem, was ein Link eingrenzt. */
  zahlen: Sichtungszahlen;
  /** Steht der Fundort überall da? Ein Neustart ohne Netz bringt ihn nicht mit. */
  isFundortGeladen: boolean;
}

/** Woraus die Seite besteht, aus einer Antwort des Servers. */
export function buildListe(
  personen: readonly Person[],
  { eingrenzung: { filter, luecken, isMitAbgeschlossenen }, sichtung, suche }: Wahl,
): Liste {
  const alle = personen.filter((p) => !p.storniert_at);
  const sicht = { ...SICHT_VORGABE, filter, nurLuecken: luecken !== null, abgeschlossen: true };
  const isFundortGeladen = !alle.some((p) => nichtGeladen(p, 'antreff_ort'));
  const sucht = matchSuche(suche);

  const eingegrenzt = filterPersonen(alle, sicht).filter(
    (p) =>
      (luecken !== 'verbleib' || lueckenVon(p).verbleib) &&
      (sichtung === null || matchesSichtung(p, sichtung)),
  );
  const gefunden = eingegrenzt.filter(sucht);
  const isGezeigt = (p: Person) => isMitAbgeschlossenen || !istAbgeschlossen(p);
  const basis = alle.filter(isGezeigt);

  const worte = [
    filter !== 'alle' && FILTER_OPTIONEN.find((o) => o.wert === filter)?.label,
    luecken &&
      (luecken === 'verbleib'
        ? 'Verbleib offen'
        : isFundortGeladen
          ? 'Verbleib offen oder Fundort fehlt'
          : 'Verbleib offen, Fundort nicht geladen'),
  ].filter(Boolean);
  return {
    gezeigt: gefunden.filter(isGezeigt),
    gesamt: basis.length,
    hinweis:
      worte.length === 0
        ? null
        : `${eingegrenzt.filter(isGezeigt).length} von ${basis.length}: ${worte.join(', ')}`,
    abgeschlossene: gefunden.filter(istAbgeschlossen).length,
    zahlen: getSichtungszahlen(basis),
    isFundortGeladen,
  };
}

/** „nicht gesichtet“, „SK I“. */
export const frageText = (key: string): string =>
  key === OHNE_SICHTUNG ? 'nicht gesichtet' : sichtungKurz(key);

/** Die Leiste: wie viele je Sichtung. Fehlen die Zahlen, sagt jede warum, nie „0“. */
export function buildFragen(
  zahlen: Sichtungszahlen | null,
  zustand: AbrufZustand,
): Frage<string>[] {
  const kategorien = zahlen?.kategorien ?? SK_REIHE.map((kategorie) => ({ kategorie, zahl: null }));
  return [
    { key: OHNE_SICHTUNG, zahl: zahlen?.nichtGesichtet ?? null },
    ...kategorien.map(({ kategorie, zahl }) => ({ key: kategorie, zahl })),
  ].map(({ key, zahl }) => toFrage({ key, text: frageText(key) }, toGezaehlt(zahl, zustand)));
}
