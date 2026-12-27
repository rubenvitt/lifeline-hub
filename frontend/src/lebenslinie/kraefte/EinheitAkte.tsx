import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { staerkeText } from '../../anzeige/staerke';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { Einheit, EinheitEntlassungVorschau } from '../../api/types';
import { mittelDerEinheit } from '../../kraefte/kraeftebaumKern';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import type { KraefteLage } from '../../kraefte/tafel/useKraefteLage';
import type { Namen } from '../../kraefte/tafel/umgliedernKern';
import { einheitDetailPfad } from '../../routing/deeplinks';
import { Akte, Taste, Verweis, Zustandszeile } from '../bausteine';
import { AkteBesatzung } from './AkteBesatzung';
import { AkteLage } from './AkteLage';
import { AkteUntereinheiten } from './AkteUntereinheiten';
import { EinheitAufgeloest } from './EinheitAufgeloest';
import type { BlockLage } from './EinheitBlock';
import { EinheitEntlassen } from './EinheitEntlassen';
import { EinheitZiel } from './EinheitZiel';
import { VerschiebeKonflikt } from './VerschiebeKonflikt';
import { UebernehmenTaste } from './KraefteKopf';
import { standText, untereinheiten } from './kraefteText';
import './EinheitAkte.css';
import { RueckwegZeile } from './RueckwegZeile';
import { useFormular } from './useFormular';
import { einheitWeg, type Rueckwege } from './useRueckwege';
import { ablehnungText, VERSCHIEBEN, wohinText, type VerschiebeFrage } from './useVerschieben';
import type { VerschiebeSchritt } from './verschiebeZiele';

/** Was sich an der Einheit ändern lässt. `undefined` heißt, die Person darf es nicht. */
interface EinheitHandlungen {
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
  entlassen?: {
    /** An der Einheit läuft noch ein Schritt. */
    laeuft: boolean;
    onEntlassen: (vorschau: EinheitEntlassungVorschau) => Promise<void>;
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
  lage: Omit<BlockLage, 'gefunden'>;
  kraefte: KraefteLage;
  /** Darf die Person diese Listen lesen? Danach richtet sich, was von einer aufgelösten dasteht. */
  frei: { personal: boolean | undefined; fahrzeuge: boolean | undefined };
  /** Fehlt, wo niemand eine Rückmeldung eintragen kann. */
  onRueckmeldung?: () => void;
  handlungen: EinheitHandlungen;
}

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
  lage,
  kraefte,
  frei,
  onRueckmeldung,
  handlungen,
}: EinheitAkteProps) {
  const { verschieben, wege, ohneNetz } = handlungen;
  const isZielwahl = lage.zielwahl !== null;
  const frage = verschieben?.frage;
  const { flaeche, beginSenden, meldeErfolg, meldeAblehnung, dropAblehnungen, senden } =
    useFormular({ ziel: adresse, hasFehler: false });
  /** Auf „Verschieben“ oder, solange gefragt wird, „So lassen“. Ohne beide auf die Akte. */
  const focusFuss = () => {
    const akte = flaeche.current?.closest<HTMLElement>('.ll-akte');
    const taste =
      akte?.querySelector<HTMLElement>('.ll-akte-verschieben button') ??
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

  // Die Frage kommt und geht ungerufen an der Stelle von „Verschieben“, und eine Einheit löst sich
  // auf oder kommt zurück: Der Fokus geht dabei nicht verloren.
  const isDa = zeile !== undefined;
  const bild = useRef({ frage, isDa });
  useLayoutEffect(() => {
    if (bild.current.frage === frage && bild.current.isDa === isDa) return;
    bild.current = { frage, isDa };
    if (document.activeElement === document.body) focusFuss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frage, isDa]);

  const melde = useRef({ beginSenden, meldeAblehnung });
  melde.current = { beginSenden, meldeAblehnung };
  const text = frage && ablehnungText(frage);
  useEffect(() => {
    if (text) melde.current.meldeAblehnung(text, VERSCHIEBEN);
    else melde.current.beginSenden(VERSCHIEBEN);
  }, [text]);

  const oeffnen = (
    <Verweis ziel={einheitDetailPfad(einsatzId, einheitId, { ansicht: 'seite' })}>
      Einheit öffnen
    </Verweis>
  );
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
              {oeffnen}
            </>
          ) : zustand === 'daten' ? (
            <p className="ll-akte-satz">Diese Einheit gibt es nicht mehr.</p>
          ) : (
            <Zustandszeile zustand={ZUSTAND[zustand]} text="Einheiten" />
          )}
        </div>
      </Akte>
    );

  const { roh } = kraefte;
  const einheit = roh.einheiten.find((e) => e.id === einheitId);
  const mittel = mittelDerEinheit(einheitId, roh);
  const { handStand, entlassen } = handlungen;
  const eigene = roh.personal.filter((p) => p.einheit_id === einheitId).length;
  const kopf = [
    abschnitt,
    `Stärke ${lage.isStaerkeBekannt ? staerkeText(zeile.staerke) : '—'}`,
    lage.isStaerkeBekannt &&
      untereinheiten(zeile).length > 0 &&
      eigene !== zeile.staerke?.gesamt &&
      `davon eigene ${eigene}`,
    einheit?.soll && `Soll ${staerkeText(einheit.soll)}`,
    !handStand && standText(zeile.einheitStatus),
  ];
  const status = {
    einsatzId,
    gesperrt: ohneNetz,
    zeit: lage.zeit,
    wege,
    einheit: zeile.bezeichnung,
    onSenden: senden,
    onUeberholt,
  };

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
      (verschieben || onRueckmeldung) && (
        <>
          {frage && (
            <p role="alert" className="ll-akte-folge ll-akte-ablehnung">
              {frage.text}
            </p>
          )}
          {onRueckmeldung && (
            <Taste haupt onClick={onRueckmeldung}>
              Rückmeldung eintragen
            </Taste>
          )}
          {verschieben && (
            <span className="ll-akte-verschieben">
              <Taste laeuft={verschieben.laeuft} gesperrt={ohneNetz} onClick={verschieben.onBeginn}>
                Verschieben
              </Taste>
            </span>
          )}
        </>
      )
    );
  };

  return (
    <Akte
      titel={isZielwahl ? `${zeile.bezeichnung} verschieben` : zeile.bezeichnung}
      kopf={kopf.filter(Boolean).join(', ')}
      onSchliessen={isZielwahl ? verschieben?.onAbbruch : undefined}
      schliessenText={isZielwahl ? 'Abbrechen' : undefined}
      fuss={renderFuss()}
    >
      {lage.zielwahl && <EinheitZiel {...lage.zielwahl} />}
      <div ref={flaeche} className="ll-formular" hidden={isZielwahl}>
        {rueckweg}
        <AkteLage
          zeile={zeile}
          lage={lage}
          dienst={{
            zustand: kraefte.dienstZustand,
            perioden: kraefte.periodenQuery.data?.find((p) => p.einheit_id === einheitId)?.perioden,
            grenzwerte: kraefte.grenzwerteQuery.data,
            jetztMs: kraefte.jetztMs,
          }}
        />
        <AkteBesatzung
          zeile={zeile}
          mittel={mittel}
          fahrzeuge={kraefte.fahrzeugeZustand}
          personal={kraefte.personalZustand}
          status={status}
          isStatusOffen={handlungen.isStatusOffen}
          handStand={handStand}
        />
        <AkteUntereinheiten zeile={zeile} lage={lage} />
        {oeffnen}
        {entlassen && (
          <div className="ll-akte-reihe">
            <EinheitEntlassen
              einsatzId={einsatzId}
              einheitId={einheitId}
              name={zeile.bezeichnung}
              gesperrt={ohneNetz}
              laeuft={entlassen.laeuft}
              onEntlassen={(vorschau) =>
                senden({
                  vorgang: 'entlassen',
                  send: async () => {
                    await entlassen.onEntlassen(vorschau);
                    dropAblehnungen();
                  },
                  ablehnung: (grund) => `${zeile.bezeichnung} nicht entlassen: ${grund}`,
                })
              }
            />
          </div>
        )}
      </div>
    </Akte>
  );
}
