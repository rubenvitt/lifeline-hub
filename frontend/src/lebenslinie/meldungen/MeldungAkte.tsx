import {
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import type { LageMeldung, Meldung } from '../../api/types';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { hasGeltendenAuftrag } from '../../meldungen/meldungKennzahlen';
import {
  Akte,
  Menue,
  Rueckfrage,
  scheiterText,
  Taste,
  useAkteEntwurf,
  Zustandszeile,
} from '../bausteine';
import type { MenuePunkt } from '../bausteine/Menue';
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
import { DRUCK, isDruck, type Druck } from './druck';
import { EmpfangBestaetigen } from './EmpfangBestaetigen';
import { MeldungDialoge, type OffenerDialog } from './MeldungDialoge';
import { MeldungInDerLage } from './MeldungInDerLage';
import { MeldungTeile } from './MeldungTeile';
import { MeldungVerlauf } from './MeldungVerlauf';
import { MeldungStand, type AuftragStand } from './MeldungZeile';
import { addEinarbeiten, type Bearbeiter, type Schritt, type SchrittKey } from './naechsterSchritt';
import { TEIL_IN_DIE_LAGE, type TeilLage } from './teilLage';
import type { Ziel } from './ziel';
import { useKuerzel, type SchrittKuerzel } from './useKuerzel';
import { useMeldungFolgen } from './useMeldungFolgen';
import { NurUebernommen, type MeldungSchritte } from './useMeldungSchritte';
import type { Sicht } from './useMeldungenAdresse';
import { useMeldungUmfeld } from './useMeldungUmfeld';
import '../kraefte/KraefteSeite.css';
import '../kraefte/Schritte.css';
import '../kraefte/EinheitAkte.css';
import '../liste/Akteninhalt.css';
import './MeldungAkte.css';

interface MeldungAkteProps {
  einsatzId: number;
  isOhneNetz: boolean;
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
  getAuftrag: (m: Meldung) => AuftragStand | undefined;
  getSchritt: (m: Meldung) => Schritt;
  /** Der Satz, der statt der Schritte dasteht (`sperre.ts`). */
  getSperre: (m: Meldung) => string | null;
  schritte: MeldungSchritte;
  /** Dieselbe Meldung, wie sie in der Lage steht, wenn sie dort zu lesen ist. */
  lage: LageMeldung | undefined;
  sicht: Sicht;
  /** Trägt sie als eingearbeitet ein; fehlt ohne das Recht dazu. */
  onEinarbeiten: ((l: LageMeldung) => Promise<void>) | undefined;
  /** Wohin „Gelesen, nächste“ oder „Eingearbeitet, nächste“ führt; `null`: Es ist die letzte. */
  naechste: Ziel | null;
  onNaechste: (ziel: Ziel, von: number) => void;
  /** Von welcher „Gelesen, nächste“ hierher führte. */
  vorige: number | null;
  /** Ein Kürzel auf ihrer Zeile, das erst hier weitergeht. Gilt einmal, danach ruft sie `onKuerzel`. */
  kuerzel: { taste: SchrittKuerzel } | null;
  onKuerzel: () => void;
}

/** Steht im Tooltip der Taste; „In die Lage“ hat L (`useKuerzel.ts`, `hilfe/tastenkuerzel.ts`). */
const KUERZEL_AN: Partial<Record<SchrittKey, string>> = {
  lesen: 'G',
  erledigen: 'E',
  auftrag: 'A',
};
/** Womit sie in dieser Sicht getan ist: Danach steht die nächste da. */
const FUEHRT_WEITER: Record<Sicht, readonly Druck[]> = {
  meldungen: ['lesen', 'erledigen'],
  lage: ['einarbeiten'],
};
/** Was es im Namen sagt: Wer „nächste“ liest, weiß, dass gleich eine andere dasteht. */
const NENNT_NAECHSTE: Record<Sicht, Druck> = { meldungen: 'lesen', lage: 'einarbeiten' };

/** Eine Meldung ganz: von wem, wann, der Wortlaut, wie er kam, ihr Weg und was als Nächstes zu tun ist. */
export function MeldungAkte(props: MeldungAkteProps) {
  // Erledigt sie jemand anders, verlässt sie die Liste und lädt einzeln neu: Der Text bleibt stehen.
  const { ding: m, fehlt } = useLetzterStand(props.meldung);
  const { zustand, fehler, onErneut } = props;
  if (m) return <Geladen {...props} meldung={m} isUnbekannt={fehlt} />;
  return (
    <Akte titel="Meldung" kopf={null} fuss={null}>
      {zustand === 'fehler' ? (
        <div className="ll-akte-fehler">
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
  einsatzId,
  isOhneNetz,
  meldung: m,
  isUnbekannt,
  zustand,
  onErneut,
  jetzt,
  zeit,
  adresse,
  getBearbeiter,
  getAuftrag,
  getSchritt,
  getSperre,
  schritte,
  lage,
  sicht,
  onEinarbeiten,
  naechste,
  onNaechste,
  vorige,
  kuerzel,
  onKuerzel,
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
  const isLage = sicht === 'lage';
  const einarbeiten = isLage && lage?.is_neu ? onEinarbeiten : undefined;
  const schritt = getSchritt(m);
  const { fuss, mehr, hasHaupt } = einarbeiten ? addEinarbeiten(schritt) : schritt;
  const sperre = getSperre(m);
  const umfeld = useMeldungUmfeld(einsatzId, m);
  const { recht } = umfeld;
  const folgen = useMeldungFolgen(einsatzId);
  const teilLage: TeilLage = {
    einsatzId,
    meldung: m,
    gesperrt: isOhneNetz ? 'ohne Netz' : undefined,
    laeuft: laeuft || isUnbekannt,
    wege,
    senden,
  };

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

  const [dialog, setDialog] = useState<OffenerDialog | null>(null);
  /** Wovon aus das Fenster aufging: Dorthin geht der Fokus zurück, wenn es die Stelle noch gibt. */
  const dialogVon = useRef<Element | null>(null);
  const openDialog = (art: OffenerDialog['art']) => {
    dialogVon.current = document.activeElement;
    setDialog({ art, meldung: m });
  };
  useEffect(() => {
    const von = dialogVon.current;
    if (dialog || !von) return;
    dialogVon.current = null;
    // Mit dem Fenster ist der Fokus weg, oft auch die Taste, die es öffnete.
    if (document.activeElement !== document.body) return;
    if (von instanceof HTMLElement && von.isConnected) von.focus({ preventScroll: true });
    else focusFuss();
    // Nur wenn das Fenster auf- oder zugeht.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog]);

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
          : scheiterText(
              `${name} ${vorgang === 'bestaetigen' ? 'nicht bestätigt' : 'nicht übernommen'}`,
              e,
              grund,
            ),
      betrifft: () => sachen,
    });
  const press = async (key: Druck) => {
    if (riegel.gesperrt() || laeuft || isUnbekannt) return;
    const { tu, scheitert } = DRUCK[key];
    // Vor dem Schreiben: Was inzwischen dazukommt, schiebt sich niemandem unter den Finger.
    const ziel = naechste;
    const execute = () => (tu ? schritte[tu](m) : einarbeiten!(lage!));
    if (!(await send(key, scheitert, execute))) return;
    if (!FUEHRT_WEITER[sicht].includes(key)) return;
    if (ziel === null) verwerfen();
    else verwerfen(() => onNaechste(ziel, m.id));
  };

  const [lageStelle, setLageStelle] = useState<{ offen: boolean }>();
  useEffect(() => {
    if (!lageStelle) return;
    flaeche.current
      ?.querySelector<HTMLElement>(`[data-teil="${TEIL_IN_DIE_LAGE}"] textarea`)
      ?.focus();
  }, [lageStelle, flaeche]);
  const runKuerzel = (taste: SchrittKuerzel) => {
    if (sperre || laeuft || isUnbekannt || dialog) return;
    // Auf die Bestätigung wartet, wer gemeldet hat: Kein Kürzel geht an ihr vorbei.
    if (fuss.includes('bestaetigen')) return focusFuss();
    const hat = (key: Druck) => fuss.includes(key) || mehr.includes(key);
    if (taste === 'g' && hat('lesen')) void press('lesen');
    if (taste === 'e' && hat('erledigen')) void press('erledigen');
    const isErteilbar = recht.darf && !recht.erteilen && !isOhneNetz && !hasGeltendenAuftrag(m);
    if (taste === 'a' && isErteilbar) openDialog('erteilen');
    if (taste === 'l' && recht.darf && !m.lagerelevant) setLageStelle({ offen: true });
  };
  useKuerzel(
    () => flaeche.current?.closest('.ll-akte'),
    (taste) => {
      if (taste === '/') return false;
      runKuerzel(taste);
      return true;
    },
  );
  const runVonZeile = useEffectEvent(() => {
    if (!kuerzel) return;
    onKuerzel();
    runKuerzel(kuerzel.taste);
  });
  useEffect(() => runVonZeile(), [kuerzel]);

  const textVon = (key: Druck) =>
    `${DRUCK[key].text}${key === NENNT_NAECHSTE[sicht] && naechste !== null ? ', nächste' : ''}`;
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
    if (key === 'auftrag')
      return (
        <Taste
          key={key}
          haupt={haupt}
          kuerzel={KUERZEL_AN[key]}
          isKuerzelImTipp
          gesperrt={recht.erteilen}
          laeuft={laeuft || isUnbekannt}
          onClick={() => openDialog('erteilen')}
        >
          Auftrag erteilen
        </Taste>
      );
    if (!isDruck(key)) return null;
    return (
      <Taste
        key={key}
        haupt={haupt}
        kuerzel={KUERZEL_AN[key]}
        isKuerzelImTipp
        laeuft={laeuft || isUnbekannt}
        onClick={() => void press(key)}
      >
        {textVon(key)}
      </Taste>
    );
  };

  // Am Rechner stehen bis zu drei Schritte unten; mit Handschuh passen auch dort nur zwei in eine Reihe.
  const imFuss = isHandy || hand === 'handschuh' ? fuss : [...fuss, ...mehr].slice(0, 3);
  const isAuftragImFuss = !sperre && imFuss.includes('auftrag');
  const wartet = laeuft || isUnbekannt ? 'läuft' : undefined;
  /** Nur, was unten keinen Platz hat. Die Folgen stehen im Inhalt (`MeldungTeile`), jede einmal. */
  const punkte: MenuePunkt[] = [...fuss, ...mehr]
    .filter((key) => !imFuss.includes(key))
    .filter(isDruck)
    .map((key) => ({ text: textVon(key), onWahl: () => void press(key), gesperrt: wartet }));
  const renderFuss = (): ReactNode => {
    if (sperre)
      return (
        <>
          <p className="ll-akte-folge">{sperre}</p>
          {/* Hängt am Recht in den Lagemeldungen, nicht in den Meldungen. */}
          {einarbeiten && !isOhneNetz && renderTaste('einarbeiten', true)}
        </>
      );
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
        {imFuss.map((key, i) => renderTaste(key, i === 0))}
        {!isHandy && punkte.length > 0 && <Menue punkte={punkte} />}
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

  const inDerLage = (
    <MeldungInDerLage
      lage={teilLage}
      recht={recht}
      folgen={folgen}
      adresse={adresse}
      eintrag={lage}
      isLage={isLage}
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
        <p className="ll-akte-wortlaut">{(isLage && lage?.text) || m.inhalt}</p>
        {isLage && inDerLage}
        <MeldungStand
          meldung={m}
          bearbeiter={bearbeiter}
          auftrag={getAuftrag(m)}
          jetzt={jetzt}
          zeit={zeit}
        />
        {!isLage && inDerLage}
        <MeldungTeile
          lage={teilLage}
          umfeld={umfeld}
          folgen={folgen}
          adresse={adresse}
          zeit={zeit}
          isAuftragImFuss={isAuftragImFuss}
          onDialog={openDialog}
          lageStelle={lageStelle}
        />
        <MeldungVerlauf meldung={m} bearbeiter={bearbeiter} lage={lage} zeit={zeit} />
      </div>
      <MeldungDialoge
        lage={teilLage}
        dialog={dialog}
        onZu={() => setDialog(null)}
        folgen={folgen}
        einheiten={umfeld.einheiten}
        abschnitte={umfeld.abschnitte}
      />
    </Akte>
  );
}
