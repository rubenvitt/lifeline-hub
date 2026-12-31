import { useMemo } from 'react';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { ApiError } from '../../api/client';
import { legeErinnerungAn } from '../../api/erinnerungen';
import {
  erteileAuftragAusMeldung,
  korrigiereMeldung,
  ladeMeldung,
  listeLageMeldungen,
  loeseAuftrag,
  markiereLagerelevant,
  setzeMeldungStatus,
  verknuepfeAuftrag,
} from '../../api/meldungen';
import type { Meldung, MeldungKorrekturPatch, NeuerAuftrag } from '../../api/types';
import { lageAenderung } from '../../meldungen/meldungKorrekturKern';
import { bezugKennung } from '../../erinnerung/bezugWort';
import { serverJetzt } from '../../offline/serveruhr';
import { AngabeKonflikt, useQuittung } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { meldungWeg } from '../kraefte/useRueckwege';
import { describeLageKonflikt, type LageAngaben } from './lageSicht';
import { ohneInArbeitText } from './useMeldungSchritte';
import { useMeldungSpeicher } from './useMeldungSpeicher';

/** Was jemand für die Lage eingegeben hat. */
export interface LageEingabe {
  text: string;
  ort: { text: string | null; lat: number | null; lon: number | null };
}

/** Jemand anders brachte die Meldung inzwischen in die Lage; `text` fehlt, wo er nicht zu lesen ist. */
export class LageKonflikt extends Error {
  readonly text: string;
  constructor(text: string | undefined) {
    super(text ? `Steht inzwischen in der Lage: ${text}` : 'Steht inzwischen in der Lage.');
    this.name = 'LageKonflikt';
    this.text = text ?? '';
  }
}

/** Text oder Ort für die Lage sind nicht mehr, was die Person beim Ändern vor Augen hatte. */
export class LageGeaendert extends Error {
  readonly frisch: LageAngaben;
  constructor(was: string, frisch: LageAngaben) {
    super(`Inzwischen geändert: ${was}`);
    this.name = 'LageGeaendert';
    this.frisch = frisch;
  }
}

const TITEL_MAX = 80;
const buildTitel = (m: Meldung): string => {
  const ganz = `${bezugKennung('meldung', m.lfd_nr)}: ${m.inhalt.replace(/\s+/g, ' ').trim()}`;
  return ganz.length > TITEL_MAX ? `${ganz.slice(0, TITEL_MAX - 1)}…` : ganz;
};

/** Steht sie da, und ohne Auftrag? */
const isOhneAuftrag = (m: Meldung | undefined): boolean => m !== undefined && m.auftrag_id == null;

/**
 * Was aus einer Meldung wird, und was an ihr berichtigt wird. Der Server prüft dabei nicht, was die
 * Person vor Augen hatte: Vor jedem Schreiben, das Fremdes ersetzen könnte, liest die Seite die Meldung
 * frisch. Nur was in den Millisekunden dazwischen kommt, sieht niemand.
 */
export function useMeldungFolgen(einsatzId: number) {
  const { show, thenReload } = useMeldungSpeicher(einsatzId);
  const { add, end } = useSchritte().wege;
  const melde = useQuittung();

  return useMemo(() => {
    const change = async (m: Meldung, patch: MeldungKorrekturPatch) =>
      show(await korrigiereMeldung(einsatzId, m.id, patch));
    const loadLageText = async (m: Meldung): Promise<string | undefined> => {
      try {
        return (await listeLageMeldungen(einsatzId)).find((l) => l.meldung_id === m.id)?.text;
      } catch {
        // Ohne Freigabe der Lage: Dass sie dort steht, genügt zum Anhalten.
        return undefined;
      }
    };

    return {
      /** `gesehen`: der fremde Text, den die Person schon gelesen hat und ersetzen will. */
      inDieLage: thenReload(async (m: Meldung, { text, ort }: LageEingabe, gesehen?: string) => {
        const frisch = await ladeMeldung(einsatzId, m.id);
        if (frisch.lagerelevant) {
          const fremd = await loadLageText(m);
          if (gesehen === undefined || (fremd ?? '') !== gesehen) throw new LageKonflikt(fremd);
          const hasPunkt = ort.lat !== null && ort.lon !== null;
          await change(m, {
            lage_text: text.trim(),
            ...(ort.text !== null && { lage_ort: ort.text }),
            ...(hasPunkt && { lat: ort.lat, lon: ort.lon }),
          });
        } else {
          show(
            await markiereLagerelevant(einsatzId, m.id, {
              text: text.trim() || undefined,
              ort: ort.text ?? undefined,
              lat: ort.lat ?? undefined,
              lon: ort.lon ?? undefined,
            }),
          );
        }
        end(meldungWeg(m.id), `Nr. ${m.lfd_nr} in die Lage übernommen`);
      }),
      /** `gesehen`: Text und Ort, wie sie dastanden, als die Person zu ändern begann. */
      aendereLage: thenReload(async (m: Meldung, neu: LageEingabe, gesehen: LageAngaben) => {
        const patch = lageAenderung(gesehen, neu);
        const frisch = (await listeLageMeldungen(einsatzId)).find((l) => l.meldung_id === m.id);
        if (!frisch) throw new ApiError(404, 'Steht nicht mehr in der Lage.');
        const konflikt = describeLageKonflikt(gesehen, frisch, patch);
        if (konflikt !== null) throw new LageGeaendert(konflikt, frisch);
        await change(m, patch);
        melde({ text: `Nr. ${m.lfd_nr} in der Lage geändert` });
      }),
      ausDerLage: thenReload(async (m: Meldung) => {
        await change(m, { lagerelevant: false });
        end(meldungWeg(m.id), `Nr. ${m.lfd_nr} aus der Lage genommen`);
      }),
      /** Ändert eine Angabe, wenn sie noch ist, was die Person vor Augen hatte. */
      berichtige: thenReload(
        async (
          m: Meldung,
          valueOf: (m: Meldung) => string | null,
          neu: string | null,
          gesehen: string | null,
          buildPatch: (frisch: Meldung) => MeldungKorrekturPatch,
        ) => {
          const frisch = await ladeMeldung(einsatzId, m.id);
          const jetzt = valueOf(frisch);
          if (jetzt === neu) return void show(frisch);
          if (jetzt !== gesehen) throw new AngabeKonflikt({ wert: jetzt });
          await change(m, buildPatch(frisch));
        },
      ),
      /**
       * Wer aus einer Meldung einen Auftrag erteilt, hat sie bearbeitet. Der Status geht nur vorwärts:
       * Ist sie schon in Bearbeitung oder erledigt, bleibt er. Zurücknehmen ließe sich nur er, der
       * Auftrag bliebe; darum gibt es keinen Rückweg.
       */
      erteileAuftrag: thenReload(async (m: Meldung, daten: NeuerAuftrag) => {
        const danach = show(await erteileAuftragAusMeldung(einsatzId, m.id, daten));
        const text = `Auftrag aus Nr. ${m.lfd_nr} erteilt`;
        end(meldungWeg(m.id), text);
        if (danach.status === 'in_bearbeitung' || danach.status === 'erledigt') return;
        try {
          show(await setzeMeldungStatus(einsatzId, m.id, 'in_bearbeitung'));
        } catch (e) {
          // Der Auftrag steht: Lehnte es hier ab, erteilte jemand einen zweiten.
          melde({ text: ohneInArbeitText(text, e) });
        }
      }),
      verknuepfe: thenReload(async (m: Meldung, auftragId: number) => {
        show(await verknuepfeAuftrag(einsatzId, m.id, auftragId));
        const text = `Nr. ${m.lfd_nr} mit Auftrag verknüpft`;
        // Stand dort ein aufgehobener Auftrag, brächte ihn das Lösen nicht zurück.
        if (m.auftrag_id != null) return end(meldungWeg(m.id), text);
        add(meldungWeg(m.id), {
          bereich: 'meldungen',
          text,
          gilt: ({ offene }) => offene(m.id)?.auftrag_id === auftragId,
          davor: ({ offene }) => isOhneAuftrag(offene(m.id)),
          zuruecknehmen: thenReload(async () => void show(await loeseAuftrag(einsatzId, m.id))),
          betrifft: [meldungWeg(m.id)],
        });
      }),
      loese: thenReload(async (m: Meldung) => {
        const auftragId = m.auftrag_id;
        show(await loeseAuftrag(einsatzId, m.id));
        const text = `Nr. ${m.lfd_nr} vom Auftrag gelöst`;
        if (auftragId == null || m.is_auftrag_aufgehoben) return end(meldungWeg(m.id), text);
        add(meldungWeg(m.id), {
          bereich: 'meldungen',
          text,
          gilt: ({ offene }) => {
            const jetzt = offene(m.id);
            return m.ist_offen ? isOhneAuftrag(jetzt) : jetzt === undefined;
          },
          davor: ({ offene }) => offene(m.id)?.auftrag_id === auftragId,
          zuruecknehmen: thenReload(
            async () => void show(await verknuepfeAuftrag(einsatzId, m.id, auftragId)),
          ),
          betrifft: [meldungWeg(m.id)],
        });
      }),
      erinnere: thenReload(async (m: Meldung, minuten: number, zeit: (utc: string) => string) => {
        const faellig = alsBackendZeit(serverJetzt().add(minuten, 'minute'));
        await legeErinnerungAn(einsatzId, {
          titel: buildTitel(m),
          faellig_at: faellig,
          bezug_typ: 'meldung',
          bezug_id: m.id,
        });
        melde({ text: `Erinnerung an Nr. ${m.lfd_nr} um ${zeit(faellig)}` });
      }),
    };
  }, [einsatzId, show, thenReload, add, end, melde]);
}

export type MeldungFolgen = ReturnType<typeof useMeldungFolgen>;
