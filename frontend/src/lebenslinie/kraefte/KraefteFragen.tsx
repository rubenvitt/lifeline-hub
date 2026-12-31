import type { FrageSchluessel } from '../../kraefte/tafel/fragen';
import { Fragenleiste } from '../bausteine';
import { FRAGEN_LADEN, type buildFragen } from './tafelFragen';
import type { TafelSuche } from './useTafelSuche';

interface KraefteFragenProps {
  /** Fehlt es, steht die Leiste im Gerippe. */
  geladen?: {
    fragen: ReturnType<typeof buildFragen>;
    aktiv: FrageSchluessel | null;
    onFrage: (frage: FrageSchluessel | null) => void;
    suche: TafelSuche;
  };
}

/** Fragen an die Tafel und die Suche in ihr. */
export function KraefteFragen({ geladen }: KraefteFragenProps) {
  return (
    <Fragenleiste
      fragen={geladen?.fragen ?? FRAGEN_LADEN}
      aktiv={geladen?.aktiv ?? null}
      onFrage={(key) => geladen?.onFrage(key as FrageSchluessel | null)}
      suche={{
        beispiel: 'Einheit, Fahrzeug, Name',
        wert: geladen?.suche.text ?? '',
        onWert: geladen?.suche.onText ?? (() => undefined),
        onUebernehmen: geladen?.suche.onOeffnen,
        onPfeil: geladen?.suche.onWeiter,
        laedt: !geladen,
        ergebnis: geladen?.suche.ergebnis ?? '',
      }}
    />
  );
}
