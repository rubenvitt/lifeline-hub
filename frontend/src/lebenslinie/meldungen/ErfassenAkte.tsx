import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import { listeEinheiten } from '../../api/einheiten';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzAnzeige, Meldung, NeueMeldung } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { nurErfassen } from '../../einsatz/schreibrecht';
import { useStandardRufname } from '../../etb/useStandardRufname';
import { useFunktionsVorschlaege } from '../../fuehrung/useFunktionsVorschlaege';
import MeldungFormular from '../../meldungen/MeldungFormular';
import { erfasseMeldungOfflineFaehig } from '../../offline/schreiben';
import { vorgemerktText } from '../../offline/vorgemerktText';
import { useFunkrufnamenQuellen } from '../../stammdaten/vorschlagsquellen';
import { Akte, useAkteEntwurf, useQuittung } from '../bausteine';
import { ERFASSEN } from './MeldungenGerippe';
import { useMeldungSpeicher } from './useMeldungSpeicher';
import type { ErfassenArt } from './useMeldungenAdresse';
import './ErfassenAkte.css';

interface ErfassenAkteProps {
  einsatz: EinsatzAnzeige;
  /** Bleibt, wie sie beim Öffnen war, auch wenn die Seite danach die andere Sicht zeigt. */
  art: ErfassenArt;
  /** Der Server hat sie angenommen. */
  onErfasst: (neu: Meldung) => void;
}

/**
 * „Meldung erfassen“ im Platz der Seite: das bisherige Formular. Am Funk folgt eine auf die andere, also
 * bleibt es nach dem Speichern leer stehen. Eine Lagemeldung ist einzeln, danach geht es zu.
 */
export function ErfassenAkte({ einsatz, art, onErfasst }: ErfassenAkteProps) {
  const einsatzId = einsatz.id;
  const isLagemeldung = art === 'lagemeldung';
  const { benutzer } = useAuth();
  const melde = useQuittung();
  const { begin, verwerfen } = useAkteEntwurf();
  const { show, thenReload } = useMeldungSpeicher(einsatzId);
  const platz = useRef<HTMLDivElement>(null);

  const { data: einheiten } = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
  });
  const { data: abschnitte } = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  const funktionsVorschlaege = useFunktionsVorschlaege(einsatzId);
  const vorschlagsquellen = useFunkrufnamenQuellen({
    einsatzId,
    funktionen: funktionsVorschlaege,
    uebernahme: true,
    aktiv: true,
  });

  const erfassen = useMutation({
    // Ohne Netz merkt die Funktion selbst vor; TanStack hielte die Mutation sonst an.
    networkMode: 'always',
    mutationFn: (daten: NeueMeldung) =>
      thenReload(async () => {
        if (!benutzer) throw new Error('Nicht angemeldet');
        return erfasseMeldungOfflineFaehig(benutzer.id, einsatzId, daten);
      })(),
    onSuccess: (ergebnis, daten) => {
      const was = `${isLagemeldung ? 'Lagemeldung' : 'Meldung'} von ${daten.absender}`;
      if (ergebnis.zustand === 'vorgemerkt') melde({ text: vorgemerktText(ergebnis.grund, was) });
      else if (ergebnis.zustand === 'beantragt') melde({ text: `Beantragt: ${was}` });
      else {
        const neu = ergebnis.daten;
        onErfasst(neu);
        show(neu);
        melde({ text: `Nr. ${neu.lfd_nr} erfasst` });
      }
      // Eine Meldung ist erledigt, das Formular bleibt; es leert sich selbst und behält, was es soll.
      verwerfen(isLagemeldung ? undefined : () => undefined);
      // Die nächste beginnt oben beim Wortlaut; „Erfassen“ steht am Handy weit darunter.
      if (!isLagemeldung)
        platz.current?.querySelector('textarea')?.scrollIntoView?.({ block: 'nearest' });
    },
  });

  return (
    <Akte titel={ERFASSEN[art]} kopf={null} fuss={null} ersetztHaupt>
      <div
        ref={platz}
        className="ll-meldung-erfassen"
        onInputCapture={begin}
        onClickCapture={begin}
      >
        <MeldungFormular
          einsatzId={einsatzId}
          card={false}
          senden={erfassen.isPending}
          onAnlegen={(daten) => erfassen.mutateAsync(daten)}
          speicherung={erfassen}
          einheiten={einheiten}
          abschnitte={abschnitte}
          funktionsVorschlaege={funktionsVorschlaege}
          vorschlagsquellen={vorschlagsquellen}
          eigeneStelle={useStandardRufname().standard}
          {...(isLagemeldung
            ? { artVorgabe: 'lagemeldung', serie: false }
            : { ohneLagemeldungsart: nurErfassen(einsatz, 'meldungen') })}
        />
      </div>
    </Akte>
  );
}
