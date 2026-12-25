import { useEffect, useId, useRef, useState } from 'react';
import { sprungzielInhalt } from '../../components/SprungZumInhalt';
import EinsatzInhalt, { EinsatzNichtGeladen } from '../../einsatz/EinsatzInhalt';
import { isNichtGeladen } from '../../api/abrufZustand';
import { useEinsatzRahmen } from '../../einsatz/useEinsatzRahmen';
import { ErinnerungAnlegenProvider } from '../../erinnerung/ErinnerungAnlegen';
import { Aufklapper } from '../bausteine';
import { useDaneben } from '../bausteine/useDaneben';
import { loadLebenslinieSchrift } from '../schrift';
import '../grund.css';
import { Umstaende } from './Umstaende';
import { lichtImRahmen, useUmstaende } from './useUmstaende';
import './Rahmen.css';

/** Solange sich keine Seite als neu anmelden kann, ist jede alt. */
const isAlteSeite = true;

/**
 * Der neue Einsatzrahmen, noch in seiner Grundform: Einsatzname, „Umstände“ und darunter die
 * Seite. Gewählt und nachgeladen wird er nur von `einsatz/EinsatzRahmenWahl`.
 *
 * Die Seite steht neben der Wurzel `.ll`, nicht darin: sie erbte sonst Schrift und Größe
 * (`lebenslinie/AGENTS.md`).
 */
export default function Rahmen({ einsatzId }: { einsatzId: number }) {
  const kern = useEinsatzRahmen(einsatzId);
  const { licht, hand } = useUmstaende();
  const umstaendeId = useId();
  const oben = useRef<HTMLDivElement>(null);
  const umstaendeKnopf = useRef<HTMLButtonElement>(null);
  const [hasUmstaende, setHasUmstaende] = useState(false);
  useDaneben(oben, hasUmstaende, () => setHasUmstaende(false));
  useEffect(() => {
    void loadLebenslinieSchrift();
  }, []);

  if (isNichtGeladen(kern.einsatzQuery)) {
    return <EinsatzNichtGeladen einsatzQuery={kern.einsatzQuery} />;
  }

  return (
    <ErinnerungAnlegenProvider
      einsatzId={einsatzId}
      einsatz={kern.einsatz}
      freigaben={kern.freigaben}
    >
      <div className="ll-rahmen">
        <div ref={oben} className="ll-rahmen-oben">
          <header
            className="ll ll-rahmen-kopf"
            data-lfh="ll-rahmen-kopf"
            data-licht={lichtImRahmen(licht, isAlteSeite)}
            data-hand={hand}
          >
            <span className="ll-rahmen-einsatz">{kern.einsatz?.bezeichnung ?? '…'}</span>
            <Aufklapper
              ref={umstaendeKnopf}
              offen={hasUmstaende}
              flaeche={umstaendeId}
              onUmschalten={() => setHasUmstaende((offen) => !offen)}
            >
              Umstände
            </Aufklapper>
          </header>
          {hasUmstaende && (
            <Umstaende
              id={umstaendeId}
              knopf={umstaendeKnopf}
              isAlteSeite={isAlteSeite}
              onSchliessen={() => setHasUmstaende(false)}
            />
          )}
        </div>
        <main {...sprungzielInhalt} className="ll-rahmen-inhalt">
          <EinsatzInhalt einsatzId={einsatzId} kern={kern} />
        </main>
      </div>
    </ErinnerungAnlegenProvider>
  );
}
