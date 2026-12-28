import { isNichtGeladen } from '../api/abrufZustand';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, Form, Input, Modal } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { SKIZZE_NAME_MAX } from '../api/eingabegrenzen';
import { listeEinsaetze } from '../api/einsaetze';
import { listPlanungen } from '../api/planungen';
import { globalKeys } from '../api/queryKeys';
import {
  aendereSkizze,
  legeSkizzeAn,
  listSkizzen,
  loescheSkizze,
  uebernehmeSkizzeInEinsatz,
  uebernehmeSkizzeInPlanung,
} from '../api/skizzen';
import type { Skizze } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { darfImEinsatzSchreiben, darfPlanen } from '../einsatz/schreibrecht';
import { ErfassungsModal } from '../components/Erfassung';
import { Feld, Textstufe, useRollen } from '../components/instrument';
import { MenueAusloeser, type MenueEintrag } from '../components/MenueAusloeser';
import { pflicht } from '../components/pflichtRegel';
import { Select } from '../components/Select';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { KlappPaneel } from '../pages/lagekarte/KlappPaneel';
import { ebenenZeileStil } from '../pages/lagekarte/leistenTeile';
import {
  entwurfAlsAblage,
  entwurfIstLeer,
  LEERER_ENTWURF,
  type SkizzenEntwurf,
} from '../pages/lagekarte/zeichnungsAblage';
import { kartePfad, lagekartePfad, planungKartePfad, skizzePfad } from '../routing/deeplinks';

/** Anzahl der Zeichnungen einer Skizze, kurz: „2 Zonen · 1 Zeichen“. */
export function skizzenInhalt(s: Pick<Skizze, 'zone_count' | 'symbol_count'>): string {
  const teile: string[] = [];
  if (s.zone_count > 0) teile.push(`${s.zone_count} ${s.zone_count === 1 ? 'Zone' : 'Zonen'}`);
  if (s.symbol_count > 0) teile.push(`${s.symbol_count} Zeichen`);
  return teile.length ? teile.join(' · ') : 'Leer';
}

/**
 * Abschnitt „Skizzen“ in der Leiste der Karte ohne Einsatz (LLH-2583): eigene und geteilte,
 * zuletzt geänderte zuerst; ein Eintrag öffnet die Skizze.
 */
export function SkizzenAbschnitt() {
  const { token, rollen } = useRollen();
  const [offen, setOffen] = useState(true);
  const query = useQuery({ queryKey: globalKeys.skizzen(), queryFn: listSkizzen });
  const skizzen = query.data ?? [];
  return (
    <KlappPaneel
      titel="Skizzen"
      kennung="skizzen"
      meta={query.data ? String(skizzen.length) : undefined}
      offen={offen}
      onUmschalten={() => setOffen((o) => !o)}
      polster={false}
    >
      {isNichtGeladen(query) ? (
        <div style={{ padding: `${token.paddingSM}px ${token.padding}px` }}>
          <Textstufe stufe="textKlein" ton="gedaempft">
            Skizzen nicht geladen
          </Textstufe>
        </div>
      ) : query.data && skizzen.length === 0 ? (
        <div style={{ padding: `${token.paddingSM}px ${token.padding}px` }}>
          <Textstufe stufe="textKlein" ton="gedaempft">
            Keine Skizzen
          </Textstufe>
        </div>
      ) : (
        <ul data-lfh="skizzen-liste" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {skizzen.map((s) => (
            <li key={s.id}>
              <Link
                to={skizzePfad(s.id)}
                style={{
                  ...ebenenZeileStil(token),
                  color: rollen.text,
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {s.name}
                </span>
                <span style={{ whiteSpace: 'nowrap' }}>
                  <Textstufe stufe="textKlein" ton="gedaempft">
                    {[s.shared ? 'Geteilt' : null, s.is_own ? null : s.created_by_name]
                      .filter(Boolean)
                      .join(' · ') || skizzenInhalt(s)}
                  </Textstufe>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </KlappPaneel>
  );
}

interface NameWerte {
  name: string;
}

/**
 * „Ablegen“ und „Verwerfen“ des Entwurfs an `/karte` (LLH-2583): Knöpfe für den Seitenkopf und
 * ihre Dialoge. Abgelegt öffnet die neue Skizze, der Entwurf ist danach leer. Solange etwas
 * gezeichnet und nicht abgelegt ist, fragt der Browser beim Schließen oder Neuladen nach.
 */
export function useEntwurfAblegen(entwurf: SkizzenEntwurf): {
  aktionen: ReactNode;
  dialoge: ReactNode;
} {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [form] = Form.useForm<NameWerte>();
  const [ablegenOffen, setAblegenOffen] = useState(false);
  const [verwerfenOffen, setVerwerfenOffen] = useState(false);
  const leer = entwurfIstLeer(entwurf);

  useEffect(() => {
    if (leer) return;
    const warne = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warne);
    return () => window.removeEventListener('beforeunload', warne);
  }, [leer]);

  const ablegen = useMutation({
    mutationFn: (w: NameWerte) => legeSkizzeAn(entwurfAlsAblage(w.name.trim(), entwurf)),
    onSuccess: (s) => {
      qc.setQueryData(globalKeys.skizzeEntwurf(), LEERER_ENTWURF);
      qc.setQueryData(globalKeys.skizze(s.id), s);
      void qc.invalidateQueries({ queryKey: globalKeys.skizzen(), exact: true });
    },
  });

  const aktionen = leer ? null : (
    <>
      <Button onClick={() => setVerwerfenOffen(true)}>Verwerfen</Button>
      <Button
        type="primary"
        onClick={() => {
          ablegen.reset();
          setAblegenOffen(true);
        }}
      >
        Ablegen
      </Button>
    </>
  );

  const dialoge = (
    <>
      <ErfassungsModal<NameWerte>
        offen={ablegenOffen}
        titel="Ablegen"
        form={form}
        erfassenText="Ablegen"
        laeuft={ablegen.isPending}
        speicherung={ablegen}
        speicherFehlerTitel="Skizze nicht abgelegt"
        initialValues={{ name: '' }}
        onErfassen={async (w) => {
          const s = await ablegen.mutateAsync(w);
          void navigate(skizzePfad(s.id));
        }}
        onFertig={() => setAblegenOffen(false)}
        onAbbrechen={() => setAblegenOffen(false)}
      >
        <Feld<NameWerte> label="Name" name="name" rules={[pflicht('Name', { whitespace: true })]}>
          <Input maxLength={SKIZZE_NAME_MAX} autoFocus />
        </Feld>
      </ErfassungsModal>
      <Modal
        open={verwerfenOffen}
        title="Entwurf verwerfen?"
        okText="Verwerfen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true }}
        onOk={() => {
          qc.setQueryData(globalKeys.skizzeEntwurf(), LEERER_ENTWURF);
          setVerwerfenOffen(false);
        }}
        onCancel={() => setVerwerfenOffen(false)}
        destroyOnHidden
      >
        <p style={{ margin: 0 }}>{skizzenInhalt(entwurfZahlen(entwurf))}</p>
      </Modal>
    </>
  );

  return { aktionen, dialoge };
}

function entwurfZahlen(e: SkizzenEntwurf) {
  return { zone_count: e.zonen.length, symbol_count: e.zeichen.length };
}

type MenueKey = 'umbenennen' | 'teilen' | 'einsatz' | 'planung' | 'loeschen';
type Dialog = 'umbenennen' | 'einsatz' | 'planung' | 'loeschen' | null;

/**
 * Menü einer geöffneten Skizze (LLH-2583): Umbenennen und Teilen nur für den Ersteller, Übernehmen
 * in einen laufenden Einsatz oder eine Planung für alle, die sie lesen, Löschen nach `can_delete`.
 */
export function useSkizzenMenue(skizze: Skizze): { aktionen: ReactNode; dialoge: ReactNode } {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { benutzer } = useAuth();
  const [dialog, setDialog] = useState<Dialog>(null);
  const leer = skizze.zone_count + skizze.symbol_count === 0;
  const schliessen = () => setDialog(null);

  const aendern = useMutation({
    mutationFn: (patch: { name?: string; shared?: boolean }) => aendereSkizze(skizze.id, patch),
    onSuccess: (s) => {
      qc.setQueryData(globalKeys.skizze(s.id), s);
      void qc.invalidateQueries({ queryKey: globalKeys.skizzen(), exact: true });
    },
  });
  const loeschen = useMutation({
    mutationFn: () => loescheSkizze(skizze.id),
    onSuccess: () => {
      qc.removeQueries({ queryKey: globalKeys.skizze(skizze.id) });
      void qc.invalidateQueries({ queryKey: globalKeys.skizzen(), exact: true });
      void navigate(kartePfad());
    },
  });

  const eintraege: MenueEintrag<MenueKey>[] = [
    ...(skizze.is_own
      ? [
          { key: 'umbenennen' as const, label: 'Umbenennen' },
          {
            key: 'teilen' as const,
            label: skizze.shared ? 'Nicht mehr teilen' : 'Für die Organisation teilen',
          },
        ]
      : []),
    {
      key: 'einsatz',
      label: 'In Einsatz übernehmen',
      ...(leer ? { gesperrt: true as const } : {}),
    },
    ...(darfPlanen(benutzer)
      ? [
          {
            key: 'planung' as const,
            label: 'In Planung übernehmen',
            ...(leer ? { gesperrt: true as const } : {}),
          },
        ]
      : []),
    ...(skizze.can_delete
      ? [{ key: 'loeschen' as const, label: 'Skizze löschen', gefahr: true as const }]
      : []),
  ];

  const aktionen = (
    <MenueAusloeser<MenueKey>
      eintraege={eintraege}
      zugaenglicherName={`Aktionen zu ${skizze.name}`}
      laeuft={aendern.isPending || loeschen.isPending}
      onWahl={(key) => {
        if (key === 'teilen') {
          aendern.reset();
          aendern.mutate({ shared: !skizze.shared });
          return;
        }
        if (key === 'loeschen') loeschen.reset();
        if (key === 'umbenennen') aendern.reset();
        setDialog(key);
      }}
    />
  );

  const dialoge = (
    <>
      {aendern.error != null && dialog == null && (
        <SpeicherFehler fehler={aendern.error} titel="Skizze nicht geändert" />
      )}
      {dialog === 'umbenennen' && (
        <UmbenennenDialog
          skizze={skizze}
          speicherung={aendern}
          onSpeichern={(name) => aendern.mutateAsync({ name })}
          onClose={schliessen}
        />
      )}
      {dialog === 'einsatz' && <InEinsatzDialog skizze={skizze} onClose={schliessen} />}
      {dialog === 'planung' && <InPlanungDialog skizze={skizze} onClose={schliessen} />}
      <Modal
        open={dialog === 'loeschen'}
        title={`${skizze.name} löschen?`}
        okText="Skizze löschen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: loeschen.isPending }}
        onOk={() => loeschen.mutate()}
        onCancel={schliessen}
        destroyOnHidden
      >
        <p style={{ margin: 0 }}>{skizzenInhalt(skizze)}</p>
        {loeschen.error != null && (
          <SpeicherFehler fehler={loeschen.error} titel="Skizze nicht gelöscht" />
        )}
      </Modal>
    </>
  );

  return { aktionen, dialoge };
}

function UmbenennenDialog({
  skizze,
  speicherung,
  onSpeichern,
  onClose,
}: {
  skizze: Skizze;
  speicherung: { isPending: boolean; error: unknown; reset: () => void };
  onSpeichern: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [form] = Form.useForm<NameWerte>();
  return (
    <ErfassungsModal<NameWerte>
      offen
      titel={`${skizze.name} umbenennen`}
      form={form}
      erfassenText="Speichern"
      laeuft={speicherung.isPending}
      speicherung={speicherung}
      speicherFehlerTitel="Skizze nicht umbenannt"
      initialValues={{ name: skizze.name }}
      onErfassen={async (w) => {
        await onSpeichern(w.name.trim());
      }}
      onFertig={onClose}
      onAbbrechen={onClose}
    >
      <Feld<NameWerte> label="Name" name="name" rules={[pflicht('Name', { whitespace: true })]}>
        <Input maxLength={SKIZZE_NAME_MAX} autoFocus />
      </Feld>
    </ErfassungsModal>
  );
}

interface ZielWerte {
  ziel: number | null;
}

/** In einen laufenden Einsatz, in dem das Konto die Lagekarte schreiben darf; danach die Lagekarte. */
function InEinsatzDialog({ skizze, onClose }: { skizze: Skizze; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [form] = Form.useForm<ZielWerte>();
  const einsaetze = useQuery({ queryKey: globalKeys.einsaetze(), queryFn: listeEinsaetze });
  const optionen = (einsaetze.data ?? [])
    .filter((e) => e.status === 'aktiv' && darfImEinsatzSchreiben(e, 'lagekarte'))
    .map((e) => ({ value: e.id, label: e.bezeichnung }));
  const uebernahme = useMutation({
    mutationFn: (einsatzId: number) => uebernehmeSkizzeInEinsatz(einsatzId, skizze.id),
  });
  return (
    <ErfassungsModal<ZielWerte>
      offen
      titel={`${skizze.name} in Einsatz übernehmen`}
      form={form}
      erfassenText="Übernehmen"
      laeuft={uebernahme.isPending}
      speicherung={uebernahme}
      speicherFehlerTitel="Skizze nicht übernommen"
      initialValues={{ ziel: null }}
      onErfassen={async (w) => {
        if (w.ziel == null) return;
        await uebernahme.mutateAsync(w.ziel);
        void qc.invalidateQueries({ queryKey: globalKeys.einsaetze(), exact: true });
        void navigate(lagekartePfad(w.ziel));
      }}
      onFertig={onClose}
      onAbbrechen={onClose}
    >
      <Feld<ZielWerte> label="Einsatz" name="ziel" rules={[pflicht('Einsatz')]}>
        <Select
          options={optionen}
          loading={einsaetze.isPending}
          notFoundContent={einsaetze.isPending ? undefined : 'Kein laufender Einsatz'}
        />
      </Feld>
    </ErfassungsModal>
  );
}

/** In eine offene Planung (nicht übernommen); danach die Karte der Planung. */
function InPlanungDialog({ skizze, onClose }: { skizze: Skizze; onClose: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form] = Form.useForm<ZielWerte>();
  const planungen = useQuery({ queryKey: globalKeys.planungen(), queryFn: listPlanungen });
  const optionen = (planungen.data ?? [])
    .filter((p) => p.uebernahme == null)
    .map((p) => ({ value: p.id, label: p.bezeichnung }));
  const uebernahme = useMutation({
    mutationFn: (planungId: number) => uebernehmeSkizzeInPlanung(planungId, skizze.id),
    onSuccess: (_e, planungId) => {
      void qc.invalidateQueries({ queryKey: globalKeys.planung(planungId) });
    },
  });
  return (
    <ErfassungsModal<ZielWerte>
      offen
      titel={`${skizze.name} in Planung übernehmen`}
      form={form}
      erfassenText="Übernehmen"
      laeuft={uebernahme.isPending}
      speicherung={uebernahme}
      speicherFehlerTitel="Skizze nicht übernommen"
      initialValues={{ ziel: null }}
      onErfassen={async (w) => {
        if (w.ziel == null) return;
        await uebernahme.mutateAsync(w.ziel);
        void navigate(planungKartePfad(w.ziel));
      }}
      onFertig={onClose}
      onAbbrechen={onClose}
    >
      <Feld<ZielWerte> label="Planung" name="ziel" rules={[pflicht('Planung')]}>
        <Select
          options={optionen}
          loading={planungen.isPending}
          notFoundContent={planungen.isPending ? undefined : 'Keine offene Planung'}
        />
      </Feld>
    </ErfassungsModal>
  );
}
