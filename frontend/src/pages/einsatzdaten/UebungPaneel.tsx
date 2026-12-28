import { useState } from 'react';
import { Button, Popconfirm } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUhr } from '../../abloesung/useUhr';
import { uebungszeit } from '../../anzeige/dauer';
import { ladeEinstellungen } from '../../api/einsaetze';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzAnzeige, UebungAnzeige } from '../../api/types';
import {
  beendeUebung,
  bereiteUebungVor,
  halteUebungAn,
  setzeUebungFort,
  springeInUebung,
  starteUebung,
} from '../../api/uebung';
import { monoStil, Paneel, Stapel, Textstufe, useRollen } from '../../components/instrument';
import { RechteHinweis, SpeicherFehler } from '../../components/SpeicherHinweis';
import { ZahlFeld } from '../../components/ZahlFeld';
import { isUebung } from '../../einsatz/einsatzart';
import { ohneRecht } from '../../einsatz/rollenVokabular';
import { darfLeitungsaktion, hatRecht } from '../../einsatz/schreibrecht';
import { uebungszeitJetzt } from '../../einsatz/uebungUhr';
import { DrehbuchVorbereiten, UebungBesetzungAnzeige } from './UebungDrehbuch';

/** Was das Paneel über den Zustand sagt; die Zeit steht daneben in Mono. */
const ZUSTAND: Record<UebungAnzeige['state'], string> = {
  vorbereitet: 'Vorbereitet',
  laeuft: 'Läuft',
  pausiert: 'Angehalten',
  beendet: 'Beendet',
};

/** Ausgeschalteter Trainingsmodus der Organisation: nur noch Beenden geht. */
export const TRAININGSMODUS_AUS = 'Trainingsmodus der Organisation aus';

/**
 * Paneel „Übung“ auf den Einsatzdaten (LLH-2715): Übergang, bis die Regie-Ansicht (Teil 3 des
 * Trainingsmodus) die Steuerung übernimmt. Nur in einem aktiven Einsatz der Art Übung. Steuern
 * darf, wer „Übung leiten“ hat (`incident:exercise`); alle anderen sehen Zustand und Uhr mit
 * „Nur Ansicht“. Ist der Trainingsmodus der Organisation aus, bleibt nur Beenden.
 */
export default function UebungPaneel({ einsatz }: { einsatz: EinsatzAnzeige }) {
  const { token } = useRollen();
  const qc = useQueryClient();
  const einstellungen = useQuery({
    queryKey: einsatzKeys.einstellungen(einsatz.id),
    queryFn: () => ladeEinstellungen(einsatz.id),
    enabled: isUebung(einsatz),
  });
  const [stunden, setStunden] = useState<number | null>(null);
  const [minuten, setMinuten] = useState<number | null>(null);
  // Ein ungültiger Wert bleibt im Feld stehen, ohne `onChange`: gesprungen wird dann nicht.
  const [stundenGrund, setStundenGrund] = useState<string | null>(null);
  const [minutenGrund, setMinutenGrund] = useState<string | null>(null);
  const action = useMutation({
    mutationFn: (step: { fn: () => Promise<unknown>; isJump?: boolean }) => step.fn(),
    onSuccess: (_daten, step) => {
      if (step.isJump) {
        setStunden(null);
        setMinuten(null);
      }
    },
    // Auch nach einer Ablehnung (etwa 422, weil jemand anderes schon angehalten hat) den Kopf
    // neu holen; bis er da ist, bleiben die Knöpfe gesperrt.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.uebungBesetzung(einsatz.id) });
      return qc.invalidateQueries({ queryKey: einsatzKeys.einsatz(einsatz.id) });
    },
  });

  if (!isUebung(einsatz) || einsatz.status !== 'aktiv') return null;

  const hasRight = hatRecht(einsatz, 'incident:exercise');
  // Auf einem Spiegel steuert die führende Instanz; hier steht nur Zustand und Uhr.
  const darf = darfLeitungsaktion(einsatz, 'incident:exercise');
  const schalterAus = einstellungen.data?.org_defaults?.trainingsmodus === false;
  const busy = action.isPending;
  const steuert = darf && !schalterAus && !busy;
  const uebung = einsatz.exercise ?? null;
  const id = einsatz.id;
  const run = (fn: () => Promise<unknown>) => action.mutate({ fn });
  const zielMs = ((stunden ?? 0) * 60 + (minuten ?? 0)) * 60_000;
  const jumpValid =
    stundenGrund == null && minutenGrund == null && (stunden != null || minuten != null);

  return (
    <Paneel titel="Übung" koerperPolster style={{ marginTop: token.marginLG }}>
      <Stapel abstand="sm">
        {!hasRight && <RechteHinweis sichtbar text={ohneRecht('incident:exercise')} />}
        {darf && schalterAus && <RechteHinweis sichtbar text={TRAININGSMODUS_AUS} />}
        <div data-lfh="uebung-zustand">
          <Stapel richtung="zeile" abstand="sm" ausrichten="mitte">
            <Textstufe>{uebung ? ZUSTAND[uebung.state] : 'Keine Übung vorbereitet'}</Textstufe>
            {uebung && <Uhr uebung={uebung} />}
          </Stapel>
        </div>
        {darf && !uebung && (
          <DrehbuchVorbereiten
            einsatzId={id}
            gesperrt={!steuert}
            laeuft={busy}
            onVorbereiten={(drehbuch) => run(() => bereiteUebungVor(id, drehbuch))}
          />
        )}
        {uebung && <UebungBesetzungAnzeige einsatzId={id} uebung={uebung} darf={darf} />}
        {darf && uebung && (
          <Stapel richtung="zeile" abstand="sm" umbruch>
            {uebung?.state === 'vorbereitet' && (
              <Button
                type="primary"
                disabled={!steuert}
                loading={busy}
                onClick={() => run(() => starteUebung(id))}
              >
                Starten
              </Button>
            )}
            {uebung?.state === 'laeuft' && (
              <Button disabled={!steuert} onClick={() => run(() => halteUebungAn(id))}>
                Anhalten
              </Button>
            )}
            {uebung?.state === 'pausiert' && (
              <Button
                type="primary"
                disabled={!steuert}
                onClick={() => run(() => setzeUebungFort(id))}
              >
                Fortsetzen
              </Button>
            )}
            {uebung && (
              <Popconfirm
                title="Übung beenden?"
                okText="Beenden"
                cancelText="Abbrechen"
                okButtonProps={{ danger: true }}
                onConfirm={() => run(() => beendeUebung(id))}
              >
                <Button danger disabled={busy}>
                  Beenden…
                </Button>
              </Popconfirm>
            )}
          </Stapel>
        )}
        {darf && (uebung?.state === 'laeuft' || uebung?.state === 'pausiert') && (
          <div data-lfh="uebung-springen">
            <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
              <Textstufe>Springen auf</Textstufe>
              <ZahlFeld
                aria-label="Stunden"
                min={0}
                max={720}
                ganz
                einheit="Stunden"
                suffix="h"
                value={stunden}
                onChange={(v) => setStunden(v ?? null)}
                onGrund={setStundenGrund}
                disabled={!steuert}
              />
              <ZahlFeld
                aria-label="Minuten"
                min={0}
                max={59}
                ganz
                einheit="Minuten"
                suffix="min"
                value={minuten}
                onChange={(v) => setMinuten(v ?? null)}
                onGrund={setMinutenGrund}
                disabled={!steuert}
              />
              <Button
                disabled={!steuert || !jumpValid}
                onClick={() =>
                  action.mutate({ fn: () => springeInUebung(id, zielMs), isJump: true })
                }
              >
                Springen
              </Button>
            </Stapel>
          </div>
        )}
        <SpeicherFehler fehler={action.error} titel="Nicht geändert" />
      </Stapel>
    </Paneel>
  );
}

/** Die Übungszeit; im Lauf sekündlich nach der Serveruhr. */
function Uhr({ uebung }: { uebung: UebungAnzeige }) {
  if (uebung.state === 'laeuft') return <LaufendeUhr uebung={uebung} />;
  return <UhrWert ms={uebung.exercise_time_ms} />;
}

function LaufendeUhr({ uebung }: { uebung: UebungAnzeige }) {
  const jetzt = useUhr(1000);
  return <UhrWert ms={uebungszeitJetzt(uebung, jetzt.valueOf())} />;
}

function UhrWert({ ms }: { ms: number }) {
  return (
    <span data-lfh="uebung-paneel-uhr" style={monoStil('mono')}>
      {uebungszeit(ms)}
    </span>
  );
}
