import { useMemo } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { nimmBefehlQuittungZurueck, quittiereBefehlEmpfang } from '../../api/befehle';
import type { BefehlKopf } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSchritte } from '../kraefte/SchritteContext';
import { befehlWeg } from '../kraefte/useRueckwege';
import { buildQuittungWeg, nenntQuittiert, sendQuittungen } from './quittungen';
import { isBefehlQuittungZuruecknehmbar } from './regeln';
import { useBefehlSpeicher } from './useBefehlSpeicher';
import { befehlName } from './zeilenText';

type VerteilerZeile = BefehlKopf['verteiler'][number];

export const nenntBefehlQuittung = (b: BefehlKopf, e: VerteilerZeile): string =>
  nenntQuittiert(befehlName(b), [e]);

/** Die Schritte an einem freigegebenen Befehl, mit denselben Regeln wie am Auftrag (`useAuftragSchritte`). */
export function useBefehlSchritte(einsatzId: number) {
  const { add, end } = useSchritte().wege;
  const { show, thenReload } = useBefehlSpeicher(einsatzId);
  const person = useAuth().benutzer?.id;
  const { konventionen } = useAnzeigeKonventionen();

  return useMemo(() => {
    const undo = async (b: BefehlKopf, id: number) =>
      void show(await nimmBefehlQuittungZurueck(einsatzId, b.id, id));
    return {
      quittiere: thenReload((b: BefehlKopf, ids: readonly number[]) =>
        sendQuittungen({
          name: befehlName(b),
          stellen: b.verteiler.filter((e) => ids.includes(e.id)),
          person,
          send: async (id) => show(await quittiereBefehlEmpfang(einsatzId, b.id, id)).verteiler,
          fehlt: 'steht nicht mehr im Verteiler',
          zeit: (utc) => zeitKurz(utc, konventionen),
          onNurInzwischen: (text) => end(befehlWeg(b.id), text),
          onGelungen: (stellen, dazu) => {
            const weg = buildQuittungWeg<BefehlKopf, VerteilerZeile>({
              stellen,
              getStellen: (jetzt) => jetzt.verteiler,
              isZuruecknehmbar: isBefehlQuittungZuruecknehmbar,
              undo: (id) => undo(b, id),
            });
            add(befehlWeg(b.id), {
              bereich: 'befehle',
              text: nenntQuittiert(befehlName(b), stellen),
              dazu,
              gilt: ({ befehl }) => weg.gilt(befehl(b.id)),
              davor: ({ befehl }) => weg.davor(befehl(b.id)),
              zuruecknehmen: thenReload(weg.zuruecknehmen),
              betrifft: [befehlWeg(b.id)],
            });
          },
        }),
      ),
      undoQuittung: thenReload(async (b: BefehlKopf, e: VerteilerZeile) => {
        await undo(b, e.id);
        end(befehlWeg(b.id), `Zurückgenommen: ${nenntBefehlQuittung(b, e)}`);
      }),
    };
  }, [einsatzId, show, thenReload, add, end, person, konventionen]);
}

export type BefehlSchritte = ReturnType<typeof useBefehlSchritte>;
