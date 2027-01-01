import { useNavigate } from 'react-router';
import type { BefehlKopf } from '../../api/types';
import { befehlSchemaLabel } from '../../auftraege/befehlTexte';
import { useEmpfaengerPfad } from '../../auftraege/empfaengerPfad';
import { useSprungSperre } from '../../einsatz/useSprungSperre';
import { useGeraetDarf } from '../../geraet/geraetSicht';
import { auftraegePfad, befehlDetailPfad, etbPfad } from '../../routing/deeplinks';
import { Akte, Stand } from '../bausteine';
import type { MenuePunkt } from '../bausteine/Menue';
import { AkteTeil } from '../kraefte/AkteTeil';
import { RueckwegZeile } from '../kraefte/RueckwegZeile';
import { useSchritte } from '../kraefte/SchritteContext';
import { useFormular } from '../kraefte/useFormular';
import { useHandlung } from '../kraefte/useHandlung';
import { useLetzterStand } from '../kraefte/useLetzterStand';
import { befehlWeg } from '../kraefte/useRueckwege';
import { AkteOhneDing, OhneDing } from '../liste/AkteOhneDing';
import { useAkteFuss } from '../liste/useAkteFuss';
import { Verlauf } from '../liste/Verlauf';
import type { SendSchritt } from './auftragLage';
import type { AuftragRecht } from './auftragRecht';
import { BefehlText } from './BefehlText';
import { DazuGehoert } from './DazuGehoert';
import { buildQuittierPunkt, QuittungenFehlen } from './quittungen';
import { isBefehlQuittungZuruecknehmbar } from './regeln';
import { findOhneQuittung, getBefehlSchritt } from './schritt';
import { StellenListe } from './StellenListe';
import { nenntBefehlQuittung, type BefehlSchritte } from './useBefehlSchritte';
import type { OffenerBefehl } from './useOffenerBefehl';
import { befehlName, buildBefehlStand, type StandUhr } from './zeilenText';
import '../kraefte/KraefteSeite.css';
import '../kraefte/Schritte.css';
import '../kraefte/EinheitAkte.css';
import '../liste/Akteninhalt.css';
import './AuftragAkte.css';

interface BefehlAkteProps {
  einsatzId: number;
  offen: OffenerBefehl;
  /** Die Fassung, die inzwischen statt dieser gilt, soweit bekannt (`findGeltende`). */
  geltende: BefehlKopf | undefined;
  /** Öffnet eine andere Fassung statt dieser. */
  onFassung: (id: number) => void;
  uhr: StandUhr;
  isOhneNetz: boolean;
  recht: AuftragRecht;
  schritte: BefehlSchritte;
  /** Woran die Quittung an seiner Zeile scheiterte, solange es noch gilt. */
  grundVonZeile: string | undefined;
}

/**
 * Ein Befehl zum Lesen und Quittieren. Schreiben, freigeben, fortschreiben, senden und drucken führt auf
 * seine Vollseite; von dort geht es hierher zurück.
 */
export function BefehlAkte(props: BefehlAkteProps) {
  const { ding: b, fehlt } = useLetzterStand(props.offen.befehl);
  const { zustand, fehler, erneut } = props.offen;
  if (b) return <Geladen {...props} befehl={b} isUnbekannt={fehlt} />;
  return <AkteOhneDing was="Befehl" zustand={zustand} fehler={fehler} onErneut={erneut} />;
}

function Geladen({
  einsatzId,
  befehl: b,
  isUnbekannt,
  offen: { text, zustand, fehler, erneut },
  geltende,
  onFassung,
  uhr,
  isOhneNetz,
  recht: { darf, sperre, gesperrt },
  schritte,
  grundVonZeile,
}: BefehlAkteProps & {
  befehl: BefehlKopf;
  /** Er steht noch da, aber ob er noch so ist, weiß gerade niemand. */
  isUnbekannt: boolean;
}) {
  const { zeit } = uhr;
  const navigate = useNavigate();
  const isModulGesperrt = useSprungSperre(einsatzId);
  const darfFremdeModule = useGeraetDarf()('fremde-module');
  const pfadVon = useEmpfaengerPfad(einsatzId);
  const { wege } = useSchritte();
  // Ohne Frage und Suche: Eine Ablehnung, die erst nach dem Schließen kommt, findet ihn überall.
  const ziel = `${auftraegePfad(einsatzId)}?befehl=${b.id}`;
  const { flaeche, beginSenden, meldeErfolg, senden } = useFormular({ ziel, hasFehler: false });
  const { run, laeuftAn, gruende } = useHandlung(wege, senden);
  const sache = befehlWeg(b.id);
  const laeuft = laeuftAn([sache]) || isUnbekannt;
  const zuletzt = wege.get(sache)?.text;
  const send: SendSchritt = (vorgang, scheitert, tu) =>
    void run({
      vorgang,
      sachen: [sache],
      betrifft: () => [sache],
      send: tu,
      scheitert,
      nennt: (e) => (e instanceof QuittungenFehlen ? e.message : undefined),
    });

  const name = befehlName(b);
  const isEntwurf = b.status === 'entwurf';
  const isErsetzt = !isEntwurf && !b.is_quittierbar;
  const neuere = isErsetzt ? geltende : undefined;
  const isWartend = !isErsetzt && getBefehlSchritt(b) === 'quittung';
  const offene = findOhneQuittung(b.verteiler);
  const openVollseite = () => void navigate(befehlDetailPfad(einsatzId, b.id));

  const imFuss: MenuePunkt[] = [];
  // Zur Fassung, die gilt, führt es auch ohne Recht und ohne Netz.
  if (neuere)
    imFuss.push({
      text: `Fassung ${neuere.version} öffnen`,
      onWahl: () => onFassung(neuere.id),
    });
  if (darf && !sperre) {
    if (isEntwurf) imFuss.push({ text: 'Bearbeiten und freigeben', onWahl: openVollseite });
    if (isWartend)
      imFuss.push(
        buildQuittierPunkt(name, offene, (ids, scheitert) =>
          send('quittieren', scheitert, () => schritte.quittiere(b, ids)),
        ),
      );
  }
  const punkte: MenuePunkt[] = [
    {
      text: darf && !isEntwurf ? 'Fortschreiben, senden, drucken' : 'Drucken',
      onWahl: openVollseite,
      gesperrt: isOhneNetz ? 'ohne Netz' : undefined,
    },
  ];
  const { fuss, focusFuss, isRuhe } = useAkteFuss({
    flaeche,
    stelle: [
      b.id,
      ...imFuss.map((p) => p.text),
      ...b.verteiler.map((e) => `${e.id} ${!!e.quittiert_at}`),
    ].join(),
    tasten: imFuss,
    punkte,
    gruende: [...(grundVonZeile ? [grundVonZeile] : []), ...gruende],
    sperre,
    onErneut: isUnbekannt && zustand === 'fehler' ? erneut : undefined,
    laeuft,
  });

  const kopf = isEntwurf
    ? `Entwurf von ${b.ersteller_name}`
    : [b.freigegeben_at && `freigegeben ${zeit(b.freigegeben_at)}`, b.freigegeben_von_name]
        .filter(Boolean)
        .join(', ');
  const stand = isWartend && buildBefehlStand(b, uhr);
  return (
    <Akte
      titel={`Befehl, Fassung ${b.version}`}
      kopf={<span>{kopf}</span>}
      mehr={punkte}
      fuss={fuss}
    >
      <div ref={flaeche} className="ll-auftrag-akte">
        {/* Bleibt stehen, damit vorgelesen wird, was erst später hineinkommt. */}
        <p role="status" className="ll-akte-satz" hidden={!isErsetzt}>
          {isErsetzt &&
            (neuere
              ? `Fassung ${neuere.version} ist freigegeben, diese gilt nicht mehr.`
              : 'Eine neuere Fassung ist freigegeben, diese gilt nicht mehr.')}
        </p>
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
        <p className="ll-akte-wortlaut">{b.titel}</p>
        {stand && (
          <div className="ll-auftrag-fehlt">
            <Stand art={stand.art}>{stand.text}</Stand>
          </div>
        )}
        <p className="ll-akte-neben">
          {befehlSchemaLabel(b.vorlage)}, Stand {zeit(b.zeitstand)}
        </p>
        {/* Vor dem Verteiler: Wer den Befehl lesen will, muss es ohne Rollen sehen. */}
        {!text && isOhneNetz && <p className="ll-akte-satz">Der Text fehlt ohne Netz.</p>}
        <StellenListe
          titel="Verteiler"
          quittiert={isEntwurf ? undefined : b.verteiler.length - offene.length}
          gesperrt={gesperrt}
          laeuft={laeuft || isRuhe}
          zeilen={b.verteiler.map((e) => ({
            id: e.id,
            name: e.snap_anzeige,
            pfad: pfadVon(e),
            neben: isEntwurf
              ? ''
              : e.quittiert_at
                ? `quittiert ${zeit(e.quittiert_at)}`
                : 'ohne Quittung',
            onQuittieren:
              darf && isWartend && !e.quittiert_at
                ? () =>
                    send('quittieren', `${name}, ${e.snap_anzeige} nicht quittiert`, () =>
                      schritte.quittiere(b, [e.id]),
                    )
                : undefined,
            onUndo:
              darf &&
              !isErsetzt &&
              isBefehlQuittungZuruecknehmbar(b, e) &&
              zuletzt !== nenntBefehlQuittung(b, e)
                ? () =>
                    send(
                      `quittung-zurueck-${e.id}`,
                      `${nenntBefehlQuittung(b, e)}, nicht zurückgenommen`,
                      () => schritte.undoQuittung(b, e),
                    )
                : undefined,
          }))}
        />
        {text && <BefehlText schema={b.vorlage} text={text} />}
        {!text && !isOhneNetz && (
          <OhneDing was="Text" zustand={zustand} fehler={fehler} onErneut={erneut} />
        )}
        <DazuGehoert
          wege={[
            b.etb_eintrag_id != null &&
              darfFremdeModule &&
              !isModulGesperrt('etb') && {
                ziel: etbPfad(einsatzId, { eintrag: b.etb_eintrag_id }),
                text: 'Im Tagebuch',
              },
          ]}
        />
        <AkteTeil titel="Verlauf">
          <Verlauf
            zeit={zeit}
            eintraege={[
              { at: b.erstellt_at, was: `Entworfen von ${b.ersteller_name}` },
              {
                at: b.freigegeben_at,
                was: ['Freigegeben', b.freigegeben_von_name].filter(Boolean).join(' von '),
              },
              ...b.verteiler.map((e) => ({
                at: e.quittiert_at,
                was: `Quittiert von ${e.snap_anzeige}`,
              })),
            ]}
          />
        </AkteTeil>
      </div>
    </Akte>
  );
}
