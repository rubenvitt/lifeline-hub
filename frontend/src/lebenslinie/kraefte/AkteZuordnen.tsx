import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { EinsatzPersonal } from '../../api/types';
import { Feld, Taste, Wahl } from '../bausteine';
import { useUmstaende } from '../rahmen/useUmstaende';
import type { BesatzungSchritte } from './useBesatzung';
import { useStamm, type StammRechte } from './useStamm';
import {
  ENDGUELTIG,
  buildKraefte,
  findKraefte,
  folgeText,
  neueKraefte,
  type Kraft,
  type KraefteQuellen,
} from './zuordnen';
import './AkteZuordnen.css';

export interface AkteZuordnenProps {
  einsatzId: number;
  /** Personal, Fahrzeuge und Namen des Einsatzes; der Bestand kommt hier dazu. */
  quellen: Pick<KraefteQuellen, 'einheitId' | 'personal' | 'fahrzeuge' | 'namen'>;
  stamm: StammRechte;
  /** Die Fahrzeuge der Einheit, auf die jemand kann. */
  ziele: readonly { id: number; funkrufname: string }[];
  /** Warum die Person niemanden auf ein Fahrzeug setzen darf. */
  fahrzeugGrund?: string;
  /** Wer zur Einheit gehört und auf keinem Fahrzeug sitzt. */
  ohneFahrzeug: readonly EinsatzPersonal[];
  schritte: BesatzungSchritte;
}

/** So viele stehen zuerst da; mit Handschuh passen mehr auch so nicht auf den Schirm. */
const TREFFER = 8;

const GRUPPE = {
  frei: 'Nicht eingeteilt',
  stamm: 'Aus dem Stamm',
  andere: 'Bei anderer Einheit',
  neu: 'Noch nicht da',
} as const;

/**
 * Eine Kraft suchen und zuordnen: Personen und Fahrzeuge in einer Liste. Nach der Wahl steht da, wen sie
 * wo wegnimmt; erst das Fahrzeug oder „ohne Fahrzeug“ führt es aus.
 */
export function AkteZuordnen({
  einsatzId,
  quellen,
  stamm,
  ziele,
  fahrzeugGrund,
  ohneFahrzeug,
  schritte,
}: AkteZuordnenProps) {
  const id = useId();
  const flaeche = useRef<HTMLDivElement>(null);
  const { hand } = useUmstaende();
  const [text, setText] = useState('');
  const [anzahl, setAnzahl] = useState(TREFFER);
  const [gewaehlt, setGewaehlt] = useState<Kraft | null>(null);
  const { fehlt, ...bestand } = useStamm(einsatzId, stamm);
  const alle = { ...quellen, ...bestand };
  const kraefte = buildKraefte(alle);
  // Inzwischen kann sie woanders sein: Dann nennt die Folge das.
  const kraft = gewaehlt && (kraefte.find((k) => k.key === gewaehlt.key) ?? gewaehlt);

  /** Mit der Maus ins Suchfeld; sonst verdeckte die Bildschirmtastatur die Liste. */
  const focusSuche = () => {
    const ziel = hand === 'maus' ? 'input' : 'button';
    flaeche.current?.querySelector<HTMLElement>(ziel)?.focus({ preventScroll: true });
  };
  const isErste = useRef(true);
  // Nicht je Kraft: Ist sie angelegt, bleibt der Fokus auf der Möglichkeit, die jemand drückte.
  const isGewaehlt = kraft !== null;
  useEffect(() => {
    if (isGewaehlt) flaeche.current?.querySelector<HTMLElement>('[role="radio"], button')?.focus();
    else if (!isErste.current || hand === 'maus') focusSuche();
    isErste.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGewaehlt]);

  /** Die Kraft, die gerade zur Wahl steht; verlässt sie jemand, solange es läuft, ist es keine mehr. */
  const dran = useRef<Kraft | null>(null);
  const waehle = (neu: Kraft | null) => {
    dran.current = neu;
    setGewaehlt(neu);
  };
  const zuordnen = async (efId: number | null) => {
    if (!kraft) return;
    let diese = gewaehlt;
    const ging = await schritte.zuordnen(kraft, efId, (neu) => {
      if (dran.current !== diese) return;
      diese = neu;
      waehle(neu);
    });
    if (!ging || dran.current !== diese) return;
    waehle(null);
    setText('');
    setAnzahl(TREFFER);
  };
  const handleEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !kraft) return;
    e.preventDefault();
    e.stopPropagation();
    waehle(null);
  };

  if (kraft) {
    const folge = folgeText(kraft, alle);
    const isBelegt = schritte.isBelegt.kraft(kraft);
    const abstieg =
      kraft.art === 'person' && kraft.person?.fahrzeug_id != null ? fahrzeugGrund : undefined;
    return (
      <div ref={flaeche} className="ll-zuordnen" data-dran onKeyDown={handleEscape}>
        {folge && <p className="ll-akte-satz">{folge}</p>}
        {kraft.art === 'person' && ziele.length > 0 ? (
          <Wahl<number | null | undefined>
            name={`${kraft.name} zuordnen`}
            wert={undefined}
            ohneEntwurf
            laeuft={isBelegt}
            optionen={[
              ...ziele.map((f) => ({
                wert: f.id,
                text: `auf ${f.funkrufname}`,
                gesperrt: fahrzeugGrund,
              })),
              { wert: null, text: 'ohne Fahrzeug', gesperrt: abstieg },
            ]}
            onWahl={(efId) => void zuordnen(efId ?? null)}
          />
        ) : (
          <Taste
            gesperrt={abstieg}
            laeuft={isBelegt}
            onClick={() => void zuordnen(null)}
          >{`${kraft.name} zuordnen`}</Taste>
        )}
        <Taste laeuft={schritte.laeuft} onClick={() => waehle(null)}>
          Zurück zur Suche
        </Taste>
      </div>
    );
  }

  const gesucht =
    alle.personal === null
      ? 'Fahrzeug'
      : alle.fahrzeuge === null
        ? 'Person oder Qualifikation'
        : 'Person, Fahrzeug oder Qualifikation';
  const treffer = findKraefte(kraefte, text);
  const gezeigt = [
    ...treffer.slice(0, anzahl),
    ...neueKraefte(kraefte, text, { person: stamm.personal, fahrzeug: stamm.fahrzeuge }),
  ];
  const rest = treffer.length - anzahl;
  return (
    <div ref={flaeche} className="ll-zuordnen" data-dran>
      {ohneFahrzeug.length > 0 && ziele.length > 0 && !fahrzeugGrund && (
        <div>
          <Wahl<number | null>
            hinweis={`${id}-alle`}
            name={
              ohneFahrzeug.length === 1
                ? `${ohneFahrzeug[0].name} ohne Fahrzeug`
                : `Alle ${ohneFahrzeug.length} ohne Fahrzeug`
            }
            wert={null}
            ohneEntwurf
            laeuft={schritte.isBelegt.alle(ohneFahrzeug)}
            optionen={ziele.map((f) => ({ wert: f.id, text: `auf ${f.funkrufname}` }))}
            onWahl={(efId) => void schritte.alleAuf(efId!, ohneFahrzeug)}
          />
          <p id={`${id}-alle`} className="ll-akte-neben">
            {ENDGUELTIG}
          </p>
        </div>
      )}
      <Feld
        name={`${gesucht} suchen`}
        wert={text}
        ohneEntwurf
        onWert={(neu) => {
          setText(neu);
          setAnzahl(TREFFER);
        }}
      />
      {fehlt.length > 0 && (
        <p className="ll-akte-satz">{`Stamm ${fehlt.join(' und ')} nicht geladen`}</p>
      )}
      {(['frei', 'stamm', 'andere', 'neu'] as const).map((herkunft) => {
        const gruppe = gezeigt.filter((k) => k.herkunft === herkunft);
        return (
          gruppe.length > 0 && (
            <section key={herkunft} aria-label={GRUPPE[herkunft]}>
              <div className="ll-akte-neben">{GRUPPE[herkunft]}</div>
              <ul className="ll-akte-liste">
                {gruppe.map((k) => (
                  <li key={k.key}>
                    <button
                      type="button"
                      className="ll-zuordnen-kraft ll-waehlbar"
                      onClick={() => waehle(k)}
                    >
                      <span className="ll-zuordnen-name">
                        {herkunft === 'neu'
                          ? `„${k.name}“ als ${k.art === 'person' ? 'Person' : 'Fahrzeug'} anlegen`
                          : k.name}
                      </span>
                      {/* Für den vorgelesenen Namen; nebeneinander trennt sie der Abstand. */}{' '}
                      {k.neben && <span className="ll-akte-neben">{k.neben}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
      {gezeigt.length === 0 && (
        <p className="ll-akte-satz">{text.trim() ? 'Kein Treffer' : 'Alle sind schon dabei'}</p>
      )}
      {rest > 0 && (
        <Taste onClick={() => setAnzahl(treffer.length)}>{`${rest} weitere zeigen`}</Taste>
      )}
    </div>
  );
}
