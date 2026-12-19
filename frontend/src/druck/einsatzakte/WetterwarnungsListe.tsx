import { Typography, theme } from 'antd';
import type { WetterWarnungsverlauf } from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { monoStil } from '../../components/instrument';
import { wetterwarnungsZeilen } from './wetterwarnungsZeilen';

/**
 * Papierform der festgehaltenen amtlichen Warnungen in der Einsatzakte (LLH-2621): je Fassung
 * Stufe, Ereignis und Zeitraum, darunter wie sie endete, eine abweichende Warnzelle und der
 * amtliche Wortlaut (Überschrift und Beschreibung, ohne die Handlungsempfehlung).
 */
export default function WetterwarnungsListe({ verlauf }: { verlauf: WetterWarnungsverlauf }) {
  const { token } = theme.useToken();
  const { zeitpunkt } = useAnzeigeKonventionen();
  return (
    <>
      {wetterwarnungsZeilen(verlauf, zeitpunkt).map((z) => (
        <article
          key={z.schluessel}
          data-lfh="akte-wetterwarnung"
          style={{
            marginBlockStart: token.margin,
            paddingBlockStart: token.paddingXS,
            borderBlockStart: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
            breakInside: 'avoid',
          }}
        >
          <Typography.Paragraph strong style={{ marginBlockEnd: 0 }}>
            {z.stufeLabel} · {z.ereignis} ·{' '}
            <span style={monoStil(token.fontSize)}>{z.zeitraum}</span>
          </Typography.Paragraph>
          <Typography.Paragraph type="secondary" style={{ marginBlockEnd: token.marginXXS }}>
            {z.ende}
            {z.warnzelle ? ` · Warnzelle: ${z.warnzelle}` : ''}
          </Typography.Paragraph>
          <Typography.Paragraph style={{ marginBlockEnd: 0 }}>
            {z.ueberschrift}
          </Typography.Paragraph>
          {z.beschreibung && (
            <Typography.Paragraph style={{ marginBlockEnd: 0 }}>
              {z.beschreibung}
            </Typography.Paragraph>
          )}
        </article>
      ))}
    </>
  );
}
