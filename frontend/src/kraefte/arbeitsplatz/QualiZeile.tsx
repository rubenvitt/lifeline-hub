import { Augenbraue, monoStil, schriftStil, useRollen } from '../../components/instrument';
import type { QualiZahl } from './arbeitsplatzKern';

/**
 * Zeile „Qualifikation“ unter der Besatzung (LLH-2542): je Qualifikation die Zahl, mit Soll die
 * gedeckten Plätze gegen das Soll („2/2“, LLH-2548). Ein ungedecktes Soll steht in Alarmtext UND
 * mit dem Wort „fehlt“ (Prüfliste 6, nie nur Farbe). Zählen Untereinheiten mit, steht
 * „kumuliert“ dabei wie an der Stärke. Ohne Personen mit Qualifikation und ohne Soll fehlt die
 * Zeile.
 */
export default function QualiZeile({
  quali,
  kumuliert = false,
}: {
  quali: readonly QualiZahl[];
  kumuliert?: boolean;
}) {
  const { token, rollen } = useRollen();
  if (quali.length === 0) return null;
  return (
    <section
      data-lfh="einheit-quali"
      aria-label="Qualifikation"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        columnGap: token.margin,
        rowGap: token.marginXXS,
        paddingBlock: token.paddingXS,
      }}
    >
      <Augenbraue als="h3">Qualifikation</Augenbraue>
      {kumuliert && (
        <span style={{ ...schriftStil('text'), color: rollen.gedaempft }}>kumuliert</span>
      )}
      {quali.map((q) => (
        <span
          key={q.label}
          data-lfh="einheit-quali-eintrag"
          data-fehlt={q.fehlt || undefined}
          style={{ ...schriftStil('text'), color: q.fehlt ? rollen.alarmText : rollen.text }}
        >
          {q.label}{' '}
          <span style={monoStil('monoKlein', 500)}>
            {q.soll != null ? `${q.ist}/${q.soll}` : q.ist}
          </span>
          {q.fehlt && <> fehlt</>}
        </span>
      ))}
    </section>
  );
}

/**
 * Deckung des Qualifikationssolls in den Kopfdaten (Reiter „Angaben“, LLH-2548): je Forderung
 * „gedeckt“ oder „n fehlt“, je eine Zeile unter dem Soll, das Fehlende in Alarmtext. Nur die
 * Forderungen des Solls; ohne Soll oder solange die Qualifikationen nicht feststehen, nichts.
 */
export function QualiDeckung({
  quali,
  kumuliert = false,
}: {
  quali: readonly QualiZahl[];
  kumuliert?: boolean;
}) {
  const { token, rollen } = useRollen();
  const mitSoll = quali.filter((q) => q.soll != null);
  if (mitSoll.length === 0) return null;
  return (
    <span
      data-lfh="einheit-quali-deckung"
      style={{
        display: 'flex',
        flexDirection: 'column',
        rowGap: token.marginXXS,
        marginTop: token.marginXS,
        ...schriftStil('text'),
      }}
    >
      {mitSoll.map((q) => (
        <span
          key={q.label}
          data-fehlt={q.fehlt || undefined}
          style={{ color: q.fehlt ? rollen.alarmText : rollen.gedaempft }}
        >
          {q.label}{' '}
          {q.fehlt ? (
            <>
              <span style={monoStil('monoKlein', 500)}>{(q.soll ?? 0) - q.ist}</span> fehlt
            </>
          ) : (
            'gedeckt'
          )}
        </span>
      ))}
      {kumuliert && <span style={{ color: rollen.gedaempft }}>kumuliert</span>}
    </span>
  );
}
