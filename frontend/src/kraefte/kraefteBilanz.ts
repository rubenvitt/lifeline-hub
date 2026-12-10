/**
 * Woraus der Bestand der Kräfte entsteht (LLH-2361, Design
 * `2026-12-10-uvwmvx6o-bilanz-wasserfall-design.md`): geführt − entlassen = im Einsatz. Gezählt
 * wird über die Disposition, damit das Ende per Bauart die Kachel „Kräfte“ trifft
 * (`baueKraeftebild().staerke.gesamt`: je aktiver Person 1). Die Zeitachse teilt nur die
 * Endsäule: vor Ort, alarmiert, abgelöst, ohne Zeitachse. Sie zählt Perioden, nicht Personen;
 * als Abgang taugte sie nicht (eine abgelöste Person bleibt disponiert). Rein.
 */
import type { EinsatzPersonal } from '../api/types';
import type { PersonPerioden } from '../api/kraefteZeitachse';
import type { BilanzTon, Bilanzschritt } from '../components/instrument/diagramm/bilanzKern';
import { filterAktive } from './kraeftebaumKern';
import { wireMs } from './verlauf/verlaufKern';

type Teil = 'vorOrt' | 'alarmiert' | 'abgeloest' | 'ohne';

/** Stand einer Person zum Zeitpunkt `bisMs` nach ihrer letzten begonnenen Periode. */
function teilVon(perioden: PersonPerioden['perioden'] | undefined, bisMs: number): Teil {
  let letzte: { von: number; p: PersonPerioden['perioden'][number] } | null = null;
  for (const p of perioden ?? []) {
    const von = wireMs(p.beginn_at);
    if (von == null || von > bisMs) continue;
    if (!letzte || von >= letzte.von) letzte = { von, p };
  }
  if (!letzte) return 'ohne';
  const ende = wireMs(letzte.p.ende_at);
  // shortcut: eine beendete Periode an einer noch disponierten Person zählt als „abgelöst“, auch
  // wenn ihr Ende eine Entlassung ist (Altbestand); erst bei Bedarf eigenes Wort.
  if (ende != null && ende <= bisMs) return 'abgeloest';
  const eintreffen = letzte.p.anker === 'eintreffen' ? letzte.von : wireMs(letzte.p.eintreffen_at);
  return eintreffen != null && eintreffen <= bisMs ? 'vorOrt' : 'alarmiert';
}

const TEILE: { teil: Teil; schluessel: BilanzTon; wort: string }[] = [
  { teil: 'vorOrt', schluessel: 'teil0', wort: 'vor Ort' },
  { teil: 'alarmiert', schluessel: 'teil1', wort: 'alarmiert' },
  { teil: 'abgeloest', schluessel: 'teil2', wort: 'abgelöst' },
  { teil: 'ohne', schluessel: 'teil3', wort: 'ohne Zeitachse' },
];

/**
 * @param aktiv Liste `…/personnel` (Entlassene darin werden übergangen).
 * @param entlassen Liste `…/personnel?entlassene=1`.
 * @param perioden Perioden je Person (`…/personnel/timeline`); `null` ohne Freigabe.
 * @param bisMs Stand: jetzt, im Bericht höchstens der Abschluss.
 */
export function kraefteBilanz(
  aktiv: readonly Pick<EinsatzPersonal, 'id' | 'beendet_at'>[],
  entlassen: readonly unknown[],
  perioden: readonly PersonPerioden[] | null,
  bisMs: number,
): Bilanzschritt<BilanzTon>[] {
  const imEinsatz = filterAktive(aktiv);
  const ende: Bilanzschritt<BilanzTon> = {
    art: 'ende',
    schluessel: 'bestand',
    wort: 'im Einsatz',
    wert: imEinsatz.length,
  };
  if (perioden) {
    const je = new Map(perioden.map((p) => [p.personal_id, p.perioden]));
    const zahl = new Map<Teil, number>();
    for (const k of imEinsatz) {
      const t = teilVon(je.get(k.id), bisMs);
      zahl.set(t, (zahl.get(t) ?? 0) + 1);
    }
    ende.teile = TEILE.map(({ teil, schluessel, wort }) => ({
      schluessel,
      wort,
      wert: zahl.get(teil) ?? 0,
    }));
  }
  return [
    {
      art: 'start',
      schluessel: 'zugang',
      wort: 'geführt',
      wert: imEinsatz.length + entlassen.length,
    },
    { art: 'ab', schluessel: 'abgang', wort: 'entlassen', wert: entlassen.length },
    ende,
  ];
}
