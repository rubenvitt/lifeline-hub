import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { fehlerText } from '../../api/client';
import type { NeuerEintrag } from '../../api/etb';
import type { EinsatzAnzeige, EtbEintragAnzeige } from '../../api/types';
import { createBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import {
  beginUnterwegs,
  isUnterwegs,
  retractUnterwegs,
  useUnterwegs,
} from '../../etb/entwuerfe/unterwegs';
import { neueClientId } from '../../offline/clientId';
import type { AbgelehnterEintrag } from '../../offline/queue';
import { Rueckfrage, Taste, useInsBild, useQuittung } from '../bausteine';
import { useEintragQuittung } from '../rahmen/etbSicht';
import { eingetragenText, ohneNummerText } from '../rahmen/eintragText';
import './EtbSchritte.css';

/**
 * Verschwindet eine Zeile, rückt die nächste mit denselben Tasten unter den Finger, und kommt eine
 * dazu, stehen ihre dort. Ein Druck, der noch dem Vorigen galt, trifft sie nicht: Der Riegel gilt für alle.
 */
const nachrueckRiegel = createBestaetigungsRiegel();

export interface EtbAbgelehntProps {
  puffer: AbgelehnterEintrag;
  einsatz: EinsatzAnzeige;
  konventionen: AnzeigeKonventionen;
  darfSenden: boolean;
  /** Warum das Senden gerade nicht geht. Verwerfen geht immer. */
  gesperrt?: string;
  erfassen: (eintrag: NeuerEintrag) => Promise<EtbEintragAnzeige | null>;
  onVerwerfen: (id: number) => Promise<void>;
}

/**
 * Was der Server ablehnte, liegt nur auf diesem Gerät. Der Grund steht in der Zeile, die Tasten stehen
 * darunter, auch wenn sie zu ist: Daran ist etwas zu tun.
 */
export function EtbAbgelehnt({
  puffer,
  einsatz,
  konventionen,
  darfSenden,
  gesperrt,
  erfassen,
  onVerwerfen,
}: EtbAbgelehntProps) {
  const melde = useQuittung();
  const bestaetige = useEintragQuittung();
  // Auf Modulebene: Wer die Seite verlässt und zurückkommt, sendet denselben nicht noch einmal.
  const marke = `abgelehnt-${puffer.id}`;
  const laeuft = useUnterwegs().has(marke);
  const [grund, setGrund] = useState<string | null>(null);
  const { ref, merkeDruck } = useInsBild(grund);
  const isMontiert = useRef(true);
  useEffect(() => {
    isMontiert.current = true;
    return () => void (isMontiert.current = false);
  }, []);
  useLayoutEffect(() => {
    nachrueckRiegel.angefragt();
    return nachrueckRiegel.angefragt;
  }, []);

  const send = async (dazu: Partial<NeuerEintrag> = {}) => {
    if (isUnterwegs(marke)) return;
    beginUnterwegs(marke);
    merkeDruck();
    setGrund(null);
    // Mit neuer Kennung: In diesem Wortlaut steht Abgelehntes nie im Buch, und mit der alten käme ein
    // Konflikt der Kennung immer wieder.
    const client_id = neueClientId();
    let eintrag: EtbEintragAnzeige | null;
    try {
      eintrag = await erfassen({ ...puffer.eintrag, client_id, ...dazu });
    } catch (e) {
      const text = `Wieder abgelehnt: ${fehlerText(e)}`;
      if (isMontiert.current) setGrund(text);
      else melde({ text });
      return retractUnterwegs(marke);
    }
    // Ließe es sich nicht entfernen, bliebe die Marke: Noch einmal gesendet stünde es doppelt im Buch.
    await onVerwerfen(puffer.id!);
    if (eintrag) bestaetige(einsatz.id, eintrag, eingetragenText(eintrag, konventionen));
    else melde({ text: await ohneNummerText(einsatz, puffer.benutzer_id, client_id) });
  };

  return (
    <div
      ref={ref}
      onClickCapture={(e) => {
        if (nachrueckRiegel.gesperrt()) e.stopPropagation();
      }}
    >
      <div className="ll-etb-tasten" role="group" aria-label="Abgelehnter Eintrag">
        {darfSenden && (
          <Taste gesperrt={gesperrt} laeuft={laeuft} onClick={() => void send()}>
            Erneut senden
          </Taste>
        )}
        {darfSenden && !gesperrt && puffer.eintrag.in_meldungseingang === true && (
          <Taste laeuft={laeuft} onClick={() => void send({ in_meldungseingang: false })}>
            Nur protokollieren
          </Taste>
        )}
        <Rueckfrage
          taste="Verwerfen"
          frage="Eintrag verwerfen?"
          folge="Er steht nur auf diesem Gerät und ist danach weg."
          wartet={laeuft}
          onJa={() => onVerwerfen(puffer.id!)}
        />
      </div>
      {grund && (
        <p role="alert" className="ll-etb-ablehnung">
          {grund}
        </p>
      )}
    </div>
  );
}
