import { useEffect, useRef, useState } from 'react';
import { zahlText } from '../../anzeige/zahl';
import { fehlerText } from '../../api/client';
import { Aufklapper, Rueckfrage, Taste, useAblehnungen, Zustandszeile } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { eingangWeg } from '../kraefte/useRueckwege';
import { eingaengeText, type Vorschlaege, type VorschlagSchritte } from './useVorschlaege';
import { groupByZugang, type ZugangGruppe } from './vorschlaege';
import type { ReportSuggestion } from '../../api/types';
import type { Ziel } from './ziel';

interface VorschlaegeUntenProps {
  vorschlaege: Vorschlaege;
  /** Was die Suche trifft, ohne Suche alle; auch, was eingeklappt ist. */
  gezeigt: readonly ReportSuggestion[];
  /** Die Taste einer Flut und die erste Zeile, die sie zeigt; `null`: Es sind nicht mehr, als davor Platz haben. */
  flut: { eingeklappt: number; zeile: Ziel; onWechsel: () => void } | null;
  isSuchend: boolean;
  isOhneNetz: boolean;
  /** Darf die Person sie verwerfen? */
  darf: boolean;
  /** „Stand 1432“, wenn das Dastehende nicht das Neueste ist. */
  alt: string | null;
  /** Die Adresse der Liste, für eine Ablehnung, die erst nach dem Verlassen kommt. */
  adresse: string;
  verwirfAlle: VorschlagSchritte['verwirfAlle'];
  onErneut: () => void;
}

/** Unter den Zeilen von „Nicht geprüft“: warum welche fehlen, und wie man eine Flut loswird. */
export function VorschlaegeUnten({
  vorschlaege: { query, zustand, weitere, jeZugang },
  gezeigt,
  flut,
  isSuchend,
  isOhneNetz,
  darf,
  alt,
  adresse,
  verwirfAlle,
  onErneut,
}: VorschlaegeUntenProps) {
  const { wege } = useSchritte();
  const { melde, merke, meldeGelungen } = useAblehnungen();
  // Hier, nicht an der Taste: Bleibt nach einem Fehler nur einer übrig, geht sie, der Grund nicht.
  const [grund, setGrund] = useState<string | null>(null);
  const isDa = useRef(false);
  useEffect(() => {
    isDa.current = true;
    return () => {
      isDa.current = false;
    };
  }, []);

  const send = async (gruppe: ZugangGruppe) => {
    const sachen = gruppe.vorschlaege.map((v) => eingangWeg(v.id));
    setGrund(null);
    try {
      await wege.track(sachen, () => verwirfAlle(gruppe));
      meldeGelungen(sachen);
    } catch (e) {
      const text = `Eingänge von „${gruppe.zugang.name}“: ${fehlerText(e)}`;
      if (isDa.current) setGrund(text);
      else melde({ text, ziel: adresse, vorgang: 'verwerfen', marke: merke(sachen) });
    }
  };

  const erneut = !isOhneNetz && (
    <Taste laeuft={query.isFetching} laeuftText="Lädt" onClick={onErneut}>
      Erneut laden
    </Taste>
  );
  if (zustand === 'fehler')
    return (
      <>
        <Zustandszeile zustand="nichtGeladen" text="Eingänge" />
        {query.error && <p>{fehlerText(query.error)}</p>}
        {erneut}
      </>
    );
  const gruppen = darf ? groupByZugang(gezeigt) : [];
  if (!alt && !grund && !flut && gruppen.length === 0 && (weitere === 0 || isSuchend)) return null;
  return (
    <>
      {alt && (
        <>
          <Zustandszeile zustand="alt" text={alt} />
          {erneut}
        </>
      )}
      {flut && (
        <Aufklapper
          offen={flut.eingeklappt === 0}
          flaeche={flut.zeile}
          onUmschalten={flut.onWechsel}
        >
          {flut.eingeklappt === 0
            ? 'Nur drei zeigen'
            : `${flut.eingeklappt === 1 ? '1 weiteren' : `${zahlText(flut.eingeklappt)} weitere`} zeigen`}
        </Aufklapper>
      )}
      {weitere > 0 && !isSuchend && !flut?.eingeklappt && (
        <p>{weitere} weitere stehen hier, sobald ältere geprüft sind.</p>
      )}
      {grund && <p role="alert">{grund}</p>}
      {gruppen.map((gruppe) => (
        <AlleVerwerfen
          key={gruppe.zugang.id}
          gruppe={gruppe}
          offen={jeZugang.find((z) => z.id === gruppe.zugang.id)?.count ?? 0}
          gesperrt={isOhneNetz ? 'ohne Netz' : undefined}
          onJa={send}
        />
      ))}
    </>
  );
}

/** Verwirft, was beim Fragen dastand. Was seither kam, hat niemand gesehen und bleibt. */
function AlleVerwerfen({
  gruppe,
  offen,
  gesperrt,
  onJa,
}: {
  gruppe: ZugangGruppe;
  /** Wie viele des Zugangs am Server offen sind. */
  offen: number;
  gesperrt: string | undefined;
  onJa: (gruppe: ZugangGruppe) => Promise<void>;
}) {
  const [gefragt, setGefragt] = useState<{ gruppe: ZugangGruppe; isAlle: boolean } | null>(null);
  const jetzt = { gruppe, isAlle: gruppe.vorschlaege.length >= offen };
  const { gruppe: gilt, isAlle } = gefragt ?? jetzt;
  const { zugang, vorschlaege } = gilt;
  return (
    <div className="ll-meldungen-verwerfen">
      <Rueckfrage
        taste={`${isAlle ? 'Alle' : 'Diese'} ${vorschlaege.length} von „${zugang.name}“ verwerfen`}
        frage={`${eingaengeText(vorschlaege.length)} von „${zugang.name}“ verwerfen?`}
        folge="Danach lassen sie sich nicht mehr übernehmen."
        gesperrt={gesperrt}
        onFrage={() => setGefragt(jetzt)}
        onZu={() => setGefragt(null)}
        onJa={() => onJa(gilt)}
      />
    </div>
  );
}
