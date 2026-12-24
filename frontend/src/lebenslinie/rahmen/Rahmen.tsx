import { useEffect } from 'react';
import { sprungzielInhalt } from '../../components/SprungZumInhalt';
import EinsatzInhalt, {
  EinsatzNichtGeladen,
  isEinsatzNichtGeladen,
} from '../../einsatz/EinsatzInhalt';
import { useEinsatzRahmen } from '../../einsatz/useEinsatzRahmen';
import { ErinnerungAnlegenProvider } from '../../erinnerung/ErinnerungAnlegen';
import { useThemeMode } from '../../theme/ThemeModeProvider';
import { loadLebenslinieSchrift } from '../schrift';
import '../grund.css';
import './Rahmen.css';

const HAND: Record<ReturnType<typeof useThemeMode>['dichte'], 'maus' | 'hand' | 'handschuh'> = {
  kompakt: 'maus',
  komfortabel: 'hand',
  handschuh: 'handschuh',
};

/**
 * Der neue Einsatzrahmen, noch in seiner Grundform: Einsatzname und darunter die Seite. Gewählt
 * und nachgeladen wird er nur von `einsatz/EinsatzRahmenWahl`.
 *
 * Die Seite steht neben der Wurzel `.ll`, nicht darin: sie erbte sonst Schrift und Größe
 * (`lebenslinie/AGENTS.md`).
 */
export default function Rahmen({ einsatzId }: { einsatzId: number }) {
  const kern = useEinsatzRahmen(einsatzId);
  const { effektiv, dichte } = useThemeMode();
  useEffect(() => {
    void loadLebenslinieSchrift();
  }, []);

  if (isEinsatzNichtGeladen(kern.einsatzQuery)) {
    return <EinsatzNichtGeladen einsatzQuery={kern.einsatzQuery} />;
  }

  return (
    <ErinnerungAnlegenProvider
      einsatzId={einsatzId}
      einsatz={kern.einsatz}
      freigaben={kern.freigaben}
    >
      <div className="ll-rahmen">
        <header
          className="ll ll-rahmen-kopf"
          data-lfh="ll-rahmen-kopf"
          data-licht={effektiv === 'dark' ? 'daemmerung' : 'tag'}
          data-hand={HAND[dichte]}
        >
          {kern.einsatz?.bezeichnung ?? '…'}
        </header>
        <main {...sprungzielInhalt} className="ll-rahmen-inhalt">
          <EinsatzInhalt einsatzId={einsatzId} kern={kern} />
        </main>
      </div>
    </ErinnerungAnlegenProvider>
  );
}
