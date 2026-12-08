import { Alert, Button, Flex, Modal, Spin, Typography } from 'antd';
import { MASKE_HAELT_FOKUS } from '../components/maskeHaeltFokus';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { istKonflikt } from '../api/client';
import { listeEinsaetze } from '../api/einsaetze';
import { useAuth } from '../auth/AuthContext';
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
import {
  FELD_KLASSE,
  Segmentleiste,
  Stapel,
  Textstufe,
  UebungsMarke,
  useRollen,
} from '../components/instrument';
import { Select } from '../components/Select';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { EINSATZART_LABELS, isUebung } from '../einsatz/einsatzart';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { abloesungPfad } from '../routing/deeplinks';
import { auswahlWert, vorlageAusWert, vorlagenOptionen } from '../stammdaten/einsatzVorlageModule';
import { applyPlanung } from './planungCache';
import { Marke } from '../components/instrument/Marke';

type ZielArt = 'neu' | 'einsatz';

const ZIEL_OPTIONEN = [
  { wert: 'neu' as const, label: 'Neuer Einsatz' },
  { wert: 'einsatz' as const, label: 'Laufender Einsatz' },
];

/** Hülle der Auswahl neben der Segmentleiste: wächst mit, darf schrumpfen, bricht ab 14rem um. */
const WAHL_HUELLE = { flex: '1 1 14rem', minWidth: 0 } as const;

/** Das Ziel aus der Wahl im Dialog; ohne gewählten laufenden Einsatz keins. */
export function uebernahmeZiel(
  art: ZielArt,
  vorlageId: number | null,
  einsatzId: number | null,
): PlanungUebernahmeZiel | null {
  if (art === 'neu') return vorlageId != null ? { art, vorlage_id: vorlageId } : { art };
  return einsatzId != null ? { art, einsatz_id: einsatzId } : null;
}

/** Was der neue Einsatz von der Planung trägt: Bezeichnung, Einsatzart, Ort. */
export function neuerEinsatzText(planung: Planung): string {
  const k = planung.kopf;
  return [`„${k.bezeichnung}“`, EINSATZART_LABELS[k.einsatzart], k.ort].filter(Boolean).join(' · ');
}

/**
 * „In Einsatz übernehmen“ (LLH-1587, Spec `vorplanung`, „Übernahme in einen Einsatz“): Ziel,
 * Vorschau, Ergebnis. Ziel ist ein neuer Einsatz (Bezeichnung, Einsatzart und Ort der Planung,
 * wahlweise mit Einsatz-Vorlage; er beginnt mit der Übernahme, die übernehmende Person leitet ihn)
 * oder ein laufender, in dem man schreiben darf. Die Vorschau
 * rechnet der Server mit demselben Kern wie „Schichtplan einlesen“ und schreibt nichts; jede Wahl
 * fragt sie neu ab. Danach ist die Planung schreibgeschützt.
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
  const { benutzer } = useAuth();
  const { token } = useRollen();
  const grundId = useId();
  const [art, setArt] = useState<ZielArt>('neu');
  const [vorlageId, setVorlageId] = useState<number | null>(null);
  const [einsatzId, setEinsatzId] = useState<number | null>(null);
  const [wahl, setWahl] = useState<SchichtplanEntscheidungenEingabe>(LEERE_WAHL);
  const [ergebnis, setErgebnis] = useState<PlanungUebernahmeErgebnis | null>(null);

  const { data: vorlagen = [] } = useQuery({
    queryKey: globalKeys.einsatzVorlagen(),
    queryFn: listeEinsatzVorlagen,
  });
  const { data: einsaetze = [] } = useQuery({
    queryKey: globalKeys.einsaetze(),
    queryFn: listeEinsaetze,
  });
  // Nur Einsätze der eigenen Organisation nehmen eine Planung an (Server 404 sonst).
  const laufende = einsaetze.filter(
    (e) => e.org_id === benutzer?.org_id && darfImEinsatzSchreiben(e, 'abloesung'),
  );

  const vorschauMut = useMutation({
    mutationFn: (v: { ziel: PlanungUebernahmeZiel; wahl: SchichtplanEntscheidungenEingabe }) =>
      planungUebernahmeVorschau(planungId, { ziel: v.ziel, entscheidungen: v.wahl }),
  });
  const { mutate: requestVorschau, reset: resetVorschau } = vorschauMut;
  const uebernehmenMut = useMutation({
    mutationFn: (v: {
      ziel: PlanungUebernahmeZiel;
      wahl: SchichtplanEntscheidungenEingabe;
      stand: number;
    }) => planungUebernehmen(planungId, { ziel: v.ziel, entscheidungen: v.wahl, stand: v.stand }),
    onSuccess: (r) => {
      applyPlanung(qc, r.planung);
      void qc.invalidateQueries({ queryKey: globalKeys.planungen(), exact: true });
      if (r.einsatz_neu) void qc.invalidateQueries({ queryKey: globalKeys.einsaetze() });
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

  /** Neues Ziel: die Wahl gilt nur für ein Ziel, die Vorschau kommt neu. */
  const changeZiel = (a: ZielArt, vorlage: number | null, einsatz: number | null) => {
    // Eine laufende Übernahme schreibt weiter; ihr Stand darf nicht verloren gehen.
    if (uebernehmenMut.isPending) return;
    setArt(a);
    setVorlageId(vorlage);
    setEinsatzId(einsatz);
    setWahl(LEERE_WAHL);
    uebernehmenMut.reset();
    const ziel = uebernahmeZiel(a, vorlage, einsatz);
    if (ziel) requestVorschau({ ziel, wahl: LEERE_WAHL });
    else resetVorschau();
  };
  const ziel = uebernahmeZiel(art, vorlageId, einsatzId);
  const changeWahl = (neu: SchichtplanEntscheidungenEingabe) => {
    if (!ziel) return;
    setWahl(neu);
    uebernehmenMut.reset();
    requestVorschau({ ziel, wahl: neu });
  };

  const vorschau = vorschauMut.data ?? null;
  const laeuft = vorschauMut.isPending || uebernehmenMut.isPending;
  const sperrGrund =
    ziel == null
      ? 'Einsatz wählen'
      : vorschau == null
        ? null
        : !vorschau.uebernehmbar
          ? 'Fehler in der Planung'
          : art === 'einsatz' && vorschau.zaehlung.aenderungen === 0
            ? 'Keine Änderungen'
            : null;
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
        disabled={ziel == null || vorschau == null || sperrGrund != null || vorschauMut.isPending}
        loading={uebernehmenMut.isPending}
        aria-describedby={sperrGrund != null ? grundId : undefined}
        onClick={() =>
          ziel && vorschau && uebernehmenMut.mutate({ ziel, wahl, stand: vorschau.stand })
        }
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
                {ergebnis.einsatz_neu ? 'Einsatz angelegt, Plan übernommen' : 'Plan übernommen'}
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
            <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
              <Segmentleiste<ZielArt>
                beschriftung="Ziel der Übernahme"
                wert={art}
                optionen={
                  uebernehmenMut.isPending
                    ? ZIEL_OPTIONEN.map((o) => ({ ...o, gesperrt: 'Übernahme läuft' }))
                    : ZIEL_OPTIONEN
                }
                onWechsel={(a) => {
                  // Das aktive Segment meldet sich beim Klick erneut; Wahl und Einsatz bleiben.
                  if (a === art) return;
                  changeZiel(a, a === 'neu' ? vorlageId : null, null);
                }}
                style={{ flex: 'none' }}
              />
              {art === 'neu' ? (
                // Die Hülle trägt Breite und Wachstum (`frontend/AGENTS.md`, Bausteine, `Feld`).
                <div className={FELD_KLASSE} style={WAHL_HUELLE}>
                  <Select<number>
                    aria-label="Einsatz-Vorlage"
                    value={auswahlWert(vorlageId)}
                    onChange={(w) => changeZiel('neu', vorlageAusWert(w), null)}
                    disabled={laeuft}
                    options={vorlagenOptionen(vorlagen, 'Ohne Vorlage')}
                  />
                </div>
              ) : laufende.length === 0 ? (
                <Typography.Text type="secondary" data-lfh="uebernahme-kein-einsatz">
                  Kein laufender Einsatz mit Schreibrecht
                </Typography.Text>
              ) : (
                <div className={FELD_KLASSE} style={WAHL_HUELLE}>
                  <Select<number>
                    aria-label="Laufender Einsatz"
                    // Gesucht wird im Text (`title`): das `label` einer Übung trägt die Marke und ist
                    // kein Text mehr (LLH-1725).
                    showSearch={{ optionFilterProp: 'title' }}
                    placeholder="Einsatz wählen"
                    value={einsatzId ?? undefined}
                    onChange={(id) => changeZiel('einsatz', null, id)}
                    disabled={laeuft}
                    options={laufende.map((e) => {
                      const text = [e.einsatznummer_intern, e.bezeichnung]
                        .filter(Boolean)
                        .join(' · ');
                      // Eine Übung trägt die Übungsmarke (LLH-1725): hier schreibt man Daten in
                      // den gewählten Einsatz, eine Verwechslung landete im falschen.
                      return {
                        value: e.id,
                        title: text,
                        label: isUebung(e) ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: token.marginSM,
                            }}
                          >
                            <UebungsMarke einsatz={e} />
                            {text}
                          </span>
                        ) : (
                          text
                        ),
                      };
                    })}
                  />
                </div>
              )}
            </Stapel>
            {art === 'neu' && (
              <Typography.Text type="secondary" data-lfh="uebernahme-neu-hinweis">
                Neuer Einsatz: {neuerEinsatzText(planung)}
              </Typography.Text>
            )}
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
