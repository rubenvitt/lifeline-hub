import { Typography } from 'antd';
import type { ReactNode } from 'react';
import Datenstand from './Datenstand';
import Augenbraue, { type AugenbraueElement } from './instrument/Augenbraue';
import { useRollen } from './instrument/rollenwerte';
import { useViewport } from './useViewport';

interface SektionHeaderProps {
  titel: ReactNode;
  /** Einzeilige, gedämpfte Beschreibung unter dem Titel. */
  beschreibung?: ReactNode;
  /** Rechter Slot (z. B. eine Sektions-Aktion). */
  extra?: ReactNode;
  /** Letzter erfolgreicher Listenabruf (`query.dataUpdatedAt`). */
  dataUpdatedAt?: number;
  /**
   * Überschriftenebene; Vorgabe `h2` — ein Abschnitt direkt unter dem Seitentitel (`h1`),
   * auf derselben Ebene wie ein `Paneel`. Steht der Abschnitt IN einem Paneel (Form-Gruppe in
   * „Kopfdaten", Modulkategorien in einem `Formularpaneel`), setzt der Aufrufer `h3`.
   */
  ueberschrift?: Extract<AugenbraueElement, 'h2' | 'h3' | 'h4'>;
  children?: ReactNode;
}

/**
 * Wiederkehrender Sektions-Titel für die Verwaltungs-Seiten (LFH-281); Abstände aus
 * `theme.useToken()`.
 *
 * Der Titel ist eine AUGENBRAUE (10 px, 600, Versalien, `schwach`) über einer Haarlinie `linie`
 * — dieselbe Stimme wie der Paneelkopf. Die Überschriftenebene folgt der Gliederung: unter dem
 * `h1` des Seitentitels ist ein Abschnitt `h2`, in einem Paneel `h3`.
 */
export default function SektionHeader({
  titel,
  beschreibung,
  extra,
  dataUpdatedAt,
  ueberschrift = 'h2',
  children,
}: SektionHeaderProps) {
  const { token, rollen } = useRollen();
  const { istSchmal } = useViewport();
  return (
    <div style={{ marginBottom: token.marginSM }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          // Am Handy rutscht eine lange Aktion unter den Titel, statt über den Rand zu laufen.
          flexWrap: istSchmal ? 'wrap' : undefined,
          columnGap: token.margin,
          rowGap: token.marginXS,
          paddingBlockEnd: token.paddingXS,
          borderBlockEnd: `1px solid ${rollen.linie}`,
        }}
      >
        <Augenbraue als={ueberschrift}>{titel}</Augenbraue>
        {extra}
      </div>
      {beschreibung && (
        <Typography.Paragraph
          type="secondary"
          style={{ marginTop: token.marginXS, marginBottom: 0 }}
        >
          {beschreibung}
        </Typography.Paragraph>
      )}
      <Datenstand dataUpdatedAt={dataUpdatedAt} />
      {children}
    </div>
  );
}
