import { Button, Space, Typography } from 'antd';
import { useDrucken } from './useDrucken';
import { useDruckVorschau } from './DruckVorschau';
import { DRUCK_VARIANTEN_NAME } from './druckVarianten';
import SchreibweisePfeil from './SchreibweisePfeil';
import SchreibweiseWahl from '../../anzeige/SchreibweiseWahl';
import type { Schreibweise } from '../../anzeige/schreibweise';

interface Props {
  /** Läuft im selben Zug VOR dem Druck (Meldebild: alle Mittel aufklappen). */
  vorbereiten?: () => void;
  /** Sperre des Aufrufers, z. B. solange die ETB-Druckansicht noch nicht alles geladen hat. */
  gesperrt?: boolean;
  /** `primary` nur dort, wo Drucken die Primäraktion der Seite ist (ETB-Druckansicht). */
  typ?: 'primary' | 'default';
  /** Druckstück ohne Organisation (Hilfe, LFH-1096): kein Warten auf Kopf und Logo. */
  ohneOrganisation?: boolean;
}

/**
 * „Drucken / als PDF" für jedes Druckstück (LFH-22). Öffnet den Druckdialog über
 * `useDrucken`, also erst mit geladenem Druckkopf.
 *
 * Kann die Organisation nicht geladen werden, steht der Knopf GESPERRT da (nicht versteckt,
 * LFH-345 · M16) und daneben der Grund samt „Erneut laden". Kein `loading` am Knopf: antds
 * Ladezustand benennt ihn zu „loading Drucken / als PDF" um (LFH-495).
 *
 * Schreibweise der Zeiten (LLH-2435): in einer Druckansicht (`DruckVorschau`) steht der Baustein
 * „Schreibweise“ daneben, die Wahl gilt für Vorschau und Papier. Sonst (Druck an Ort und Stelle)
 * druckt der Knopf in der des Einsatzes, der Pfeil daneben in einer anderen. Die Hilfe
 * (`ohneOrganisation`) kennt keine Einsatzzeiten und bleibt ein einzelner Knopf.
 */
export default function DruckKnopf({
  vorbereiten,
  gesperrt = false,
  typ = 'default',
  ohneOrganisation = false,
}: Props) {
  const { drucken, zustand, wiederholen } = useDrucken({ mitOrganisation: !ohneOrganisation });
  const vorschau = useDruckVorschau();

  if (zustand === 'fehler') {
    return (
      <Space wrap size="middle">
        <Button type={typ} disabled>
          Drucken / als PDF
        </Button>
        <Typography.Text type="secondary">Organisation nicht geladen</Typography.Text>
        <Button onClick={wiederholen} aria-label="Organisation erneut laden">
          Erneut laden
        </Button>
      </Space>
    );
  }

  const starte = (wahl: Schreibweise) => {
    vorbereiten?.();
    drucken(wahl);
  };
  const knopf = (
    <Button type={typ} disabled={gesperrt} onClick={() => starte('einsatz')}>
      Drucken / als PDF
    </Button>
  );

  if (vorschau) {
    return (
      <Space wrap size="middle">
        <SchreibweiseWahl wert={vorschau.wahl} onWechsel={vorschau.setzeWahl} />
        {knopf}
      </Space>
    );
  }
  if (ohneOrganisation) return knopf;

  return (
    <SchreibweisePfeil onWahl={starte} name={DRUCK_VARIANTEN_NAME} gesperrt={gesperrt} typ={typ}>
      {knopf}
    </SchreibweisePfeil>
  );
}
