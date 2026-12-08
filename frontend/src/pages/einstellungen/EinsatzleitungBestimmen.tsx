import { Alert, Button } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { listeBenutzer } from '../../api/benutzer';
import { bestimmeEinsatzleitung } from '../../api/einsaetze';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import { EINSATZ_RECHT } from '../../einsatz/rollenVokabular';
import { Select } from '../../components/Select';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { Stapel } from '../../components/instrument';

interface Props {
  einsatzId: number;
}

/**
 * Das Recht, das ohne Einsatzleitung sicher niemand Aktives mehr trägt: nur dessen Fehlen löst das
 * Banner aus (`EinsatzZugriff`). Geräte oder Abschluss kann eine eigene Rolle weiter tragen
 * (LLH-2282), deshalb nennt das Banner sie nicht.
 */
const FEHLENDES_RECHT = `„${EINSATZ_RECHT['incident:members']}“`;

/**
 * Rückweg für einen Einsatz ohne aktive Einsatzleitung (LLH-2198, Entwurf D3): der System-Admin
 * der Einsatz-Org bestimmt eine. Sichtbar nur, wenn `darfEinsatzleitungBestimmen` gilt und die
 * Mitgliederliste keine aktive Einsatzleitung zeigt (`EinsatzZugriff`). Die Auswahl kommt aus der
 * Benutzerverwaltung: die Auswahl des Einsatzes (`…/members/selection`) ist der Einsatzleitung
 * vorbehalten. Ein ETB-Systemeintrag hält den Eingriff fest (Server).
 */
export default function EinsatzleitungBestimmen({ einsatzId }: Props) {
  const qc = useQueryClient();
  const [ziel, setZiel] = useState<number>();
  const benutzerQuery = useQuery({ queryKey: globalKeys.benutzer(), queryFn: listeBenutzer });
  const optionen = (benutzerQuery.data ?? [])
    .filter((b) => b.aktiv)
    .map((b) => ({ value: b.id, label: b.anzeigename }));
  const bestimmen = useMutation({
    mutationFn: (benutzerId: number) => bestimmeEinsatzleitung(einsatzId, benutzerId),
    onSuccess: (liste) => {
      qc.setQueryData(einsatzKeys.mitglieder(einsatzId), liste);
      setZiel(undefined);
    },
    // Ein 409 heißt meist: ein anderer Admin war schneller. Die Liste neu holen, damit der
    // Hinweis verschwindet, wenn es wieder eine aktive Einsatzleitung gibt.
    onError: () => void qc.invalidateQueries({ queryKey: einsatzKeys.mitglieder(einsatzId) }),
  });

  return (
    <Alert
      type="warning"
      showIcon
      title="Dieser Einsatz hat keine aktive Einsatzleitung"
      description={
        <Stapel abstand="xs" ausrichten="start">
          <span>
            Niemand Aktives darf mehr {FEHLENDES_RECHT}. Ein Admin der Organisation bestimmt eine
            neue Einsatzleitung; das ETB hält es fest.
          </span>
          {/* Mindestbreite an der Hülle, nicht am Feld (Feld-Wächter, Vorbild StichworteTab). */}
          <div style={{ display: 'grid', minWidth: 'var(--lfh-feld-schmal)' }}>
            <Select
              aria-label="Neue Einsatzleitung"
              placeholder="Person wählen"
              loading={benutzerQuery.isLoading}
              options={optionen}
              value={ziel}
              onChange={(wert: number) => {
                bestimmen.reset();
                setZiel(wert);
              }}
            />
          </div>
          <Button
            type="primary"
            disabled={ziel === undefined}
            loading={bestimmen.isPending}
            onClick={() => ziel !== undefined && bestimmen.mutate(ziel)}
          >
            Einsatzleitung bestimmen
          </Button>
          <SpeicherFehler fehler={benutzerQuery.error} titel="Personen nicht ladbar" />
          <SpeicherFehler fehler={bestimmen.error} titel="Einsatzleitung nicht bestimmt" />
        </Stapel>
      }
    />
  );
}
