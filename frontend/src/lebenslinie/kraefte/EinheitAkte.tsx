import { use, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { staerkeText } from '../../anzeige/staerke';
import type { AbrufZustand } from '../../api/abrufZustand';
import { einsatzKeys } from '../../api/queryKeys';
import { useServerStand } from '../../api/serverStand';
import type { Einheit, EinheitEntlassungVorschau } from '../../api/types';
import { useAktiveHelfer } from '../../kraefte/arbeitsplatz/helferAnzeige';
import { filterAktive, mittelDerEinheit, type FahrzeugImBaum } from '../../kraefte/kraeftebaumKern';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import type { KraefteLage } from '../../kraefte/tafel/useKraefteLage';
import type { Namen } from '../../kraefte/tafel/umgliedernKern';
import { Akte, Rueckfrage, Taste, WIRD_GESPEICHERT, Zustandszeile } from '../bausteine';
import { PlatzLageContext } from '../bausteine/platzLage';
import { useUmstaende } from '../rahmen/useUmstaende';
import { AkteAngaben } from './AkteAngaben';
import { AkteBesatzung } from './AkteBesatzung';
import { AkteLage } from './AkteLage';
import { AkteFunk } from './AkteFunk';
import { AkteMaterial } from './AkteMaterial';
import { AkteUntereinheiten } from './AkteUntereinheiten';
import { AkteWeiteres, type WeitereZiele } from './AkteWeiteres';
import { AkteZeitachse } from './AkteZeitachse';
import { EinheitAufgeloest } from './EinheitAufgeloest';
import type { BlockLage } from './EinheitBlock';
import { EinheitEntlassen } from './EinheitEntlassen';
import { EinheitZiel } from './EinheitZiel';
import { VerschiebeKonflikt } from './VerschiebeKonflikt';
import { UebernehmenTaste } from './KraefteKopf';
import { standText, untereinheiten } from './kraefteText';
import './EinheitAkte.css';
import { RueckwegZeile } from './RueckwegZeile';
import { useAkteSprung } from './useAkteSprung';
import { VorbehaltZeile } from './VorbehaltZeile';
import { useFormular } from './useFormular';
import { useHandlung } from './useHandlung';
import { einheitWeg, type Rueckwege } from './useRueckwege';
import type { StammRechte } from './useStamm';
import { useMaterial } from './useMaterial';
import { useUebernahme } from './useUebernahme';
import { ablehnungText, VERSCHIEBEN, wohinText, type VerschiebeFrage } from './useVerschieben';
import type { VerschiebeSchritt } from './verschiebeZiele';
import { ENDGUELTIG } from './zuordnen';

/** Was sich an der Einheit ändern lässt. `undefined` heißt, die Person darf es nicht. */
interface EinheitHandlungen {
  /** Darf die Person die Angaben der Einheit ändern? */
  isAenderbar: boolean;
  /** Grund, der alles sperrt, was ohne Netz nicht geht. */
  ohneNetz?: string;
  wege: Rueckwege;
  namen: Namen;
  verschieben?: {
    laeuft: boolean;
    frage?: VerschiebeFrage;
    onFrageZu: () => void;
    onMove: (schritt: VerschiebeSchritt) => void;
    onBeginn: () => void;
    onAbbruch: () => void;
    /** Fremde Änderungen, die warten, solange hier jemand ein Ziel sucht. */
    wartend: { anzahl: number; onUebernehmen: () => void };
  };
  /** Darf die Person den Stand der Fahrzeuge setzen? */
  isStatusOffen: boolean;
  /** Die Einheit, wenn sie ohne Fahrzeuge ist und die Person ihren Stand setzen darf. */
  handStand?: Einheit;
  /** Warum die Person an der Besatzung der Fahrzeuge nichts ändern darf. */
  fahrzeugGrund?: string;
  /** Darf sie im Fernmeldewesen etwas anlegen? */
  darfFernmelden: boolean;
  /** Darf sie am Material etwas ändern? */
  darfMaterial: boolean;
  /** Darf sie aus dem Bestand holen? */
  stamm: StammRechte;
  /** Alles, woran an der Einheit etwas laufen kann. */
  sachen: readonly string[];
  entlassen?: (vorschau: EinheitEntlassungVorschau) => Promise<void>;
  /** Sie ist weg: Was an ihr davor scheiterte, ist überholt. */
  onWeg: () => void;
  /** Eine Einheit unter dieser bilden. */
  onUntereinheit: () => void;
  isUebernahmeStornierbar: boolean;
  /** Solange niemand die unangemeldete Einheit übernommen hat. */
  uebernahme?: {
    /** Abweisen entlässt die Fahrzeuge: Dafür braucht es auch deren Schreibrecht. */
    isAbweisbar: boolean;
  };
}

interface EinheitAkteProps {
  einsatzId: number;
  einheitId: number;
  /** Die Adresse dieser Akte, für eine Ablehnung, die erst nach dem Schließen kommt. */
  adresse: string;
  zeile: RasterZeile | undefined;
  /** Die Einheit, wenn sie aufgelöst ist. */
  aufgeloest?: Einheit;
  abschnitt: string | null;
  zustand: AbrufZustand;
  /** Wovon `zustand` spricht: „Einheiten“ oder die Listen, auf die Tafel und Akte noch warten. */
  wartetAuf: string;
  lage: Omit<BlockLage, 'gefunden'>;
  kraefte: KraefteLage;
  /** Darf die Person diese Listen lesen? Danach richtet sich, was von einer aufgelösten dasteht. */
  frei: {
    personal: boolean | undefined;
    fahrzeuge: boolean | undefined;
    material: boolean;
    nachforderungen: boolean;
    /** Wer die Helfer-App gekoppelt hat, sieht nur die Leitung. */
    helfer: boolean;
  };
  ziele: WeitereZiele;
  /** Fehlt, wo niemand eine Rückmeldung eintragen kann. */
  onRueckmeldung?: () => void;
  handlungen: EinheitHandlungen;
  ausgaben: Parameters<typeof useMaterial>[0]['ausgaben'];
}

const UEBERNEHMEN = 'uebernehmen';

/** So viele Zeichen passen am schmalsten Handy mit Handschuh in eine Zeile. */
const ABSCHNITT_IM_KOPF = 32;

const joinTeile = (teile: readonly (string | false | null | undefined)[]) =>
  teile.filter(Boolean).join(', ');

/** `null`, solange die Fahrzeuge nicht bekannt sind. */
const abweisenFolge = (fahrzeuge: readonly FahrzeugImBaum[] | null) => {
  const wen =
    fahrzeuge === null
      ? 'Alle Fahrzeuge werden entlassen. '
      : fahrzeuge.length > 0
        ? `Entlassen ${fahrzeuge.length === 1 ? 'wird' : 'werden'} ${fahrzeuge.map((f) => f.fahrzeug.funkrufname).join(', ')}. `
        : '';
  return `Verlässt den Bereitstellungsraum und wird aufgelöst. ${wen}${ENDGUELTIG}`;
};

const ZUSTAND = { laden: 'laedt', fehler: 'nichtGeladen', gesperrt: 'keineFreigabe' } as const;

/**
 * Die Einheit neben der Tafel, von oben nach unten: was die Lage ist, wer dabei ist, was ihr
 * untersteht, und was sich an ihr ändern lässt.
 */
export function EinheitAkte({
  einsatzId,
  einheitId,
  adresse,
  zeile,
  aufgeloest,
  abschnitt,
  zustand,
  wartetAuf,
  lage,
  kraefte,
  frei,
  ziele,
  onRueckmeldung,
  handlungen,
  ausgaben,
}: EinheitAkteProps) {
  const { verschieben, wege, ohneNetz } = handlungen;
  const { isHandy = false } = use(PlatzLageContext);
  const { hand } = useUmstaende();
  const isZielwahl = lage.zielwahl !== null;
  const frage = verschieben?.frage;
  const { flaeche, beginSenden, meldeErfolg, meldeAblehnung, dropAblehnungen, senden } =
    useFormular({ ziel: adresse, hasFehler: false });
  /** Auf „Verschieben“ oder, solange gefragt wird, „So lassen“. Ohne beide auf die Akte. */
  const focusFuss = () => {
    const akte = flaeche.current?.closest<HTMLElement>('.ll-akte');
    const taste =
      akte?.querySelector<HTMLElement>('.ll-akte-verschieben button') ??
      // Dort steht am Handy „Verschieben“, wenn der Fuß schon zwei Tasten hat.
      (frage?.trotzdem
        ? null
        : akte?.querySelector<HTMLElement>('.ll-akte-kopf .ll-menue button')) ??
      akte?.querySelector<HTMLElement>('.ll-akte-fuss button');
    taste?.focus({ preventScroll: true });
    if (document.activeElement === document.body) akte?.focus({ preventScroll: true });
  };

  // Wer ein Ziel gewählt oder abgebrochen hat, steht wieder auf der Taste, mit der es begann. Auf der
  // Tafel verschwindet die Taste unter dem Fokus; blieb dort eine stehen, bleibt er bei ihr.
  // Beides beginnt oben: die Zielwahl und danach die Akte, wo das Ergebnis mit seinem Rückweg steht.
  const warZielwahl = useRef(isZielwahl);
  useLayoutEffect(() => {
    if (warZielwahl.current === isZielwahl) return;
    flaeche.current?.parentElement?.scrollTo?.({ top: 0 });
    if (warZielwahl.current && !isZielwahl && document.activeElement === document.body) focusFuss();
    warZielwahl.current = isZielwahl;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isZielwahl]);

  const sprung = useAkteSprung(flaeche, zeile !== undefined || zustand === 'daten');

  const { uebernahme, sachen } = handlungen;
  const isOffen = uebernahme !== undefined;
  const name = zeile?.bezeichnung ?? '';
  const { uebernehmen, abweisen } = useUebernahme(einsatzId, einheitId, name, wege);
  const { run, grundVon } = useHandlung(wege, senden);
  const materialSchritte = useMaterial({
    einsatzId,
    einheitId,
    geladenAt: useServerStand([einsatzKeys.material(einsatzId)]),
    ausgaben,
    wege,
    onSenden: senden,
  });
  const [entlassenAuftrag, setEntlassenAuftrag] = useState<object>();
  const helfer = useAktiveHelfer(einsatzId, frei.helfer);

  // Die Frage kommt und geht ungerufen an der Stelle von „Verschieben“, und eine Einheit löst sich
  // auf oder kommt zurück; „Übernehmen“ geht mit seinem Erfolg: Der Fokus geht dabei nicht verloren.
  const isDa = zeile !== undefined;
  const bild = useRef({ frage, isDa, isOffen });
  useLayoutEffect(() => {
    const war = bild.current;
    if (war.frage === frage && war.isDa === isDa && war.isOffen === isOffen) return;
    bild.current = { frage, isDa, isOffen };
    if (document.activeElement === document.body) focusFuss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frage, isDa, isOffen]);

  const melde = useRef({ beginSenden, meldeAblehnung });
  melde.current = { beginSenden, meldeAblehnung };
  const text = frage && ablehnungText(frage);
  useEffect(() => {
    if (text) melde.current.meldeAblehnung(text, VERSCHIEBEN);
    else melde.current.beginSenden(VERSCHIEBEN);
  }, [text]);

  const onUeberholt = (vorgang: string) => {
    beginSenden(vorgang);
    meldeErfolg(vorgang);
  };
  const rueckweg = (
    <RueckwegZeile
      wege={wege}
      eintrag={einheitWeg(einheitId)}
      onSenden={senden}
      onUeberholt={onUeberholt}
      onVerlust={focusFuss}
    />
  );

  if (!zeile)
    return (
      <Akte titel={aufgeloest?.name ?? 'Einheit'} kopf={aufgeloest?.abschnitt_name} fuss={null}>
        <div ref={flaeche} className="ll-formular">
          {rueckweg}
          {frage && (
            <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
              {frage.text}
            </p>
          )}
          {aufgeloest ? (
            <>
              <EinheitAufgeloest
                einheit={aufgeloest}
                zeit={lage.zeit}
                isPersonalFrei={frei.personal === true}
                isFahrzeugeFrei={frei.fahrzeuge === true}
              />
              <AkteZeitachse
                offen={sprung === 'zeitachse'}
                einsatzId={einsatzId}
                einheit={aufgeloest}
                jetztMs={kraefte.jetztMs}
              />
            </>
          ) : zustand === 'daten' ? (
            <p className="ll-akte-satz">Diese Einheit gibt es nicht mehr.</p>
          ) : (
            <Zustandszeile zustand={ZUSTAND[zustand]} text={wartetAuf} />
          )}
        </div>
      </Akte>
    );

  const { roh } = kraefte;
  const einheit = roh.einheiten.find((e) => e.id === einheitId);
  const mittel = mittelDerEinheit(einheitId, roh);
  const { handStand, entlassen } = handlungen;
  const materialZustand = frei.material ? kraefte.materialZustand : 'gesperrt';
  const zuDesinfizieren = handlungen.darfMaterial
    ? filterAktive(materialZustand === 'daten' ? roh.material : []).filter(
        (p) =>
          p.status === 'desinfektion_noetig' &&
          (p.einheit_id === einheitId ||
            mittel.fahrzeuge.some((f) => f.fahrzeug.id === p.einsatz_fahrzeug_id)),
      )
    : [];
  const isBelegt = sachen.some(wege.isBelegt);
  const eigene = roh.personal.filter((p) => p.einheit_id === einheitId).length;
  const ueber = roh.einheiten.find((e) => e.id === einheit?.ueber_einheit_id);
  const staerke = `Stärke\u00a0${lage.isStaerkeBekannt ? staerkeText(zeile.staerke) : '—'}`;
  const stand = handStand ? null : standText(zeile.einheitStatus);
  const unterstellt = ueber && `unterstellt ${ueber.name}`;
  const zurStaerke = [
    lage.isStaerkeBekannt &&
      untereinheiten(zeile).length > 0 &&
      eigene !== zeile.staerke?.gesamt &&
      `davon eigene\u00a0${eigene}`,
    einheit?.soll && `Soll\u00a0${staerkeText(einheit.soll)}`,
  ];
  // Am Handy hat der Kopf zwei Zeilen; was nicht hineinpasst, rollt mit dem Inhalt.
  const isLangerAbschnitt = (abschnitt ?? '').length > ABSCHNITT_IM_KOPF;
  const kopfZeilen = isHandy
    ? [[staerke, stand], [!isLangerAbschnitt && abschnitt]]
    : [[abschnitt, unterstellt, staerke, ...zurStaerke], [stand]];
  const weitereLage = isHandy
    ? joinTeile([isLangerAbschnitt && abschnitt, unterstellt, ...zurStaerke])
    : '';
  const status = {
    einsatzId,
    gesperrt: ohneNetz,
    zeit: lage.zeit,
    wege,
    einheit: zeile.bezeichnung,
    onSenden: senden,
    onUeberholt,
  };

  const angaben = einheit && {
    einsatzId,
    einheit,
    darf: handlungen.isAenderbar,
    gesperrt: ohneNetz,
    zeit: lage.zeit,
    wege,
    onSenden: senden,
  };

  // Im Fuß stehen am Handy zwei Tasten, und mit Handschuh passen auch am Rechner nicht drei hinein.
  const isVerschiebenImFuss = !uebernahme || (!isHandy && hand !== 'handschuh');
  const verschiebenTaste = verschieben && (
    <span className="ll-akte-verschieben">
      <Taste laeuft={verschieben.laeuft} gesperrt={ohneNetz} onClick={verschieben.onBeginn}>
        Verschieben
      </Taste>
    </span>
  );
  const mehr = [
    ...(verschieben && !isVerschiebenImFuss
      ? [
          {
            text: 'Verschieben',
            onWahl: verschieben.onBeginn,
            gesperrt: ohneNetz ?? (verschieben.laeuft ? WIRD_GESPEICHERT : undefined),
          },
        ]
      : []),
    ...(einheit && handlungen.isAenderbar
      ? [{ text: 'Untereinheit bilden', onWahl: handlungen.onUntereinheit, gesperrt: ohneNetz }]
      : []),
    ...(entlassen && !uebernahme?.isAbweisbar
      ? [{ text: `${name} entlassen`, onWahl: () => setEntlassenAuftrag({}), gesperrt: ohneNetz }]
      : []),
  ];

  const renderFuss = (): ReactNode => {
    if (isZielwahl)
      return verschieben && verschieben.wartend.anzahl > 0 ? (
        <UebernehmenTaste {...verschieben.wartend} />
      ) : null;
    if (frage?.trotzdem) {
      const { trotzdem } = frage;
      return (
        <VerschiebeKonflikt
          key={frage.text}
          text={frage.text}
          wohin={wohinText(trotzdem, handlungen.namen)}
          gesperrt={ohneNetz}
          laeuft={verschieben!.laeuft}
          onLassen={verschieben!.onFrageZu}
          onTrotzdem={() => verschieben!.onMove(trotzdem)}
        />
      );
    }
    return (
      (verschieben || onRueckmeldung || uebernahme) && (
        <>
          {frage && (
            <p role="alert" className="ll-akte-folge ll-akte-ablehnung">
              {frage.text}
            </p>
          )}
          {grundVon(UEBERNEHMEN) && (
            <p role="alert" className="ll-akte-folge ll-akte-ablehnung">
              {grundVon(UEBERNEHMEN)}
            </p>
          )}
          {uebernahme && <p className="ll-akte-folge">{`Übernehmen: ${ENDGUELTIG}`}</p>}
          {uebernahme && (
            <Taste
              haupt
              gesperrt={ohneNetz}
              laeuft={wege.isBelegt(einheitWeg(einheitId))}
              onClick={() =>
                void run({
                  vorgang: UEBERNEHMEN,
                  sachen: [einheitWeg(einheitId)],
                  betrifft: () => [`uebernahme-${einheitId}`],
                  send: uebernehmen,
                  scheitert: `${name} nicht übernommen`,
                })
              }
            >
              Übernehmen
            </Taste>
          )}
          {onRueckmeldung && (
            <Taste haupt={!uebernahme} onClick={onRueckmeldung}>
              Rückmeldung eintragen
            </Taste>
          )}
          {isVerschiebenImFuss && verschiebenTaste}
        </>
      )
    );
  };

  return (
    <Akte
      titel={isZielwahl ? `${zeile.bezeichnung} verschieben` : zeile.bezeichnung}
      kopf={
        <>
          {kopfZeilen
            .map(joinTeile)
            .filter(Boolean)
            .map((text) => (
              <div key={text} className="ll-akte-kopfzeile">
                {text}
              </div>
            ))}
        </>
      }
      mehr={isZielwahl ? undefined : mehr}
      onSchliessen={isZielwahl ? verschieben?.onAbbruch : undefined}
      schliessenText={isZielwahl ? 'Abbrechen' : undefined}
      fuss={renderFuss()}
    >
      {lage.zielwahl && <EinheitZiel {...lage.zielwahl} />}
      <div ref={flaeche} className="ll-formular" hidden={isZielwahl}>
        {rueckweg}
        <VorbehaltZeile
          vorbehalt={wege.vorbehalt(einheitWeg(einheitId))}
          onZu={() => wege.closeVorbehalt(einheitWeg(einheitId))}
          onVerlust={focusFuss}
        />
        {!isVerschiebenImFuss && !isHandy && verschieben && (
          <div className="ll-akte-reihe">{verschiebenTaste}</div>
        )}
        {weitereLage && <p className="ll-akte-satz">{weitereLage}</p>}
        <AkteLage
          zeile={zeile}
          lage={lage}
          dienst={{
            zustand: kraefte.dienstZustand,
            perioden: kraefte.periodenQuery.data?.find((p) => p.einheit_id === einheitId)?.perioden,
            grenzwerte: kraefte.grenzwerteQuery.data,
            jetztMs: kraefte.jetztMs,
          }}
          isPersonalFrei={frei.personal === true}
          abhilfe={
            zuDesinfizieren.length > 0 && (
              <div className="ll-akte-reihe">
                {zuDesinfizieren.map((p) => (
                  <Taste
                    key={p.id}
                    gesperrt={ohneNetz}
                    laeuft={materialSchritte.isBelegt(p)}
                    onClick={() => void materialSchritte.setStatus(p, 'einsatzbereit')}
                  >
                    {`${p.bezeichnung} desinfiziert`}
                  </Taste>
                ))}
              </div>
            )
          }
        />
        <AkteBesatzung
          zeile={zeile}
          mittel={mittel}
          fahrzeuge={kraefte.fahrzeugeZustand}
          personal={kraefte.personalZustand}
          status={status}
          isStatusOffen={handlungen.isStatusOffen}
          handStand={handStand}
          einheit={einheit}
          roh={roh}
          namen={handlungen.namen}
          isAenderbar={handlungen.isAenderbar}
          fahrzeugGrund={handlungen.fahrzeugGrund}
          stamm={handlungen.stamm}
          helfer={helfer}
        />
        <AkteUntereinheiten zeile={zeile} lage={lage} />
        {einheit && (
          <AkteMaterial
            offen={sprung === 'material'}
            einsatzId={einsatzId}
            einheit={einheit}
            material={roh.material}
            zustand={materialZustand}
            fahrzeuge={mittel.fahrzeuge.map((f) => f.fahrzeug)}
            darf={handlungen.darfMaterial}
            gesperrt={ohneNetz}
            schritte={materialSchritte}
            wege={wege}
            onSenden={senden}
            onUeberholt={onUeberholt}
          />
        )}
        {angaben && (
          <AkteFunk
            offen={sprung === 'funk'}
            lage={angaben}
            isAnlegenFrei={handlungen.darfFernmelden}
            onUeberholt={onUeberholt}
          />
        )}
        {einheit && (
          <AkteZeitachse
            offen={sprung === 'zeitachse'}
            einsatzId={einsatzId}
            einheit={einheit}
            jetztMs={kraefte.jetztMs}
            schreiben={
              handlungen.isAenderbar ? { gesperrt: ohneNetz, wege, onSenden: senden } : undefined
            }
          />
        )}
        {angaben && (
          <AkteAngaben
            offen={sprung === 'angaben'}
            lage={angaben}
            isPersonalFrei={frei.personal}
            isHerkunftOffen={frei.nachforderungen}
          />
        )}
        {einheit && (
          <AkteWeiteres
            einsatzId={einsatzId}
            einheit={einheit}
            ziele={ziele}
            haengt={{
              personen: einheit.personal_mitglieder.map((p) => ({ id: p.ep_id, name: p.name })),
              fahrzeuge:
                kraefte.fahrzeugeZustand === 'daten'
                  ? mittel.fahrzeuge.map(({ fahrzeug: f }) => ({ id: f.id, name: f.funkrufname }))
                  : einheit.fahrzeug_mitglieder.length,
              material: einheit.material_mitglieder.map((m) => ({
                id: m.em_id,
                name: m.bezeichnung,
              })),
              untereinheiten: roh.einheiten.filter((e) => e.ueber_einheit_id === einheitId).length,
            }}
            schreiben={
              handlungen.isAenderbar
                ? {
                    gesperrt: ohneNetz,
                    isBelegt,
                    sachen,
                    wege,
                    onSenden: senden,
                    onWeg: () => {
                      dropAblehnungen();
                      handlungen.onWeg();
                    },
                    onUntereinheit: handlungen.onUntereinheit,
                    isUebernahmeStornierbar: handlungen.isUebernahmeStornierbar,
                  }
                : undefined
            }
          />
        )}
        {(entlassen || uebernahme?.isAbweisbar) && (
          <div className="ll-akte-reihe">
            {uebernahme?.isAbweisbar ? (
              <Rueckfrage
                taste={`${name} abweisen`}
                frage={`${name} abweisen?`}
                folge={abweisenFolge(
                  kraefte.fahrzeugeZustand === 'daten' ? mittel.fahrzeuge : null,
                )}
                gesperrt={ohneNetz}
                wartet={isBelegt}
                onJa={() =>
                  senden({
                    vorgang: 'abweisen',
                    send: () =>
                      wege.track(sachen, async () => {
                        await abweisen();
                        dropAblehnungen();
                        handlungen.onWeg();
                      }),
                    ablehnung: (grund) => `${name} nicht abgewiesen: ${grund}`,
                    betrifft: () => [`uebernahme-${einheitId}`],
                  })
                }
              />
            ) : (
              entlassen && (
                <EinheitEntlassen
                  einsatzId={einsatzId}
                  einheitId={einheitId}
                  name={name}
                  gesperrt={ohneNetz}
                  laeuft={isBelegt}
                  auftrag={entlassenAuftrag}
                  onEntlassen={(vorschau) =>
                    senden({
                      vorgang: 'entlassen',
                      send: async () => {
                        await entlassen(vorschau);
                        dropAblehnungen();
                      },
                      ablehnung: (grund) => `${name} nicht entlassen: ${grund}`,
                    })
                  }
                />
              )
            )}
          </div>
        )}
      </div>
    </Akte>
  );
}
