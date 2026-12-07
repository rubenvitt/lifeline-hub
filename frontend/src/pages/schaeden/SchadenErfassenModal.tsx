import { useEffect, useRef, useState, type ReactNode } from 'react';
import { App, Collapse, Form, Input } from 'antd';
import { Feld } from '../../components/instrument';
import { SCHADEN_BESCHREIBUNG_MAX, SCHADEN_ORT_MAX } from '../../api/eingabegrenzen';
import { istZuLang, zeichenGrenze, zeichenRegel } from '../../components/zeichenGrenze';
import { Select } from '../../components/Select';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { einsatzKeys } from '../../api/queryKeys';
import type { SchadenEingabe } from '../../api/einsatzSchaden';
import { useAuth } from '../../auth/AuthContext';
import { erfasseSchadenOfflineFaehig } from '../../offline/schreiben';
import { vorgemerktDauer, vorgemerktText } from '../../offline/vorgemerktText';
import type { Ausmass, SchadenTyp } from '../../api/types';
import { ErfassungsModal, type Speicherung } from '../../components/Erfassung';
import FormularEingehaengt from '../../components/FormularEingehaengt';
import { useFormularEingehaengt } from '../../components/useFormularEingehaengt';
import { EinsatzOrtsfeld } from '../../anzeige/EinsatzOrtsfeld';
import type { OrtsfeldWert } from '../../anzeige/Ortsfeld';
import { ortFelder, ortRegeln } from '../../anzeige/ortsfeldFormular';
import {
  liesErfassungsSitzungswert,
  schreibeErfassungsSitzungswert,
} from '../../components/erfassungsSitzung';
import GeschaedigtPicker, { type GeschaedigtWert } from './GeschaedigtPicker';
import { GefahrAuswahlImFormular, SchadensgradAuswahl } from './GefahrAuswahl';
import { AUSMASS_META, TYP_LABEL, geschaedigtFelder } from './schadenHelfer';
import { pflicht } from '../../components/pflichtRegel';

interface Props {
  open: boolean;
  onClose: () => void;
  einsatzId: number;
  /** Org-ID der eigenen Organisation (für die Geschädigt-XOR-Abbildung). */
  orgId: number;
  /** Anzeigename der eigenen Organisation (Org-Option im GeschaedigtPicker). */
  orgName: string;
}

type SchadenFormular = Omit<SchadenEingabe, 'lat' | 'lon' | 'ort'> & {
  ort?: OrtsfeldWert;
};

/** Sitzungsfeld der Koordinate neben dem Ort, als `"lat,lon"` (die Sitzung hält nur Strings). */
const ORT_KOORDINATE = 'ort_koordinate';

/** Gemerkter Ort der Sitzung; die Koordinate hängt am Text wie ein gewählter Treffer. */
function gemerkterOrt(einsatzId: number): OrtsfeldWert | undefined {
  const text = liesErfassungsSitzungswert(einsatzId, 'schaden', 'ort');
  if (text === undefined) return undefined;
  const [lat, lon] = (liesErfassungsSitzungswert(einsatzId, 'schaden', ORT_KOORDINATE) ?? '')
    .split(',')
    .map(Number);
  return Number.isFinite(lat) && Number.isFinite(lon) && text.trim() !== ''
    ? { text, koordinate: { lat, lon }, quelle: 'adresse' }
    : { text, koordinate: null };
}

/**
 * Schnellerfassungs-Modal für Schäden. Die Seite hält nur `open`; Formular, Geschädigt-Auswahl und
 * Mutation liegen hier. Vier Kernfelder sichtbar: Typ, Ausmaß, Ort und Gefahr, weil die Gefahr das
 * Kartenzeichen bestimmt (LLH-1115, design.md D4). Beschreibung, Schadensgrad und Geschädigt
 * liegen unter „Weitere Angaben“.
 *
 * Der Ort ist ein Ortsfeld (LLH-1121, Spec `ortsfeld`): ein gewählter Treffer, eine getippte
 * Koordinate oder ein Punkt auf der Karte verortet den Schaden; Text und Koordinate gehen gemeinsam
 * hinaus. Ohne Auswahl bleibt er nicht verortet.
 *
 * Serienmodus: der Ort (Text und Koordinate) überlebt als `uebernahme` ein Serien-Speichern und
 * wird sitzungsweit gemerkt; beim nächsten Öffnen wird er per Formularwert eingesetzt, nicht als `initialValues`,
 * damit ein Serien-Reset bei ausgeschaltetem „Werte behalten" leer bleibt. Die Felder leert die
 * Hülle; nur „Geschädigt" liegt in lokalem State und wird hier geleert.
 */
export default function SchadenErfassenModal({ open, onClose, einsatzId, orgId, orgName }: Props) {
  const qc = useQueryClient();
  const [form] = Form.useForm<SchadenFormular>();
  const geladeneOeffnung = useRef<string | null>(null);
  const formularEinsatzId = useRef(einsatzId);
  const [geschaedigt, setGeschaedigt] = useState<GeschaedigtWert>(null);
  /** Hängt das `<Form>` des Dialogs (LFH-627, `components/useFormularEingehaengt.ts`)? */
  const formular = useFormularEingehaengt();

  useEffect(() => {
    if (formularEinsatzId.current !== einsatzId) {
      formularEinsatzId.current = einsatzId;
      if (formular.jeDa.current) form.resetFields();
      setGeschaedigt(null);
      geladeneOeffnung.current = null;
    }
    const oeffnung = open ? `${einsatzId}:schaden` : null;
    if (oeffnung === null) {
      geladeneOeffnung.current = null;
      return;
    }
    // antds `Modal` hängt sein `<Form>` erst nach `open` ein.
    if (!formular.da) return;
    if (geladeneOeffnung.current === oeffnung) return;
    geladeneOeffnung.current = oeffnung;
    form.setFieldValue('ort', gemerkterOrt(einsatzId));
  }, [einsatzId, form, formular.da, formular.jeDa, open]);

  const { benutzer } = useAuth();
  const { message } = App.useApp();
  /*
   * Ohne Netz vorgemerkt, am Spiegel beantragt (LLH-2495): `networkMode: 'always'`, sonst hielte
   * TanStack die Mutation ohne Netz an, statt sie in die Warteschlange zu legen. Vorgemerkt zählt
   * die Hülle als „nicht gesendet“, nicht als erfasst.
   */
  const anlegenMutation = useMutation({
    networkMode: 'always',
    mutationFn: (v: { einsatzId: number; daten: SchadenEingabe }) => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      const bezeichnung = `${TYP_LABEL[v.daten.typ]} · ${v.daten.ort}`;
      return erfasseSchadenOfflineFaehig(benutzer.id, v.einsatzId, bezeichnung, v.daten);
    },
    onSuccess: (ergebnis, v) => {
      if (ergebnis.zustand === 'vorgemerkt') {
        message.warning(vorgemerktText(ergebnis.grund, 'Schaden'), vorgemerktDauer(ergebnis.grund));
        return;
      }
      if (ergebnis.zustand === 'beantragt') {
        message.info('Beantragt: Schaden');
        return;
      }
      qc.invalidateQueries({ queryKey: einsatzKeys.schaeden(v.einsatzId) });
      qc.invalidateQueries({ queryKey: einsatzKeys.etb(v.einsatzId) });
    },
  });
  /*
   * Der Dialog hat keinen `key` und bleibt über einen Einsatzwechsel derselbe: nur das Anlegen
   * DIESES Einsatzes gehört hinein. Ein laufendes aus dem vorigen sperrt hier kein Abbrechen, seine
   * Ablehnung steht hier nicht (wie `pages/TierePage.tsx`).
   */
  const diesesAnlegen = anlegenMutation.variables?.einsatzId === einsatzId;
  const anlegenSpeicherung: Speicherung = {
    error: diesesAnlegen ? anlegenMutation.error : null,
    isPending: diesesAnlegen && anlegenMutation.isPending,
    reset: anlegenMutation.reset,
  };

  /**
   * `mutateAsync`, nicht `mutate`: die Hülle leert nur, wenn der Datensatz angekommen ist.
   * Sitzungsort und Geschädigt-Wert ändern sich erst in `onErfasst`.
   *
   * Der Geschädigt-Reset hängt hier und nicht an `onFertig`: beim Serien-Speichern läuft `onFertig`
   * nie, der Wert wanderte sonst still auf den nächsten Schaden.
   */
  async function onErfassen(daten: SchadenFormular) {
    const ort = ortFelder(daten.ort);
    // Das Ergebnis geht an die Hülle: „vorgemerkt“ zählt sie als nicht gesendet (LLH-1758).
    return anlegenMutation.mutateAsync({
      einsatzId,
      daten: {
        typ: daten.typ,
        ausmass: daten.ausmass,
        gefahrenart: daten.gefahrenart ?? null,
        schadensgrad: daten.schadensgrad ?? null,
        ort: ort.text ?? '',
        beschreibung: daten.beschreibung ?? null,
        lat: ort.lat,
        lon: ort.lon,
        ...geschaedigtFelder(geschaedigt, orgId),
      },
    });
  }

  function onErfasst(daten: SchadenFormular) {
    const ort = ortFelder(daten.ort);
    schreibeErfassungsSitzungswert(einsatzId, 'schaden', 'ort', daten.ort?.text ?? '');
    schreibeErfassungsSitzungswert(
      einsatzId,
      'schaden',
      ORT_KOORDINATE,
      ort.lat != null && ort.lon != null ? `${ort.lat},${ort.lon}` : '',
    );
    setGeschaedigt(null);
  }

  return (
    <ErfassungsModal<SchadenFormular>
      offen={open}
      titel="Schaden erfassen"
      form={form}
      onErfassen={onErfassen}
      onErfasst={onErfasst}
      onFertig={onClose}
      onAbbrechen={() => {
        setGeschaedigt(null);
        onClose();
      }}
      laeuft={anlegenSpeicherung.isPending}
      // Grund einer Ablehnung im Dialog, kein Toast (LFH-1077); Öffnen und Abbrechen räumen ihn.
      speicherung={anlegenSpeicherung}
      speicherFehlerTitel="Nicht angelegt"
      speicherFehlerFallback="Anlegen fehlgeschlagen"
      erfassenText="Erfassen"
      serie
      uebernahme={['ort']}
    >
      <FormularEingehaengt onWechsel={formular.melde} />
      <Feld label="Typ" name="typ" rules={[pflicht('Typ')]}>
        <Select
          options={(Object.keys(TYP_LABEL) as SchadenTyp[]).map((t) => ({
            value: t,
            label: TYP_LABEL[t],
          }))}
        />
      </Feld>
      <Feld label="Ausmaß" name="ausmass" rules={[pflicht('Ausmaß')]}>
        <Select
          options={(Object.keys(AUSMASS_META) as Ausmass[]).map((a) => ({
            value: a,
            label: AUSMASS_META[a].label,
          }))}
        />
      </Feld>
      {/* `required` zeigt das Pflichtzeichen; geprüft wird über die Regel am Text des Werts. */}
      <Feld
        label="Ort"
        name="ort"
        required
        rules={ortRegeln(SCHADEN_ORT_MAX, 'Ort', { meldung: 'Ort fehlt' })}
      >
        <EinsatzOrtsfeld
          einsatzId={einsatzId}
          etikett="Schadensort"
          count={zeichenGrenze(SCHADEN_ORT_MAX)}
        />
      </Feld>
      {/* Mit Zeichenvorschau in Ausmaßfarbe und gewähltem Schadensgrad (LLH-1115): die Vorschau
          zeigt das Zeichen, das der Schaden auf der Karte bekommt. */}
      <Feld label="Gefahr" name="gefahrenart">
        <GefahrAuswahlImFormular />
      </Feld>
      <WeitereAngaben>
        <Feld
          label="Beschreibung"
          name="beschreibung"
          rules={[zeichenRegel(SCHADEN_BESCHREIBUNG_MAX, 'Beschreibung')]}
        >
          <Input.TextArea rows={2} count={zeichenGrenze(SCHADEN_BESCHREIBUNG_MAX)} />
        </Feld>
        <Feld label="Schadensgrad" name="schadensgrad">
          <SchadensgradAuswahl />
        </Feld>
        <Feld label="Geschädigt">
          <GeschaedigtPicker
            einsatzId={einsatzId}
            orgName={orgName}
            value={geschaedigt}
            onChange={setGeschaedigt}
          />
        </Feld>
      </WeitereAngaben>
    </ErfassungsModal>
  );
}

/**
 * „Weitere Angaben“ unter den Kernfeldern. Eine zu lange Beschreibung sperrt das Anlegen
 * (LFH-937); der Abschnitt lässt sich dann nicht
 * zuklappen, sonst schlüge das Anlegen an einem verborgenen Feld fehl (Erfassungs-Norm: was eine
 * Ablehnung auslöst, bleibt sichtbar). Der Zustand liegt hier, im Dialoginhalt, damit er wie zuvor
 * mit dem Dialog neu beginnt.
 */
function WeitereAngaben({ children }: { children: ReactNode }) {
  const form = Form.useFormInstance<SchadenFormular>();
  const [offen, setOffen] = useState<string[]>([]);
  return (
    <Collapse
      activeKey={offen}
      onChange={(keys) => {
        if (
          keys.length === 0 &&
          istZuLang(form.getFieldValue('beschreibung'), SCHADEN_BESCHREIBUNG_MAX)
        ) {
          return;
        }
        setOffen(keys);
      }}
      items={[{ key: 'weitere', label: 'Weitere Angaben', children }]}
    />
  );
}
