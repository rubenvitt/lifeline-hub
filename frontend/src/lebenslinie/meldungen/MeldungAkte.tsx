import { use, useLayoutEffect, type ReactNode } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import type { LageMeldung, Meldung } from '../../api/types';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { Akte, Menue, Rueckfrage, Taste, useAkteEntwurf, Zustandszeile } from '../bausteine';
import { PlatzLageContext } from '../bausteine/platzLage';
import { RueckwegZeile } from '../kraefte/RueckwegZeile';
import { useSchritte } from '../kraefte/SchritteContext';
import { useFormular } from '../kraefte/useFormular';
import { useHandlung } from '../kraefte/useHandlung';
import { useKeepFocus } from '../kraefte/useKeepFocus';
import { useLetzterStand } from '../kraefte/useLetzterStand';
import { meldungWeg } from '../kraefte/useRueckwege';
import { ENDGUELTIG } from '../kraefte/zuordnen';
import { useUmstaende } from '../rahmen/useUmstaende';
import { EmpfangBestaetigen } from './EmpfangBestaetigen';
import { MeldungVerlauf } from './MeldungVerlauf';
import { MeldungStand } from './MeldungZeile';
import type { Bearbeiter, Schritt, SchrittKey } from './naechsterSchritt';
import { NurUebernommen, type MeldungSchritte } from './useMeldungSchritte';
import './MeldungAkte.css';

interface MeldungAkteProps {
  /** Fehlt, solange sie einzeln geladen wird. */
  meldung: Meldung | undefined;
  zustand: AbrufZustand;
  fehler: unknown;
  onErneut: () => void;
  jetzt: Date;
  zeit: (utc: string) => string;
  /** Die Adresse dieser Akte: Dorthin führt eine Ablehnung, die erst nach dem Schließen kommt. */
  adresse: string;
  getBearbeiter: (m: Meldung) => Bearbeiter | null;
  getSchritt: (m: Meldung) => Schritt;
  /** Der Satz, der statt der Schritte dasteht (`sperre.ts`). */
  getSperre: (m: Meldung) => string | null;
  schritte: MeldungSchritte;
  lage: Pick<LageMeldung, 'erstellt_at'> | undefined;
  /** Wohin „Gelesen, nächste“ führt; `null`: Es ist die letzte. */
  naechste: number | null;
  onNaechste: (id: number, von: number) => void;
  /** Von welcher „Gelesen, nächste“ hierher führte. */
  vorige: number | null;
}

/** Schritte mit einem Druck. Was dahinter kommt, steht je Schritt an der Taste. */
type Druck = 'lesen' | 'uebernehmen' | 'erledigen' | 'oeffnen';
const DRUCK: Record<
  Druck,
  { text: string; tu: keyof Omit<MeldungSchritte, 'uebernimmVon'>; scheitert: string }
> = {
  lesen: { text: 'Gelesen', tu: 'lies', scheitert: 'nicht als gelesen eingetragen' },
  uebernehmen: { text: 'Ich übernehme das', tu: 'uebernimm', scheitert: 'nicht übernommen' },
  erledigen: { text: 'Erledigt', tu: 'erledige', scheitert: 'nicht als erledigt eingetragen' },
  oeffnen: { text: 'Wieder öffnen', tu: 'oeffneWieder', scheitert: 'nicht wieder geöffnet' },
};
const isDruck = (key: SchrittKey): key is Druck => key in DRUCK;
/** Womit die Meldung getan ist: Danach steht die nächste da. */
const FUEHRT_WEITER: readonly Druck[] = ['lesen', 'erledigen'];

/** Eine Meldung ganz: von wem, wann, der Wortlaut, wie er kam, ihr Weg und was als Nächstes zu tun ist. */
export function MeldungAkte(props: MeldungAkteProps) {
  // Erledigt sie jemand anders, verlässt sie die Liste und lädt einzeln neu: Der Text bleibt stehen.
  const { ding: m, fehlt } = useLetzterStand(props.meldung);
  const { zustand, fehler, onErneut } = props;
  if (m) return <Geladen {...props} meldung={m} isUnbekannt={fehlt} />;
  return (
    <Akte titel="Meldung" kopf={null} fuss={null}>
      {zustand === 'fehler' ? (
        <div className="ll-meldung-fehler">
          <Zustandszeile zustand="nichtGeladen" text="Meldung" />
          <p>{fehlerText(fehler)}</p>
          <Taste onClick={onErneut}>Erneut laden</Taste>
        </div>
      ) : (
        <Zustandszeile
          zustand={zustand === 'gesperrt' ? 'keineFreigabe' : 'laedt'}
          text="Meldung"
        />
      )}
    </Akte>
  );
}

function Geladen({
  meldung: m,
  isUnbekannt,
  zustand,
  onErneut,
  jetzt,
  zeit,
  adresse,
  getBearbeiter,
  getSchritt,
  getSperre,
  schritte,
  lage,
  naechste,
  onNaechste,
  vorige,
}: MeldungAkteProps & {
  meldung: Meldung;
  /** Sie steht noch da, aber ob sie noch so ist, weiß gerade niemand. */
  isUnbekannt: boolean;
}) {
  const { isHandy = false } = use(PlatzLageContext);
  const { hand } = useUmstaende();
  const { wege } = useSchritte();
  const { verwerfen } = useAkteEntwurf();
  const { flaeche, beginSenden, meldeErfolg, senden } = useFormular({
    ziel: adresse,
    hasFehler: false,
  });
  const { run, laeuftAn, gruende } = useHandlung(wege, senden);
  const sachen = [meldungWeg(m.id)];
  const laeuft = laeuftAn(sachen);
  const bearbeiter = getBearbeiter(m);
  const { fuss, mehr, hasHaupt } = getSchritt(m);
  const sperre = getSperre(m);

  // An der Stelle einer Taste steht nach ihrem Druck die nächste, auch die der nächsten Meldung: Der
  // zweite Tipp eines Doppeltipps mit Handschuh hakte sie ungelesen ab.
  const riegel = useBestaetigungsRiegel();
  const stelle = fuss.join();
  useLayoutEffect(() => {
    riegel.angefragt();
    // Der Riegel ist je Bild ein neuer; er zählt in einem Ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stelle]);

  const focusFuss = () => {
    const akte = flaeche.current?.closest<HTMLElement>('.ll-akte');
    (akte?.querySelector<HTMLElement>('.ll-akte-fuss button') ?? akte)?.focus({
      preventScroll: true,
    });
  };
  useKeepFocus(laeuft, focusFuss);

  const name = `Nr. ${m.lfd_nr}`;
  const send = (vorgang: string, scheitert: string, tu: () => Promise<void>) =>
    run({
      vorgang,
      sachen,
      betrifft: () => sachen,
      send: tu,
      scheitert: `${name} ${scheitert}`,
      nennt: (e) => (e instanceof NurUebernommen ? e.message : undefined),
    });
  /** Aus einer `Rueckfrage`: Sie zeigt ihre Ablehnung selbst; ist die Akte zu, steht sie im Rahmen. */
  const sendGefragt = (vorgang: 'bestaetigen' | 'uebernehmenVon', tu: () => Promise<void>) =>
    senden({
      vorgang,
      send: () => wege.track(sachen, tu),
      ablehnung: (grund, e) =>
        e instanceof NurUebernommen
          ? `${name}: ${e.message}`
          : `${name} ${vorgang === 'bestaetigen' ? 'nicht bestätigt' : 'nicht übernommen'}: ${grund}`,
      betrifft: () => sachen,
    });
  const press = async (key: Druck) => {
    if (riegel.gesperrt() || laeuft || isUnbekannt) return;
    const { tu, scheitert } = DRUCK[key];
    // Vor dem Schreiben: Was inzwischen dazukommt, schiebt sich niemandem unter den Finger.
    const ziel = naechste;
    if (!(await send(key, scheitert, () => schritte[tu](m)))) return;
    if (!FUEHRT_WEITER.includes(key)) return;
    if (ziel === null) verwerfen();
    else verwerfen(() => onNaechste(ziel, m.id));
  };

  const textVon = (key: Druck) =>
    key === 'lesen' && naechste !== null ? 'Gelesen, nächste' : DRUCK[key].text;
  const renderTaste = (key: SchrittKey, isErste: boolean): ReactNode => {
    const haupt = hasHaupt && isErste;
    if (key === 'bestaetigen')
      return (
        <EmpfangBestaetigen
          key={key}
          haupt={haupt}
          meldung={m}
          wartet={laeuft || isUnbekannt}
          onJa={() => sendGefragt(key, () => schritte.bestaetige(m))}
        />
      );
    if (key === 'uebernehmenVon' && bearbeiter)
      return (
        <Rueckfrage
          key={key}
          haupt={haupt}
          taste={`Von ${bearbeiter.wer} übernehmen`}
          frage={`${name} von ${bearbeiter.wer} übernehmen?`}
          folge={`Danach steht sie bei mir. ${ENDGUELTIG}`}
          wartet={laeuft || isUnbekannt}
          onJa={() => sendGefragt(key, () => schritte.uebernimmVon(m, bearbeiter.wer))}
        />
      );
    if (!isDruck(key)) return null;
    return (
      <Taste key={key} haupt={haupt} laeuft={laeuft || isUnbekannt} onClick={() => void press(key)}>
        {textVon(key)}
      </Taste>
    );
  };

  const punkte = mehr.filter(isDruck).map((key) => ({
    text: textVon(key),
    onWahl: () => void press(key),
    gesperrt: laeuft || isUnbekannt ? 'läuft' : undefined,
  }));
  // Mit Handschuh passen auch am Rechner nicht drei in eine Reihe.
  const isMenueImFuss = !isHandy && hand === 'handschuh';
  const renderFuss = (): ReactNode => {
    if (sperre) return <p className="ll-akte-folge">{sperre}</p>;
    if (isUnbekannt && zustand === 'fehler')
      return (
        <>
          <p className="ll-akte-folge">Der neue Stand ist nicht geladen.</p>
          <Taste onClick={onErneut}>Erneut laden</Taste>
        </>
      );
    // Solange der Einsatz lädt, ist nicht bekannt, was die Person darf.
    if (fuss.length === 0) return null;
    return (
      <>
        {gruende.map((grund) => (
          <p key={grund} role="alert" className="ll-akte-folge ll-akte-ablehnung">
            {grund}
          </p>
        ))}
        {fuss.map((key, i) => renderTaste(key, i === 0))}
        {!isHandy && !isMenueImFuss && mehr.map((key) => renderTaste(key, false))}
        {isMenueImFuss && punkte.length > 0 && <Menue punkte={punkte} />}
      </>
    );
  };

  const rueckweg = (id: number) => (
    <RueckwegZeile
      key={id}
      wege={wege}
      eintrag={meldungWeg(id)}
      onSenden={senden}
      onUeberholt={(vorgang) => {
        beginSenden(vorgang);
        meldeErfolg(vorgang);
      }}
      onVerlust={focusFuss}
    />
  );

  return (
    <Akte
      titel={m.absender}
      kopf={
        <span>
          {name}, {zeit(m.ereigniszeit)}
        </span>
      }
      mehr={sperre ? [] : punkte}
      fuss={renderFuss()}
    >
      <div ref={flaeche} className="ll-meldung-akte">
        {/* Am Handy verdeckt die Akte die Quittung: Was eben geschah, stünde sonst nirgends. */}
        {isHandy && vorige !== null && rueckweg(vorige)}
        {rueckweg(m.id)}
        <p className="ll-meldung-wortlaut">{m.inhalt}</p>
        <MeldungStand meldung={m} bearbeiter={bearbeiter} jetzt={jetzt} zeit={zeit} />
        <MeldungVerlauf meldung={m} bearbeiter={bearbeiter} lage={lage} zeit={zeit} />
      </div>
    </Akte>
  );
}
