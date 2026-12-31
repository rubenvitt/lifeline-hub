import { use, useLayoutEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { AbrufZustand } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import type { Auftrag } from '../../api/types';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { useSprungSperre } from '../../einsatz/useSprungSperre';
import { useGeraetDarf } from '../../geraet/geraetSicht';
import { AUFTRAG_HANDLUNG } from '../../kommunikation';
import { auftraegePfad, auftragDruckPfad, etbPfad, meldungenPfad } from '../../routing/deeplinks';
import { Akte, Menue, Stand, Taste, Verweis, Zustandszeile } from '../bausteine';
import type { MenuePunkt } from '../bausteine/Menue';
import { PlatzLageContext } from '../bausteine/platzLage';
import { AkteTeil } from '../kraefte/AkteTeil';
import { RueckwegZeile } from '../kraefte/RueckwegZeile';
import { useSchritte } from '../kraefte/SchritteContext';
import { useFormular } from '../kraefte/useFormular';
import { useHandlung } from '../kraefte/useHandlung';
import { useKeepFocus } from '../kraefte/useKeepFocus';
import { useLetzterStand } from '../kraefte/useLetzterStand';
import { auftragWeg } from '../kraefte/useRueckwege';
import type { Bearbeiter } from '../meldungen/naechsterSchritt';
import { AuftragAngaben, AuftragFristen } from './AuftragAngaben';
import { AuftragAufheben } from './AuftragAufheben';
import { AuftragBerichtigen } from './AuftragBerichtigen';
import { AuftragEmpfaenger } from './AuftragEmpfaenger';
import type { AuftragLage, SchreibTeil, SendSchritt } from './auftragLage';
import type { AuftragRecht } from './auftragRecht';
import { AuftragVerlauf } from './AuftragVerlauf';
import { AuftragVollzug } from './AuftragVollzug';
import { isAufhebbar } from './regeln';
import { findOhneQuittung, getSchritt, isOffen } from './schritt';
import { QuittungenFehlen, type AuftragSchritte } from './useAuftragSchritte';
import { useIsTeilOffen, type Geoeffnet } from './useSchreibTeil';
import { auftragName, buildAuftragStand, type StandUhr } from './zeilenText';
import '../kraefte/KraefteSeite.css';
import '../kraefte/Schritte.css';
import '../kraefte/EinheitAkte.css';
import '../liste/Akteninhalt.css';
import './AuftragAkte.css';

interface AuftragAkteProps {
  einsatzId: number;
  /** Fehlt, solange er einzeln geladen wird. */
  auftrag: Auftrag | undefined;
  zustand: AbrufZustand;
  fehler: unknown;
  onErneut: () => void;
  uhr: StandUhr;
  getBearbeiter: (a: Auftrag) => Bearbeiter | undefined;
  recht: AuftragRecht;
  schritte: AuftragSchritte;
  /** Woran ein Schritt an seiner Zeile scheiterte, solange es noch gilt. */
  grundVonZeile: string | undefined;
}

/** In so vielen Minuten kommt die Erinnerung. */
const ERINNERN_MIN = [15, 30, 60];

/** Ein Auftrag ganz: der Wortlaut, was fehlt, wer ihn hat, bis wann, die Angaben und sein Weg. */
export function AuftragAkte(props: AuftragAkteProps) {
  // Nimmt ihn jemand anders ab, verlässt er die Liste und lädt einzeln neu: Der Text bleibt stehen.
  const { ding: a, fehlt } = useLetzterStand(props.auftrag);
  const { zustand, fehler, onErneut } = props;
  if (a) return <Geladen {...props} auftrag={a} isUnbekannt={fehlt} />;
  return (
    <Akte titel="Auftrag" kopf={null} fuss={null}>
      {zustand === 'fehler' ? (
        <div className="ll-akte-fehler">
          <Zustandszeile zustand="nichtGeladen" text="Auftrag" />
          <p>{fehlerText(fehler)}</p>
          <Taste onClick={onErneut}>Erneut laden</Taste>
        </div>
      ) : (
        <Zustandszeile
          zustand={zustand === 'gesperrt' ? 'keineFreigabe' : 'laedt'}
          text="Auftrag"
        />
      )}
    </Akte>
  );
}

function Geladen({
  einsatzId,
  auftrag: a,
  isUnbekannt,
  zustand,
  onErneut,
  uhr,
  getBearbeiter,
  recht,
  schritte,
  grundVonZeile,
}: AuftragAkteProps & {
  auftrag: Auftrag;
  /** Er steht noch da, aber ob er noch so ist, weiß gerade niemand. */
  isUnbekannt: boolean;
}) {
  const { zeit } = uhr;
  const { darf, sperre, gesperrt, darfErinnern } = recht;
  const { isHandy = false } = use(PlatzLageContext);
  const navigate = useNavigate();
  const isModulGesperrt = useSprungSperre(einsatzId);
  const darfFremdeModule = useGeraetDarf()('fremde-module');
  const isFrei = (modul: string) => darfFremdeModule && !isModulGesperrt(modul);
  const { wege } = useSchritte();
  // Ohne Frage und Suche: Eine Ablehnung, die erst nach dem Schließen kommt, findet ihn überall.
  const ziel = auftraegePfad(einsatzId, { auftrag: a.id });
  const { flaeche, beginSenden, meldeErfolg, senden } = useFormular({ ziel, hasFehler: false });
  const { run, laeuftAn, gruende } = useHandlung(wege, senden);
  const sache = auftragWeg(a.id);
  const laeuft = laeuftAn([sache]) || isUnbekannt;
  const lage: AuftragLage = {
    einsatzId,
    auftrag: a,
    darf,
    gesperrt,
    laeuft,
    zeit,
    wege,
    senden,
  };
  const zuletzt = wege.get(sache)?.text;

  const [geoeffnet, setGeoeffnet] = useState<Geoeffnet>(null);
  const openTeil = (teil: SchreibTeil) => setGeoeffnet({ teil });
  const closeTeil = () => setGeoeffnet(null);
  const isVollzugOffen = useIsTeilOffen(lage, 'vollzug', geoeffnet);
  const isAufhebenOffen = useIsTeilOffen(lage, 'aufheben', geoeffnet);
  const isBerichtigenOffen = useIsTeilOffen(lage, 'berichtigen', geoeffnet);

  const bearbeiter = getBearbeiter(a);
  const schritt = getSchritt(a);
  const isDa = isOffen(a) || schritt === 'abnahme';
  const kopf = [
    `erteilt ${zeit(a.erteilt_at)}`,
    a.prioritaet !== 'normal' && a.prioritaet,
    a.richtung === 'extern' && 'nach außen',
    isOffen(a) && a.bearbeitungsstatus === 'in_arbeit' && 'in Arbeit',
    isDa && bearbeiter && `bei ${bearbeiter.isIch ? 'mir' : bearbeiter.wer}`,
  ].filter(Boolean);

  const send: SendSchritt = (vorgang, scheitert, tu) =>
    void run({
      vorgang,
      sachen: [sache],
      betrifft: () => [sache],
      send: tu,
      scheitert,
      nennt: (e) => (e instanceof QuittungenFehlen ? e.message : undefined),
    });
  const erinnerungSache = `erinnerung-auftrag-${a.id}`;
  const erinnere = (minuten: number) =>
    void run({
      vorgang: 'erinnern',
      sachen: [erinnerungSache],
      betrifft: () => [erinnerungSache],
      send: () => schritte.erinnere(a, minuten, zeit),
      scheitert: 'Erinnerung nicht angelegt',
    });

  // Der nächste Schritt zuerst; was am Handy keinen Platz hat, steht unter „Mehr“.
  const ohneQuittung = findOhneQuittung(a.empfaenger);
  const name = auftragName(a);
  const imFuss: MenuePunkt[] = [];
  /** Neben der Quittung und dem Vollzug ist im Fuß kein Platz; unter „Mehr“ wäre es ein Griff mehr. */
  let beimStand: MenuePunkt | undefined;
  const mehr: MenuePunkt[] = [];
  if (darf && !sperre) {
    const vollzug = { text: 'Vollzug melden', onWahl: () => openTeil('vollzug') };
    const beginn = a.bearbeitungsstatus === 'offen' && {
      text: AUFTRAG_HANDLUNG.in_arbeit,
      onWahl: () =>
        send('beginnen', `Bearbeitung von ${name} nicht begonnen`, () => schritte.beginne(a)),
    };
    if (schritt === 'quittung') {
      const [einer] = ohneQuittung;
      const isEiner = ohneQuittung.length === 1;
      imFuss.push(
        {
          text: isEiner ? 'Quittung eintragen' : 'Alle Quittungen eintragen',
          onWahl: () =>
            send(
              'quittieren',
              `${name}${isEiner ? `, ${einer.snap_anzeige}` : ''} nicht quittiert`,
              () =>
                schritte.quittiere(
                  a,
                  ohneQuittung.map((e) => e.id),
                ),
            ),
        },
        vollzug,
      );
      if (beginn) beimStand = beginn;
    }
    if (schritt === 'laeuft') imFuss.push(vollzug, ...(beginn ? [beginn] : []));
    if (schritt === 'abnahme')
      imFuss.push({
        text: 'Abnehmen',
        onWahl: () => send('abnehmen', `${name} nicht abgenommen`, () => schritte.nimmAb(a)),
      });
    if (a.berichtigbar)
      mehr.push({
        text: 'Text und Empfänger berichtigen',
        onWahl: () => openTeil('berichtigen'),
      });
    if (isAufhebbar(a))
      mehr.push({ text: AUFTRAG_HANDLUNG.aufgehoben, onWahl: () => openTeil('aufheben') });
  }
  const wartet = laeuft ? 'läuft' : undefined;
  const punkte: MenuePunkt[] = [
    ...mehr.map((p) => ({ ...p, gesperrt: wartet })),
    ...(darfErinnern ? ERINNERN_MIN : []).map((minuten) => ({
      text: `In ${minuten} Minuten erinnern`,
      onWahl: () => erinnere(minuten),
      gesperrt: gesperrt ?? (laeuftAn([erinnerungSache]) ? 'läuft' : undefined),
    })),
    { text: 'Drucken', onWahl: () => void navigate(auftragDruckPfad(einsatzId, a.id)) },
  ];

  // An der Stelle einer Taste steht nach ihrem Druck die nächste: Der zweite Tipp eines Doppeltipps mit
  // Handschuh löste sie mit aus.
  const riegel = useBestaetigungsRiegel();
  const stelle = `${a.id} ${[...imFuss, beimStand].map((p) => p?.text).join()}`;
  useLayoutEffect(() => {
    riegel.angefragt();
    // Der Riegel ist je Bild ein neuer; er zählt in einem Ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stelle]);
  const press = (punkt: MenuePunkt) => {
    if (!riegel.gesperrt() && !laeuft) punkt.onWahl();
  };
  const focusFuss = () => {
    const akte = flaeche.current?.closest<HTMLElement>('.ll-akte');
    (akte?.querySelector<HTMLElement>('.ll-akte-fuss button') ?? akte)?.focus({
      preventScroll: true,
    });
  };
  useKeepFocus(laeuft, focusFuss);

  /** Steht auch neben einer Sperre: Warum es eben nicht ging, sagt sie nicht. */
  const alleGruende = [...new Set([...(grundVonZeile ? [grundVonZeile] : []), ...gruende])];
  const renderFuss = (): ReactNode => {
    const menue = !isHandy && <Menue punkte={punkte} />;
    const isNichtGeladen = isUnbekannt && zustand === 'fehler';
    const isLeer = !sperre && !isNichtGeladen && imFuss.length === 0 && !menue;
    if (isLeer && alleGruende.length === 0) return null;
    return (
      <>
        {alleGruende.map((grund) => (
          <p key={grund} role="alert" className="ll-akte-folge ll-akte-ablehnung">
            {grund}
          </p>
        ))}
        {sperre && <p className="ll-akte-folge">{sperre}</p>}
        {isNichtGeladen && !sperre ? (
          <>
            <p className="ll-akte-folge">Der neue Stand ist nicht geladen.</p>
            <Taste onClick={onErneut}>Erneut laden</Taste>
          </>
        ) : (
          imFuss.map((punkt, i) => (
            <Taste key={punkt.text} haupt={i === 0} laeuft={laeuft} onClick={() => press(punkt)}>
              {punkt.text}
            </Taste>
          ))
        )}
        {menue}
      </>
    );
  };

  const teil = { lage, geoeffnet, onZu: closeTeil };
  return (
    <Akte titel={name} kopf={<span>{kopf.join(', ')}</span>} mehr={punkte} fuss={renderFuss()}>
      <div ref={flaeche} className="ll-auftrag-akte">
        <RueckwegZeile
          wege={wege}
          eintrag={sache}
          onSenden={senden}
          onUeberholt={(vorgang) => {
            beginSenden(vorgang);
            meldeErfolg(vorgang);
          }}
          onVerlust={focusFuss}
          gesperrt={gesperrt}
        />
        <p className="ll-akte-wortlaut">{a.auftrag_text}</p>
        {isDa && (
          <div className="ll-auftrag-fehlt">
            {buildAuftragStand(a, { ...uhr, isInArbeit: bearbeiter !== undefined }).map((s) => (
              <Stand key={s.text} art={s.art} inArbeit={s.inArbeit}>
                {s.text}
              </Stand>
            ))}
            {beimStand && (
              <Taste laeuft={laeuft} onClick={() => press(beimStand)}>
                {beimStand.text}
              </Taste>
            )}
          </div>
        )}
        {isVollzugOffen && (
          <AuftragVollzug
            {...teil}
            vollziehe={schritte.vollziehe}
            isMeldungFrei={isFrei('meldungen')}
          />
        )}
        {isAufhebenOffen && <AuftragAufheben {...teil} hebeAuf={schritte.hebeAuf} />}
        {isBerichtigenOffen && <AuftragBerichtigen {...teil} berichtige={schritte.berichtige} />}
        {schritt === 'aufgehoben' && (
          <AkteTeil titel="Aufgehoben">
            <p className="ll-auftrag-wort">{a.aufhebungsgrund}</p>
            <p className="ll-akte-neben">
              {[a.aufgehoben_von_name, a.aufgehoben_at && zeit(a.aufgehoben_at)]
                .filter(Boolean)
                .join(', ')}
            </p>
          </AkteTeil>
        )}
        {a.vollzugsmeldung?.trim() && (
          <AkteTeil titel="Vollzugsmeldung">
            <p className="ll-auftrag-wort">{a.vollzugsmeldung}</p>
          </AkteTeil>
        )}
        <AuftragEmpfaenger lage={lage} schritte={schritte} send={send} zuletzt={zuletzt} />
        <AuftragFristen lage={lage} berichtige={schritte.berichtige} />
        <AuftragAngaben
          lage={lage}
          berichtige={schritte.berichtige}
          isKarteFrei={isFrei('lagekarte')}
        />
        <Herkunft einsatzId={einsatzId} auftrag={a} isFrei={isFrei} />
        <AuftragVerlauf
          lage={lage}
          schritte={schritte}
          send={send}
          bearbeiter={bearbeiter}
          zuletzt={zuletzt}
        />
      </div>
    </Akte>
  );
}

/** Woraus er wurde und wo er im Tagebuch steht. Ohne Freigabe des Moduls bleibt es weg. */
function Herkunft({
  einsatzId,
  auftrag: a,
  isFrei,
}: {
  einsatzId: number;
  auftrag: Auftrag;
  isFrei: (modul: string) => boolean;
}) {
  const wege = [
    a.meldung_id != null &&
      isFrei('meldungen') && {
        ziel: meldungenPfad(einsatzId, { meldung: a.meldung_id }),
        text: `Aus Meldung${a.meldung_lfd_nr == null ? '' : ` Nr. ${a.meldung_lfd_nr}`}`,
      },
    a.quell_etb_eintrag_id != null &&
      isFrei('etb') && {
        ziel: etbPfad(einsatzId, { eintrag: a.quell_etb_eintrag_id }),
        text: 'Aus dem Tagebuch',
      },
    a.etb_anordnung_id != null &&
      isFrei('etb') && {
        ziel: etbPfad(einsatzId, { eintrag: a.etb_anordnung_id }),
        text: 'Anordnung im Tagebuch',
      },
  ].filter((w) => w !== false);
  if (wege.length === 0) return null;
  return (
    <AkteTeil titel="Dazu gehört">
      <ul className="ll-akte-liste">
        {wege.map(({ ziel, text }) => (
          <li key={text}>
            <Verweis ziel={ziel}>{text}</Verweis>
          </li>
        ))}
      </ul>
    </AkteTeil>
  );
}
