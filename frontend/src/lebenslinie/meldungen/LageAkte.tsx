import { useLayoutEffect } from 'react';
import { fehlerText } from '../../api/client';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { LageMeldung } from '../../api/types';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { Akte, Taste, useAkteEntwurf, Zustandszeile } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { useFormular } from '../kraefte/useFormular';
import { useHandlung } from '../kraefte/useHandlung';
import { useLetzterStand } from '../kraefte/useLetzterStand';
import { meldungWeg } from '../kraefte/useRueckwege';
import type { FolgenRecht } from './folgenRecht';
import { GruendeUeber } from './GruendeUeber';
import { LageAkteTeil } from './LageAkteTeil';
import { LageStand } from './LageZeile';
import type { Ziel } from './ziel';
import '../kraefte/Schritte.css';
import '../kraefte/EinheitAkte.css';
import '../liste/Akteninhalt.css';
import './MeldungAkte.css';

interface LageAkteProps {
  einsatzId: number;
  eintrag: LageMeldung | undefined;
  zustand: AbrufZustand;
  fehler: unknown;
  onErneut: () => void;
  zeit: (utc: string) => string;
  /** Die Adresse dieser Akte: Dorthin führt eine Ablehnung, die erst nach dem Schließen kommt. */
  adresse: string;
  isOffen: FolgenRecht['isOffen'];
  /** Warum sich hier nichts eintragen lässt: ohne Recht oder ohne Netz. */
  sperre: string | null;
  arbeiteEin: (l: LageMeldung) => Promise<void>;
  /** Wohin „Eingearbeitet, nächste“ führt; `null`: Es ist die letzte. */
  naechste: Ziel | null;
  onNaechste: (ziel: Ziel, von: number) => void;
}

/**
 * Eine Lagemeldung für jemanden, der die Meldungen nicht lesen darf: der Text für die Lage, der Ort und
 * „Eingearbeitet“. Mehr liefert der Server dieser Person nicht, auch nicht den Wortlaut.
 */
export function LageAkte(props: LageAkteProps) {
  // Nimmt sie jemand aus der Lage, bleibt stehen, was die Person gerade liest.
  const { ding: l, fehlt } = useLetzterStand(props.eintrag);
  const { zustand, fehler, onErneut } = props;
  if (l) return <Geladen {...props} eintrag={l} isWeg={fehlt} />;
  return (
    <Akte titel="Lagemeldung" kopf={null} fuss={null}>
      {zustand === 'fehler' ? (
        <div className="ll-akte-fehler">
          <Zustandszeile zustand="nichtGeladen" text="Lagemeldung" />
          <p>{fehlerText(fehler)}</p>
          <Taste onClick={onErneut}>Erneut laden</Taste>
        </div>
      ) : (
        <Zustandszeile
          zustand={zustand === 'gesperrt' ? 'keineFreigabe' : 'laedt'}
          text="Lagemeldung"
        />
      )}
    </Akte>
  );
}

function Geladen({
  einsatzId,
  eintrag: l,
  isWeg,
  zeit,
  adresse,
  isOffen,
  sperre,
  zustand,
  arbeiteEin,
  naechste,
  onNaechste,
}: LageAkteProps & { eintrag: LageMeldung; isWeg: boolean }) {
  const { wege } = useSchritte();
  const { verwerfen } = useAkteEntwurf();
  const { flaeche, senden } = useFormular({ ziel: adresse, hasFehler: false });
  const { run, laeuftAn, gruende } = useHandlung(wege, senden);
  const sachen = [meldungWeg(l.meldung_id)];
  // Eben geöffnet steht die Taste, wo die der vorigen war: Der zweite Tipp eines Doppeltipps mit
  // Handschuh trüge diese hier ungelesen ein.
  const riegel = useBestaetigungsRiegel();
  useLayoutEffect(() => {
    riegel.angefragt();
    // Nur beim Öffnen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const press = async () => {
    if (riegel.gesperrt() || laeuftAn(sachen)) return;
    // Vor dem Schreiben: Was inzwischen dazukommt, schiebt sich niemandem unter den Finger.
    const ziel = naechste;
    const isGelungen = await run({
      vorgang: 'einarbeiten',
      sachen,
      betrifft: () => sachen,
      send: () => arbeiteEin(l),
      scheitert: `Nr. ${l.meldung_lfd_nr} nicht als eingearbeitet eingetragen`,
    });
    if (!isGelungen) return;
    if (ziel === null) verwerfen();
    else verwerfen(() => onNaechste(ziel, l.meldung_id));
  };

  const renderSchritt = () => {
    if (isWeg)
      return (
        <p className="ll-akte-folge">
          {zustand === 'daten'
            ? 'Steht nicht mehr in der Lage.'
            : 'Der neue Stand ist nicht geladen.'}
        </p>
      );
    if (!l.is_neu) return null;
    if (sperre) return <p className="ll-akte-folge">{sperre}</p>;
    return (
      <Taste haupt laeuft={laeuftAn(sachen)} onClick={() => void press()}>
        {naechste === null ? 'Eingearbeitet' : 'Eingearbeitet, nächste'}
      </Taste>
    );
  };
  // Hat sie inzwischen jemand eingearbeitet, ist auch der Grund überholt.
  const unten = renderSchritt();

  return (
    <Akte
      titel={l.meldung_absender}
      kopf={
        <span>
          Nr. {l.meldung_lfd_nr}, {zeit(l.ereigniszeit)}
        </span>
      }
      fuss={unten && <GruendeUeber gruende={gruende}>{unten}</GruendeUeber>}
    >
      <div ref={flaeche} className="ll-meldung-akte">
        <p className="ll-akte-wortlaut">{l.text}</p>
        <LageStand eintrag={l} zeit={zeit} />
        <LageAkteTeil
          einsatzId={einsatzId}
          meldungId={l.meldung_id}
          eintrag={l}
          isOffen={isOffen}
          isLage
        />
      </div>
    </Akte>
  );
}
