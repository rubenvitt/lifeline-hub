import { Button, Flex, Modal, Typography } from 'antd';
import type { FormInstance } from 'antd';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { ladeModulFreigaben } from '../api/einsaetze';
import { einsatzKeys } from '../api/queryKeys';
import { useRollen } from '../components/instrument';
import type { UebernahmeQuelle, Verfuegbarkeit } from './uebernahmeQuelle';
import { standFeld, standJetzt, vorformuliertFeld } from './standFeld';
import { ApiError, fehlerText } from '../api/client';
import { ADAPTER_FEHLER_TEXT } from '../api/adapter';
import type { AdapterFehler } from '../api/types';
import { zeitpunkt } from '../anzeige/zeitDarstellung';

/**
 * Übernahme-Knopf über einem Abschnitt eines Lagevortrag-Entwurfs (LFH-870, Spec
 * `lagevortrag-uebernahme`; zuerst LFH-554 für die Medienlage). Was übernommen wird, sagt die
 * {@link UebernahmeQuelle}; hier liegt nur, was für jede Quelle gleich gilt:
 *
 * - **Rechte je Quelle:** die Quelle prüft die Modulfreigaben selbst. Solange sie nicht ermittelt
 *   sind, steht nichts (fail-closed); gesperrt oder nicht ermittelbar steht ein Hinweis mit Grund
 *   statt des Knopfes, damit der fehlende Knopf sich erklärt.
 * - **Lädt erst beim Klick:** ein Lagebericht ohne Übernahme kostet keine Abrufe.
 * - **Ersetzt nie still:** ein leerer Abschnitt wird gefüllt, ein gefüllter erst nach Rückfrage.
 *   Ersetzen ist unumkehrbar (der Entwurf speichert danach von selbst), deshalb Rückfrage statt
 *   Rückgängig.
 * - Ändert nur das Formular und meldet die Änderung an den Verlustschutz (`onGeaendert`);
 *   gespeichert wird mit dem nächsten Speichern bzw. Autosave. Mit dem Text setzt sie den Stand
 *   der Übernahme (`lageberichte/standFeld.ts`, LLH-1357).
 *
 * - **Vorformulieren** (LLH-2308, ADR-0178): nur mit `vorformulieren` (die Org hat ein
 *   Sprachmodell angebunden). Das Faktenblatt der Quelle geht an das Modell, der Vorschlag nimmt
 *   denselben Weg wie die Übernahme (Rückfrage, `onGeaendert`) und setzt dazu den Stand der
 *   Vorformulierung. Scheitert das Modell, bleibt der Text und ein Hinweis nennt den Grund.
 *
 * Die Seite rendert den Baustein nur im Schreibzweig (Entwurf und Schreibrecht).
 */
export default function AbschnittUebernahme({
  quelle,
  einsatzId,
  form,
  feld,
  onGeaendert,
  vorformulieren,
}: {
  quelle: UebernahmeQuelle;
  einsatzId: number;
  form: FormInstance;
  feld: string;
  onGeaendert: () => void;
  /** Schickt das Faktenblatt an das Sprachmodell der Org; fehlt ohne Anbindung. */
  vorformulieren?: (facts: string) => Promise<string>;
}) {
  // Dieselbe Abfrage wie `useModulFreigabe` (gemeinsamer Cache).
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });
  const qc = useQueryClient();
  const { konventionen } = useAnzeigeKonventionen();
  const { token } = useRollen();
  const [laeuft, setLaeuft] = useState<'uebernahme' | 'modell' | null>(null);
  // Der Vorschlag wartet auf die Rückfrage samt Art, damit „Ersetzen“ den richtigen Stand setzt.
  const [ersetzen, setErsetzen] = useState<{ text: string; vorformuliert: boolean } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  const freigaben = freigabenQuery.data;
  if (freigaben == null && !freigabenQuery.isError) return null;
  const verfuegbar: Verfuegbarkeit =
    freigaben == null
      ? { frei: false, grund: 'Freigaben nicht ermittelbar' }
      : quelle.verfuegbar(freigaben);
  if (freigaben == null || !verfuegbar.frei) {
    const grund = verfuegbar.frei ? '' : verfuegbar.grund;
    return (
      <Typography.Paragraph
        className="lagebericht-no-print"
        type="secondary"
        style={{ marginBottom: token.marginXS }}
      >
        {`${quelle.knopf} nicht verfügbar: ${grund}`}
      </Typography.Paragraph>
    );
  }

  // Mit dem Text der Stand der Übernahme (LLH-1357), auch nach „Ersetzen“. Ein vorformulierter
  // Text trägt dazu den Stand der Vorformulierung; ein übernommener räumt ihn (LLH-2308).
  const einsetzen = (text: string, vorformuliert: boolean) => {
    const jetzt = standJetzt();
    form.setFieldValue(feld, text);
    form.setFieldValue(standFeld(feld), jetzt);
    form.setFieldValue(vorformuliertFeld(feld), vorformuliert ? jetzt : undefined);
    onGeaendert();
  };

  const fuellen = async (art: 'uebernahme' | 'modell') => {
    setLaeuft(art);
    setFehler(null);
    try {
      const fakten = await quelle.erzeuge({
        qc,
        einsatzId,
        freigaben,
        dtg: (iso) => zeitpunkt(iso, konventionen),
      });
      const vorformuliert = art === 'modell' && vorformulieren != null;
      const text = vorformuliert ? await vorformulieren(fakten) : fakten;
      const bisher = form.getFieldValue(feld);
      if (typeof bisher === 'string' && bisher.trim() !== '') setErsetzen({ text, vorformuliert });
      else einsetzen(text, vorformuliert);
    } catch (e) {
      if (art !== 'modell') throw e;
      setFehler(`Vorformulieren gescheitert: ${modellFehlerText(e)}`);
    } finally {
      setLaeuft(null);
    }
  };

  return (
    <Flex
      className="lagebericht-no-print"
      align="center"
      wrap
      gap={token.marginXS}
      style={{ marginBottom: token.marginXS }}
    >
      <Button
        onClick={() => void fuellen('uebernahme')}
        loading={laeuft === 'uebernahme'}
        disabled={laeuft === 'modell'}
      >
        {quelle.knopf}
      </Button>
      {vorformulieren && (
        <Button
          onClick={() => void fuellen('modell')}
          loading={laeuft === 'modell'}
          disabled={laeuft === 'uebernahme'}
        >
          Vorformulieren
        </Button>
      )}
      {quelle.unterzeile && <Typography.Text type="secondary">{quelle.unterzeile}</Typography.Text>}
      {fehler && (
        <Typography.Text type="danger" role="status">
          {fehler}
        </Typography.Text>
      )}
      <Modal
        open={ersetzen != null}
        title={quelle.ersetzenTitel}
        okText="Ersetzen"
        cancelText="Abbrechen"
        onOk={() => {
          if (ersetzen != null) einsetzen(ersetzen.text, ersetzen.vorformuliert);
          setErsetzen(null);
        }}
        onCancel={() => setErsetzen(null)}
      >
        {quelle.ersetzenText}
      </Modal>
    </Flex>
  );
}

/** Der Grund eines gescheiterten Modellrufs: ein Code des Rahmens als Text, sonst die Meldung. */
function modellFehlerText(e: unknown): string {
  if (e instanceof ApiError && e.status === 502 && e.message in ADAPTER_FEHLER_TEXT) {
    return ADAPTER_FEHLER_TEXT[e.message as AdapterFehler];
  }
  return fehlerText(e, 'unbekannter Fehler');
}
