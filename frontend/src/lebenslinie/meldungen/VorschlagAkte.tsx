import { use, useLayoutEffect, useState, type ReactNode } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import { MELDUNGEN_SEITE } from '../../api/meldungen';
import type { Meldung, ReportSuggestion } from '../../api/types';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { neueClientId } from '../../offline/clientId';
import { Akte, Rueckfrage, scheiterText, Taste, useAkteEntwurf, Zustandszeile } from '../bausteine';
import { PlatzLageContext } from '../bausteine/platzLage';
import { RueckwegZeile } from '../kraefte/RueckwegZeile';
import { useSchritte } from '../kraefte/SchritteContext';
import { useFormular } from '../kraefte/useFormular';
import { useHandlung } from '../kraefte/useHandlung';
import { useKeepFocus } from '../kraefte/useKeepFocus';
import { useLetzterStand } from '../kraefte/useLetzterStand';
import { eingangWeg, meldungWeg } from '../kraefte/useRueckwege';
import { useVerbleib, type VorschlagSchritte } from './useVorschlaege';
import { describeHerkunft, VERFALL_STUNDEN, zeitVon } from './vorschlaege';
import type { Ziel } from './ziel';
import '../kraefte/KraefteSeite.css';
import '../kraefte/Schritte.css';
import '../liste/Akteninhalt.css';
import './MeldungAkte.css';
import './VorschlagZeile.css';

interface VorschlagAkteProps {
  einsatzId: number;
  isOhneNetz: boolean;
  /** Fehlt, solange die Liste lädt und sobald er nicht mehr offen ist. */
  vorschlag: ReportSuggestion | undefined;
  /** Der Zustand der Liste, aus der er kommt. */
  zustand: AbrufZustand;
  fehler: unknown;
  onErneut: () => void;
  zeit: (utc: string) => string;
  /** Die Adresse dieser Akte: Dorthin führt eine Ablehnung, die erst nach dem Schließen kommt. */
  adresse: string;
  /** Der Satz, der statt der Schritte dasteht (`sperre.ts`). */
  sperre: string | null;
  schritte: VorschlagSchritte;
  /** Der nächste offene Eingang; `null`: Es ist der letzte. */
  naechster: Ziel | null;
  onNaechster: (ziel: Ziel) => void;
  /** Zeigt die Meldung, die daraus wurde, an seiner Stelle. */
  onMeldung: (id: number) => void;
  /** Von welcher Meldung „Gelesen, nächste“ hierher führte. */
  vorige: number | null;
}

/** Ein fremder Name kann beliebig lang sein; ganz steht er im Inhalt. */
const TITEL_MAX = 48;
const cut = (wer: string): string => {
  if (wer.length <= TITEL_MAX) return wer;
  return `${wer.slice(0, TITEL_MAX).trimEnd()}…${wer.endsWith('“') ? '“' : ''}`;
};

/** Ein Eingang von einem Fremdsystem, den noch niemand geprüft hat: übernehmen oder verwerfen. */
export function VorschlagAkte(props: VorschlagAkteProps) {
  // Übernimmt oder verwirft ihn jemand anders, oder verfällt er, bleibt sein Text stehen.
  const { ding, fehlt } = useLetzterStand(props.vorschlag);
  const { zustand, fehler, onErneut } = props;
  if (ding) return <Geladen {...props} vorschlag={ding} isWeg={fehlt && zustand === 'daten'} />;
  return (
    <Akte titel="Eingang" kopf={null} fuss={null}>
      {zustand === 'daten' ? (
        <p className="ll-akte-satz">
          Dieser Eingang ist nicht mehr offen: übernommen, verworfen oder abgelaufen.
        </p>
      ) : zustand === 'fehler' ? (
        <div className="ll-akte-fehler">
          <Zustandszeile zustand="nichtGeladen" text="Eingang" />
          {!!fehler && <p>{fehlerText(fehler)}</p>}
          <Taste onClick={onErneut}>Erneut laden</Taste>
        </div>
      ) : (
        <Zustandszeile
          zustand={zustand === 'gesperrt' ? 'keineFreigabe' : 'laedt'}
          text="Eingang"
        />
      )}
    </Akte>
  );
}

function Geladen({
  einsatzId,
  isOhneNetz,
  vorschlag: v,
  isWeg: isNichtInListe,
  zeit,
  adresse,
  sperre,
  schritte,
  naechster,
  onNaechster,
  onMeldung,
  vorige,
}: VorschlagAkteProps & {
  vorschlag: ReportSuggestion;
  /** Er steht noch da, ist aber nicht mehr offen. */
  isWeg: boolean;
}) {
  const { isHandy = false } = use(PlatzLageContext);
  const { wege } = useSchritte();
  const { verwerfen } = useAkteEntwurf();
  const { flaeche, beginSenden, meldeErfolg, senden } = useFormular({
    ziel: adresse,
    hasFehler: false,
  });
  const { run, laeuftAn, gruende } = useHandlung(wege, senden);
  // Eine je geöffnetem Eingang: Ging die Antwort verloren, legt der zweite Druck keine zweite an.
  const [clientId] = useState(neueClientId);
  /** Von hier aus getan. Er fehlt dann in der Liste, ohne dass jemand anders etwas tat. */
  const [isGetan, setIsGetan] = useState(false);
  const sachen = [eingangWeg(v.id)];
  const laeuft = laeuftAn(sachen) || isGetan;
  const isWeg = isNichtInListe && !laeuft;
  const verbleib = useVerbleib(einsatzId, v, isWeg);
  const { isFetching, isError } = verbleib;
  const fund = verbleib.data?.fund;
  const herkunft = describeHerkunft(v.source);

  const hasAeltere = !!verbleib.data?.hasAeltere;

  type Fuss = 'offen' | 'sucht' | 'unbekannt' | 'sicher' | 'moeglich' | 'keine';
  const fuss: Fuss = !isWeg
    ? 'offen'
    : fund
      ? fund.isSicher
        ? 'sicher'
        : 'moeglich'
      : fund === null && !isError
        ? 'keine'
        : isError || isOhneNetz
          ? 'unbekannt'
          : 'sucht';

  // Er kann unter dem Finger verschwinden, und an der Stelle der Taste steht dann eine andere.
  const riegel = useBestaetigungsRiegel();
  useLayoutEffect(() => {
    riegel.angefragt();
    // Der Riegel ist je Bild ein neuer; er zählt in einem Ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fuss]);

  const focusFuss = () => {
    const akte = flaeche.current?.closest<HTMLElement>('.ll-akte');
    (akte?.querySelector<HTMLElement>('.ll-akte-fuss button') ?? akte)?.focus({
      preventScroll: true,
    });
  };
  useKeepFocus(laeuft, focusFuss);

  /** Danach steht die Meldung an seiner Stelle. */
  const press = async (
    vorgang: 'uebernehmen' | 'erfassen',
    scheitert: string,
    tu: () => Promise<Meldung | null>,
  ) => {
    if (riegel.gesperrt() || laeuft) return;
    let neu: Meldung | null = null;
    const send = async () => {
      neu = await tu();
      if (neu) setIsGetan(true);
    };
    if (!(await run({ vorgang, sachen, betrifft: () => sachen, send, scheitert }))) return;
    // `null`: Jemand war schneller. Was daraus wurde, steht jetzt da.
    const { id } = (neu as Meldung | null) ?? {};
    if (id !== undefined) verwerfen(() => onMeldung(id));
  };
  const take = () =>
    press('uebernehmen', 'Eingang nicht übernommen', () => schritte.uebernimm(v, clientId));
  const enterNew = () =>
    press('erfassen', 'Nicht erfasst', async () => {
      // Vielleicht hat es inzwischen jemand getan; dann zeigt die Akte seine Meldung.
      const { data } = await verbleib.refetch();
      return data?.fund?.isSicher ? null : schritte.erfasseNeu(v);
    });
  const discard = () =>
    senden({
      vorgang: 'verwerfen',
      send: () =>
        wege.track(sachen, async () => {
          if (!(await schritte.verwirf(v))) return;
          setIsGetan(true);
          if (naechster) verwerfen(() => onNaechster(naechster));
          else verwerfen();
        }),
      ablehnung: (grund, e) => scheiterText('Eingang nicht verworfen', e, grund),
      betrifft: () => sachen,
    });

  const oeffnen = (m: Meldung) => (
    <Taste
      haupt
      onClick={() => {
        if (!riegel.gesperrt()) verwerfen(() => onMeldung(m.id));
      }}
    >
      Nr. {m.lfd_nr} öffnen
    </Taste>
  );
  const neuErfassen = (haupt: boolean) => (
    <Taste
      haupt={haupt}
      laeuft={laeuft}
      gesperrt={isOhneNetz ? 'ohne Netz' : undefined}
      onClick={() => void enterNew()}
    >
      Als neue Meldung erfassen
    </Taste>
  );
  const erneut = (
    <Taste laeuft={isFetching} laeuftText="Lädt" onClick={() => void verbleib.refetch()}>
      Erneut laden
    </Taste>
  );
  const renderTasten = (): ReactNode => {
    if (fuss === 'sicher') return fund && oeffnen(fund.meldung);
    // Zuerst nachsehen: Ein zweites Mal erfasst ist sie schnell, zurück geht es nicht.
    if (fuss === 'moeglich')
      return (
        fund && (
          <>
            {oeffnen(fund.meldung)}
            {!sperre && neuErfassen(false)}
          </>
        )
      );
    if (fuss === 'sucht') return null;
    if (fuss === 'unbekannt') return !isOhneNetz && erneut;
    if (sperre) return <p className="ll-akte-folge">{sperre}</p>;
    if (fuss === 'keine') return neuErfassen(!hasAeltere);
    return (
      <>
        <Taste haupt laeuft={laeuft} onClick={() => void take()}>
          Als Meldung übernehmen
        </Taste>
        <Rueckfrage
          taste="Verwerfen"
          frage="Eingang verwerfen?"
          folge={`Er lässt sich danach nicht mehr übernehmen.${naechster ? ' Weiter geht es mit dem nächsten.' : ''}`}
          wartet={laeuft}
          onJa={discard}
        />
      </>
    );
  };

  const VERBLEIB: Record<Fuss, string | null> = {
    offen: null,
    sucht: 'Nicht mehr offen. Wird nachgesehen, was daraus wurde.',
    unbekannt: `Nicht mehr offen. Ob eine Meldung daraus wurde, ist ${isOhneNetz ? 'ohne Netz nicht zu sehen' : 'nicht geladen'}.`,
    sicher: `Schon übernommen, steht als Nr. ${fund?.meldung.lfd_nr} da.`,
    moeglich: `Nicht mehr offen. Nr. ${fund?.meldung.lfd_nr} kommt aus derselben Quelle und kann daraus entstanden sein.`,
    // Was aus ihm wurde, sagt der Server nicht: Hier steht nur, was die Suche ergab.
    keine: hasAeltere
      ? `Nicht mehr offen. Unter den offenen und den jüngsten ${MELDUNGEN_SEITE} erledigten Meldungen wurde keine dazu gefunden.`
      : `${
          verbleib.data?.isAbgelaufen
            ? `Abgelaufen. Ein Eingang verfällt nach ${VERFALL_STUNDEN} Stunden.`
            : 'Nicht mehr offen.'
        } Eine Meldung dazu wurde nicht gefunden.`,
  };
  const name = v.source.sender_name?.trim();
  const tasten = renderTasten();

  return (
    <Akte
      titel={cut(herkunft.wer)}
      kopf={
        <span>
          {isWeg ? 'Eingang' : 'Nicht geprüft'}, {zeit(zeitVon(v))}
        </span>
      }
      fuss={
        (tasten || gruende.length > 0) && (
          <>
            {gruende.map((grund) => (
              <p key={grund} role="alert" className="ll-akte-folge ll-akte-ablehnung">
                {grund}
              </p>
            ))}
            {tasten}
          </>
        )
      }
    >
      <div ref={flaeche} className="ll-meldung-akte ll-eingang-akte">
        {isHandy && vorige !== null && (
          <RueckwegZeile
            wege={wege}
            eintrag={meldungWeg(vorige)}
            onSenden={senden}
            onUeberholt={(vorgang) => {
              beginSenden(vorgang);
              meldeErfolg(vorgang);
            }}
            onVerlust={focusFuss}
          />
        )}
        {/* Immer da: Sonst sagt ein Vorleseprogramm nicht an, dass jemand schneller war. */}
        <div role="status">
          {VERBLEIB[fuss] && <p className="ll-akte-satz">{VERBLEIB[fuss]}</p>}
        </div>
        <p className="ll-akte-wortlaut">{v.text}</p>
        <dl className="ll-eingang-angaben">
          <dt>Quelle</dt>
          <dd>{[herkunft.weg, v.access?.name].filter(Boolean).join(', ')}</dd>
          <dt>Absender</dt>
          <dd>{[name, v.source.sender_id].filter(Boolean).join(', ')}</dd>
          <dt>Signatur</dt>
          <dd>{herkunft.signatur}</dd>
          {v.sent_at && (
            <>
              <dt>Gesendet</dt>
              <dd>
                {zeit(v.sent_at)}
                {zeitVon(v) !== v.sent_at && ', die Uhr der Quelle geht falsch'}
              </dd>
            </>
          )}
          <dt>Empfangen</dt>
          <dd>{zeit(v.received_at)}</dd>
        </dl>
      </div>
    </Akte>
  );
}
