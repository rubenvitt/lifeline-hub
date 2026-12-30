import { Space, Typography, theme } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { ohneStand } from '../../api/abrufZustand';
import { listeNachforderungen } from '../../api/nachforderungen';
import { einsatzKeys } from '../../api/queryKeys';
import type { ModulFreigaben } from '../../api/types';
import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import { erwartetImRaum } from '../../bereitstellungsraum/erwarteteNachforderungen';
import { Liste, ListenEintrag, ListenEintragMeta } from '../../components/Liste';
import SektionHeader from '../../components/SektionHeader';
import { SprungKnopf } from '../../components/Sprung';
import { KennungsLink } from '../../components/kennungsLink';
import { PaneelZustand } from '../../components/instrument';
import { KEINE_BERECHTIGUNG, istKeyFreigegeben } from '../../einsatz/modulRegistry';
import { NACHFORDERUNG_STATUS, StatusBadge } from '../../kommunikation';
import { nachforderungKurzname } from '../../nachforderungen/nachforderungName';
import { nachforderungenPfad } from '../../routing/deeplinks';

const TITEL = 'Erwartet aus Nachforderungen';
const LEER_TEXT = 'Keine Nachforderung für diesen Raum offen';

/**
 * Sektion „Erwartet aus Nachforderungen“ der BR-Detailseite (LLH-2412, `frontend/AGENTS.md`,
 * „Eine Verknüpfung steht an beiden Enden“): die offenen Nachforderungen mit diesem Raum als Ziel,
 * je mit Stufe und Sprung in die Nachforderung. Vorbild ist „Bedarf“ an der Betreuungsstelle
 * (`betreuung/StelleBedarf.tsx`).
 *
 * - **Alle offenen**, nicht nur zugesagte (Entscheidung 05.12.2026): auch eine angeforderte
 *   Nachforderung nennt den Raum, also nennt der Raum sie. Die zugesagten mit Rufnamen bucht
 *   weiter „Eintreffen buchen“ (Gruppe „Aus Nachforderungen“).
 * - Liest die Nachforderungsliste des Einsatzes (derselbe Cache wie deren Seite, live über
 *   `nachforderung`), nur mit Freigabe Nachforderungen; ohne steht der Grund als Zeile (M16).
 * - **Nicht am BR-Gerät**: es darf die Nachforderungen nicht lesen (`geraet/AGENTS.md`,
 *   „Bereitstellungsraum“) und sieht die zugesagten im Dialog „Eintreffen buchen“. Die Seite
 *   bindet die Sektion deshalb nur ohne Gerät ein.
 * - „Nachforderung für diesen BR ›“ führt in die Erfassung mit vorbelegtem Ziel (`?ziel_br=`):
 *   das Formular hat sieben Felder, kein Fall für einen Dialog. Nur mit `darfAnfordern`.
 */
export default function BrNachforderungen({
  einsatzId,
  brId,
  freigaben,
  darfAnfordern,
}: {
  einsatzId: number;
  brId: number;
  /** Modulfreigaben; `undefined`, solange sie laden. */
  freigaben: ModulFreigaben | undefined;
  /** Schreibrecht im Einsatz und ein Raum, der noch Ziel sein kann (nicht aufgelöst/storniert). */
  darfAnfordern: boolean;
}) {
  const { token } = theme.useToken();
  const frei = istKeyFreigegeben('nachforderungen', freigaben);
  const query = useQuery({
    queryKey: einsatzKeys.nachforderungen(einsatzId),
    queryFn: () => listeNachforderungen(einsatzId, {}),
    enabled: frei,
  });
  const offene = useMemo(() => erwartetImRaum(query.data ?? [], brId), [query.data, brId]);

  if (freigaben != null && !frei) {
    return (
      <Typography.Text type="secondary" data-lfh="br-nachforderungen-ohne-recht">
        {TITEL} · {KEINE_BERECHTIGUNG}
      </Typography.Text>
    );
  }

  const zustand =
    freigaben == null || query.isLoading
      ? 'laden'
      : // Ohne Netz angehalten und ohne Stand: nicht geladen, nicht leer (LLH-2376).
        ohneStand(query)
        ? 'fehler'
        : offene.length === 0
          ? 'leer'
          : 'daten';
  return (
    <section aria-label={TITEL} data-testid="br-nachforderungen">
      <SektionHeader
        titel={TITEL}
        extra={
          <Space size={token.marginSM} wrap>
            {zustand === 'daten' && (
              <Typography.Text type="secondary">{offene.length} offen</Typography.Text>
            )}
            {darfAnfordern && (
              <SprungKnopf to={nachforderungenPfad(einsatzId, { zielBr: brId })}>
                Nachforderung für diesen BR
              </SprungKnopf>
            )}
          </Space>
        }
      />
      <PaneelZustand
        zustand={zustand}
        titel={TITEL}
        // Kein Ausweg im Leerzustand: „Nachforderung für diesen BR“ steht im Kopf.
        leerText={LEER_TEXT}
        onNeuladen={() => void query.refetch()}
      >
        <Liste
          dataSource={offene}
          rowKey={(n) => n.id}
          size="small"
          unterEbene={2}
          renderItem={(n) => {
            const status = NACHFORDERUNG_STATUS[n.status] ?? NACHFORDERUNG_STATUS.angefordert;
            return (
              <ListenEintrag
                actions={[
                  <Space key="stand" size={token.marginSM} wrap>
                    <StatusBadge phase={status.phase} label={status.label} ton={status.ton} />
                    {n.eintreffen_erwartet_at ? (
                      <span>
                        erwartet <ZeitAnzeige wert={n.eintreffen_erwartet_at} rolle="kurz" />
                      </span>
                    ) : (
                      <ZeitAnzeige wert={n.angefordert_at} rolle="kurz" />
                    )}
                  </Space>,
                ]}
              >
                <ListenEintragMeta
                  title={
                    // Der Sprung öffnet die Nachforderung: Ansicht, Hervorhebung, Bildlauf.
                    <KennungsLink to={nachforderungenPfad(einsatzId, { nachforderung: n.id })}>
                      {nachforderungKurzname(n)}
                    </KennungsLink>
                  }
                  description={n.bezeichnung}
                />
              </ListenEintrag>
            );
          }}
        />
      </PaneelZustand>
    </section>
  );
}
