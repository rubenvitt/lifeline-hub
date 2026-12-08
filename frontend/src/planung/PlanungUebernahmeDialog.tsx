import { Alert, Button, Flex, Modal, Spin, Typography } from 'antd';
import { MASKE_HAELT_FOKUS } from '../components/maskeHaeltFokus';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { istKonflikt } from '../api/client';
import { listeEinsatzVorlagen } from '../api/einsatzVorlagen';
import { planungUebernahmeVorschau, planungUebernehmen } from '../api/planungen';
import { globalKeys } from '../api/queryKeys';
import type {
  Planung,
  PlanungUebernahmeErgebnis,
  PlanungUebernahmeZiel,
  SchichtplanEntscheidungenEingabe,
} from '../api/types';
import {
  ImportVorschauAnsicht,
  LEERE_WAHL,
  zaehlungMarken,
} from '../abloesung/schichtplan/ImportVorschauAnsicht';
import { FELD_KLASSE, Feldetikett, Stapel, Textstufe, useRollen } from '../components/instrument';
import { Select } from '../components/Select';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { EINSATZART_LABELS } from '../einsatz/einsatzart';
import { abloesungPfad } from '../routing/deeplinks';
import { auswahlWert, vorlageAusWert, vorlagenOptionen } from '../stammdaten/einsatzVorlageModule';
import { applyPlanung } from './planungCache';
import { Marke } from '../components/instrument/Marke';

/** Hülle der Vorlagenauswahl: Feldbreite „mittel“, fluid. */
const VORLAGE_HUELLE = { maxWidth: 'var(--lfh-feld-mittel)' } as const;

/** Das Ziel aus der Wahl im Dialog: immer ein neuer Einsatz, wahlweise mit Vorlage (LLH-2299). */
export function uebernahmeZiel(vorlageId: number | null): PlanungUebernahmeZiel {
  return vorlageId != null ? { art: 'neu', vorlage_id: vorlageId } : { art: 'neu' };
}

/** Was der neue Einsatz von der Planung trägt: Bezeichnung, Einsatzart, Ort. */
export function neuerEinsatzText(planung: Planung): string {
  const k = planung.kopf;
  return [`„${k.bezeichnung}“`, EINSATZART_LABELS[k.einsatzart], k.ort].filter(Boolean).join(' · ');
}

/**
 * „In Einsatz übernehmen“ (LLH-1587, Spec `vorplanung`, „Übernahme in einen Einsatz“): Vorlage,
 * Vorschau, Ergebnis. Ziel ist immer ein neuer Einsatz (Bezeichnung, Einsatzart und Ort der
 * Planung, wahlweise mit Einsatz-Vorlage; er beginnt mit der Übernahme, die übernehmende Person
 * leitet ihn). In einen laufenden Einsatz geht eine Planung nicht (LLH-2299, Entscheidung Ruben
 * 08.12.2026): dort kommt sie nur bewusst über die Mappe und „Schichtplan einlesen“ an. Die
 * Vorschau rechnet der Server mit demselben Kern wie „Schichtplan einlesen“ und schreibt nichts;
 * jede Wahl fragt sie neu ab. Danach ist die Planung schreibgeschützt.
 *
 * „Übernehmen“ schickt den Stand der Planung aus der Vorschau mit (LLH-1610). Hat jemand die
 * Planung seitdem geändert, lehnt der Server ab (409); der Dialog holt dann die Vorschau mit
 * demselben Ziel und derselben Wahl neu und sagt, dass sich die Planung geändert hat.
 */
export default function PlanungUebernahmeDialog({
  planung,
  onClose,
}: {
  planung: Planung;
  onClose: () => void;
}) {
  const planungId = planung.kopf.id;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { token } = useRollen();
  const grundId = useId();
  const vorlageFeldId = useId();
  const [vorlageId, setVorlageId] = useState<number | null>(null);
  const [wahl, setWahl] = useState<SchichtplanEntscheidungenEingabe>(LEERE_WAHL);
  const [ergebnis, setErgebnis] = useState<PlanungUebernahmeErgebnis | null>(null);

  const { data: vorlagen = [] } = useQuery({
    queryKey: globalKeys.einsatzVorlagen(),
    queryFn: listeEinsatzVorlagen,
  });

  const vorschauMut = useMutation({
    mutationFn: (v: { ziel: PlanungUebernahmeZiel; wahl: SchichtplanEntscheidungenEingabe }) =>
      planungUebernahmeVorschau(planungId, { ziel: v.ziel, entscheidungen: v.wahl }),
  });
  const { mutate: requestVorschau } = vorschauMut;
  const uebernehmenMut = useMutation({
    mutationFn: (v: {
      ziel: PlanungUebernahmeZiel;
      wahl: SchichtplanEntscheidungenEingabe;
      stand: number;
    }) => planungUebernehmen(planungId, { ziel: v.ziel, entscheidungen: v.wahl, stand: v.stand }),
    onSuccess: (r) => {
      applyPlanung(qc, r.planung);
      void qc.invalidateQueries({ queryKey: globalKeys.planungen(), exact: true });
      void qc.invalidateQueries({ queryKey: globalKeys.einsaetze() });
      setErgebnis(r);
    },
    // Die Planung hat sich seit der Vorschau geändert: dieselbe Frage neu stellen.
    onError: (e, v) => {
      if (istKonflikt(e)) requestVorschau({ ziel: v.ziel, wahl: v.wahl });
    },
  });
  // Nur wenn die neu geholte Vorschau steht: ein anderer 409 (schon übernommen, Einsatz
  // abgeschlossen) scheitert auch in der Vorschau und behält seinen eigenen Text.
  const standGeaendert = istKonflikt(uebernehmenMut.error) && vorschauMut.isSuccess;

  // Beim Öffnen gilt „Neuer Einsatz“ ohne Vorlage: die Vorschau steht gleich da.
  useEffect(() => {
    requestVorschau({ ziel: { art: 'neu' }, wahl: LEERE_WAHL });
  }, [requestVorschau]);

  /** Andere Vorlage: die Wahl gilt nur für ein Ziel, die Vorschau kommt neu. */
  const changeVorlage = (vorlage: number | null) => {
    // Eine laufende Übernahme schreibt weiter; ihr Stand darf nicht verloren gehen.
    if (uebernehmenMut.isPending) return;
    setVorlageId(vorlage);
    setWahl(LEERE_WAHL);
    uebernehmenMut.reset();
    requestVorschau({ ziel: uebernahmeZiel(vorlage), wahl: LEERE_WAHL });
  };
  const ziel = uebernahmeZiel(vorlageId);
  const changeWahl = (neu: SchichtplanEntscheidungenEingabe) => {
    setWahl(neu);
    uebernehmenMut.reset();
    requestVorschau({ ziel, wahl: neu });
  };

  const vorschau = vorschauMut.data ?? null;
  const laeuft = vorschauMut.isPending || uebernehmenMut.isPending;
  const sperrGrund = vorschau != null && !vorschau.uebernehmbar ? 'Fehler in der Planung' : null;
  const close = () => {
    if (!uebernehmenMut.isPending) onClose();
  };

  const fuss = ergebnis ? (
    <Flex gap={token.marginSM} justify="end" wrap>
      <Button onClick={close}>Schließen</Button>
      <Button
        type="primary"
        onClick={() => void navigate(abloesungPfad(ergebnis.einsatz_id, { ansicht: 'plan' }))}
      >
        Zum Schichtplan des Einsatzes
      </Button>
    </Flex>
  ) : (
    <Flex gap={token.marginSM} justify="end" align="center" wrap>
      {sperrGrund != null && (
        <Typography.Text type="secondary" id={grundId} data-lfh="uebernahme-gesperrt">
          {sperrGrund}
        </Typography.Text>
      )}
      <Button onClick={close} disabled={uebernehmenMut.isPending}>
        Abbrechen
      </Button>
      <Button
        type="primary"
        disabled={vorschau == null || sperrGrund != null || vorschauMut.isPending}
        loading={uebernehmenMut.isPending}
        aria-describedby={sperrGrund != null ? grundId : undefined}
        onClick={() => vorschau && uebernehmenMut.mutate({ ziel, wahl, stand: vorschau.stand })}
      >
        Übernehmen
      </Button>
    </Flex>
  );

  const nummer = ergebnis?.planung.kopf.uebernahme?.einsatznummer;
  return (
    <Modal
      open
      title="In Einsatz übernehmen"
      onCancel={close}
      footer={fuss}
      width={760}
      destroyOnHidden
      mask={{ closable: false }}
      wrapProps={MASKE_HAELT_FOKUS}
      closable={!uebernehmenMut.isPending}
    >
      <div data-lfh="planung-uebernahme">
        {ergebnis ? (
          <div data-lfh="uebernahme-ergebnis">
            <Stapel abstand="sm">
              <Typography.Text strong>
                Einsatz angelegt, Plan übernommen
                {nummer != null ? ` · ${nummer}` : ''}
              </Typography.Text>
              <Stapel richtung="zeile" umbruch abstand="xs">
                {zaehlungMarken(ergebnis.zaehlung).map((m) => (
                  <Marke key={m}>{m}</Marke>
                ))}
              </Stapel>
              <Textstufe ton="gedaempft">Die Planung ist jetzt schreibgeschützt.</Textstufe>
            </Stapel>
          </div>
        ) : (
          <Stapel abstand="md">
            <Textstufe ton="gedaempft">Danach ist die Planung schreibgeschützt.</Textstufe>
            <Stapel abstand="xs">
              <Feldetikett>Neuer Einsatz</Feldetikett>
              <Typography.Text data-lfh="uebernahme-neu-hinweis">
                {neuerEinsatzText(planung)}
              </Typography.Text>
            </Stapel>
            <Stapel abstand="xs">
              <Feldetikett als="label" htmlFor={vorlageFeldId}>
                Einsatz-Vorlage
              </Feldetikett>
              {/* Die Hülle trägt die Breite (`frontend/AGENTS.md`, Bausteine, `Feld`). */}
              <div className={FELD_KLASSE} style={VORLAGE_HUELLE}>
                <Select<number>
                  id={vorlageFeldId}
                  value={auswahlWert(vorlageId)}
                  onChange={(w) => changeVorlage(vorlageAusWert(w))}
                  disabled={laeuft}
                  options={vorlagenOptionen(vorlagen, 'Ohne Vorlage')}
                />
              </div>
            </Stapel>
            <SpeicherFehler fehler={vorschauMut.error} titel="Keine Vorschau" />
            {standGeaendert ? (
              <Alert
                type="warning"
                showIcon
                title="Planung geändert, Vorschau neu geladen"
                data-lfh="uebernahme-stand-geaendert"
              />
            ) : (
              <SpeicherFehler fehler={uebernehmenMut.error} titel="Nicht übernommen" />
            )}
            {vorschauMut.isPending && vorschau == null && <Spin />}
            {vorschau != null && (
              <Spin spinning={vorschauMut.isPending}>
                <ImportVorschauAnsicht
                  vorschau={vorschau}
                  wahl={wahl}
                  gesperrt={laeuft}
                  onWahl={changeWahl}
                />
              </Spin>
            )}
          </Stapel>
        )}
      </div>
    </Modal>
  );
}
