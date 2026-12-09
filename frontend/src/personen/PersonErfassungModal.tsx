import { Form, Typography } from 'antd';
import { useEffect, useRef } from 'react';
import type { MaskenVorbelegung } from './personBefehl';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { nachKartenpunkt } from '../anzeige/Ortsfeld';
import { ErfassungsModal, type Speicherung } from '../components/Erfassung';
import FormularEingehaengt from '../components/FormularEingehaengt';
import { useFormularEingehaengt } from '../components/useFormularEingehaengt';
import {
  liesErfassungsSitzungswert,
  schreibeErfassungsSitzungswert,
} from '../components/erfassungsSitzung';
import AufnahmeFelder, {
  aufnahmeZuEingabe,
  fundortAusText,
  type AufnahmeEingabe,
  type AufnahmeModus,
  type AufnahmeWerte,
} from './AufnahmeFelder';

/**
 * Vorbelegung aus einer Meldung (LLH-1567, design.md D5): der Bezug, die Verortung der Meldung als
 * Fundort-Koordinate und die Absender-Einheit als versorgende Einheit (nur eine aktive).
 */
export interface AusMeldung {
  id: number;
  lfd_nr: number;
  einheit_id?: number | null;
  lat?: number | null;
  lon?: number | null;
}

/** Erfassungs-Modi der Personenmaske („Betroffene erfassen“, „Vermisst melden“). `null` = Modal geschlossen. */
export type ErfassungsModus = AufnahmeModus;

/** Ein Titel je Modus — eine allgemeine Maske, dazu „Vermisst melden“ (LFH-963). */
export const ERFASSUNG_TITEL: Record<ErfassungsModus, string> = {
  erfassen: 'Betroffene erfassen',
  vermisst: 'Vermisst melden',
};

interface Props {
  /** Einsatzgrenze des sitzungsweiten Fundorts. */
  einsatzId: number;
  /** Aktueller Modus (steuert Titel, Sichtungsfeld und Melder-Feld); `null` schließt das Modal. */
  modus: ErfassungsModus | null;
  /** Läuft die Anlege-Mutation? → beide Speicher-Knöpfe zeigen Ladeanzeige. */
  isPending: boolean;
  /**
   * Speichern. **Muss bei Ablehnung ablehnen** (`mutateAsync`) — sonst leert die Hülle die
   * Felder, obwohl nichts ankam. Den Folgestatus leitet der Aufrufer aus `modus` ab.
   */
  onErfassen: (daten: AufnahmeEingabe) => Promise<unknown>;
  /** Einzel-Erfassen erfolgreich. Der Aufrufer setzt `modus` auf `null`. */
  onFertig: () => void;
  /** Abbrechen/Schließen. Der Aufrufer setzt `modus` auf `null`. */
  onCancel: () => void;
  /**
   * Fehler und Lauf der Anlage über DIESE Maske (LFH-1077): die Hülle zeigt den Grund im Dialog
   * und räumt ihn beim Öffnen und Abbrechen. Die Erfassungszeile meldet ihre Fehler selbst.
   */
  speicherung?: Speicherung;
  /**
   * Anlegen aus einer Meldung (LLH-1567, D5): die Maske nennt die Meldung, legt jede Person mit
   * ihrem Bezug an und belegt Fundort-Koordinate und Einheit vor.
   */
  ausMeldung?: AusMeldung | null;
  /**
   * Aus der Kurzeingabe („Maske“, LLH-2420 B5): die erkannten Angaben. Sie gehen vor dem gemerkten
   * Fundort; der Aufrufer räumt sie beim Schließen.
   */
  vorbelegung?: MaskenVorbelegung | null;
}

/**
 * Erfassungs-Modal für Betroffene (allgemein oder vermisst) auf `ErfassungsModal`.
 * Der Aufrufer hält `modus` und die Anlege-Mutation, das Modal nur das Formular; zurückgesetzt
 * wird von der Hülle. Die Felder kommen aus `AufnahmeFelder` (dort begründet).
 *
 * `uebernahme={['antreff_ort']}`: bei „Werte behalten" überlebt der Fundort den
 * Serien-Reset. Davon getrennt merkt `erfassungsSitzung` den Ort bis Tab-Ende und setzt ihn beim
 * nächsten Öffnen einmal ein — bewusst nicht als `initialValues`, sonst füllte jeder Reset ihn
 * auch bei ausgeschaltetem Schalter wieder auf.
 *
 * Die SICHTUNG steht NICHT in `uebernahme`: sie wird je Person neu erhoben; die vorige Kategorie
 * zu übertragen wäre der teuerste denkbare Übernahmefehler.
 */
export default function PersonErfassungModal({
  einsatzId,
  modus,
  isPending,
  onErfassen,
  onFertig,
  onCancel,
  speicherung,
  ausMeldung = null,
  vorbelegung = null,
}: Props) {
  const [form] = Form.useForm<AufnahmeWerte>();
  const { formatKoordinate } = useAnzeigeKonventionen();
  const geladeneOeffnung = useRef<string | null>(null);
  const formular = useFormularEingehaengt();

  useEffect(() => {
    const oeffnung =
      modus === null
        ? null
        : `${einsatzId}:person:${ausMeldung ? ausMeldung.id : '-'}:${vorbelegung ? 'kurz' : '-'}`;
    if (oeffnung === null) {
      geladeneOeffnung.current = null;
      return;
    }
    // antds `Modal` hängt sein `<Form>` erst nach `open` ein; vorher meldete das Setzen „not
    // connected" (LFH-627, `components/FormularEingehaengt.tsx`).
    if (!formular.da) return;
    if (geladeneOeffnung.current === oeffnung) return;
    geladeneOeffnung.current = oeffnung;
    if (ausMeldung) {
      // Aus einer Meldung: ihr Ort statt des gemerkten (design.md D5).
      if (ausMeldung.lat != null && ausMeldung.lon != null) {
        form.setFieldValue(
          'antreff_ort',
          nachKartenpunkt(
            { text: '', koordinate: null },
            { lat: ausMeldung.lat, lon: ausMeldung.lon },
            formatKoordinate,
          ),
        );
      }
      if (ausMeldung.einheit_id != null) {
        form.setFieldValue('versorgende_einheit_id', ausMeldung.einheit_id);
      }
      return;
    }
    const ort = liesErfassungsSitzungswert(einsatzId, 'person', 'antreff_ort');
    if (ort !== undefined) form.setFieldValue('antreff_ort', fundortAusText(ort));
    if (vorbelegung) {
      const { punkt, ...felder } = vorbelegung;
      form.setFieldsValue(felder);
      if (punkt) {
        form.setFieldValue(
          'antreff_ort',
          nachKartenpunkt({ text: '', koordinate: null }, punkt, formatKoordinate),
        );
      }
    }
  }, [ausMeldung, einsatzId, form, formatKoordinate, formular.da, modus, vorbelegung]);

  // Gemerkt wird nur der Text: der Sitzungsspeicher hält rohe Strings.
  const ortMerken = (daten: AufnahmeWerte) => {
    if (typeof daten.antreff_ort?.text === 'string') {
      schreibeErfassungsSitzungswert(einsatzId, 'person', 'antreff_ort', daten.antreff_ort.text);
    }
  };

  return (
    <ErfassungsModal<AufnahmeWerte>
      offen={modus !== null}
      titel={modus === null ? '' : ERFASSUNG_TITEL[modus]}
      form={form}
      // Die Koordinate ist im Formular EIN Textfeld; zerlegt wird hier (dieselbe Funktion wie an der
      // Aufnahme-Route).
      onErfassen={(werte) =>
        onErfassen({
          ...aufnahmeZuEingabe(werte),
          ...(ausMeldung ? { meldung_id: ausMeldung.id } : {}),
        })
      }
      // Der Ort einer Meldung ist kein Ort der Sitzung: er bliebe sonst für die nächste Maske stehen.
      onErfasst={ausMeldung ? undefined : ortMerken}
      onFertig={onFertig}
      onAbbrechen={onCancel}
      laeuft={isPending}
      speicherung={speicherung}
      speicherFehlerTitel="Person nicht erfasst"
      serie
      // Mehrere Patienten einer Meldung („zwei Personen gestürzt“) teilen Ort und Einheit.
      uebernahme={ausMeldung ? ['antreff_ort', 'versorgende_einheit_id'] : ['antreff_ort']}
    >
      <FormularEingehaengt onWechsel={formular.melde} />
      {ausMeldung && (
        <Typography.Paragraph data-lfh="aus-meldung" strong>
          Zu Meldung #{ausMeldung.lfd_nr}
        </Typography.Paragraph>
      )}
      <AufnahmeFelder
        modus={modus ?? 'erfassen'}
        einsatzId={einsatzId}
        // Ein Wert entsteht nur aufgeklappt: das Alter aus der Kurzeingabe liegt in „Vermisst
        // melden“ unter „Weitere Angaben“ (LLH-2302), der Name in „Betroffene erfassen“.
        weitereOffen={
          ausMeldung?.einheit_id != null ||
          (modus === 'vermisst'
            ? vorbelegung?.alter_geschaetzt != null
            : vorbelegung?.name != null || vorbelegung?.vorname != null)
        }
      />
    </ErfassungsModal>
  );
}
