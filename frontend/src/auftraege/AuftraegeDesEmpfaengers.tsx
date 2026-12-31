import { Space, Typography, theme } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { ohneStand } from '../api/abrufZustand';
import { listeOffeneAuftraege } from '../api/auftraege';
import { einsatzKeys } from '../api/queryKeys';
import type { Auftrag, ModulFreigaben } from '../api/types';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { Liste, ListenEintrag, ListenEintragMeta } from '../components/Liste';
import { KennungsLink } from '../components/kennungsLink';
import { Augenbraue, Paneel, PaneelZustand } from '../components/instrument';
import { KEINE_BERECHTIGUNG, istKeyFreigegeben } from '../einsatz/modulRegistry';
import { useModulFreigaben } from '../einsatz/useSprungSperre';
import { AUFTRAG_STATUS, StatusBadge } from '../kommunikation';
import { auftraegePfad } from '../routing/deeplinks';
import { parseEmpfaengerFilter } from './empfaengerFilterKern';

const TITEL = 'Aufträge';
const LEER_TEXT = 'Keine offenen Aufträge.';

/** Wie die Liste heißt, auf die der Fuß springt. */
const ALLE_TEXT = {
  Einheit: 'Alle Aufträge dieser Einheit',
  Abschnitt: 'Alle Aufträge dieses Abschnitts',
} as const;

/**
 * Die offenen Aufträge (`offen`, `in_arbeit`) in der Reihenfolge des Blocks: überfällige zuerst,
 * dann zuletzt erteilte, bei Gleichstand die höhere Kennung (wie `offeneAuftraegeJeEinheit`).
 * Rein, für den Test exportiert.
 */
export function offeneAuftraegeSortiert(liste: readonly Auftrag[]): Auftrag[] {
  return liste
    .filter((a) => a.bearbeitungsstatus === 'offen' || a.bearbeitungsstatus === 'in_arbeit')
    .sort((a, b) => {
      if (a.ist_ueberfaellig !== b.ist_ueberfaellig) return a.ist_ueberfaellig ? -1 : 1;
      const zeit = b.erteilt_at.localeCompare(a.erteilt_at);
      return zeit !== 0 ? zeit : b.id - a.id;
    });
}

/**
 * Block „Aufträge“ einer Einheit oder eines Abschnitts (LLH-2411, Regel „Eine Verknüpfung steht
 * an beiden Enden“, `frontend/AGENTS.md`): die offenen Aufträge an diesen Empfänger mit Sprung in
 * den Auftrag, darunter „Alle Aufträge dieser Einheit ›“ auf die gefilterte Auftragsliste.
 *
 * - **Dieselbe Abfrage wie die Zielseite** (`?empf=`): der Serverfilter zählt nur direkte
 *   Empfänger, am Abschnitt also nicht die Aufträge an seine Einheiten. Block und Liste zeigen
 *   dasselbe; der Key ist derselbe wie dort und damit live.
 * - Abgefragt nur mit Freigabe des Moduls Aufträge; ohne steht eine Zeile mit dem Grund (M16).
 * - Keine ändernden Aktionen: einen Auftrag erteilt man auf der Auftragsseite.
 */
export default function AuftraegeDesEmpfaengers({
  einsatzId,
  empf,
  name,
  freigaben,
  eingebettet = false,
}: {
  einsatzId: number;
  /** `einheit:<id>` oder `abschnitt:<id>` (`EmpfaengerFilter`). */
  empf: string;
  name: keyof typeof ALLE_TEXT;
  /** Modulfreigaben aus dem Rahmen-Cache; `undefined`, solange sie laden. */
  freigaben: ModulFreigaben | undefined;
  /**
   * In einem fremden Paneel (Abschnitt-Detail): Überschrift als Augenbraue wie „Zugeordnete
   * Einheiten“ statt eines eigenen Paneels.
   */
  eingebettet?: boolean;
}) {
  const { token } = theme.useToken();
  const frei = istKeyFreigegeben('auftraege', freigaben);
  const { abschnittId, einheitId } = parseEmpfaengerFilter(empf);
  const query = useQuery({
    queryKey: einsatzKeys.auftraegePhase(einsatzId, 'offen', 'alle', empf, ''),
    queryFn: () => listeOffeneAuftraege(einsatzId, { abschnittId, einheitId, suche: '' }),
    enabled: frei,
  });
  const offene = useMemo(() => offeneAuftraegeSortiert(query.data ?? []), [query.data]);

  if (freigaben != null && !frei) {
    return (
      <Typography.Text type="secondary" data-lfh="auftraege-ohne-recht">
        {TITEL} · {KEINE_BERECHTIGUNG}
      </Typography.Text>
    );
  }

  const zustand =
    freigaben == null || query.isLoading
      ? 'laden'
      : ohneStand(query)
        ? 'fehler'
        : offene.length === 0
          ? 'leer'
          : 'daten';
  const meta = zustand === 'daten' ? `${offene.length} offen` : undefined;
  const fuss = (
    <KennungsLink to={auftraegePfad(einsatzId, { empf })}>
      {ALLE_TEXT[name]}{' '}
      <span aria-hidden="true" className="lfh-sprung-zeichen">
        ›
      </span>
    </KennungsLink>
  );
  const inhalt = (
    <PaneelZustand
      zustand={zustand}
      titel={TITEL}
      leerText={LEER_TEXT}
      onNeuladen={() => void query.refetch()}
    >
      <Liste
        dataSource={offene}
        rowKey={(a) => a.id}
        size="small"
        unterEbene={2}
        renderItem={(a) => {
          const status = AUFTRAG_STATUS[a.bearbeitungsstatus] ?? AUFTRAG_STATUS.offen;
          return (
            <ListenEintrag
              actions={[
                <Space key="stand" size={token.marginSM} wrap>
                  {a.ist_ueberfaellig ? (
                    <Typography.Text type="danger" strong>
                      Überfällig
                    </Typography.Text>
                  ) : (
                    <StatusBadge
                      phase={status.phase}
                      label={status.label}
                      unbearbeitet={!!status.unbearbeitet}
                      ton={status.ton}
                    />
                  )}
                  {a.frist_at && <ZeitAnzeige wert={a.frist_at} rolle="kurz" />}
                </Space>,
              ]}
            >
              <ListenEintragMeta
                title={
                  <KennungsLink to={auftraegePfad(einsatzId, { auftrag: a.id })}>
                    {a.lfd_nr != null ? `#${a.lfd_nr} ` : ''}
                    {a.auftrag_text}
                  </KennungsLink>
                }
              />
            </ListenEintrag>
          );
        }}
      />
    </PaneelZustand>
  );
  if (eingebettet) {
    return (
      <div data-lfh="auftraege-des-empfaengers">
        <Augenbraue
          als="h3"
          style={{ display: 'block', marginTop: token.marginLG, marginBottom: token.marginXS }}
        >
          {TITEL}
          {meta ? ` · ${meta}` : ''}
        </Augenbraue>
        {inhalt}
        <div style={{ marginTop: token.marginXS }}>{fuss}</div>
      </div>
    );
  }
  return (
    <Paneel titel={TITEL} meta={meta} fuss={fuss}>
      {inhalt}
    </Paneel>
  );
}

/**
 * Der Block am Abschnitt-Detail (LLH-2411): holt die Freigaben selbst, damit die Seite der
 * Abschnitte nur eine Zeile dazubekommt (LLH-2410 baut dort parallel).
 */
export function AuftraegeAmAbschnitt({
  einsatzId,
  abschnittId,
}: {
  einsatzId: number;
  abschnittId: number;
}) {
  const freigaben = useModulFreigaben(einsatzId);
  return (
    <AuftraegeDesEmpfaengers
      einsatzId={einsatzId}
      empf={`abschnitt:${abschnittId}`}
      name="Abschnitt"
      freigaben={freigaben}
      eingebettet
    />
  );
}
