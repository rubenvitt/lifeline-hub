import { useMemo } from 'react';
import { staerkeText } from '../../anzeige/staerke';
import { zeitpunkt } from '../../anzeige/zeitDarstellung';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { EinsatzAnzeige } from '../../api/types';
import Druckkopf from '../../components/druck/Druckkopf';
import { modulName } from '../../einsatz/modulRegistry';
import { useSprungSperre } from '../../einsatz/useSprungSperre';
import MeldeblattDruck from '../../kraefte/meldebild/MeldeblattDruck';
import type { KraefteLage } from '../../kraefte/tafel/useKraefteLage';
import { buildImEinsatz } from '../../kraefte/zeitachse';
import { datenstandAufServeruhr } from '../../offline/serveruhr';
import { unbekanntText } from './kraefteText';

interface KraefteDruckProps {
  einsatz: EinsatzAnzeige;
  lage: KraefteLage;
  zustand: AbrufZustand;
  staerke: Parameters<typeof staerkeText>[0];
  standMs: number;
  zeit: (utc: string) => string;
}

/** Das Meldeblatt auf Papier, dasselbe wie auf der alten Seite; am Schirm unsichtbar. */
export function KraefteDruck({
  einsatz,
  lage,
  zustand,
  staerke,
  standMs,
  zeit,
}: KraefteDruckProps) {
  const { konventionen } = useAnzeigeKonventionen();
  const sprungGesperrt = useSprungSperre(einsatz.id);
  const { periodenQuery, einstufungen, jetztMs } = lage;
  const jeEinheit = useMemo(
    () => buildImEinsatz(periodenQuery.data ?? [], einstufungen, jetztMs),
    [periodenQuery.data, einstufungen, jetztMs],
  );
  const { length: einheiten } = lage.roh.einheiten;
  const umfang = `Stärke ${lage.personalBekannt ? staerkeText(staerke) : '—'}`;

  return (
    <div className="kraefte-print-root" data-lfh="druckwurzel">
      <Druckkopf
        dokumentart={modulName('kraefteuebersicht')}
        einsatz={einsatz}
        sichtbarkeit="druck"
        zeilen={[
          { etikett: 'Stand', wert: zeitpunkt(datenstandAufServeruhr(standMs), konventionen) },
          {
            etikett: 'Umfang',
            wert:
              zustand === 'daten'
                ? `${einheiten} ${einheiten === 1 ? 'Einheit' : 'Einheiten'} · ${umfang}`
                : umfang,
          },
        ]}
      />
      <MeldeblattDruck
        raster={lage.raster}
        einsatzId={einsatz.id}
        auftraegeZustand={lage.auftraegeZustand}
        kontext={{ zeit, handStatus: null, handFehler: () => null }}
        rueckmeldung={{ zustand: lage.rueckmeldungZustand, jeZeile: lage.rueckmeldungJeZeile }}
        imEinsatz={{
          zustand: lage.periodenZustand,
          jeEinheit,
          grenzwerte: lage.grenzwerteQuery.data,
        }}
        sprungGesperrt={sprungGesperrt}
        staerkeBekannt={lage.personalBekannt}
        ladend={zustand === 'laden'}
        leerText={
          <span>
            {zustand === 'daten'
              ? 'Noch keine Einheit im Einsatz.'
              : unbekanntText('Einheiten', zustand)}
          </span>
        }
      />
    </div>
  );
}
