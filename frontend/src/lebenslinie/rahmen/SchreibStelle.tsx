import { useId, type KeyboardEvent } from 'react';
import { ETB_PARTEI_MAX } from '../../api/eingabegrenzen';
import { IconSchloss } from '../../icons';
import { Taste } from '../bausteine';
import type { FeldAngaben } from './SchreibDazu';
import type { useEigeneStelle } from './useEigeneStelle';

interface SchreibStelleProps {
  stelle: ReturnType<typeof useEigeneStelle>;
  feld: FeldAngaben;
  /** `id` der Vorschläge, dieselben wie bei Von und An. */
  vorschlaege: string;
  /** Sie gilt: Weiter geht es im Text. */
  onUebernommen: () => void;
}

/** Die eigene Stelle ansehen und ändern. Enter übernimmt sie und trägt nie ein. */
export function SchreibStelle({ stelle, feld, vorschlaege, onUebernommen }: SchreibStelleProps) {
  const id = useId();
  const save = async () => {
    if (await stelle.save()) onUebernommen();
  };
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape' && stelle.isGeaendert) stelle.reset();
    else if (e.key === 'Enter' && stelle.isOffen) {
      if (!e.repeat) void save();
    } else if (e.key === 'Enter') onUebernommen();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const saetze = [
    stelle.anAbweichend && `${id}-an`,
    stelle.gesperrt && `${id}-grund`,
    stelle.fehler && `${id}-fehler`,
    feld['aria-describedby'],
  ].filter(Boolean);
  return (
    <div className="ll-schreibstelle">
      <label className="ll-schreibfeld ll-schreibfeld-stelle">
        <span>Eigene Stelle</span>
        <input
          {...feld}
          type="text"
          list={vorschlaege}
          enterKeyHint="done"
          placeholder="zum Beispiel ELW 1"
          maxLength={ETB_PARTEI_MAX}
          readOnly={stelle.gesperrt !== null || stelle.laeuft}
          aria-invalid={stelle.fehler !== null || feld['aria-invalid']}
          aria-describedby={saetze.join(' ') || undefined}
          value={stelle.wert}
          onChange={(e) => stelle.change(e.target.value)}
          onKeyDown={handleKeyDown}
        />
      </label>
      {stelle.isOffen && stelle.gesperrt === null && (
        <Taste laeuft={stelle.laeuft} laeuftText="Wird gespeichert" onClick={() => void save()}>
          Übernehmen
        </Taste>
      )}
      {stelle.gesperrt !== null && (
        <span id={`${id}-grund`} className="ll-schreibdazu-satz">
          <IconSchloss /> {stelle.gesperrt}
        </span>
      )}
      {stelle.anAbweichend && (
        <span id={`${id}-an`} className="ll-schreibdazu-satz">
          Für „An“ gilt {stelle.anAbweichend}
        </span>
      )}
      {stelle.fehler && (
        <span id={`${id}-fehler`} role="alert" className="ll-schreibzeile-fehler">
          {stelle.fehler}
        </span>
      )}
    </div>
  );
}
