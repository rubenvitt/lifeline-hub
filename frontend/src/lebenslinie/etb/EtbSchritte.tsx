import { useState } from 'react';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import type { EtbEintragAnzeige } from '../../api/types';
import { useOhneVerbindung } from '../../offline/verbindung';
import { Taste, useInsBild } from '../bausteine';
import { EtbFristen, useErinnerung } from './EtbErinnerung';
import type { SchritteRecht } from './schritteRecht';
import './EtbSchritte.css';

/** Auftrag und Erinnerung merkt niemand vor. */
const OHNE_NETZ = 'ohne Netz';

export interface EtbSchritteProps {
  eintrag: EtbEintragAnzeige;
  einsatzId: number;
  konventionen: AnzeigeKonventionen;
  recht: SchritteRecht;
  onBerichtigen: (eintrag: EtbEintragAnzeige) => void;
  onAuftrag: (eintrag: EtbEintragAnzeige) => void;
}

/** Was sich aus dem offenen Eintrag machen lässt. Nur der erste Schritt ist hell. */
export function EtbSchritte({
  eintrag,
  einsatzId,
  konventionen,
  recht,
  onBerichtigen,
  onAuftrag,
}: EtbSchritteProps) {
  const gesperrt = useOhneVerbindung() ? OHNE_NETZ : undefined;
  const erinnerung = useErinnerung(einsatzId, eintrag, konventionen);
  const { ref, merkeDruck } = useInsBild(erinnerung.grund);
  const [isErinnernOffen, setIsErinnernOffen] = useState(false);
  const hasTasten = recht.berichtigen || recht.auftrag || recht.erinnerung;
  return (
    <>
      {hasTasten && (
        <div
          ref={ref}
          className="ll-etb-tasten"
          role="group"
          aria-label={`Schritte an Nr. ${eintrag.lfd_nr}`}
        >
          {recht.berichtigen && (
            <Taste haupt onClick={() => onBerichtigen(eintrag)}>
              Berichtigen
            </Taste>
          )}
          {recht.auftrag && (
            <Taste
              haupt={!recht.berichtigen}
              gesperrt={gesperrt}
              onClick={() => onAuftrag(eintrag)}
            >
              Auftrag erteilen
            </Taste>
          )}
          {recht.erinnerung && (
            <Taste
              haupt={!recht.berichtigen && !recht.auftrag}
              gesperrt={gesperrt}
              isAufgeklappt={isErinnernOffen}
              onClick={() => setIsErinnernOffen(!isErinnernOffen)}
            >
              Erinnerung
            </Taste>
          )}
          {recht.erinnerung && isErinnernOffen && !gesperrt && (
            <EtbFristen
              erinnerung={{
                ...erinnerung,
                lege: (minuten) => {
                  merkeDruck();
                  erinnerung.lege(minuten);
                },
              }}
            />
          )}
        </div>
      )}
      {erinnerung.grund && (
        <p role="alert" className="ll-etb-ablehnung">
          {erinnerung.grund}
        </p>
      )}
      {recht.satz && <p>{recht.satz}</p>}
    </>
  );
}
