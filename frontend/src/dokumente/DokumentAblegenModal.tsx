import { useRef, useState } from 'react';
import { Alert, App, Collapse, Form, Input, type UploadFile } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Select } from '../components/Select';
import { ErfassungsModal } from '../components/Erfassung';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import UploadFortschrittAnzeige from '../components/UploadFortschritt';
import { ablageFehlerKopf, useUploadFortschritt } from '../components/useUploadFortschritt';
import { einsatzKeys } from '../api/queryKeys';
import DateiFeld from '../components/DateiFeld';
import { DOKUMENT_ACCEPT, legeDokumentAb, type DokumentAblage } from '../api/dokumente';
import { uebernimmEingang } from '../api/dokumentEingang';
import { ApiError } from '../api/client';
import type { DocumentInboxItem, DokumentKategorie } from '../api/types';
import { eingangHerkunft, titelAusDateiname } from './eingang/herkunft';
import { DOKUMENT_KATEGORIEN, DOKUMENT_KATEGORIE_REIHENFOLGE } from './kategorien';
import { bezugAusWert } from './bezug';
import { useBezugswahl } from './bezugswahl';
import { pflicht } from '../components/pflichtRegel';
import { useRollen } from '../components/instrument';

interface Props {
  einsatzId: number;
  offen: boolean;
  onSchliessen: () => void;
  /** Übernahme aus dem Dokumenten-Eingang (LLH-2292): die Datei liegt schon am Server, der Dialog
   *  fragt nur Kategorie, Titel und Bezug. Der Aufrufer hängt den Dialog je Eingang neu ein
   *  (`key`), damit der Titel-Vorschlag greift. */
  ausEingang?: DocumentInboxItem | null;
}

interface AblageFormular {
  datei?: UploadFile[];
  kategorie: DokumentKategorie;
  titel: string;
  /** `abschnitt:<id>` · `einheit:<id>` · `etb_eintrag:<id>` — getrennt wird beim Absenden. */
  bezug?: string;
}

/** Formularwerte → API-Eingabe. Ein unbekannter Präfix fällt weg (`bezugAusWert`), statt einen
 *  halben Bezug zu senden. */
function zuAblage(werte: AblageFormular): DokumentAblage {
  const datei = werte.datei?.[0]?.originFileObj as File;
  const ablage: DokumentAblage = { datei, titel: werte.titel, kategorie: werte.kategorie };
  const bezug = bezugAusWert(werte.bezug);
  if (bezug) ablage.bezug = bezug;
  return ablage;
}

/**
 * Ablegen-Dialog der Dokumentenablage auf der Erfassungs-Hülle.
 *
 * Drei sichtbare Pflichtfelder — Datei, Kategorie, Titel. Der optionale Bezug liegt
 * eingeklappt mit `forceRender`. Die Kategorie hat KEINE Vorbelegung: ein Foto, das als
 * „Sonstiges" durchrutscht, findet später niemand. Der Titel wird aus dem Dateinamen
 * vorbelegt, überschreibt aber keinen getippten Titel.
 *
 * `mutateAsync`, damit eine Ablehnung die Felder stehen lässt; der Fehler steht als
 * `SpeicherFehler` im Dialog. Die ETB-Einträge lädt der Dialog erst beim Aufklappen des Bezugs.
 *
 * Bezugswahl (LFH-655): `useBezugswahl` in `bezugswahl.ts`, geteilt mit dem Bearbeiten-Dialog —
 * die offene Liste steht still, ETB-Einträge sucht zusätzlich der Server.
 *
 * Rückmeldung (LFH-654, Prüfliste LFH-632 Zeile 2 · 3): während der Übertragung Prozent aus den
 * Bytes, danach „Datei wird geprüft“ (`components/UploadFortschritt`). Ohne Verbindung wird
 * NICHTS vorgemerkt — kein Blob in IndexedDB, keine Offline-Queue (Spec `dokumentenablage`;
 * Gründe: `openspec/changes/archive/2026-10-01-lfh-654-dokumentenablage-rueckmeldung/design.md`,
 * D5); der Dialog bleibt mit Datei und Feldern stehen, „Ablegen“ versucht es erneut.
 */
export default function DokumentAblegenModal({
  einsatzId,
  offen,
  onSchliessen,
  ausEingang,
}: Props) {
  const { message } = App.useApp();
  const { token } = useRollen();
  const qc = useQueryClient();
  const [form] = Form.useForm<AblageFormular>();
  const [bezugOffen, setBezugOffen] = useState(false);
  /** Welcher Titel zuletzt AUTOMATISCH gesetzt wurde. Nur solange das Feld genau diesen Wert
   *  trägt, darf eine neue Dateiwahl ihn ersetzen — ein getippter Titel bleibt immer stehen. */
  const autoTitel = useRef<string | null>(null);
  const fortschritt = useUploadFortschritt();

  const bezugswahl = useBezugswahl(einsatzId, { offen, etbLaden: bezugOffen });

  const mutation = useMutation({
    mutationFn: (werte: AblageFormular) => {
      if (ausEingang) {
        const bezug = bezugAusWert(werte.bezug);
        return uebernimmEingang(einsatzId, ausEingang.id, {
          title: werte.titel,
          category: werte.kategorie,
          ...(bezug ? { reference_type: bezug.typ, reference_id: bezug.id } : {}),
        });
      }
      return fortschritt.begleite((onFortschritt) =>
        legeDokumentAb(einsatzId, zuAblage(werte), onFortschritt),
      );
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.dokumente(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      if (ausEingang)
        void qc.invalidateQueries({ queryKey: einsatzKeys.dokumentEingang(einsatzId) });
      message.success('Dokument abgelegt');
    },
    // Schon übernommen oder verworfen: der Eingang zeigt danach den Stand des Servers.
    onError: (e) => {
      if (ausEingang && e instanceof ApiError && e.status === 409)
        void qc.invalidateQueries({ queryKey: einsatzKeys.dokumentEingang(einsatzId) });
    },
  });

  function schliessen() {
    setBezugOffen(false);
    bezugswahl.zuruecksetzen();
    autoTitel.current = null;
    mutation.reset();
    onSchliessen();
  }

  return (
    <ErfassungsModal<AblageFormular>
      offen={offen}
      titel="Dokument ablegen"
      form={form}
      onErfassen={(werte) => mutation.mutateAsync(werte)}
      initialValues={ausEingang ? { titel: titelAusDateiname(ausEingang.file_name) } : undefined}
      onFertig={schliessen}
      onAbbrechen={schliessen}
      laeuft={mutation.isPending}
      erfassenText="Ablegen"
    >
      <SpeicherFehler fehler={mutation.error} {...ablageFehlerKopf(mutation.error)} />
      {ausEingang ? (
        <Alert
          type="info"
          title={`Aus dem Eingang · ${eingangHerkunft(ausEingang)}`}
          description={
            <>
              <div>{ausEingang.file_name}</div>
              {ausEingang.note && <div>{ausEingang.note}</div>}
            </>
          }
          style={{ marginBottom: token.margin }}
        />
      ) : (
        <>
          <UploadFortschrittAnzeige stand={mutation.isPending ? fortschritt.stand : null} />
          {/* Dateifeld samt Vorab-Größenprüfung und Anfangsfokus: `components/DateiFeld`. */}
          <DateiFeld
            accept={DOKUMENT_ACCEPT}
            onDateiWahl={(file) => {
              const aktuell: string | undefined = form.getFieldValue('titel');
              if (!aktuell || aktuell === autoTitel.current) {
                const neu = file.name.replace(/\.[^.]+$/, '');
                autoTitel.current = neu;
                form.setFieldValue('titel', neu);
              }
            }}
          />
        </>
      )}
      <Form.Item name="kategorie" label="Kategorie" rules={[pflicht('Kategorie')]}>
        <Select
          options={DOKUMENT_KATEGORIE_REIHENFOLGE.map((k) => ({
            value: k,
            label: DOKUMENT_KATEGORIEN[k].label,
          }))}
        />
      </Form.Item>
      <Form.Item name="titel" label="Titel" rules={[pflicht('Titel', { whitespace: true })]}>
        <Input maxLength={200} />
      </Form.Item>
      <Collapse
        activeKey={bezugOffen ? ['bezug'] : []}
        onChange={(schluessel) => setBezugOffen(schluessel.includes('bezug'))}
        items={[
          {
            key: 'bezug',
            label: 'Bezug (optional)',
            forceRender: true,
            children: (
              <Form.Item name="bezug" label="Bezug">
                <Select allowClear {...bezugswahl.selectProps} />
              </Form.Item>
            ),
          },
        ]}
      />
    </ErfassungsModal>
  );
}
