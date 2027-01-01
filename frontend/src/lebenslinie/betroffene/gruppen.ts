import type { Person } from '../../api/types';
import {
  istAngetroffen,
  verbleibKlasse,
  verbleibLabel,
  type VerbleibKlasse,
} from '../../personen/personenBilanz';
import { SK_REIHE } from '../../personen/personMeta';
import { findSichtung, sichtungKurz, sichtungWort } from '../bausteine/sichtungText';

/** Wie die Liste ihre Personen zusammenstellt. */
export type Gliederung = 'ohne' | 'sichtung' | 'ort';

type SichtungFelder = Pick<Person, 'aktuelle_sichtung'>;
type Gezaehlte = SichtungFelder & Pick<Person, 'status' | 'storniert_at'>;

/** „SK I, akut“, „Tot“. */
function sichtungTitel(kategorie: string): string {
  if (!findSichtung(kategorie)) return `Sichtung „${kategorie}“`;
  const kurz = sichtungKurz(kategorie);
  return [kurz[0].toUpperCase() + kurz.slice(1), sichtungWort(kategorie)]
    .filter(Boolean)
    .join(', ');
}

export interface Sichtungszahlen {
  nichtGesichtet: number;
  /** Die Reihe, wie an der Aufnahme gesprochen, dahinter, was hier niemand kennt. */
  kategorien: { kategorie: string; zahl: number }[];
}

/**
 * Wie viele Angetroffene je Kategorie. Vermisste und Abgemeldete hat niemand zu sichten, sie
 * zählen nirgends mit. Eine unbekannte Kategorie ist gesichtet und steht mit ihrem eigenen Wort da.
 */
export function getSichtungszahlen(personen: readonly Gezaehlte[]): Sichtungszahlen {
  const je = new Map<string, number>(SK_REIHE.map((k) => [k, 0]));
  let nichtGesichtet = 0;
  for (const p of personen) {
    if (p.storniert_at || !istAngetroffen(p)) continue;
    if (!p.aktuelle_sichtung) nichtGesichtet++;
    else je.set(p.aktuelle_sichtung, (je.get(p.aktuelle_sichtung) ?? 0) + 1);
  }
  return { nichtGesichtet, kategorien: [...je].map(([kategorie, zahl]) => ({ kategorie, zahl })) };
}

export interface Gruppe {
  key: string;
  titel: string;
  personen: Person[];
}

/** Ohne das Recht an den Hilfsstellen, oder solange ihre Liste fehlt. */
export const HILFSSTELLE = 'Hilfsstelle';
/** Die Gruppe, auf die zuerst jemand sehen muss; sie wächst auch beim Zielen (`GehalteneZeilen`). */
export const ZUERST: Record<Gliederung, string> = { ohne: '', sichtung: 'ohne', ort: 'offen' };

/** Der Verbleib in der Folge der Liste; offen ist er zuerst, die Hilfsstellen stehen dazwischen. */
const VERBLEIB_REIHE: readonly Exclude<VerbleibKlasse, 'uhs' | 'offen'>[] = [
  'unterwegs',
  'transport',
  'notunterkunft',
  'vor_ort',
  'entlassung',
  'verstorben',
];

interface Platz {
  key: string;
  titel: string;
  rang: number;
}
/** Wer nicht angetroffen ist, steht in jeder Gliederung hinten, für sich. */
const NICHT_ANGETROFFEN: Record<string, Platz> = {
  vermisst: { key: 'vermisst', titel: 'Vermisst', rang: 100 },
  abgemeldet: { key: 'abgemeldet', titel: 'Abgemeldet', rang: 101 },
};

/** 0 ohne Sichtung, dann die Reihe, dann was hier niemand kennt. */
function sichtungRang({ aktuelle_sichtung: k }: SichtungFelder): number {
  if (!k) return 0;
  const i = SK_REIHE.indexOf(k);
  return i < 0 ? SK_REIHE.length + 1 : i + 1;
}

function findSichtungPlatz(p: Person): Platz {
  const k = p.aktuelle_sichtung;
  const rang = sichtungRang(p);
  return k
    ? { key: k, titel: sichtungTitel(k), rang }
    : { key: 'ohne', titel: 'Nicht gesichtet', rang };
}

function findOrtPlatz(p: Person, uhsName: (id: number) => string | undefined): Platz {
  const klasse = verbleibKlasse(p);
  if (klasse === 'offen') return { key: 'offen', titel: 'Verbleib offen', rang: 0 };
  if (klasse === 'uhs') {
    const name = uhsName(p.aktuelle_uhs_id!);
    return name
      ? { key: `uhs-${p.aktuelle_uhs_id}`, titel: name, rang: 1 }
      : { key: 'uhs', titel: HILFSSTELLE, rang: 2 };
  }
  const wort = verbleibLabel(klasse);
  return {
    key: klasse,
    titel: wort[0].toUpperCase() + wort.slice(1),
    rang: 3 + VERBLEIB_REIHE.indexOf(klasse),
  };
}

/** Wer am längsten wartet, steht oben: nach der Sichtung, ohne sie nach der Aufnahme. */
const compareAelteste = (a: Person, b: Person): number =>
  (a.aktuelle_sichtung_at ?? a.erfasst_at).localeCompare(b.aktuelle_sichtung_at ?? b.erfasst_at) ||
  a.registrier_nr - b.registrier_nr;

/** Die Liste in Gruppen; eine leere fehlt. Stornierte gehören in keine. */
export function buildGruppen(
  personen: readonly Person[],
  gliederung: Gliederung,
  uhsName: (id: number) => string | undefined = () => undefined,
): Gruppe[] {
  const alle = personen.filter((p) => !p.storniert_at);
  if (gliederung === 'ohne')
    return alle.length === 0
      ? []
      : [
          {
            key: 'alle',
            titel: 'Betroffene',
            personen: alle.sort((a, b) => a.registrier_nr - b.registrier_nr),
          },
        ];
  const je = new Map<string, Platz & { personen: Person[] }>();
  for (const p of alle) {
    const platz = istAngetroffen(p)
      ? gliederung === 'sichtung'
        ? findSichtungPlatz(p)
        : findOrtPlatz(p, uhsName)
      : (NICHT_ANGETROFFEN[p.status] ?? { key: p.status, titel: p.status, rang: 102 });
    const gruppe = je.get(platz.key) ?? { ...platz, personen: [] };
    gruppe.personen.push(p);
    je.set(platz.key, gruppe);
  }
  const compare = (a: Person, b: Person) =>
    (gliederung === 'ort' ? sichtungRang(a) - sichtungRang(b) : 0) || compareAelteste(a, b);
  return [...je.values()]
    .sort(
      (a, b) =>
        a.rang - b.rang ||
        a.titel.localeCompare(b.titel, 'de', { numeric: true }) ||
        a.key.localeCompare(b.key),
    )
    .map(({ key, titel, personen: wer }) => ({ key, titel, personen: wer.sort(compare) }));
}
