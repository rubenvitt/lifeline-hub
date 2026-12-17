import { Alert, Button, Modal, Spin, Typography, Upload } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { SCHICHTPLAN_DATEI_MAX_BYTES } from '../../api/eingabegrenzen';
import { einsatzKeys } from '../../api/queryKeys';
import { schichtplanEinlesen, schichtplanEinlesenVorschau } from '../../api/schichtplan';
import type { SchichtplanEntscheidungenEingabe, SchichtplanImportErgebnis } from '../../api/types';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { Stapel } from '../../components/instrument';
import { IconHochladen } from '../../icons';
import { ImportVorschauAnsicht, LEERE_WAHL, zaehlungMarken } from './ImportVorschauAnsicht';
import { Marke } from '../../components/instrument/Marke';

/**
 * „Schichtplan einlesen“ (LLH-1556, design.md D10): Knopf und Dialog in drei Stufen — Datei,
 * Vorschau, Ergebnis. Die Vorschau schreibt nichts; jede Wahl fragt sie neu ab, der Server
 * gleicht ab und zählt. „Übernehmen“ schickt dieselbe Datei mit der Wahl, der Plan aus der
 * Antwort ersetzt den Cache. Das Format steht in der Anwenderdoku, nicht hier.
 */

const ACCEPT =
  '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const BEISPIEL = '/beispiele/schichtplan-stadtfest';
const ZU_GROSS = `Datei ist zu groß (${SCHICHTPLAN_DATEI_MAX_BYTES / 1024 / 1024} MiB erlaubt)`;

interface SchichtplanEinlesenProps {
  einsatzId: number;
  /**
   * Von außen geöffnet (LLH-2418: Eintrag im Menü „Mehr“ des Schichtplans): ohne eigenen Knopf,
   * `onSchliessen` meldet das Schließen. Ohne `offen` steht der eigene Knopf.
   */
  offen?: boolean;
  onSchliessen?: () => void;
}

/** Knopf „Schichtplan einlesen“ mit seinem Dialog, oder nur der Dialog (`offen`). */
export default function SchichtplanEinlesen({
  einsatzId,
  offen: offenAussen,
  onSchliessen,
}: SchichtplanEinlesenProps) {
  const qc = useQueryClient();
  const grundId = useId();
  const [offenInnen, setOffen] = useState(false);
  const gesteuert = offenAussen !== undefined;
  const offen = gesteuert ? offenAussen : offenInnen;
  const [datei, setDatei] = useState<File | null>(null);
  const [dateiFehler, setDateiFehler] = useState<string | null>(null);
  const [wahl, setWahl] = useState<SchichtplanEntscheidungenEingabe>(LEERE_WAHL);
  const [ergebnis, setErgebnis] = useState<SchichtplanImportErgebnis | null>(null);

  const vorschauMut = useMutation({
    mutationFn: (v: { datei: File; wahl: SchichtplanEntscheidungenEingabe }) =>
      schichtplanEinlesenVorschau(einsatzId, v.datei, v.wahl),
  });
  const uebernehmenMut = useMutation({
    mutationFn: (v: { datei: File; wahl: SchichtplanEntscheidungenEingabe }) =>
      schichtplanEinlesen(einsatzId, v.datei, v.wahl),
    onSuccess: (r) => {
      qc.setQueryData(einsatzKeys.schichtplan(einsatzId), r.plan);
      setErgebnis(r);
    },
  });
  const vorschau = vorschauMut.data ?? null;
  const laeuft = vorschauMut.isPending || uebernehmenMut.isPending;

  const zuruecksetzen = () => {
    setDatei(null);
    setDateiFehler(null);
    setWahl(LEERE_WAHL);
    setErgebnis(null);
    vorschauMut.reset();
    uebernehmenMut.reset();
  };
  const schliessen = () => {
    if (uebernehmenMut.isPending) return;
    setOffen(false);
    onSchliessen?.();
    zuruecksetzen();
  };
  const waehleDatei = (f: File) => {
    zuruecksetzen();
    if (f.size > SCHICHTPLAN_DATEI_MAX_BYTES) {
      setDateiFehler(ZU_GROSS);
      return;
    }
    setDatei(f);
    vorschauMut.mutate({ datei: f, wahl: LEERE_WAHL });
  };
  const aendereWahl = (neu: SchichtplanEntscheidungenEingabe) => {
    if (datei == null) return;
    setWahl(neu);
    uebernehmenMut.reset();
    vorschauMut.mutate({ datei, wahl: neu });
  };

  const sperrGrund =
    vorschau == null
      ? null
      : !vorschau.uebernehmbar
        ? 'Fehler in der Datei'
        : vorschau.zaehlung.aenderungen === 0
          ? 'Keine Änderungen'
          : null;

  const fuss = ergebnis ? (
    <Button type="primary" onClick={schliessen}>
      Schließen
    </Button>
  ) : (
    <Stapel richtung="zeile" umbruch abstand="sm" verteilen="ende" ausrichten="mitte">
      {sperrGrund != null && (
        <Typography.Text type="secondary" id={grundId} data-lfh="einlesen-gesperrt">
          {sperrGrund}
        </Typography.Text>
      )}
      <Button onClick={schliessen} disabled={uebernehmenMut.isPending}>
        Abbrechen
      </Button>
      <Button
        type="primary"
        disabled={vorschau == null || sperrGrund != null || vorschauMut.isPending}
        loading={uebernehmenMut.isPending}
        aria-describedby={sperrGrund != null ? grundId : undefined}
        onClick={() => datei && uebernehmenMut.mutate({ datei, wahl })}
      >
        Übernehmen
      </Button>
    </Stapel>
  );

  return (
    <>
      {!gesteuert && (
        <Button
          icon={
            <span aria-hidden="true">
              <IconHochladen />
            </span>
          }
          onClick={() => setOffen(true)}
        >
          Schichtplan einlesen
        </Button>
      )}
      <Modal
        open={offen}
        title="Schichtplan einlesen"
        onCancel={schliessen}
        footer={fuss}
        width={760}
        destroyOnHidden
        mask={{ closable: false }}
        closable={!uebernehmenMut.isPending}
      >
        <div data-lfh="schichtplan-einlesen">
          {ergebnis ? (
            <div data-lfh="einlesen-ergebnis">
              <Stapel abstand="sm">
                <Typography.Text strong>
                  {ergebnis.zaehlung.aenderungen === 0 ? 'Nichts geändert' : 'Übernommen'}
                </Typography.Text>
                <Stapel richtung="zeile" umbruch abstand="xs">
                  {zaehlungMarken(ergebnis.zaehlung).map((m) => (
                    <Marke key={m}>{m}</Marke>
                  ))}
                </Stapel>
              </Stapel>
            </div>
          ) : (
            <Stapel abstand="md">
              <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
                <Upload
                  accept={ACCEPT}
                  showUploadList={false}
                  maxCount={1}
                  disabled={laeuft}
                  beforeUpload={(f) => {
                    waehleDatei(f);
                    return false;
                  }}
                >
                  <Button
                    icon={
                      <span aria-hidden="true">
                        <IconHochladen />
                      </span>
                    }
                  >
                    {datei == null ? 'Datei wählen' : 'Andere Datei'}
                  </Button>
                </Upload>
                {datei != null && (
                  <Typography.Text data-lfh="einlesen-datei">{datei.name}</Typography.Text>
                )}
                <Typography.Text type="secondary" style={{ marginInlineStart: 'auto' }}>
                  Beispieldatei:{' '}
                  <a href={`${BEISPIEL}.csv`} download>
                    CSV
                  </a>{' '}
                  ·{' '}
                  <a href={`${BEISPIEL}.xlsx`} download>
                    Excel
                  </a>
                </Typography.Text>
              </Stapel>
              {dateiFehler != null && <Alert type="error" showIcon title={dateiFehler} />}
              <SpeicherFehler fehler={vorschauMut.error} titel="Datei nicht gelesen" />
              <SpeicherFehler fehler={uebernehmenMut.error} titel="Nicht übernommen" />
              {vorschauMut.isPending && vorschau == null && <Spin />}
              {vorschau != null && (
                <Spin spinning={vorschauMut.isPending}>
                  <ImportVorschauAnsicht
                    vorschau={vorschau}
                    wahl={wahl}
                    gesperrt={laeuft}
                    onWahl={aendereWahl}
                  />
                </Spin>
              )}
            </Stapel>
          )}
        </div>
      </Modal>
    </>
  );
}
