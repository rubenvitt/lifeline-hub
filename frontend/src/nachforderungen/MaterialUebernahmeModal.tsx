import { Form, Typography } from 'antd';
import { useEffect, useRef } from 'react';
import type { EinsatzMaterial, Nachforderung } from '../api/types';
import { ErfassungsModal, type Speicherung } from '../components/Erfassung';
import { MengenFeld } from '../components/MengenFeld';
import { Feld } from '../components/instrument';
import { ArtFeld, OrtFeld } from './MaterialFelder';
import {
  uebernahmeBezeichnung,
  uebernahmeVorbelegung,
  type UebernahmeWerte,
} from './materialUebernahme';
import { pflicht } from '../components/pflichtRegel';

type NachforderungImDialog = Pick<
  Nachforderung,
  'id' | 'art' | 'bezeichnung' | 'anzahl' | 'material_ids'
>;

export interface MaterialUebernahmeModalProps {
  einsatzId: number;
  /** Die Nachforderung im aktuellen Stand; `null` = zu. */
  nachforderung: NachforderungImDialog | null;
  /**
   * Die Absicht „Weiteren Posten übernehmen“ (D3), festgehalten beim Öffnen und nach einer 409 von
   * der Seite; ein Live-Abgleich ändert sie nicht.
   */
  ergaenzen: boolean;
  /** Bekannte Posten (aktive und aus dem Einsatz genommene) für den Rest der Anzahl. */
  material: readonly Pick<EinsatzMaterial, 'id' | 'menge'>[];
  /**
   * Vorbelegung „Ort“ (LLH-2296, Entscheidung 2): der Ziel-Raum der Nachforderung als
   * Ort-Auswahlwert, wenn er belegbar ist; ohne „ohne Ort“.
   */
  zielOrt?: string;
  laeuft: boolean;
  speicherung: Speicherung;
  /** Lehnt bei Ablehnung ab (`mutateAsync`); der Dialog bleibt dann mit dem Grund offen. */
  onUebernehmen: (werte: UebernahmeWerte) => Promise<unknown>;
  onSchliessen: () => void;
}

/**
 * „Als Material übernehmen“ an einer eingetroffenen Nachforderung (LLH-1226, design.md D10) auf
 * der Erfassungs-Hülle. Drei Felder (Feldbudget Modal): Art, Menge, Ort. Die Bezeichnung ist die
 * Art der Nachforderung und steht im Titel, der Bedarf als Text darunter; korrigiert wird sie
 * danach über „Angaben ändern“ an der Materialzeile (LLH-1093 D6). Kein Serienmodus.
 *
 * Vorbelegt wird beim Öffnen und beim Wechsel der Absicht (409 → „Weiteren Posten übernehmen“ mit
 * neu gerechneter Menge), nie bei einem Live-Abgleich: der überschriebe mitten im Tippen.
 */
export default function MaterialUebernahmeModal({
  einsatzId,
  nachforderung,
  ergaenzen,
  material,
  zielOrt,
  laeuft,
  speicherung,
  onUebernehmen,
  onSchliessen,
}: MaterialUebernahmeModalProps) {
  const [form] = Form.useForm<UebernahmeWerte>();
  // Stand in einer Ref: der Vorbeleg-Effekt hängt nur an Öffnen und Absicht (Muster
  // `MaterialAngabenModal`).
  const stand = useRef({ nachforderung, material, zielOrt });
  useEffect(() => {
    stand.current = { nachforderung, material, zielOrt };
  }, [nachforderung, material, zielOrt]);
  const offenId = nachforderung?.id ?? null;
  useEffect(() => {
    const n = stand.current.nachforderung;
    if (offenId == null || !n) return;
    const { art, menge, ort } = uebernahmeVorbelegung(n, stand.current.material);
    form.setFieldsValue({ art, menge, ort: stand.current.zielOrt ?? ort });
  }, [offenId, ergaenzen, form]);

  // Ein Gerät steht je Stück im Einsatz (LLH-1224 D2): Menge fest 1, Feld gesperrt.
  const art = Form.useWatch('art', form);
  const isGeraet = art === 'geraet';
  useEffect(() => {
    if (isGeraet) form.setFieldValue('menge', 1);
  }, [isGeraet, form]);

  const name = nachforderung ? uebernahmeBezeichnung(nachforderung) : '';
  return (
    <ErfassungsModal<UebernahmeWerte>
      offen={nachforderung != null}
      titel={
        nachforderung
          ? ergaenzen
            ? `Weiteren Posten „${name}“ übernehmen`
            : `„${name}“ als Material übernehmen`
          : undefined
      }
      form={form}
      erfassenText={ergaenzen ? 'Weiteren Posten übernehmen' : 'Übernehmen'}
      laeuft={laeuft}
      speicherung={speicherung}
      speicherFehlerTitel="Nicht übernommen"
      speicherFehlerFallback="Übernehmen fehlgeschlagen"
      onErfassen={(w) => onUebernehmen(w)}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      {nachforderung?.bezeichnung && (
        <Typography.Paragraph type="secondary">{nachforderung.bezeichnung}</Typography.Paragraph>
      )}
      <Feld label="Art" name="art">
        <ArtFeld />
      </Feld>
      <Feld
        breite="kurz"
        label="Menge"
        name="menge"
        rules={[pflicht('Menge')]}
        extra={isGeraet ? 'Ein Gerät steht je Stück im Einsatz' : undefined}
      >
        <MengenFeld beschriftung="Menge" disabled={isGeraet} />
      </Feld>
      <Feld label="Ort" name="ort">
        <OrtFeld einsatzId={einsatzId} />
      </Feld>
    </ErfassungsModal>
  );
}
