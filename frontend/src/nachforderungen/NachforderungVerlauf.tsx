import { useMemo } from 'react';
import { dauer } from '../anzeige/dauer';
import type { Nachforderung } from '../api/types';
import { Paneel, Textstufe, useRollen } from '../components/instrument';
import { Wasserfall, type WasserfallZeile } from '../components/instrument/diagramm';
import { nachforderungenPfad } from '../routing/deeplinks';
import { vorgangsPhaseFarbe } from '../theme/statusFarben';
import { adressatText, nachforderungKurzname } from './nachforderungName';
import { EINGETROFFEN_STUNDEN } from './nachforderungStufen';
import {
  NACHFORDERUNG_PHASEN,
  NACHFORDERUNG_PHASE_STUFE,
  NACHFORDERUNG_PHASE_WORT,
  nachforderungVerlaufAussage,
  nachforderungZeile,
  verlaufNachforderungen,
  type NachforderungPhase,
} from './nachforderungVerlaufKern';

/**
 * Ansicht „Verlauf“ der Nachforderungen (LLH-2360): je Nachforderung eine Zeile im
 * Vorgangs-Wasserfall, damit sichtbar wird, wo eine hängt. Zeigt, was der Filter der Seite
 * durchlässt; der Name springt auf die Karte im Board (Deeplink mit Hervorhebung).
 */
export default function NachforderungVerlauf({
  einsatzId,
  liste,
  jetzt,
}: {
  einsatzId: number;
  liste: readonly Nachforderung[];
  /** Uhr der Seite (Serveruhr, Minutentakt). */
  jetzt: number;
}) {
  const { token } = useRollen();
  const zeilen = useMemo<WasserfallZeile<NachforderungPhase>[]>(
    () =>
      verlaufNachforderungen(liste, jetzt).map((n) => ({
        ...nachforderungZeile(n),
        id: n.id,
        name: nachforderungKurzname(n),
        zusatz: n.bezeichnung?.trim() || adressatText(n),
        pfad: nachforderungenPfad(einsatzId, { nachforderung: n.id }),
      })),
    [liste, jetzt, einsatzId],
  );
  return (
    <Paneel
      titel="Verlauf"
      meta={`offen und letzte ${dauer(EINGETROFFEN_STUNDEN * 60)}`}
      koerperPolster
    >
      {zeilen.length === 0 ? (
        <Textstufe stufe="textKlein" ton="gedaempft">
          Keine offenen oder kürzlich abgeschlossenen Nachforderungen.
        </Textstufe>
      ) : (
        <div style={{ paddingTop: token.paddingXXS }}>
          <Wasserfall
            kennung="nachforderung-verlauf"
            zeilen={zeilen}
            reihe={NACHFORDERUNG_PHASEN}
            worte={NACHFORDERUNG_PHASE_WORT}
            farbe={(ton) => vorgangsPhaseFarbe(NACHFORDERUNG_PHASE_STUFE[ton], token)}
            jetzt={jetzt}
            aussage={nachforderungVerlaufAussage(zeilen)}
          />
        </div>
      )}
    </Paneel>
  );
}
