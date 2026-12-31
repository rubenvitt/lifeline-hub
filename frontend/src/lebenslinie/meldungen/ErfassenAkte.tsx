import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { listeEinheiten } from '../../api/einheiten';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzAnzeige, Meldung, NeueMeldung } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { nurErfassen } from '../../einsatz/schreibrecht';
import { useStandardRufname } from '../../etb/useStandardRufname';
import { useFunktionsVorschlaege } from '../../fuehrung/useFunktionsVorschlaege';
import MeldungFormular from '../../meldungen/MeldungFormular';
import { toFormWerte } from '../../meldungen/toFormWerte';
import { erfasseMeldungOfflineFaehig } from '../../offline/schreiben';
import { vorgemerktText } from '../../offline/vorgemerktText';
import { lagemeldungenPfad, meldungenPfad } from '../../routing/deeplinks';
import { useFunkrufnamenQuellen } from '../../stammdaten/vorschlagsquellen';
import { Akte, scheiterText, useAkteEntwurf, useQuittung } from '../bausteine';
import { EntwurfZeile } from '../kraefte/EntwurfZeile';
import { useEntwurf, useHasEntwurf } from '../kraefte/useEntwurf';
import { useFormular } from '../kraefte/useFormular';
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
 *
 * Solange die Seite steht, hält sie die Felder. Lehnt der Server ab, hält der Rahmen, was gesendet
 * wurde: Die Ablehnung kommt oft erst, wenn die Person schon auf einer anderen Seite ist.
 */
export function ErfassenAkte({ einsatz, art, onErfasst }: ErfassenAkteProps) {
  const einsatzId = einsatz.id;
  const isLagemeldung = art === 'lagemeldung';
  const { benutzer } = useAuth();
  const melde = useQuittung();
  const { begin } = useAkteEntwurf();
  const ziel = `${isLagemeldung ? lagemeldungenPfad(einsatzId) : meldungenPfad(einsatzId)}?erfassen=${art}`;
  const { werte, grund, seitVorher, reject, verwerfen } = useEntwurf<{
    abgelehnt: NeueMeldung | null;
  }>(ziel, { abgelehnt: null });
  const hasAbgelehnte = useHasEntwurf(ziel);
  const { flaeche, senden, track, isUnterwegs } = useFormular({ ziel, hasFehler: false });
  /** Beim Öffnen war noch eine unterwegs: Was aus ihr wird, entscheidet, womit das Formular beginnt. */
  const [isWartend, setIsWartend] = useState(isUnterwegs);
  if (isWartend && !isUnterwegs) setIsWartend(false);
  const [runde, setRunde] = useState(0);
  const { show, thenReload } = useMeldungSpeicher(einsatzId);

  const { data: einheiten } = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
  });
  const { data: abschnitte } = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  const { standard: eigeneStelle } = useStandardRufname();
  const funktionsVorschlaege = useFunktionsVorschlaege(einsatzId);
  const vorschlagsquellen = useFunkrufnamenQuellen({
    einsatzId,
    funktionen: funktionsVorschlaege,
    uebernahme: true,
    aktiv: true,
  });

  const nenne = (daten: NeueMeldung) =>
    `${isLagemeldung ? 'Lagemeldung' : 'Meldung'} von ${daten.absender}`;
  const erfassen = useMutation({
    // Ohne Netz merkt die Funktion selbst vor; TanStack hielte die Mutation sonst an.
    networkMode: 'always',
    mutationFn: (daten: NeueMeldung) =>
      thenReload(async () => {
        if (!benutzer) throw new Error('Nicht angemeldet');
        return erfasseMeldungOfflineFaehig(benutzer.id, einsatzId, daten);
      })(),
    onSuccess: (ergebnis, daten) => {
      const was = nenne(daten);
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
        flaeche.current?.querySelector('textarea')?.scrollIntoView?.({ block: 'nearest' });
    },
  });

  const submit = (daten: NeueMeldung) =>
    track(async () => {
      let ergebnis: Awaited<ReturnType<typeof erfassen.mutateAsync>> | undefined;
      try {
        await senden({
          vorgang: 'erfassen',
          send: async () => {
            ergebnis = await erfassen.mutateAsync(daten);
          },
          ablehnung: (g, e) => scheiterText(`${nenne(daten)} nicht erfasst`, e, g),
        });
        return ergebnis;
      } catch (e) {
        reject(scheiterText('Nicht erfasst', e), { werte: { abgelehnt: daten } });
        throw e;
      }
    });

  return (
    <Akte titel={ERFASSEN[art]} kopf={null} fuss={null} ersetztHaupt>
      <div
        ref={flaeche}
        className="ll-meldung-erfassen"
        // Nicht beim Einfangen: Der Browser zeichnete dazwischen neu, und die erste Eingabe wäre weg.
        onInput={begin}
        onClick={begin}
      >
        <EntwurfZeile
          seit={seitVorher}
          laeuft={erfassen.isPending}
          onVerwerfen={() => {
            verwerfen(() => undefined);
            setRunde(runde + 1);
          }}
        />
        {/* Was eben erst abgelehnt wurde, sagt das Formular selbst. */}
        {hasAbgelehnte && grund && !erfassen.isPending && !erfassen.isError && (
          <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
            {grund}
          </p>
        )}
        {isWartend ? (
          <p role="status" className="ll-akte-satz">
            Die vorige wird noch gesendet.
          </p>
        ) : (
          <MeldungFormular
            key={runde}
            entwurf={hasAbgelehnte && werte.abgelehnt ? toFormWerte(werte.abgelehnt) : undefined}
            einsatzId={einsatzId}
            card={false}
            senden={erfassen.isPending}
            onAnlegen={submit}
            speicherung={erfassen}
            einheiten={einheiten}
            abschnitte={abschnitte}
            funktionsVorschlaege={funktionsVorschlaege}
            vorschlagsquellen={vorschlagsquellen}
            eigeneStelle={eigeneStelle}
            {...(isLagemeldung
              ? { artVorgabe: 'lagemeldung', serie: false }
              : { ohneLagemeldungsart: nurErfassen(einsatz, 'meldungen') })}
          />
        )}
      </div>
    </Akte>
  );
}
