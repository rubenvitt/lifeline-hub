import { Form, Typography } from 'antd';
import type { Rule } from 'antd/es/form';
import { useEffect, useMemo, useRef } from 'react';
import { EINHEIT_NAME_MAX } from '../api/eingabegrenzen';
import type { Einheit, EinheitTyp, Nachforderung } from '../api/types';
import { ErfassungsModal, type Speicherung } from '../components/Erfassung';
import { Select } from '../components/Select';
import {
  bereinigeZeilen,
  bestehendeEinheit,
  einheitenVorbelegung,
  einheitVorschlaege,
  isWeitereEinheit,
  restAnzahl,
  typVorbelegung,
  type EinheitUebernahmeWerte,
} from './einheitUebernahme';
import { Feld } from '../components/instrument';
import { verbleibVorbelegung } from './verbleib';
import VerbleibFeld from './VerbleibFeld';
import type { ZielAbschnitt, ZielRaum } from './zielVorschlaege';

type NachforderungImDialog = Pick<
  Nachforderung,
  | 'id'
  | 'art'
  | 'anzahl'
  | 'bezeichnung'
  | 'status'
  | 'einheit_ids'
  | 'material_ids'
  | 'zusage_rufnamen'
  | 'ziel_br_id'
  | 'ziel_abschnitt_id'
>;
type EinheitImDialog = Pick<
  Einheit,
  'id' | 'name' | 'funkrufname' | 'nachforderung_id' | 'aufgeloest_at'
>;

export interface EinheitUebernahmeModalProps {
  /** Die Nachforderung im aktuellen Stand; `null` = zu. */
  nachforderung: NachforderungImDialog | null;
  /** Die aktiven Einheiten des Einsatzes: Vorschläge und „wird verknüpft“ (D3). */
  einheiten: readonly EinheitImDialog[];
  /** Der Katalog der Einheitstypen; leer, solange er lädt. */
  typen: readonly Pick<EinheitTyp, 'id' | 'label'>[];
  /** Räume und Abschnitte für „Verbleib“ (LLH-2296); leer, solange sie laden. */
  raeume: readonly ZielRaum[];
  abschnitte: readonly ZielAbschnitt[];
  /** Module Bereitstellungsräume bzw. Einsatzabschnitte bedienbar; sonst gesperrt mit Grund. */
  raeumeFrei: boolean;
  abschnitteFrei: boolean;
  laeuft: boolean;
  speicherung: Speicherung;
  /** Lehnt bei Ablehnung ab (`mutateAsync`); der Dialog bleibt dann mit dem Grund offen. */
  onUebernehmen: (werte: EinheitUebernahmeWerte) => Promise<unknown>;
  onSchliessen: () => void;
}

/** Je Eintrag eine Einheit; höchstens der Rest der Anzahl, jeder Name in der Grenze (D4). */
function einheitenRegeln(rest: number): Rule[] {
  return [
    {
      validator: (_r, wert: string[] | undefined) => {
        const zeilen = bereinigeZeilen(wert);
        if (zeilen.length === 0) return Promise.reject(new Error('Mindestens eine Einheit'));
        if (zeilen.some((z) => z.length > EINHEIT_NAME_MAX)) {
          return Promise.reject(new Error(`Höchstens ${EINHEIT_NAME_MAX} Zeichen je Eintrag`));
        }
        if (zeilen.length > rest) {
          return Promise.reject(
            new Error(
              rest === 1 ? 'Höchstens eine weitere Einheit' : `Höchstens ${rest} Einheiten`,
            ),
          );
        }
        return Promise.resolve();
      },
    },
  ];
}

/**
 * „Als Einheit übernehmen“ an einer eingetroffenen Nachforderung (LLH-1383, design.md D9) auf der
 * Erfassungs-Hülle. Drei Felder (Feldbudget Modal): Einheiten, Typ und der Verbleib (LLH-2296:
 * Bereitstellungsraum, Abschnitt oder nur im Einsatz, vorbelegt mit dem Ziel). Ein Eintrag, der einer Einheit im
 * Einsatz gleicht, verknüpft sie; der Dialog nennt sie, bevor abgeschickt wird (D3).
 *
 * Vorbelegt wird beim Öffnen, nie bei einem Live-Abgleich: der überschriebe mitten im Tippen.
 */
export default function EinheitUebernahmeModal({
  nachforderung,
  einheiten,
  typen,
  raeume,
  abschnitte,
  raeumeFrei,
  abschnitteFrei,
  laeuft,
  speicherung,
  onUebernehmen,
  onSchliessen,
}: EinheitUebernahmeModalProps) {
  const [form] = Form.useForm<EinheitUebernahmeWerte>();
  // Stand in einer Ref: der Vorbeleg-Effekt hängt nur am Öffnen (Muster `MaterialUebernahmeModal`).
  const verbleibKontext = useMemo(
    () => ({ raeume, abschnitte, raeumeFrei, abschnitteFrei }),
    [raeume, abschnitte, raeumeFrei, abschnitteFrei],
  );
  const stand = useRef({ nachforderung, einheiten, typen, verbleibKontext });
  useEffect(() => {
    stand.current = { nachforderung, einheiten, typen, verbleibKontext };
  }, [nachforderung, einheiten, typen, verbleibKontext]);
  const offenId = nachforderung?.id ?? null;
  useEffect(() => {
    const s = stand.current;
    const n = s.nachforderung;
    if (offenId == null || !n) return;
    form.setFieldsValue({
      einheiten: einheitenVorbelegung(n, s.einheiten),
      typ_id: typVorbelegung(n, s.typen),
      verbleib: verbleibVorbelegung(n, s.verbleibKontext),
    });
  }, [offenId, form]);
  // Räume und Abschnitte kommen evtl. erst nach dem Öffnen: nachtragen, solange unberührt.
  useEffect(() => {
    const n = stand.current.nachforderung;
    if (offenId == null || !n || form.isFieldTouched('verbleib')) return;
    form.setFieldValue('verbleib', verbleibVorbelegung(n, verbleibKontext));
  }, [offenId, verbleibKontext, form]);
  // Der Typenkatalog kommt evtl. erst nach dem Öffnen: dann einmal nachtragen, solange leer.
  useEffect(() => {
    const n = stand.current.nachforderung;
    if (offenId == null || !n || typen.length === 0) return;
    if (form.getFieldValue('typ_id') == null && !form.isFieldTouched('typ_id')) {
      form.setFieldValue('typ_id', typVorbelegung(n, typen));
    }
  }, [offenId, typen, form]);

  const zeilen = Form.useWatch('einheiten', form);
  const verknuepft = useMemo(
    () =>
      bereinigeZeilen(zeilen).flatMap((z) => {
        const e = bestehendeEinheit(z, einheiten);
        return e ? [z] : [];
      }),
    [zeilen, einheiten],
  );
  const vorschlaege = useMemo(
    () => einheitVorschlaege(einheiten).map((v) => ({ value: v, label: v })),
    [einheiten],
  );
  const typOptionen = useMemo(() => typen.map((t) => ({ value: t.id, label: t.label })), [typen]);

  const weitere = nachforderung ? isWeitereEinheit(nachforderung) : false;
  const rest = nachforderung ? restAnzahl(nachforderung) : 0;
  const art = nachforderung?.art.trim() ?? '';
  return (
    <ErfassungsModal<EinheitUebernahmeWerte>
      offen={nachforderung != null}
      titel={
        nachforderung
          ? weitere
            ? `Weitere Einheit „${art}“ übernehmen`
            : `„${art}“ als Einheit übernehmen`
          : undefined
      }
      form={form}
      erfassenText="Übernehmen"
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
      <Feld
        label="Einheiten"
        name="einheiten"
        rules={einheitenRegeln(rest)}
        extra={
          verknuepft.length > 0
            ? `Schon im Einsatz, wird verknüpft: ${verknuepft.join(', ')}`
            : undefined
        }
      >
        <Select<string[]>
          aria-label="Einheiten"
          mode="tags"
          tokenSeparators={[',']}
          options={vorschlaege}
          maxCount={rest > 0 ? rest : undefined}
        />
      </Feld>
      <Feld label="Typ" name="typ_id">
        <Select<number | null> aria-label="Typ" allowClear options={typOptionen} />
      </Feld>
      <Feld label="Verbleib" name="verbleib">
        <VerbleibFeld
          raeume={raeume}
          abschnitte={abschnitte}
          raeumeFrei={raeumeFrei}
          abschnitteFrei={abschnitteFrei}
        />
      </Feld>
    </ErfassungsModal>
  );
}
