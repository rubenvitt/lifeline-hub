import type { AbrufZustand } from '../../api/abrufZustand';
import type { EinheitStatus, EinsatzPersonal, PersonPerioden } from '../../api/types';
import { kraefteBilanz } from '../../kraefte/kraefteBilanz';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import type { Hinweis } from '../../kraefte/meldebild/hinweise';
import { lagewort } from '../../kraefte/meldebild/lagewort';
import type { AuftragKurz, RasterZeile, RueckmeldungAnzeige } from '../../kraefte/meldebildRaster';

/**
 * Die Wortlaute der Kräftetafel und ihrer Akte, ohne Oberfläche. Eine Uhrzeit kommt fertig aus
 * `zeit`, in der Schreibweise des Einsatzes.
 */

type Zeit = (utc: string) => string;

/** Eine Zeile, die ab der Fälligkeit das Zeichen trägt (`Stand` mit `handeln`). */
export interface FaelligText {
  text: string;
  isFaellig: boolean;
}

const UNBEKANNT: Record<Exclude<AbrufZustand, 'daten'>, string> = {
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

/** Der jüngste offene Auftrag: „Nr. 5 Erkundung Turnhalle“. */
export function auftragText(auftrag: AuftragKurz | null, zustand: AbrufZustand): string {
  if (zustand !== 'daten') return unbekanntText('Aufträge', zustand);
  if (!auftrag) return 'ohne Auftrag';
  const nummer = auftrag.nr === null ? 'Auftrag' : `Nr. ${auftrag.nr}`;
  return `${nummer} ${auftrag.ueberfaellig ? 'überfällig: ' : ''}${auftrag.text}`;
}

/** Steht nur in der Akte: Auf der Tafel ist, was niemand erwartet, eine Zeile ohne Nachricht. */
export const NICHT_ERWARTET = 'Rückmeldung nicht erwartet';

/**
 * Letzte Rückmeldung und die nächste Fälligkeit. `erste` ist die Frist ab dem Eintreffen, solange
 * sich die Einheit noch nie gemeldet hat.
 */
export function rueckmeldungText(
  r: RueckmeldungAnzeige | undefined,
  erste: string | undefined,
  zustand: AbrufZustand,
  zeit: Zeit,
): FaelligText {
  if (zustand !== 'daten')
    return { text: unbekanntText('Rückmeldungen', zustand), isFaellig: false };
  if (!r || r.zustand === 'ohne_pflicht' || r.letzte?.ruht)
    return { text: NICHT_ERWARTET, isFaellig: false };
  const isFaellig = r.zustand === 'ueberfaellig';
  const frist = r.letzte?.faellig_at ?? erste;
  const letzte = r.letzte ? zeit(r.letzte.ereigniszeit) : 'noch keine Rückmeldung';
  if (!frist) return { text: letzte, isFaellig };
  return { text: `${letzte}, fällig ${isFaellig ? 'seit ' : ''}${zeit(frist)}`, isFaellig };
}

const isRueckmeldung = (h: Hinweis) => h.art.startsWith('rueckmeldung');

/**
 * Was der Einheit sonst fehlt. Die Rückmeldung hat ihre eigene Zeile, und wer ausfiel, steht in der
 * Akte: Namen der Besatzung stehen nicht auf der Tafel.
 */
export function hinweisTexte(hinweise: readonly Hinweis[]): string[] {
  const personen = hinweise.filter((h) => h.art === 'ausfall_person').length;
  const texte: string[] = [];
  for (const h of hinweise) {
    if (isRueckmeldung(h)) continue;
    const text =
      h.art !== 'ausfall_person'
        ? h.text
        : personen === 1
          ? '1 Person ausgefallen'
          : `${personen} Personen ausgefallen`;
    if (!texte.includes(text) || h.art !== 'ausfall_person') texte.push(text);
  }
  return texte;
}

/** Bleibt der Block auch in einer vollen Spalte ganz? Zählt für alles unter der Einheit mit. */
export function hasHandlungsbedarf(
  zeile: RasterZeile,
  lage: {
    rueckmeldung: ReadonlyMap<string, RueckmeldungAnzeige>;
    hinweise: ReadonlyMap<string, readonly Hinweis[]>;
  },
): boolean {
  return (
    zeile.isNichtUebernommen ||
    lage.rueckmeldung.get(zeile.key)?.zustand === 'ueberfaellig' ||
    (lage.hinweise.get(zeile.key) ?? []).some((h) => h.art.startsWith('ausfall')) ||
    untereinheiten(zeile).some((z) => hasHandlungsbedarf(z, lage))
  );
}

export const untereinheiten = (zeile: RasterZeile): RasterZeile[] =>
  (zeile.children ?? []).filter((z) => z.art === 'einheit');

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

/**
 * „19 im Einsatz, 11 vor Ort“: im Einsatz ab der Alarmierung bis entlassen, vor Ort ab dem
 * Eintreffen. Trägt niemand eine Zeitachse, ist „vor Ort“ unbekannt und nicht 0.
 */
export function imEinsatzUndVorOrt(
  personal: readonly Pick<EinsatzPersonal, 'id' | 'beendet_at'>[] | undefined,
  perioden: readonly PersonPerioden[] | undefined,
  jetztMs: number,
): { imEinsatz: number | null; vorOrt: number | null } {
  if (!personal) return { imEinsatz: null, vorOrt: null };
  const ende = kraefteBilanz(personal, [], perioden ?? null, jetztMs).find(
    (s) => s.art === 'ende',
  )!;
  const teil = (wort: string) => ende.teile?.find((t) => t.wort === wort)?.wert ?? 0;
  const isBekannt =
    ende.teile !== undefined && (ende.wert === 0 || teil('ohne Zeitachse') < ende.wert);
  return { imEinsatz: ende.wert, vorOrt: isBekannt ? teil('vor Ort') : null };
}
