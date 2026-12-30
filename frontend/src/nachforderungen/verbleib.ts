import type { Nachforderung } from '../api/types';
import { KEINE_BERECHTIGUNG } from '../einsatz/modulRegistry';
import { OHNE_ORT_WERT } from '../kraefte/materialPosten';
import type { ZielAbschnitt, ZielRaum } from './zielVorschlaege';

/**
 * Verbleib einer eingetroffenen Kraft (LLH-2296), rein: Bereitstellungsraum, Einsatzabschnitt oder
 * nur im Einsatz, als Auswahlwert und als Felder des Body. Der Dialog „Eintreffen“ und „Als Einheit
 * übernehmen“ teilen ihn.
 */

/** Verbleib „nur im Einsatz“: weder Raum noch Abschnitt. */
export const NUR_EINSATZ = 'einsatz';

/** Was die Vorbelegung braucht: Modulrechte und Listen, soweit geladen. */
export interface VerbleibKontext {
  raeumeFrei: boolean;
  abschnitteFrei: boolean;
  raeume: readonly ZielRaum[];
  abschnitte: readonly ZielAbschnitt[];
}

/** Belegt werden kann nur ein aktiver Raum (wie `require_belegbar_tx` am Server). */
export const raumBelegbar = (r: ZielRaum) => r.status === 'aktiv';

export const verbleibRaum = (id: number) => `br:${id}`;
export const verbleibAbschnitt = (id: number) => `abschnitt:${id}`;

/** Der Verbleib als Felder des Body: Raum, Abschnitt oder keins (nur im Einsatz). */
export function verbleibFelder(wert: string | undefined): {
  br_id?: number;
  abschnitt_id?: number;
} {
  const treffer = /^(br|abschnitt):([1-9][0-9]*)$/.exec(wert ?? '');
  if (!treffer) return {};
  const id = Number(treffer[2]);
  return treffer[1] === 'br' ? { br_id: id } : { abschnitt_id: id };
}

/**
 * Vorbelegung „Verbleib“ (Entwurf, Entscheidungen 1 und 4): das Ziel der Nachforderung, wenn es
 * ein belegbarer Raum oder ein Abschnitt ist und das Modul bedienbar ist; ein frei getipptes Ziel
 * und alles andere ist „nur im Einsatz“.
 */
export function verbleibVorbelegung(
  n: Pick<Nachforderung, 'ziel_br_id' | 'ziel_abschnitt_id'>,
  k: VerbleibKontext,
): string {
  if (
    n.ziel_br_id != null &&
    k.raeumeFrei &&
    k.raeume.some((r) => r.id === n.ziel_br_id && raumBelegbar(r))
  ) {
    return verbleibRaum(n.ziel_br_id);
  }
  if (
    n.ziel_abschnitt_id != null &&
    k.abschnitteFrei &&
    k.abschnitte.some((a) => a.id === n.ziel_abschnitt_id)
  ) {
    return verbleibAbschnitt(n.ziel_abschnitt_id);
  }
  return NUR_EINSATZ;
}

/**
 * Vorbelegung des Material-Orts (Entscheidung 2): der Ziel-Raum, wenn er belegbar ist, sonst
 * „ohne Ort“ wie bei „Als Material übernehmen“.
 */
export function ortVorbelegung(
  n: Pick<Nachforderung, 'ziel_br_id'>,
  k: Pick<VerbleibKontext, 'raeumeFrei' | 'raeume'>,
): string {
  return n.ziel_br_id != null &&
    k.raeumeFrei &&
    k.raeume.some((r) => r.id === n.ziel_br_id && raumBelegbar(r))
    ? verbleibRaum(n.ziel_br_id)
    : OHNE_ORT_WERT;
}

interface VerbleibOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/**
 * Die Auswahl „Verbleib“ (LLH-2296, Entscheidungen 1 und 4), rein: „Nur im Einsatz“, die
 * belegbaren Bereitstellungsräume und die Einsatzabschnitte. Ein Modul ohne Recht steht als
 * gesperrte Zeile mit dem Grund in seiner Gruppe; eine leere Gruppe fällt weg.
 */
export function verbleibOptionen(
  raeume: readonly ZielRaum[],
  abschnitte: readonly ZielAbschnitt[],
  raeumeFrei: boolean,
  abschnitteFrei: boolean,
): (VerbleibOption | { label: string; options: VerbleibOption[] })[] {
  const gesperrt = (sache: string): VerbleibOption => ({
    value: `${sache}:gesperrt`,
    label: KEINE_BERECHTIGUNG,
    disabled: true,
  });
  const raumOptionen = raeumeFrei
    ? raeume.filter(raumBelegbar).map((r) => ({ value: verbleibRaum(r.id), label: r.bezeichnung }))
    : [gesperrt('br')];
  const abschnittOptionen = abschnitteFrei
    ? abschnitte.map((a) => ({ value: verbleibAbschnitt(a.id), label: a.name }))
    : [gesperrt('abschnitt')];
  return [
    { value: NUR_EINSATZ, label: 'Nur im Einsatz' },
    ...[
      { label: 'Bereitstellungsräume', options: raumOptionen },
      { label: 'Einsatzabschnitte', options: abschnittOptionen },
    ].filter((g) => g.options.length > 0),
  ];
}
