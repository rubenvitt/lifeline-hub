/**
 * Grund im Fehlerzustand einer Abfrage, die nur die Person neu auslöst (`meta.manualOnly`), nachdem
 * eine Schwärzung ihren Einsatz geräumt hat (LLH-2675, `offline/schwaerzungsWaechter.ts`).
 *
 * Gescheitert ist nichts: Der Wächter hat den Stand geleert, statt ihn neu abzurufen, denn der
 * Abruf schriebe einen Eintrag ins Zugriffsprotokoll auf den Namen der Person, die nur zusieht.
 * Die Ansicht zeigt deshalb keinen Fehler, sondern den neutralen Zustand mit „Erneut abrufen“
 * (`SeitenGeleert` in `components/SeitenZustand.tsx`).
 */
export class NachSchwaerzungGeleert extends Error {
  constructor() {
    super('Stand nach einer Schwärzung geleert');
    this.name = 'NachSchwaerzungGeleert';
  }
}

export function istNachSchwaerzungGeleert(fehler: unknown): fehler is NachSchwaerzungGeleert {
  return fehler instanceof NachSchwaerzungGeleert;
}
