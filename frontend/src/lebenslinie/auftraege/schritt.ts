import type { Auftrag, AuftragEmpfaenger, BefehlKopf } from '../../api/types';

export type Schritt = 'aufgehoben' | 'abgenommen' | 'abnahme' | 'quittung' | 'laeuft';
export type BefehlSchritt = 'entwurf' | 'quittung' | 'abgeschlossen';

export const findOhneQuittung = <E extends Pick<AuftragEmpfaenger, 'quittiert_at'>>(
  an: readonly E[],
): E[] => an.filter((e) => !e.quittiert_at);

/**
 * Wo ein Auftrag steht, also was als Nächstes fehlt. Der Server erlaubt „in Arbeit“ und „vollzogen“ auch
 * ohne Quittung: Vollzogen geht vor, dann fragt niemand mehr nach ihr; in Arbeit nicht.
 */
export function getSchritt(a: Pick<Auftrag, 'bearbeitungsstatus' | 'empfaenger'>): Schritt {
  switch (a.bearbeitungsstatus) {
    case 'aufgehoben':
    case 'abgenommen':
      return a.bearbeitungsstatus;
    case 'vollzogen':
      return 'abnahme';
    default:
      return findOhneQuittung(a.empfaenger).length > 0 ? 'quittung' : 'laeuft';
  }
}

/** Quittung oder Vollzug fehlt noch. */
export const isOffen = (a: Auftrag): boolean => ['quittung', 'laeuft'].includes(getSchritt(a));

/** Der Server lässt den Merker stehen, wenn eine Quittung nie kam: Es zählt nur, was noch fehlt. */
export const isQuittungUeberfaellig = (a: Auftrag): boolean =>
  getSchritt(a) === 'quittung' && a.quittierfrist_ueberschritten;
export const isVollzugUeberfaellig = (a: Auftrag): boolean =>
  isOffen(a) && a.erledigungsfrist_ueberschritten;

/** Ohne Quittierfrist wird eine fehlende Quittung nach so vielen Minuten gelb. */
const GELB_NACH = 15;
const GELB_NACH_SOFORT = 5;

function isLangeHer(seit: string, prioritaet: Auftrag['prioritaet'], jetzt: Date): boolean {
  const minuten = prioritaet === 'sofort' ? GELB_NACH_SOFORT : GELB_NACH;
  const grenze = new Date(jetzt.getTime() - minuten * 60_000);
  // Zeiten vom Server sind UTC ohne Zone, `2026-01-01 12:03:00`.
  return seit <= grenze.toISOString().slice(0, 19).replace('T', ' ');
}

/** Wartet er ohne Frist schon lange auf eine Quittung? `jetzt` ist die Uhr des Servers. */
export const isAltDringend = (a: Auftrag, jetzt: Date): boolean =>
  getSchritt(a) === 'quittung' && !a.frist_at && isLangeHer(a.erteilt_at, a.prioritaet, jetzt);

/** Ganz quittiert oder von einer neueren Fassung ersetzt, ist an einem Befehl nichts mehr zu tun. */
export function getBefehlSchritt(b: BefehlKopf): BefehlSchritt {
  if (b.status === 'entwurf') return 'entwurf';
  return b.is_quittierbar && findOhneQuittung(b.verteiler).length > 0
    ? 'quittung'
    : 'abgeschlossen';
}

/** Bei gleicher Sekunde entscheidet die id, wie am Server (`vorlagendokument/repo.rs`). */
const isSpaeterFreigegeben = (a: BefehlKopf, b: BefehlKopf): boolean => {
  const [x, y] = [a.freigegeben_at ?? '', b.freigegeben_at ?? ''];
  return x > y || (x === y && a.id > b.id);
};

/**
 * Die Fassung, die statt dieser gilt; `undefined`, wenn sie selbst gilt oder niemand die andere kennt. Eine
 * Kette ist der ganze Baum: Auch eine überholte Fassung lässt sich fortschreiben.
 */
export function findGeltende(
  befehle: readonly BefehlKopf[],
  b: BefehlKopf,
): BefehlKopf | undefined {
  if (b.status === 'entwurf') return undefined;
  const kette = new Set([b.id]);
  let davor = 0;
  while (kette.size > davor) {
    davor = kette.size;
    for (const { id, vorgaenger_id } of [...befehle, b]) {
      if (vorgaenger_id == null) continue;
      if (kette.has(id)) kette.add(vorgaenger_id);
      else if (kette.has(vorgaenger_id)) kette.add(id);
    }
  }
  return befehle.find(
    (x) => x.is_quittierbar && x.id !== b.id && kette.has(x.id) && isSpaeterFreigegeben(x, b),
  );
}

/** Wie {@link isAltDringend}; eine Frist hat ein Befehl nie. */
export const isBefehlAlt = (b: BefehlKopf, jetzt: Date): boolean =>
  getBefehlSchritt(b) === 'quittung' &&
  !!b.freigegeben_at &&
  isLangeHer(b.freigegeben_at, 'normal', jetzt);
