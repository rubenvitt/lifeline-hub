import { useState } from 'react';
import { MELDUNG_LAGE_ORT_MAX } from '../../api/eingabegrenzen';
import { fehlerText } from '../../api/client';
import { ortFelder } from '../../anzeige/ortsfeldFormular';
import type { OrtsfeldWert } from '../../anzeige/ortsfeldWert';
import { Feld, Klappe, Taste } from '../bausteine';
import { EntwurfZeile } from '../kraefte/EntwurfZeile';
import { useEntwurf, useHasEntwurf } from '../kraefte/useEntwurf';
import { meldungWeg } from '../kraefte/useRueckwege';
import { OrtFeld } from './OrtFeld';
import type { TeilLage } from './teilLage';
import { LageKonflikt, type MeldungFolgen } from './useMeldungFolgen';

interface InDieLageProps {
  lage: TeilLage;
  /** Die Adresse der Akte: Darunter bleibt das Getippte. */
  adresse: string;
  inDieLage: MeldungFolgen['inDieLage'];
  /** Jedes neue Objekt klappt den Teil auf, etwa aus „Mehr“. */
  stelle: { offen: boolean } | undefined;
}

interface Eingaben {
  text: string;
  ort: OrtsfeldWert;
  /** Der fremde Text, der inzwischen in der Lage steht und den der nächste Druck ersetzt. */
  fremd: string | null;
}

const entwurfZiel = (adresse: string) => `${adresse}#in-die-lage`;

/**
 * Die Meldung in die Lage übernehmen, mit eigenem Text und Ort. Steht sie dort, gibt es nichts mehr zu
 * tun; hat jemand hier noch Text stehen, bleibt er, bis die Person ihn sendet oder verwirft.
 */
export function InDieLage(props: InDieLageProps) {
  const { meldung: m } = props.lage;
  const hasEntwurf = useHasEntwurf(entwurfZiel(props.adresse));
  if (m.lagerelevant && !hasEntwurf) return null;
  return <Formular {...props} hasEntwurf={hasEntwurf} />;
}

function Formular({
  lage: { einsatzId, meldung: m, gesperrt, laeuft, wege, senden },
  adresse,
  inDieLage,
  stelle,
  hasEntwurf,
}: InDieLageProps & { hasEntwurf: boolean }) {
  const { werte, grund, seitVorher, change, reject, verwerfen } = useEntwurf<Eingaben>(
    entwurfZiel(adresse),
    { text: m.inhalt, ort: { text: '', koordinate: null }, fremd: null },
  );
  const { text, ort, fremd } = werte;
  const [isOffen] = useState(hasEntwurf);
  const ortZuLang = ort.text.trim().length > MELDUNG_LAGE_ORT_MAX;

  const submit = async () => {
    if (gesperrt || laeuft || ortZuLang) return;
    reject(null);
    try {
      await senden({
        vorgang: 'in-die-lage',
        send: () =>
          wege.track([meldungWeg(m.id)], () =>
            inDieLage(m, { text, ort: ortFelder(ort) }, fremd ?? undefined),
          ),
        ablehnung: (g, e) =>
          `Nr. ${m.lfd_nr} nicht in die Lage übernommen: ${e instanceof LageKonflikt ? e.message : g}`,
        betrifft: () => [meldungWeg(m.id)],
      });
      verwerfen(() => undefined);
    } catch (e) {
      if (e instanceof LageKonflikt) reject(e.message, { werte: { fremd: e.text } });
      else reject(`Nicht übernommen: ${fehlerText(e)}`);
    }
  };

  return (
    <Klappe titel="In die Lage" teil="lage" offen={isOffen} stelle={stelle}>
      <div className="ll-formular">
        <EntwurfZeile
          seit={seitVorher}
          laeuft={laeuft}
          onVerwerfen={() => verwerfen(() => undefined)}
        />
        <Feld
          name="Text für die Lage"
          mehrzeilig
          wert={text}
          onWert={(neu) => change({ text: neu })}
          onUebernehmen={() => void submit()}
          laeuft={laeuft}
        />
        <OrtFeld
          einsatzId={einsatzId}
          name="Ort"
          etikett="Ort der Lagemeldung"
          wert={ort}
          onWert={(neu) => change({ ort: neu })}
          laeuft={laeuft}
          sucheGesperrt={gesperrt}
          fehler={
            ortZuLang
              ? `Zu lang: ${ort.text.trim().length} von höchstens ${MELDUNG_LAGE_ORT_MAX} Zeichen`
              : undefined
          }
        />
        {grund && (
          <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
            {grund}
          </p>
        )}
        <div>
          <Taste
            haupt={hasEntwurf}
            gesperrt={laeuft ? undefined : gesperrt}
            laeuft={laeuft}
            onClick={() => void submit()}
          >
            {fremd === null ? 'In die Lage übernehmen' : 'Trotzdem ersetzen'}
          </Taste>
        </div>
      </div>
    </Klappe>
  );
}
