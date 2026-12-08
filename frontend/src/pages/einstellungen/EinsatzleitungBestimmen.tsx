import { Alert, Button, Form, Input } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { bestimmeEinsatzleitung, ladeEinsatzleitungKandidaten } from '../../api/einsaetze';
import { NOTWEG_GRUND_MAX } from '../../api/eingabegrenzen';
import { einsatzKeys } from '../../api/queryKeys';
import { ErfassungsModal } from '../../components/Erfassung';
import { Select } from '../../components/Select';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { Feld, Stapel, schriftStil, useRollen } from '../../components/instrument';
import { pflicht } from '../../components/pflichtRegel';
import { istZuLang, zeichenGrenze, zeichenRegel } from '../../components/zeichenGrenze';
import { EINSATZ_RECHT, EINSATZ_ROLLE } from '../../einsatz/rollenVokabular';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../../offline/verbindung';
import { SOFORT_ODER_NIE } from '../einsatzdaten/EinsatzAbschlussDialog';

/**
 * Notweg zur Einsatzleitung (LLH-2198, erweitert durch LLH-2283,
 * `docs/superpowers/specs/2026-12-07-hnjmf5cr-notweg-einsatzleitung-design.md`, D9): System-Admin
 * oder Führungskraft der Einsatz-Org bestimmt eine weitere Einsatzleitung, mit Pflicht-Grund.
 * Sichtbar nur, wenn `darfEinsatzleitungBestimmen` gilt (`EinsatzZugriff`): ohne aktive
 * Einsatzleitung als Warnkasten, sonst als Dialog hinter einem Knopf. Die Auswahl kommt aus
 * `…/members/lead-candidates` (D8). Ein ETB-Systemeintrag und das Zugangsprotokoll halten Person
 * und Grund fest (Server).
 *
 * Eine Online-Aktion: ohne Netz gesperrt und nie angehalten (`SOFORT_ODER_NIE`, wie der Abschluss).
 * Ein Eingriff in die Führung soll nicht später still nachlaufen.
 */

/** Name der Rechtestufe (LLH-2281), aus dem Vokabular. */
const VERWALTUNG = EINSATZ_ROLLE.einsatzleitung.name;

/** Hinweis am Grund-Feld (D4): der Grund steht im ETB. */
export const GRUND_HINWEIS =
  'Steht im Einsatztagebuch und ist für alle Mitglieder sichtbar. Keine Angaben zur Gesundheit, etwa ‚nicht erreichbar seit 14:20‘.';

/** Kandidaten und Senden, geteilt von Warnkasten und Dialog. */
function useNotweg(einsatzId: number) {
  const qc = useQueryClient();
  const kandidaten = useQuery({
    queryKey: einsatzKeys.einsatzleitungKandidaten(einsatzId),
    queryFn: () => ladeEinsatzleitungKandidaten(einsatzId),
  });
  const optionen = (kandidaten.data ?? []).map((b) => ({
    value: b.benutzer_id,
    label: b.anzeigename,
  }));
  const bestimmen = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: ({ ziel, grund }: { ziel: number; grund: string }) =>
      bestimmeEinsatzleitung(einsatzId, ziel, grund),
    onSuccess: (liste) => {
      qc.setQueryData(einsatzKeys.mitglieder(einsatzId), liste);
      void qc.invalidateQueries({ queryKey: einsatzKeys.einsatzleitungKandidaten(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    },
    // Ein 409 heißt meist: jemand anderes war schneller. Liste und Auswahl neu holen.
    onError: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.mitglieder(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.einsatzleitungKandidaten(einsatzId) });
    },
  });
  return { kandidaten, optionen, bestimmen };
}

interface Props {
  einsatzId: number;
}

/**
 * Das Recht, das ohne Einsatzverwaltung sicher niemand Aktives mehr trägt: nur dessen Fehlen löst
 * den Warnkasten aus (`EinsatzZugriff`). Geräte oder Abschluss kann eine eigene Rolle weiter tragen
 * (LLH-2282), deshalb nennt der Kasten sie nicht.
 */
const FEHLENDES_RECHT = `„${EINSATZ_RECHT['incident:members']}“`;

/** Warnkasten für einen Einsatz, in dem niemand Aktives mehr den Zugriff verwaltet. */
export default function EinsatzleitungBestimmen({ einsatzId }: Props) {
  const { rollen } = useRollen();
  const [ziel, setZiel] = useState<number>();
  const [grund, setGrund] = useState('');
  const ohneNetz = useOhneVerbindung();
  const { kandidaten, optionen, bestimmen } = useNotweg(einsatzId);
  const bereit =
    ziel !== undefined && grund.trim() !== '' && !istZuLang(grund, NOTWEG_GRUND_MAX) && !ohneNetz;

  return (
    <Alert
      type="warning"
      showIcon
      title={`Dieser Einsatz hat keine aktive ${VERWALTUNG}`}
      description={
        <Stapel abstand="xs" ausrichten="start">
          <span>
            Niemand Aktives darf mehr {FEHLENDES_RECHT}. Ein Admin oder eine Führungskraft der
            Organisation bestimmt eine neue {VERWALTUNG}; das ETB hält es fest.
          </span>
          {/* Mindestbreite an der Hülle, nicht am Feld (Feld-Wächter, Vorbild StichworteTab). */}
          <div style={{ display: 'grid', minWidth: 'var(--lfh-feld-schmal)' }}>
            <Select
              aria-label={`Neue ${VERWALTUNG}`}
              placeholder="Person wählen"
              loading={kandidaten.isLoading}
              options={optionen}
              value={ziel}
              onChange={(wert: number) => {
                bestimmen.reset();
                setZiel(wert);
              }}
            />
          </div>
          <div style={{ display: 'grid', width: '100%', maxWidth: 'var(--lfh-feld-mittel)' }}>
            <Input.TextArea
              aria-label="Grund"
              placeholder="Grund"
              autoSize={{ minRows: 2, maxRows: 4 }}
              count={zeichenGrenze(NOTWEG_GRUND_MAX)}
              value={grund}
              onChange={(e) => {
                bestimmen.reset();
                setGrund(e.target.value);
              }}
            />
            <span style={{ ...schriftStil('meta'), color: rollen.gedaempft }}>{GRUND_HINWEIS}</span>
          </div>
          <Button
            type="primary"
            disabled={!bereit}
            title={ohneNetz ? OHNE_VERBINDUNG_NICHT_AENDERBAR : undefined}
            loading={bestimmen.isPending}
            onClick={() => {
              if (ziel === undefined) return;
              bestimmen.mutate(
                { ziel, grund: grund.trim() },
                {
                  onSuccess: () => {
                    setZiel(undefined);
                    setGrund('');
                  },
                },
              );
            }}
          >
            {VERWALTUNG} bestimmen
          </Button>
          <SpeicherFehler fehler={kandidaten.error} titel="Personen nicht ladbar" />
          <SpeicherFehler fehler={bestimmen.error} titel={`${VERWALTUNG} nicht bestimmt`} />
        </Stapel>
      }
    />
  );
}

interface NotwegWerte {
  ziel?: number;
  grund?: string;
}

/** Dialog „Weitere Einsatzverwaltung bestimmen“, wenn die bisherige nicht erreichbar ist. */
export function WeitereEinsatzleitungDialog({
  einsatzId,
  bisherige,
  onSchliessen,
}: {
  einsatzId: number;
  /** Anzeigenamen derer, die bisher aktiv den Zugriff verwalten. */
  bisherige: readonly string[];
  onSchliessen: () => void;
}) {
  const { rollen } = useRollen();
  const [form] = Form.useForm<NotwegWerte>();
  const ohneNetz = useOhneVerbindung();
  const { kandidaten, optionen, bestimmen } = useNotweg(einsatzId);
  const satz = { ...schriftStil('text'), color: rollen.text, marginTop: 0 };

  return (
    <ErfassungsModal<NotwegWerte>
      offen
      titel={`Weitere ${VERWALTUNG} bestimmen`}
      form={form}
      initialValues={{ grund: '' }}
      erfassenText={`${VERWALTUNG} bestimmen`}
      gesperrt={ohneNetz}
      zusammenfassung={ohneNetz ? OHNE_VERBINDUNG_NICHT_AENDERBAR : undefined}
      laeuft={bestimmen.isPending}
      speicherung={bestimmen}
      speicherFehlerTitel={`${VERWALTUNG} nicht bestimmt`}
      speicherFehlerFallback="Bestimmen fehlgeschlagen"
      onErfassen={async (werte) => {
        if (werte.ziel === undefined) return;
        await bestimmen.mutateAsync({ ziel: werte.ziel, grund: (werte.grund ?? '').trim() });
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <p style={satz}>Nur für den Notfall, wenn die {VERWALTUNG} nicht erreichbar ist.</p>
      <p style={satz}>
        {`Bisherige ${VERWALTUNG}: ${bisherige.join(', ')} (bleibt ${VERWALTUNG} und wird benachrichtigt)`}
      </p>
      <Feld label="Person" name="ziel" breite="mittel" rules={[pflicht('Person')]}>
        <Select
          aria-label={`Neue ${VERWALTUNG}`}
          placeholder="Person wählen"
          loading={kandidaten.isLoading}
          options={optionen}
        />
      </Feld>
      <Feld
        label="Grund"
        name="grund"
        extra={GRUND_HINWEIS}
        rules={[pflicht('Grund', { whitespace: true }), zeichenRegel(NOTWEG_GRUND_MAX, 'Grund')]}
      >
        <Input.TextArea
          autoSize={{ minRows: 2, maxRows: 6 }}
          count={zeichenGrenze(NOTWEG_GRUND_MAX)}
        />
      </Feld>
      <p style={{ ...satz, marginBottom: 0 }}>
        Einsatztagebuch und Zugangsprotokoll halten Person und Grund fest.
      </p>
      <SpeicherFehler fehler={kandidaten.error} titel="Personen nicht ladbar" />
    </ErfassungsModal>
  );
}
