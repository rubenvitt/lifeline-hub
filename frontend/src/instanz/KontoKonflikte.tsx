import { useState } from 'react';
import { App, Button, Form, Input, Modal } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Datenfeld, Datenraster, Feld, Knopfreihe, useRollen } from '../components/instrument';
import { ErfassungsModal } from '../components/Erfassung';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { pflicht } from '../components/pflichtRegel';
import { benenneKontoUm, verknuepfeKonto } from '../api/instanz';
import { globalKeys } from '../api/queryKeys';
import type { InstanzKopplungAnzeige, KontoKonfliktAnzeige } from '../api/types';
import { kontoKonfliktText, kontoRollenText, VERKNUEPFEN_FOLGE } from './instanzText';
import { EIGENES_KONTO } from '../stammdaten/rechteText';

interface UmbenennenWerte {
  benutzername?: string;
}

/**
 * Gleichnamige Konten an der Kopplung (LLH-2489, ADR-0185): Ein Konto vom Hub kam nicht an, weil
 * sein Benutzername hier vergeben ist. Der Admin entscheidet je Konto: „Verknüpfen“ (dieselbe
 * Person, das Konto hier behält seine Geschichte und kommt danach vom Hub) oder „Umbenennen“ (eine
 * andere Person, das Konto vom Hub kommt als eigenes). Ohne Ausweg steht der Grund daneben.
 */
export function KontoKonflikte({
  kopplung,
  isAdmin,
  eigeneId,
}: {
  kopplung: InstanzKopplungAnzeige;
  isAdmin: boolean;
  eigeneId: number | undefined;
}) {
  const konflikte = kopplung.org.stammdaten.konto_konflikte;
  const { token, rollen } = useRollen();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [verknuepfen, setVerknuepfen] = useState<KontoKonfliktAnzeige | null>(null);
  const [umbenennen, setUmbenennen] = useState<KontoKonfliktAnzeige | null>(null);
  const [form] = Form.useForm<UmbenennenWerte>();

  const danach = () => {
    void qc.invalidateQueries({ queryKey: globalKeys.instanzkopplung() });
    void qc.invalidateQueries({ queryKey: globalKeys.stammdatenHerkunft() });
  };
  const verknuepfung = useMutation({
    mutationFn: (k: KontoKonfliktAnzeige) => verknuepfeKonto(kopplung.id, k.schluessel),
    onSuccess: (_, k) => {
      danach();
      setVerknuepfen(null);
      message.success(`Konto „${k.benutzername}“ verknüpft`);
    },
  });
  const umbenennung = useMutation({
    mutationFn: (w: { k: KontoKonfliktAnzeige; benutzername: string }) =>
      benenneKontoUm(kopplung.id, w.k.schluessel, w.benutzername),
    onSuccess: (_, w) => {
      danach();
      message.success(`Konto „${w.k.benutzername}“ heißt jetzt „${w.benutzername}“`);
    },
  });

  if (konflikte.length === 0) return null;
  const laeuft = verknuepfung.isPending;

  return (
    <>
      {konflikte.map((k) => {
        const eigenes = k.lokal?.id != null && k.lokal.id === eigeneId;
        return (
          <div
            key={k.schluessel}
            data-lfh="instanz-konto-konflikt"
            style={{ marginBlockStart: token.marginXXS }}
          >
            <div style={{ color: rollen.achtungText }}>{kontoKonfliktText(k)}</div>
            {isAdmin && k.sperre == null && (
              <div style={{ marginBlockStart: token.marginXXS }}>
                <Knopfreihe>
                  <Button
                    disabled={eigenes}
                    onClick={() => {
                      verknuepfung.reset();
                      setVerknuepfen(k);
                    }}
                    data-lfh="instanz-konto-verknuepfen"
                  >
                    Verknüpfen …
                  </Button>
                  <Button
                    onClick={() => {
                      umbenennung.reset();
                      setUmbenennen(k);
                    }}
                    data-lfh="instanz-konto-umbenennen"
                  >
                    Umbenennen …
                  </Button>
                </Knopfreihe>
                {eigenes && (
                  <div style={{ color: rollen.gedaempft }} data-lfh="instanz-konto-eigenes">
                    Verknüpfen gesperrt: {EIGENES_KONTO}
                  </div>
                )}
              </div>
            )}
            {k.sperre != null && (
              <div style={{ color: rollen.gedaempft }} data-lfh="instanz-konto-konflikt-sperre">
                {k.sperre}
              </div>
            )}
          </div>
        );
      })}

      <Modal
        open={verknuepfen != null}
        title={verknuepfen ? `Konto „${verknuepfen.benutzername}“ verknüpfen?` : ''}
        okText="Verknüpfen"
        cancelText="Abbrechen"
        okButtonProps={{ loading: laeuft }}
        onOk={() => verknuepfen && verknuepfung.mutate(verknuepfen)}
        // Solange es läuft, führt kein Weg hinaus: ein Fehlschlag ginge sonst still verloren.
        onCancel={() => {
          if (!laeuft) setVerknuepfen(null);
        }}
        cancelButtonProps={{ disabled: laeuft }}
        closable={laeuft ? { disabled: true } : true}
        mask={{ closable: !laeuft }}
        keyboard={!laeuft}
        destroyOnHidden
      >
        {verknuepfen && (
          <div data-lfh="instanz-konto-verknuepfen-dialog">
            <Datenraster spalten={2}>
              <Datenfeld label="Hier">{verknuepfen.lokal?.anzeigename ?? '—'}</Datenfeld>
              <Datenfeld label={`Am ${kopplung.gegenueber_name}`}>
                {verknuepfen.anzeigename}
              </Datenfeld>
              <Datenfeld label="Rolle hier">
                {verknuepfen.lokal ? kontoRollenText(verknuepfen.lokal) : '—'}
              </Datenfeld>
              <Datenfeld label="Rolle dort">{kontoRollenText(verknuepfen)}</Datenfeld>
            </Datenraster>
            <p style={{ marginBlockStart: token.marginSM }}>{VERKNUEPFEN_FOLGE}</p>
            <SpeicherFehler fehler={verknuepfung.error} titel="Nicht verknüpft" />
          </div>
        )}
      </Modal>

      <ErfassungsModal<UmbenennenWerte>
        offen={umbenennen != null}
        titel={umbenennen ? `Konto „${umbenennen.benutzername}“ umbenennen` : ''}
        form={form}
        erfassenText="Umbenennen"
        laeuft={umbenennung.isPending}
        speicherung={umbenennung}
        speicherFehlerTitel="Nicht umbenannt"
        onErfassen={(w) =>
          umbenennen
            ? umbenennung.mutateAsync({
                k: umbenennen,
                benutzername: (w.benutzername ?? '').trim(),
              })
            : Promise.resolve()
        }
        onFertig={() => setUmbenennen(null)}
        onAbbrechen={() => setUmbenennen(null)}
      >
        <Feld
          label="Neuer Benutzername"
          name="benutzername"
          rules={[pflicht('Benutzername', { whitespace: true })]}
        >
          <Input
            autoComplete="off"
            placeholder={umbenennen ? `${umbenennen.benutzername}.elw` : undefined}
            data-lfh="instanz-konto-umbenennen-name"
          />
        </Feld>
      </ErfassungsModal>
    </>
  );
}
