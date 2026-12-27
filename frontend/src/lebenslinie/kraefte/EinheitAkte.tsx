import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { staerkeText } from '../../anzeige/staerke';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { Einheit, EinheitEntlassungVorschau, EinsatzFahrzeug } from '../../api/types';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import type { Namen } from '../../kraefte/tafel/umgliedernKern';
import { einheitDetailPfad } from '../../routing/deeplinks';
import { Akte, Stand, Taste, Verweis, Zustandszeile } from '../bausteine';
import { Auftrag, Faellig, Fahrzeuge, type BlockLage } from './EinheitBlock';
import { EinheitEntlassen } from './EinheitEntlassen';
import { EinheitZiel } from './EinheitZiel';
import { VerschiebeKonflikt } from './VerschiebeKonflikt';
import { EinheitStatus, FahrzeugStatus } from './FahrzeugStatus';
import { UebernehmenTaste } from './KraefteKopf';
import { hinweisTexte, rueckmeldungText, standText } from './kraefteText';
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
  /** Die Fahrzeuge der Einheit, wenn die Person ihren Status setzen darf. */
  fahrzeuge?: readonly EinsatzFahrzeug[];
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
  /** Name, wenn die Einheit aufgelöst ist. */
  aufgeloest?: string;
  abschnitt: string | null;
  zustand: AbrufZustand;
  lage: Omit<BlockLage, 'gefunden'>;
  /** Fehlt, wo niemand eine Rückmeldung eintragen kann. */
  onRueckmeldung?: () => void;
  handlungen: EinheitHandlungen;
}

const ZUSTAND = { laden: 'laedt', fehler: 'nichtGeladen', gesperrt: 'keineFreigabe' } as const;

/**
 * Die Einheit neben der Tafel: ihr Stand, und was sich gleich hier ändern lässt. Alles Weitere steht
 * auf „Einheit öffnen“.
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
  onRueckmeldung,
  handlungen,
}: EinheitAkteProps) {
  const { verschieben, wege, ohneNetz } = handlungen;
  const isZielwahl = lage.zielwahl !== null;
  const frage = verschieben?.frage;
  const { flaeche, beginSenden, meldeErfolg, meldeAblehnung, dropAblehnungen, senden } =
    useFormular({ ziel: adresse, hasFehler: false });
  /** Auf die erste Taste im Fuß: „Verschieben“ oder „So lassen“. Ohne Fuß auf die Akte. */
  const focusFuss = () => {
    const akte = flaeche.current?.closest<HTMLElement>('.ll-akte');
    akte?.querySelector<HTMLElement>('.ll-akte-fuss button')?.focus({ preventScroll: true });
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
      <Akte titel={aufgeloest ?? 'Einheit'} kopf={aufgeloest && 'aufgelöst'} fuss={null}>
        <div ref={flaeche} className="ll-formular">
          {rueckweg}
          {frage && (
            <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
              {frage.text}
            </p>
          )}
          {aufgeloest ? (
            oeffnen
          ) : zustand === 'daten' ? (
            <p className="ll-akte-satz">Diese Einheit gibt es nicht mehr.</p>
          ) : (
            <Zustandszeile zustand={ZUSTAND[zustand]} text="Einheiten" />
          )}
        </div>
      </Akte>
    );

  const staerke = `Stärke ${lage.isStaerkeBekannt ? staerkeText(zeile.staerke) : '—'}`;
  const hinweise = [
    ...(zeile.isNichtUebernommen ? ['noch nicht übernommen'] : []),
    ...hinweisTexte(zeile, lage.hinweise.get(zeile.key) ?? []),
  ];
  const { fahrzeuge, handStand, entlassen } = handlungen;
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
          {verschieben && (
            <Taste laeuft={verschieben.laeuft} gesperrt={ohneNetz} onClick={verschieben.onBeginn}>
              Verschieben
            </Taste>
          )}
          {onRueckmeldung && <Taste onClick={onRueckmeldung}>Rückmeldung eintragen</Taste>}
        </>
      )
    );
  };

  return (
    <Akte
      titel={isZielwahl ? `${zeile.bezeichnung} verschieben` : zeile.bezeichnung}
      kopf={[abschnitt, staerke].filter(Boolean).join(', ')}
      onSchliessen={isZielwahl ? verschieben?.onAbbruch : undefined}
      schliessenText={isZielwahl ? 'Abbrechen' : undefined}
      fuss={renderFuss()}
    >
      {lage.zielwahl && <EinheitZiel {...lage.zielwahl} />}
      <div ref={flaeche} className="ll-formular" hidden={isZielwahl}>
        {rueckweg}
        {handStand && <EinheitStatus {...status} stelle={handStand} />}
        <dl className="ll-einheit-angaben">
          {!handStand && (
            <>
              <dt>Stand</dt>
              <dd>{standText(zeile.einheitStatus)}</dd>
            </>
          )}
          <dt>Auftrag</dt>
          <dd>
            <Auftrag zeile={zeile} zustand={lage.auftraege} />
          </dd>
          {!fahrzeuge?.length && (
            <>
              <dt>Fahrzeuge</dt>
              <dd className="ll-einheit-fahrzeuge">
                <Fahrzeuge zeile={zeile} zustand={lage.fahrzeuge} />
              </dd>
            </>
          )}
          <dt>Rückmeldung</dt>
          <dd>
            <Faellig
              {...rueckmeldungText(
                lage.rueckmeldung.get(zeile.key),
                lage.fristen.get(einheitId)?.faellig_at,
                lage.rueckmeldungen,
                lage.zeit,
              )}
            />
          </dd>
          {hinweise.length > 0 && (
            <>
              <dt>Hinweise</dt>
              <dd>
                {hinweise.map((hinweis) => (
                  <div key={hinweis}>
                    <Stand art="beachten">{hinweis}</Stand>
                  </div>
                ))}
              </dd>
            </>
          )}
        </dl>
        {fahrzeuge && fahrzeuge.length > 0 && (
          <div>
            <FahrzeugStatus {...status} fahrzeuge={fahrzeuge} />
          </div>
        )}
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
