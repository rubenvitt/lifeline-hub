import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Akte, Seite, Tafel, Taste } from '../src/lebenslinie/bausteine';
import { RahmenPlatz } from '../src/lebenslinie/rahmen/RahmenPlatz';
import { useUmstaende } from '../src/lebenslinie/rahmen/useUmstaende';
import { usePlatzAdresse } from '../src/routing/platzAdresse';

/**
 * Musterseite für `lebenslinie-seite.spec.ts`: eine Tafel mit Akte im Seitenplatz, wie sie eine neue
 * Seite baut. Solange keine Seite der App `Seite` benutzt, liefert die Spec sie anstelle von
 * „Material“ aus; Rahmen, Router und CSS sind die der App. Mit `?alt` steht dort Inhalt ohne
 * `Seite`, wie auf jeder alten Seite.
 */
const EINHEITEN = Array.from({ length: 40 }, (_, i) => `Einheit ${i + 1}`);

export default function SeiteProbe() {
  const [suche] = useSearchParams();
  const [alarmKnopf, setAlarmKnopf] = useState<HTMLElement | null>(null);
  const { licht, hand } = useUmstaende();
  const isAlt = suche.has('alt');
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
  const { open, close } = usePlatzAdresse(location.pathname);
  const nummer = suche.get('einheit');
  return (
    <Seite
      titel="Kräfte"
      form="tafel"
      haupt={{ text: 'Einheit bilden', onClick: () => undefined }}
      zeile={nummer === null ? undefined : `einheit-${nummer}`}
      inhalt={
        <>
          <button type="button" id="alarme" onClick={(e) => onAlarme(e.currentTarget)}>
            Alarme öffnen
          </button>
          <Tafel
            spalten={['Nord', 'Süd', 'Ost', 'West'].map((titel) => ({
              key: titel,
              titel,
              summe: '1/1/6//8',
              leer: false,
            }))}
            block={(spalte) =>
              spalte === 'Nord' &&
              EINHEITEN.map((name, i) => (
                <button
                  key={name}
                  id={`einheit-${i}`}
                  type="button"
                  className="ll-taste"
                  onClick={() => open(`${location.pathname}?einheit=${i}`)}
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
          <Akte
            key={nummer}
            titel={EINHEITEN[Number(nummer)]}
            kopf="Sanitätsdienst, 0/1/5//6"
            fuss={
              <Taste haupt onClick={() => undefined}>
                Rückmeldung eintragen
              </Taste>
            }
          >
            <input aria-label="Bemerkung" />
            <Tafel
              spalten={['11-1', '11-2'].map((titel) => ({
                key: titel,
                titel,
                summe: '2',
                leer: false,
              }))}
              block={() => null}
            />
            <Lang zeilen={40} />
          </Akte>
        )
      }
      onPlatzZu={close}
    />
  );
}

const Lang = ({ zeilen }: { zeilen: number }) =>
  Array.from({ length: zeilen }, (_, i) => <p key={i}>Zeile {i + 1}</p>);
