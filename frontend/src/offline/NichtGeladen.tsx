import { schriftStil, useRollen } from '../components/instrument';
import { NICHT_GELADEN } from './lagebildKuerzung';

/**
 * Ein Feld, das ohne Netz nicht auf der Platte liegt (`nichtGeladen`, `offline/AGENTS.md`,
 * „Die Betroffenen liegen ohne Freitexte auf der Platte“): „nicht geladen“, gedämpft, nie leer,
 * offen oder bearbeitbar. Personen, Führungsstelle und Funkplan zeigen es gleich.
 */
export function NichtGeladenZelle() {
  const { rollen } = useRollen();
  return (
    <span data-lfh="nicht-geladen" style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>
      {NICHT_GELADEN}
    </span>
  );
}
