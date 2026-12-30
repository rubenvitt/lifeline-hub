import { useState } from 'react';
import { Button, Modal } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import KopierbarerText from '../../components/KopierbarerText';
import {
  Datenfeld,
  Datenraster,
  Knopfreihe,
  Paneel,
  Stapel,
  monoStil,
  useRollen,
  Kette,
} from '../../components/instrument';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import {
  SOFORT_ODER_NIE,
  adapterWebhookAdresse,
  createAdapterWebhook,
  deleteAdapterWebhook,
} from '../../api/adapter';
import type { AdapterAnzeige } from '../../api/types';
import { uebernimmAdapter } from './adapterAnzeige';

type Frage = 'neu' | 'entfernen' | null;

/**
 * Paneel „Webhook“ eines Adapters, dessen Art einen Webhook nimmt (LLH-2669, Divera 24/7): Ein
 * Aufruf der Adresse zieht den nächsten Abruf vor. Die Adresse ist nur direkt nach dem Erzeugen
 * sichtbar; danach zeigt das Paneel nur, wann sie angelegt und zuletzt aufgerufen wurde. Eine neue
 * Adresse und das Entfernen fragen vorher, denn die alte gilt danach sofort nicht mehr.
 */
export default function AdapterWebhook({
  adapter,
  darfSchreiben,
  zeit,
}: {
  adapter: AdapterAnzeige;
  darfSchreiben: boolean;
  zeit: (wert: string) => string;
}) {
  const qc = useQueryClient();
  const { rollen } = useRollen();
  const [frage, setFrage] = useState<Frage>(null);
  const [schluessel, setSchluessel] = useState<string | null>(null);
  const webhook = adapter.webhook ?? null;

  const erzeugen = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: (id: string) => createAdapterWebhook(id),
    onSuccess: (neu) => {
      uebernimmAdapter(qc, neu.adapter);
      setFrage(null);
      setSchluessel(neu.schluessel);
    },
  });
  const entfernen = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: (id: string) => deleteAdapterWebhook(id),
    onSuccess: (a) => {
      uebernimmAdapter(qc, a);
      setFrage(null);
    },
  });
  const laeuft = erzeugen.isPending || entfernen.isPending;

  return (
    <Paneel
      titel="Webhook"
      koerperPolster
      aktion={
        darfSchreiben && (
          <Knopfreihe>
            {webhook ? (
              <>
                <Button
                  onClick={() => {
                    erzeugen.reset();
                    setFrage('neu');
                  }}
                >
                  Neue Adresse …
                </Button>
                <Button
                  danger
                  onClick={() => {
                    entfernen.reset();
                    setFrage('entfernen');
                  }}
                >
                  Adresse entfernen …
                </Button>
              </>
            ) : (
              <Button loading={erzeugen.isPending} onClick={() => erzeugen.mutate(adapter.id)}>
                Adresse erzeugen
              </Button>
            )}
          </Knopfreihe>
        )
      }
    >
      <div data-lfh="adapter-webhook">
        {webhook ? (
          <Datenraster spalten={2} beschriftung="Webhook">
            <Datenfeld label="Angelegt">
              <Stapel abstand="xxs">
                <span style={monoStil('mono')}>{zeit(webhook.angelegt_at)}</span>
                {webhook.angelegt_von_name && (
                  <span style={{ color: rollen.gedaempft }}>{webhook.angelegt_von_name}</span>
                )}
              </Stapel>
            </Datenfeld>
            <Datenfeld label="Zuletzt aufgerufen">
              {webhook.zuletzt_at ? (
                <span style={monoStil('mono')}>{zeit(webhook.zuletzt_at)}</span>
              ) : (
                'noch nie'
              )}
            </Datenfeld>
          </Datenraster>
        ) : (
          <span style={{ color: rollen.gedaempft }}>
            <Kette>keine Adresse · Abruf nur im Intervall</Kette>
          </span>
        )}
        {frage == null && schluessel == null && (
          <SpeicherFehler fehler={erzeugen.error} titel="Adresse nicht erzeugt" />
        )}
      </div>

      <Modal
        open={frage != null}
        title={
          frage === 'neu'
            ? `Neue Webhook-Adresse für ${adapter.name}?`
            : `Webhook-Adresse von ${adapter.name} entfernen?`
        }
        okText={frage === 'neu' ? 'Neue Adresse erzeugen' : 'Adresse entfernen'}
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: laeuft }}
        cancelButtonProps={{ disabled: laeuft }}
        closable={!laeuft}
        mask={{ closable: !laeuft }}
        keyboard={!laeuft}
        onOk={() => (frage === 'neu' ? erzeugen : entfernen).mutate(adapter.id)}
        onCancel={() => {
          if (!laeuft) setFrage(null);
        }}
        destroyOnHidden
      >
        <p>
          {frage === 'neu'
            ? 'Die bisherige Adresse gilt ab sofort nicht mehr.'
            : 'Aufrufe der Adresse werden ab sofort abgelehnt; abgerufen wird nur noch im Intervall.'}
        </p>
        <SpeicherFehler
          fehler={frage === 'neu' ? erzeugen.error : entfernen.error}
          titel={frage === 'neu' ? 'Adresse nicht erzeugt' : 'Adresse nicht entfernt'}
        />
      </Modal>

      <WebhookAdresseDialog
        adapterName={adapter.name}
        schluessel={schluessel}
        onFertig={() => setSchluessel(null)}
      />
    </Paneel>
  );
}

/**
 * Die Adresse mit Schlüssel, genau einmal sichtbar (wie beim Einwurf-Zugang). Schließen nur über
 * „Fertig“: ein Escape oder ein Klick neben den Dialog verlöre den Schlüssel.
 */
function WebhookAdresseDialog({
  adapterName,
  schluessel,
  onFertig,
}: {
  adapterName: string;
  schluessel: string | null;
  onFertig: () => void;
}) {
  const { rollen } = useRollen();
  const adresse = schluessel ? adapterWebhookAdresse(window.location.origin, schluessel) : '';
  return (
    <Modal
      open={schluessel != null}
      title={`Webhook-Adresse für ${adapterName}`}
      closable={false}
      mask={{ closable: false }}
      keyboard={false}
      footer={
        <Button type="primary" onClick={onFertig}>
          Fertig
        </Button>
      }
      destroyOnHidden
    >
      {schluessel && (
        <div data-lfh="adapter-webhook-adresse">
          <Stapel abstand="sm">
            <span style={{ color: rollen.gedaempft }}>Nur jetzt sichtbar.</span>
            <KopierbarerText text={adresse} bezeichnung="Adresse">
              <span
                data-lfh="adapter-webhook-adresse-text"
                data-schrift="kennung"
                style={{ ...monoStil('mono', 500), wordBreak: 'break-all' }}
              >
                {adresse}
              </span>
            </KopierbarerText>
          </Stapel>
        </div>
      )}
    </Modal>
  );
}
