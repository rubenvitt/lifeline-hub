import { isNichtGeladen } from '../../api/abrufZustand';
import { App, Button, Typography } from 'antd';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dauer } from '../../anzeige/dauer';
import { listeAbloesungVorgaben, setzeAbloesungVorgabe } from '../../api/abloesungen';
import { einsatzKeys } from '../../api/queryKeys';
import type { AbloesungVorgabe } from '../../api/types';
import { RhythmusDialog } from '../../abloesung/AbloesungDialoge';
import { Formularpaneel, PaneelZeile, Stapel, useRollen } from '../../components/instrument';
import { SeitenHinweise } from '../../components/SpeicherHinweis';
import { IconStift } from '../../icons';

const { Text } = Typography;

/**
 * Paneel „Schichtlänge je Abschnitt“ der Sektion Ablösung (LLH-2418, A4: Vorgaben an einem Ort).
 * Bis dahin stand es als „Rhythmus je Abschnitt“ unter den Schichten der Seite Ablösung. Die
 * Vorgabe eines Abschnitts geht in der Rangfolge der Vorgabe des Einsatzes vor (LLH-1122); der
 * Server schreibt eine neue in die Schichten des Abschnitts, die ihr folgen.
 *
 * Rechte wie das Schichtmodell (`EinsatzSchreibzugriff<Abloesung>`), Modulsperre gibt die Sektion
 * vor. Gelesen unter dem Key `abloesungVorgaben`, den die Seite Ablösung für den Platzhalter von
 * „Schichtlänge ändern“ teilt; die Schichten holt nach dem Speichern der Live-Abruf `abloesung`.
 */
export default function EinsatzSchichtlaengen({
  einsatzId,
  canWrite,
}: {
  einsatzId: number;
  canWrite: boolean;
}) {
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { token } = useRollen();
  const [ziel, setZiel] = useState<AbloesungVorgabe | null>(null);
  const vorgabenQ = useQuery({
    queryKey: einsatzKeys.abloesungVorgaben(einsatzId),
    queryFn: () => listeAbloesungVorgaben(einsatzId),
  });
  const setzen = useMutation({
    mutationFn: ({ abschnittId, minuten }: { abschnittId: number; minuten: number | null }) =>
      setzeAbloesungVorgabe(einsatzId, abschnittId, minuten),
    onSuccess: () => {
      message.success('Schichtlänge gespeichert');
      void qc.invalidateQueries({ queryKey: einsatzKeys.abloesungVorgaben(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.abloesungen(einsatzId) });
    },
  });
  const vorgaben = vorgabenQ.data ?? [];

  return (
    <>
      <Formularpaneel titel="Schichtlänge je Abschnitt" dataUpdatedAt={vorgabenQ.dataUpdatedAt}>
        {isNichtGeladen(vorgabenQ) ? (
          <SeitenHinweise
            fehler={vorgabenQ.error}
            fehlerTitel="Schichtlängen nicht geladen"
            fehlerFallback="Laden fehlgeschlagen"
          />
        ) : vorgaben.length === 0 ? (
          <Text type="secondary" style={{ display: 'block', padding: token.paddingSM }}>
            {vorgabenQ.isLoading ? '' : 'Keine Einsatzabschnitte'}
          </Text>
        ) : (
          vorgaben.map((v) => (
            <PaneelZeile key={v.abschnitt_id}>
              <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte" verteilen="between">
                <span data-lfh="schichtlaenge-abschnitt">
                  <Text strong>{v.abschnitt_name}</Text>{' '}
                  <Text type="secondary">
                    {v.rhythmus_minuten != null ? dauer(v.rhythmus_minuten) : 'keine Vorgabe'}
                    {v.laufende_schichten > 0 ? ` · ${v.laufende_schichten} laufend` : ''}
                  </Text>
                </span>
                {canWrite && (
                  <Button
                    type="text"
                    icon={<IconStift />}
                    aria-label={`Schichtlänge ${v.abschnitt_name} ändern`}
                    onClick={() => {
                      setzen.reset();
                      setZiel(v);
                    }}
                  />
                )}
              </Stapel>
            </PaneelZeile>
          ))
        )}
      </Formularpaneel>
      {ziel && (
        <RhythmusDialog
          key={`a-${ziel.abschnitt_id}`}
          offen
          titel={`Schichtlänge ${ziel.abschnitt_name}`}
          minuten={ziel.rhythmus_minuten ?? null}
          leerErlaubt
          platzhalter="keine Vorgabe"
          laeuft={setzen.isPending}
          fehler={setzen.error}
          onErfassen={(minuten) => setzen.mutateAsync({ abschnittId: ziel.abschnitt_id, minuten })}
          onSchliessen={() => setZiel(null)}
        />
      )}
    </>
  );
}
