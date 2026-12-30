import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import VerlassenRueckfrage from '../src/components/VerlassenRueckfrage';
import {
  Akte,
  Feld,
  Seite,
  Tafel,
  Taste,
  useAkteEntwurf,
  useQuittung,
  Wahl,
} from '../src/lebenslinie/bausteine';
import { RahmenPlatz } from '../src/lebenslinie/rahmen/RahmenPlatz';
import { useUmstaende } from '../src/lebenslinie/rahmen/useUmstaende';
import { usePlatzAdresse } from '../src/routing/platzAdresse';
import { useAdressSchalter } from '../src/routing/useAdressWert';

/**
 * Musterseite für `lebenslinie-seite.spec.ts`: eine Tafel mit Akte im Seitenplatz, wie sie eine neue
 * Seite baut. Die Spec liefert sie anstelle von „Material“ aus; Rahmen, Router und CSS sind die der App.
 * Sie bleibt neben der Kräfteseite nötig: Hier bestimmt der Test, wann Daten und Antworten kommen,
 * „Eintragen und nächste“ und eine Verlassen-Rückfrage in der Akte hat noch keine echte Seite. Mit `?alt` steht dort Inhalt ohne
 * `Seite`, wie auf jeder alten Seite. Steht `probe-warten` im `sessionStorage`, kommen die Einheiten
 * erst mit dem Ereignis `probe-daten`, wie nach einem langsamen Abruf. Ein Speichern in der Akte ist
 * mit `probe-gespeichert` beantwortet, mit `probe-abgelehnt` gescheitert. Mit `probe-frage` fragt
 * die Akte vor dem Verlassen nach. `probe-quittung` quittiert, wie es eine Seite nach einem späten
 * Speichern tut.
 */
const EINHEITEN = Array.from({ length: 40 }, (_, i) => `Einheit ${i + 1}`);

export default function SeiteProbe() {
  const [suche] = useSearchParams();
  const [alarmKnopf, setAlarmKnopf] = useState<HTMLElement | null>(null);
  const { licht, hand } = useUmstaende();
  const isAlt = suche.has('alt');
  const melde = useQuittung();
  useEffect(() => {
    const listener = () => melde({ text: 'Einheit 7 gespeichert' });
    window.addEventListener('probe-quittung', listener);
    return () => window.removeEventListener('probe-quittung', listener);
  }, [melde]);
  return (
    <>
      {isAlt ? (
        <div style={{ height: 3000 }}>
          <button type="button" onClick={(e) => setAlarmKnopf(e.currentTarget)}>
            Alarme öffnen
          </button>
        </div>
      ) : (
        <Kraefte onAlarme={setAlarmKnopf} />
      )}
      {alarmKnopf && (
        <RahmenPlatz
          art="alarme"
          knopf={{ current: alarmKnopf }}
          titel="Alarme und Eingänge"
          fuss={
            <Taste haupt onClick={() => setAlarmKnopf(null)}>
              Alarm öffnen
            </Taste>
          }
          licht={licht}
          hand={hand}
          onSchliessen={() => setAlarmKnopf(null)}
        >
          <Lang zeilen={60} />
        </RahmenPlatz>
      )}
    </>
  );
}

function Kraefte({ onAlarme }: { onAlarme: (knopf: HTMLElement) => void }) {
  const [suche] = useSearchParams();
  const [isOffen, setIsOffen] = useAdressSchalter('offen');
  const filter = isOffen ? '?offen=1' : '';
  const adresse = usePlatzAdresse(location.pathname + filter);
  const [isGeladen, setIsGeladen] = useState(sessionStorage.getItem('probe-warten') === null);
  useEffect(() => {
    const listener = () => setIsGeladen(true);
    window.addEventListener('probe-daten', listener);
    return () => window.removeEventListener('probe-daten', listener);
  }, []);
  const open = (i: number) =>
    adresse.open(`${location.pathname}${filter ? `${filter}&` : '?'}einheit=${i}`);
  const nummer = isGeladen ? suche.get('einheit') : null;
  return (
    <Seite
      titel="Kräfte"
      form="tafel"
      haupt={{ text: 'Einheit bilden', onClick: () => undefined }}
      zeile={nummer === null ? undefined : `einheit-${nummer}`}
      inhalt={
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--ll-a)' }}>
            <button
              type="button"
              id="alarme"
              className="ll-taste"
              onClick={(e) => onAlarme(e.currentTarget)}
            >
              Alarme öffnen
            </button>
            <button
              type="button"
              className="ll-taste"
              aria-pressed={isOffen}
              onClick={() => setIsOffen(!isOffen)}
            >
              Nur offene
            </button>
          </div>
          <Tafel
            spalten={['Nord', 'Süd', 'Ost', 'West'].map((titel) => ({
              key: titel,
              titel,
              summe: '1/1/6//8',
              leer: false,
            }))}
            block={(spalte) =>
              spalte === 'Nord' &&
              isGeladen &&
              EINHEITEN.map((name, i) => (
                <button
                  key={name}
                  id={`einheit-${i}`}
                  type="button"
                  className="ll-taste"
                  onClick={() => open(i)}
                >
                  {name}
                </button>
              ))
            }
          />
        </>
      }
      platz={
        nummer !== null && (
          <Einheit
            key={nummer}
            nummer={Number(nummer)}
            onNaechste={() => open(Number(nummer) + 1)}
          />
        )
      }
      adresse={adresse}
    />
  );
}

function Einheit({ nummer, onNaechste }: { nummer: number; onNaechste: () => void }) {
  const navigate = useNavigate();
  const [bemerkung, setBemerkung] = useState('');
  const [lage, setLage] = useState<string | null>(null);
  const { verwerfen } = useAkteEntwurf();
  const speichern = useMutation({
    mutationFn: () =>
      new Promise((ja, nein) => {
        window.addEventListener('probe-gespeichert', ja, { once: true });
        window.addEventListener('probe-abgelehnt', nein, { once: true });
      }),
    onSuccess: (_antwort, isNaechste: boolean) => verwerfen(isNaechste ? onNaechste : undefined),
  });
  const laeuft = speichern.isPending;
  return (
    <Akte
      titel={EINHEITEN[nummer]}
      kopf="Sanitätsdienst, 0/1/5//6"
      fuss={
        <Taste
          haupt
          laeuft={laeuft}
          laeuftText="Wird gespeichert"
          onClick={() => speichern.mutate(false)}
        >
          Rückmeldung eintragen
        </Taste>
      }
    >
      <VerlassenRueckfrage
        ungespeichert={sessionStorage.getItem('probe-frage') !== null && bemerkung !== ''}
      />
      <Feld
        name="Bemerkung"
        wert={bemerkung}
        onWert={setBemerkung}
        laeuft={laeuft}
        fehler={speichern.isError ? 'Nicht gespeichert' : undefined}
      />
      <Wahl
        name="Lage"
        wert={lage}
        laeuft={laeuft}
        optionen={['ruhig', 'angespannt'].map((text) => ({ wert: text, text }))}
        onWahl={setLage}
      />
      <Taste laeuft={laeuft} onClick={() => speichern.mutate(true)}>
        Eintragen und nächste
      </Taste>
      <Taste onClick={() => void navigate('?alt')}>Zur anderen Seite</Taste>
      <Tafel
        spalten={['11-1', '11-2'].map((titel) => ({ key: titel, titel, summe: '2', leer: false }))}
        block={() => null}
      />
      <Lang zeilen={40} />
    </Akte>
  );
}

const Lang = ({ zeilen }: { zeilen: number }) =>
  Array.from({ length: zeilen }, (_, i) => <p key={i}>Zeile {i + 1}</p>);
