import { staerkeText } from '../../anzeige/staerke';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import { einheitDetailPfad } from '../../routing/deeplinks';
import { Akte, Stand, Taste, Verweis, Zustandszeile } from '../bausteine';
import { Auftrag, Faellig, Fahrzeuge, type BlockLage } from './EinheitBlock';
import { hinweisTexte, rueckmeldungText, standText } from './kraefteText';

interface EinheitAkteProps {
  einsatzId: number;
  einheitId: number;
  zeile: RasterZeile | undefined;
  /** Name, wenn die Einheit aufgelöst ist. */
  aufgeloest?: string;
  abschnitt: string | null;
  zustand: AbrufZustand;
  lage: Omit<BlockLage, 'gefunden'>;
  /** Fehlt, wo niemand eine Rückmeldung eintragen kann. */
  onRueckmeldung?: () => void;
}

const ZUSTAND = { laden: 'laedt', fehler: 'nichtGeladen', gesperrt: 'keineFreigabe' } as const;

/** Die Einheit in Kürze neben der Tafel. Was sich ändern lässt, steht auf „Einheit öffnen“. */
export function EinheitAkte({
  einsatzId,
  einheitId,
  zeile,
  aufgeloest,
  abschnitt,
  zustand,
  lage,
  onRueckmeldung,
}: EinheitAkteProps) {
  const oeffnen = (
    <Verweis ziel={einheitDetailPfad(einsatzId, einheitId, { ansicht: 'seite' })}>
      Einheit öffnen
    </Verweis>
  );
  if (!zeile)
    return (
      <Akte titel={aufgeloest ?? 'Einheit'} kopf={aufgeloest && 'aufgelöst'} fuss={null}>
        {aufgeloest ? (
          oeffnen
        ) : zustand === 'daten' ? (
          <p className="ll-akte-satz">Diese Einheit gibt es nicht mehr.</p>
        ) : (
          <Zustandszeile zustand={ZUSTAND[zustand]} text="Einheiten" />
        )}
      </Akte>
    );

  const staerke = `Stärke ${lage.isStaerkeBekannt ? staerkeText(zeile.staerke) : '—'}`;
  const hinweise = [
    ...(zeile.isNichtUebernommen ? ['noch nicht übernommen'] : []),
    ...hinweisTexte(zeile, lage.hinweise.get(zeile.key) ?? []),
  ];
  return (
    <Akte
      titel={zeile.bezeichnung}
      kopf={[abschnitt, staerke].filter(Boolean).join(', ')}
      fuss={onRueckmeldung ? <Taste onClick={onRueckmeldung}>Rückmeldung eintragen</Taste> : null}
    >
      <dl className="ll-einheit-angaben">
        <dt>Stand</dt>
        <dd>{standText(zeile.einheitStatus)}</dd>
        <dt>Auftrag</dt>
        <dd>
          <Auftrag zeile={zeile} zustand={lage.auftraege} />
        </dd>
        <dt>Fahrzeuge</dt>
        <dd className="ll-einheit-fahrzeuge">
          <Fahrzeuge zeile={zeile} zustand={lage.fahrzeuge} />
        </dd>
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
              {hinweise.map((text) => (
                <div key={text}>
                  <Stand art="beachten">{text}</Stand>
                </div>
              ))}
            </dd>
          </>
        )}
      </dl>
      {oeffnen}
    </Akte>
  );
}
