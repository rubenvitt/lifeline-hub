import { Augenbraue, monoStil, schriftStil, useRollen } from '../../components/instrument';
import type { QualiZahl } from './arbeitsplatzKern';

/**
 * Zeile „Qualifikation“ unter der Besatzung (LLH-2542): je Qualifikation Ist, mit Soll „Ist/Soll“.
 * Ein ungedecktes Soll steht in Alarmtext UND mit dem Wort „fehlt“ (Prüfliste 6, nie nur Farbe).
 * Ohne Personen mit Qualifikation und ohne Soll fehlt die Zeile.
 */
export default function QualiZeile({ quali }: { quali: readonly QualiZahl[] }) {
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
