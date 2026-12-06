import { Button, Flex, Modal } from 'antd';
import type { UebungskontoRolle, UebungskontoZugang } from '../api/types';
import KopierbarerText from '../components/KopierbarerText';
import {
  Datenfeld,
  Datenraster,
  Stapel,
  Textstufe,
  monoStil,
  useRollen,
} from '../components/instrument';

const ROLLE_LABEL: Record<UebungskontoRolle, string> = {
  fuehrung: 'Führung',
  mitarbeit: 'Mitarbeit',
};

export const NUR_JETZT =
  'Nur jetzt sichtbar; beim ersten Anmelden wird ein neues Passwort verlangt.';

/**
 * Zugänge der Übungskonten nach einem Demo-Import (LLH-2316, ADR-0164). Die Einmalpasswörter
 * kommen nur aus der einen Antwort und stehen nur hier, im lokalen State der Seite; Schließen
 * nimmt den Dialog samt Passwörtern aus dem Baum. Kein Kreuz: genau ein Weg hinaus, „Schließen“.
 */
export default function UebungskontenDialog({
  lage,
  zugaenge,
  onSchliessen,
}: {
  /** Anzeigename der Lage für den Titel. */
  lage: string;
  zugaenge: UebungskontoZugang[];
  onSchliessen: () => void;
}) {
  const { token } = useRollen();
  return (
    <Modal
      open
      title={`Übungskonten ${lage}`}
      closable={false}
      mask={{ closable: false }}
      onCancel={onSchliessen}
      footer={
        <Flex justify="end">
          <Button onClick={onSchliessen}>Schließen</Button>
        </Flex>
      }
    >
      <Stapel abstand="md">
        {zugaenge.map((z) => (
          <Datenraster
            key={z.benutzername}
            beschriftung={`${ROLLE_LABEL[z.rolle]}: ${z.anzeigename}`}
          >
            <Datenfeld label="Rolle">{ROLLE_LABEL[z.rolle]}</Datenfeld>
            <Datenfeld label="Benutzername" mono>
              {z.benutzername}
            </Datenfeld>
            <Datenfeld label="Einmalpasswort">
              <KopierbarerText
                text={z.einmalpasswort}
                bezeichnung={`Einmalpasswort ${ROLLE_LABEL[z.rolle]}`}
              >
                <span style={monoStil(token.fontSizeLG, 500)}>{z.einmalpasswort}</span>
              </KopierbarerText>
            </Datenfeld>
          </Datenraster>
        ))}
        <Textstufe stufe="textKlein" ton="text2">
          {NUR_JETZT}
        </Textstufe>
      </Stapel>
    </Modal>
  );
}
