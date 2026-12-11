import { Typography } from 'antd';
import type { LageberichtAnzeige } from '../api/types';
import AbschnittsText, { type AbschnittsTextUnterEbene } from '../entwurf/AbschnittsText';
import { vorlage } from './vorlagen';
import { VORFORMULIERT } from './VorformuliertMarke';

/**
 * Der Berichtstext eines Lageberichts zum Lesen: je Vorlagen-Abschnitt Titel und Markdown,
 * ein leerer Abschnitt als „—". Ein Bauteil für Detailseite und Sprungpalette; die Mechanik
 * trägt `entwurf/AbschnittsText.tsx`.
 *
 * `unterEbene` wie an `components/Markdown.tsx`: die Ebene der nächsten Überschrift ÜBER dem
 * Bauteil. Abschnittstitel und `#` im Text stehen eine Ebene darunter. Der Rahmen bleibt beim
 * Aufrufer.
 *
 * Am Ende nennt eine Zeile die Abschnitte, die ein Sprachmodell vorformuliert hat (LLH-2308,
 * ADR-0178), am Schirm wie auf Papier; ohne solche steht nichts.
 */
export default function LageberichtText({
  bericht,
  unterEbene,
}: {
  bericht: LageberichtAnzeige;
  unterEbene: AbschnittsTextUnterEbene;
}) {
  const gliederung = vorlage(bericht.vorlage)?.abschnitte ?? [];
  const vorformuliert = vorformulierteAbschnitte(gliederung, bericht.abschnitte);
  return (
    <>
      <AbschnittsText
        gliederung={gliederung}
        abschnitte={bericht.abschnitte}
        unterEbene={unterEbene}
      />
      {vorformuliert.length > 0 && (
        <Typography.Paragraph type="secondary" italic data-lfh="vorformuliert-hinweis">
          {`${VORFORMULIERT}: ${vorformuliert.join(', ')}`}
        </Typography.Paragraph>
      )}
    </>
  );
}

/** Namen der vorformulierten Abschnitte in der Reihenfolge der Vorlage. */
export function vorformulierteAbschnitte(
  gliederung: readonly { schluessel: string; label: string }[],
  abschnitte: LageberichtAnzeige['abschnitte'],
): string[] {
  return gliederung
    .filter((g) =>
      abschnitte.some((a) => a.schluessel === g.schluessel && a.vorformuliert_at != null),
    )
    .map((g) => g.label);
}
