import type { QueryClient } from '@tanstack/react-query';
import { legeLageberichtAn } from '../api/lageberichte';
import type { LageberichtAnzeige, LageberichtVorlageKey } from '../api/types';
import type { AnzeigeKonventionen } from '../anzeige/format';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import { serverJetzt } from '../offline/serveruhr';
import { loadStartinhalt } from './startinhalt';
import { titelVorschlag } from './uebersicht';

export interface LagevortragAnlage {
  qc: QueryClient;
  einsatzId: number;
  vorlage: LageberichtVorlageKey;
  /** Startinhalt aus den Quellen der Vorlage laden; ohne ihn legt der Server das leere Skelett an. */
  ausLagebild: boolean;
  /** `konventionenOhneGeraet`: Titel und DTG werden gespeichert (`titelVorschlag`). */
  konventionen: AnzeigeKonventionen;
}

/**
 * Der eine Anlegeweg eines Lagevortrags (LLH-2293): Titel aus `titelVorschlag`, Startinhalt aus
 * `loadStartinhalt` und EIN POST. „Neuer Lagevortrag“ der Lageberichte-Seite und „Lagevortrag
 * anlegen“ der Vorbereitung rufen nur hier an, damit Titel und Wortlaut nicht zweimal entstehen
 * (`frontend/src/entwurf/AGENTS.md`, „Mehrere Abschnitte in einem Schritt“).
 *
 * Scheitert nicht am Startinhalt: was fehlt, steht als „— (Grund)“ im Abschnitt.
 */
export async function legeLagevortragAn(a: LagevortragAnlage): Promise<LageberichtAnzeige> {
  const titel = titelVorschlag(a.vorlage, serverJetzt(), a.konventionen);
  const abschnitte = a.ausLagebild
    ? await loadStartinhalt(a.vorlage, {
        qc: a.qc,
        einsatzId: a.einsatzId,
        dtg: (iso) => zeitpunkt(iso, a.konventionen),
      })
    : undefined;
  return legeLageberichtAn(a.einsatzId, {
    vorlage: a.vorlage,
    titel,
    // Kein Zeitstand: der Server setzt jetzt (`routes/vorlagendokument.rs`).
    ...(abschnitte ? { abschnitte } : {}),
  });
}
