import { App, Button, Modal, Popconfirm } from 'antd';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { globalKeys } from '../api/queryKeys';
import {
  listeEinsatzvorschlaege,
  verknuepfeEinsatzvorschlag,
  verwirfEinsatzvorschlag,
} from '../api/einsatzvorschlaege';
import { ApiError } from '../api/client';
import type { EinsatzAnzeige, Einsatzvorschlag } from '../api/types';
import {
  Knopfreihe,
  Marke,
  MetaZeile,
  Paneel,
  PaneelZeile,
  PaneelZustand,
  Stapel,
  Textstufe,
  useRollen,
} from '../components/instrument';
import { Select } from '../components/Select';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { ZeilenFehler, SpeicherFehler } from '../components/SpeicherHinweis';
import { useZeilenFehler } from '../components/useZeilenFehler';
import { amHubAdresse, amHubText, quelleText, vorschlagTitel } from './einsatzvorschlagText';
import { RueckmeldungenZeile } from './DiveraZahlen';

const TITEL = 'Einsatzvorschläge';

/**
 * Offene Einsatzvorschläge aus Alarmmeldungen und zugesagten Veranstaltungen über den Kacheln auf
 * „Einsätze“ (LLH-1192, ADR-0198); eine Veranstaltung zeigt ihren Zeitraum statt der Alarmzeit. Das Band steht nur, solange es offene gibt, und nur für Anlegeberechtigte (der
 * Server antwortet allen anderen mit 404). „Einsatz anlegen“ öffnet den Anlegedialog der Seite
 * vorbelegt (`onAnnehmen`), „Verknüpfen …“ hängt den Alarm an einen laufenden Einsatz,
 * „Verwerfen“ fragt nach, denn der Server kennt keinen Rückweg. Ein 409 (inzwischen entschieden,
 * beendet oder abgelaufen) holt den Stand; die Zeile fällt dann weg. Am gekoppelten ELW kommen
 * die Alarme am Hub an (LLH-1679, ADR-0202): Die erste Zeile nennt dann die Zahl dort, mit
 * „Am Hub öffnen“.
 */
export default function EinsatzvorschlagBand({
  aktive,
  onAnnehmen,
  onAnsehen,
}: {
  /** Laufende Einsätze der Org, Ziel von „Verknüpfen“. */
  aktive: readonly EinsatzAnzeige[];
  onAnnehmen: (v: Einsatzvorschlag) => void;
  onAnsehen: (id: number) => void;
}) {
  const { token } = useRollen();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: globalKeys.einsatzvorschlaege(),
    queryFn: listeEinsatzvorschlaege,
  });
  const vorschlaege = query.data?.items;
  // Ein Spiegel nimmt die Verknüpfung als Antrag an den Führer, solange sein Abgleich läuft
  // (LLH-1679, ADR-0202).
  const verknuepfbar = aktive.filter((e) => !e.spiegel?.beendet && !e.spiegel?.archiv_bis);
  const neuAbfragen = () => qc.invalidateQueries({ queryKey: globalKeys.einsatzvorschlaege() });

  const zeilenFehler = useZeilenFehler<number>();
  const verwerfen = useMutation({
    mutationFn: (id: number) => verwirfEinsatzvorschlag(id),
    onMutate: (id) => zeilenFehler.beginne(id),
    onSuccess: () => {
      void neuAbfragen();
      message.success('Einsatzvorschlag verworfen');
    },
    onError: (e, id) => {
      zeilenFehler.melde(id, e, 'Verwerfen fehlgeschlagen');
      if (e instanceof ApiError && e.status === 409) void neuAbfragen();
    },
  });

  const [verknuepfenFuer, setVerknuepfenFuer] = useState<Einsatzvorschlag | null>(null);
  const [ziel, setZiel] = useState<number | null>(null);
  const verknuepfen = useMutation({
    mutationFn: (v: { id: number; einsatzId: number }) =>
      verknuepfeEinsatzvorschlag(v.id, v.einsatzId),
    onSuccess: (_d, v) => {
      void neuAbfragen();
      setVerknuepfenFuer(null);
      const einsatz = verknuepfbar.find((e) => e.id === v.einsatzId);
      const text = einsatz ? `Mit „${einsatz.bezeichnung}“ verknüpft` : 'Verknüpft';
      message.success(einsatz?.spiegel ? `${text} · Eintrag ausstehend` : text);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) void neuAbfragen();
    },
  });
  const oeffneVerknuepfen = (v: Einsatzvorschlag) => {
    verknuepfen.reset();
    setZiel(verknuepfbar.length === 1 ? verknuepfbar[0].id : null);
    setVerknuepfenFuer(v);
  };

  if (!vorschlaege) {
    // 404: kein Anlegerecht (oder älterer Server): kein Band, kein Fehlerbild.
    if (!query.isError || (query.error instanceof ApiError && query.error.status === 404))
      return null;
    return (
      <Paneel titel={TITEL} style={{ marginBottom: token.margin }}>
        <PaneelZustand
          zustand="fehler"
          titel={TITEL}
          leerText=""
          onNeuladen={() => void query.refetch()}
        >
          {null}
        </PaneelZustand>
      </Paneel>
    );
  }
  const amHub = query.data?.am_hub;
  const hubOffen = amHub?.offen ?? 0;
  if (vorschlaege.length === 0 && hubOffen === 0) return null;
  const hubAdresse = amHubAdresse(amHub?.adresse);

  return (
    <div data-lfh="einsatzvorschlag-band">
      <Paneel
        titel={TITEL}
        meta={vorschlaege.length + hubOffen}
        style={{ marginBottom: token.margin }}
      >
        {amHub && hubOffen > 0 && (
          <PaneelZeile>
            <div data-lfh="einsatzvorschlag-am-hub">
              <Stapel abstand="xs">
                <Textstufe als="span" stufe="kartentitel">
                  {amHubText(hubOffen, amHub.name)}
                </Textstufe>
                {hubAdresse && (
                  <Knopfreihe aria-label={`Einsatzvorschläge am Hub ${amHub.name}`}>
                    <Button href={hubAdresse} target="_blank" rel="noopener noreferrer">
                      Am Hub öffnen
                    </Button>
                  </Knopfreihe>
                )}
              </Stapel>
            </div>
          </PaneelZeile>
        )}
        {vorschlaege.map((v) => {
          const grund = zeilenFehler.grund(v.id);
          const titel = vorschlagTitel(v);
          return (
            <PaneelZeile key={v.id}>
              <div data-lfh="einsatzvorschlag-zeile">
                <Stapel abstand="xs">
                  <MetaZeile>
                    <MetaZeile.Teil mono>
                      {v.veranstaltung ? (
                        <>
                          <ZeitAnzeige wert={v.veranstaltung.beginn_at} rolle="kurz" />
                          {' – '}
                          <ZeitAnzeige wert={v.veranstaltung.ende_at} rolle="kurz" />
                        </>
                      ) : (
                        <ZeitAnzeige wert={v.alarmiert_at ?? v.created_at} rolle="kurz" />
                      )}
                    </MetaZeile.Teil>
                    <MetaZeile.Teil>{quelleText(v)}</MetaZeile.Teil>
                    {v.einsatznummer && (
                      <MetaZeile.Teil mono>{`Nr. ${v.einsatznummer}`}</MetaZeile.Teil>
                    )}
                    {!v.veranstaltung && v.message_count > 1 && (
                      <MetaZeile.Teil mono>{`${v.message_count} Meldungen`}</MetaZeile.Teil>
                    )}
                  </MetaZeile>
                  <span
                    style={{
                      display: 'inline-flex',
                      gap: token.marginXS,
                      alignItems: 'center',
                      flexWrap: 'wrap',
                    }}
                  >
                    <Textstufe als="span" stufe="kartentitel">
                      {titel}
                    </Textstufe>
                    {v.is_test && <Marke>Probe</Marke>}
                    {v.hint_earlier && <Marke>wie eine frühere Meldung</Marke>}
                    {v.similar_id != null && <Marke>möglicherweise derselbe Alarm</Marke>}
                  </span>
                  {v.ort_zeile && <Textstufe als="div">{v.ort_zeile}</Textstufe>}
                  {v.rueckmeldungen && <RueckmeldungenZeile r={v.rueckmeldungen} />}
                  {grund && <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />}
                  <Knopfreihe aria-label={`Einsatzvorschlag ${titel}`}>
                    <Button type="primary" onClick={() => onAnnehmen(v)}>
                      Einsatz anlegen
                    </Button>
                    <Button
                      disabled={verknuepfbar.length === 0}
                      onClick={() => oeffneVerknuepfen(v)}
                    >
                      Verknüpfen …
                    </Button>
                    <Button onClick={() => onAnsehen(v.id)}>Ansehen</Button>
                    <Popconfirm
                      title="Einsatzvorschlag verwerfen?"
                      description="Er lässt sich danach nicht mehr übernehmen."
                      okText="Verwerfen"
                      cancelText="Abbrechen"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => verwerfen.mutate(v.id)}
                    >
                      <Button danger loading={verwerfen.isPending && verwerfen.variables === v.id}>
                        Verwerfen
                      </Button>
                    </Popconfirm>
                  </Knopfreihe>
                </Stapel>
              </div>
            </PaneelZeile>
          );
        })}
      </Paneel>

      <Modal
        open={verknuepfenFuer != null}
        title={verknuepfenFuer ? `${vorschlagTitel(verknuepfenFuer)} verknüpfen` : undefined}
        okText="Verknüpfen"
        cancelText="Abbrechen"
        okButtonProps={{ disabled: ziel == null, loading: verknuepfen.isPending }}
        cancelButtonProps={{ disabled: verknuepfen.isPending }}
        onOk={() =>
          verknuepfenFuer &&
          ziel != null &&
          verknuepfen.mutate({ id: verknuepfenFuer.id, einsatzId: ziel })
        }
        onCancel={() => setVerknuepfenFuer(null)}
        destroyOnHidden
      >
        <Stapel abstand="sm">
          <Select<number>
            aria-label="Laufender Einsatz"
            placeholder="Laufender Einsatz"
            style={{ width: '100%' }}
            value={ziel ?? undefined}
            onChange={(id) => setZiel(id)}
            options={verknuepfbar.map((e) => ({
              value: e.id,
              label: [e.bezeichnung, e.stichwort, e.spiegel?.gegenstelle]
                .filter(Boolean)
                .join(' · '),
            }))}
          />
          <SpeicherFehler
            fehler={verknuepfen.error}
            titel="Nicht verknüpft"
            fallback="Verknüpfen fehlgeschlagen"
          />
        </Stapel>
      </Modal>
    </div>
  );
}
