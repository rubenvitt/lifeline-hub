import { describe, expect, it } from 'vitest';
import { eigeneRuecknahmeBis } from './useEigeneRuecknahme';

/** LLH-2325: der Rückweg an der Zeile nur für die entlassende Person und nur bis zum Fristende. */
describe('eigeneRuecknahmeBis', () => {
  const bis = '2026-12-08 18:10:00';
  const bisMs = Date.UTC(2026, 11, 8, 18, 10, 0);

  it('liefert das Fristende für die eigene Zeile, solange die Frist läuft', () => {
    expect(eigeneRuecknahmeBis({ ruecknahme_bis: bis, beendet_von: 1 }, 1, bisMs - 60_000)).toBe(
      bis,
    );
    expect(eigeneRuecknahmeBis({ ruecknahme_bis: bis, beendet_von: 1 }, 1, bisMs)).toBe(bis);
  });

  it('liefert nichts nach der Frist, für fremde Zeilen, ohne Anmeldung und ohne Frist', () => {
    expect(eigeneRuecknahmeBis({ ruecknahme_bis: bis, beendet_von: 1 }, 1, bisMs + 1)).toBeNull();
    expect(eigeneRuecknahmeBis({ ruecknahme_bis: bis, beendet_von: 2 }, 1, bisMs)).toBeNull();
    expect(eigeneRuecknahmeBis({ ruecknahme_bis: bis, beendet_von: 1 }, null, bisMs)).toBeNull();
    expect(eigeneRuecknahmeBis({ beendet_von: 1 }, 1, bisMs)).toBeNull();
    expect(eigeneRuecknahmeBis({ ruecknahme_bis: 'kaputt', beendet_von: 1 }, 1, 0)).toBeNull();
  });
});
