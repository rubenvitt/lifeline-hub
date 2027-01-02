import type { ModulFreigaben } from '../../api/types';
import { istSprungGesperrt } from '../../einsatz/modulRegistry';
import { ALARM_FOLGE, type AlarmArt } from '../../lage/alarmZeile';
import { alarmZiel } from '../../lage/alarmZiel';
import {
  abloesungPfad,
  auftraegePfad,
  erinnerungenPfad,
  meldungenPfad,
  nachforderungenPfad,
  personenPfad,
} from '../../routing/deeplinks';
import type { Sache } from './sachen';

const isAlarmArt = (art: Sache['art']): art is AlarmArt =>
  (ALARM_FOLGE as readonly string[]).includes(art);

/** Wohin ein Druck auf die Zeile führt; `undefined`, wenn die Person es nicht öffnen darf. */
export function getZiel(
  einsatzId: number,
  { ding, art }: Pick<Sache, 'ding' | 'art'>,
  freigaben: ModulFreigaben | undefined,
): string | undefined {
  switch (ding.typ) {
    case 'meldung':
      return meldungenPfad(einsatzId, { meldung: ding.meldung.id });
    case 'auftrag':
      return auftraegePfad(einsatzId, { auftrag: ding.auftrag.id });
    case 'nachforderung':
      return nachforderungenPfad(einsatzId, { nachforderung: ding.nachforderung.id });
    case 'erinnerung':
      return erinnerungenPfad(einsatzId, { erinnerung: ding.erinnerung.id });
    case 'abloesung':
      return abloesungPfad(einsatzId, { schicht: ding.abloesung.id });
    case 'person':
      // Der Seitenblick, nie die Akte: Die schriebe jeden Aufruf ins Protokoll.
      return personenPfad(einsatzId, { blick: ding.person.id });
    case 'mehrere':
      if (isAlarmArt(art)) return alarmZiel({ art, bezug: [...ding.bezug] }, einsatzId, freigaben);
  }
  const je: Partial<Record<Sache['art'], [modul: string, pfad: string]>> = {
    neu: ['meldungen', meldungenPfad(einsatzId, { nur: 'unbearbeitet' })],
    ohne_bearbeiter: ['meldungen', meldungenPfad(einsatzId)],
    bearbeitet: ['meldungen', meldungenPfad(einsatzId)],
    ohne_quittung: ['auftraege', auftraegePfad(einsatzId)],
    laeuft: ['auftraege', auftraegePfad(einsatzId)],
    unterwegs: ['nachforderungen', nachforderungenPfad(einsatzId)],
    ohne_schicht: ['abloesung', abloesungPfad(einsatzId, { ansicht: 'ohne-schicht' })],
  };
  const [modul, pfad] = je[art] ?? [];
  return modul && !istSprungGesperrt(modul, freigaben) ? pfad : undefined;
}
