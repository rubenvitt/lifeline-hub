import { Form, Typography } from 'antd';
import { Feld } from '../components/instrument';
import { useState } from 'react';
import type { EinsatzMaterial } from '../api/types';
import type { MaterialBewegungEingabe } from '../api/einsatzMaterial';
import { neueClientId } from '../offline/clientId';
import { ErfassungsModal, type Speicherung } from '../components/Erfassung';
import { MengenFeld } from '../components/MengenFeld';
import { restText } from './materialPosten';
import { pflicht } from '../components/pflichtRegel';

interface Werte {
  menge?: number;
}

export type AusgabeModus = 'ausgeben' | 'zuruecknehmen';

type Posten = Pick<EinsatzMaterial, 'id' | 'bezeichnung' | 'menge' | 'ausgegeben'>;

export interface MaterialAusgabeModalProps {
  /** Das Verbrauchsgut; `null` = zu. */
  posten: Posten | null;
  modus: AusgabeModus;
  laeuft: boolean;
  speicherung: Speicherung;
  /**
   * Die Bewegung (LLH-2535: eine Menge, nie ein Stand) mit der `client_id` dieses Dialogs. Lehnt
   * bei Ablehnung ab.
   */
  onSpeichern: (
    bewegung: Required<Pick<MaterialBewegungEingabe, 'kind' | 'quantity' | 'client_id'>>,
  ) => Promise<unknown>;
  onSchliessen: () => void;
}

const WORT: Record<
  AusgabeModus,
  {
    titel: (b: string) => string;
    feld: string;
    knopf: string;
    vorzeichen: 1 | -1;
    kind: MaterialBewegungEingabe['kind'];
  }
> = {
  ausgeben: {
    titel: (b) => `${b} ausgeben`,
    feld: 'Menge ausgeben',
    knopf: 'Ausgeben',
    vorzeichen: 1,
    kind: 'issue',
  },
  zuruecknehmen: {
    titel: (b) => `Ausgabe von ${b} zurücknehmen`,
    feld: 'Menge zurücknehmen',
    knopf: 'Zurücknehmen',
    vorzeichen: -1,
    kind: 'return',
  },
};

/** Höchste Menge: beim Ausgeben der Rest, beim Zurücknehmen die Ausgabe. */
function hoechsteMenge(p: Posten, modus: AusgabeModus): number {
  return modus === 'ausgeben' ? p.menge - p.ausgegeben : p.ausgegeben;
}

function isValidMenge(n: number | undefined, hoechste: number): n is number {
  return n != null && Number.isInteger(n) && n >= 1 && n <= hoechste;
}

/**
 * „Ausgeben“ und „Ausgabe zurücknehmen …“ eines Verbrauchsguts (LLH-1225, design.md D5) auf der
 * Erfassungs-Hülle: EIN Mengenfeld (1 bis Rest bzw. 1 bis Ausgabe), darunter der Zustand danach
 * („Danach 20 von 50 übrig“). Man zählt, was rausgeht („20 Decken“), nicht den neuen Stand.
 *
 * Gesendet wird nur die Menge als Bewegung (LLH-2535): der Server rechnet sie auf den Stand, den
 * er hat, und ein zweiter Platz am selben Posten zählt mit. Grenze und Vorschau folgen dem
 * aktuellen Posten; ist inzwischen weniger übrig, lehnt der Server mit 409 und dem Rest ab, die
 * Ablehnung steht im Dialog. Die `client_id` gilt für dieses Öffnen: ein zweiter Klick nach einer
 * verlorenen Antwort bucht nicht doppelt. Keine Rückfrage: der Rückweg ist der andere Modus.
 */
export default function MaterialAusgabeModal({
  posten,
  modus,
  laeuft,
  speicherung,
  onSpeichern,
  onSchliessen,
}: MaterialAusgabeModalProps) {
  const [form] = Form.useForm<Werte>();
  const n = Form.useWatch('menge', form);
  // Eine `client_id` je Öffnen als abgeleiteter Zustand: neu, wenn ein (anderer) Posten öffnet.
  const [schluessel, setSchluessel] = useState<{ id: number; clientId: string } | null>(null);
  if (posten == null && schluessel != null) setSchluessel(null);
  else if (posten != null && schluessel?.id !== posten.id)
    setSchluessel({ id: posten.id, clientId: neueClientId() });
  const wort = WORT[modus];
  const hoechste = posten ? hoechsteMenge(posten, modus) : 0;
  return (
    <ErfassungsModal<Werte>
      offen={posten != null}
      titel={posten ? wort.titel(posten.bezeichnung) : undefined}
      form={form}
      erfassenText={wort.knopf}
      laeuft={laeuft}
      speicherung={speicherung}
      speicherFehlerTitel="Nicht gespeichert"
      speicherFehlerFallback="Speichern fehlgeschlagen"
      onErfassen={async (w) => {
        if (posten && schluessel && isValidMenge(w.menge, hoechste)) {
          await onSpeichern({ kind: wort.kind, quantity: w.menge, client_id: schluessel.clientId });
        }
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Feld
        breite="kurz"
        label={wort.feld}
        name="menge"
        rules={[
          pflicht('Menge'),
          {
            validator: (_, v: number | undefined) =>
              v == null || isValidMenge(v, hoechste)
                ? Promise.resolve()
                : Promise.reject(new Error(`1 bis ${hoechste}`)),
          },
        ]}
        extra={
          posten && isValidMenge(n, hoechste) ? (
            <Typography.Text data-testid="ausgabe-danach">
              Danach{' '}
              {restText({
                menge: posten.menge,
                ausgegeben: posten.ausgegeben + wort.vorzeichen * n,
              })}
            </Typography.Text>
          ) : null
        }
      >
        <MengenFeld beschriftung={wort.feld} />
      </Feld>
    </ErfassungsModal>
  );
}
