import { useEffect, useState } from 'react';
import { Alert, Button, Typography, theme } from 'antd';
import { EINTRAEGE } from 'virtual:neuigkeiten';
import type { ChangelogEintrag, Kanal } from '../../scripts/changelog-zerlegen.mjs';
import AdminPage from '../components/AdminPage';
import Markdown from '../components/Markdown';
import { Paneel, Segmentleiste, Stapel, schriftStil } from '../components/instrument';
import { useVersionsstand, useMarkiereGelesen } from './useVersionsstand';
import {
  kenntVersion,
  nachKanal,
  seitLetzterVersion,
  vorschau,
  VORSCHAU_GRENZE,
  type KanalFilter,
} from './neuigkeiten';
import { Marke } from '../components/instrument/Marke';

const KANAL_TITEL: Record<Kanal, string> = { alpha: 'Alpha', beta: 'Beta', stabil: 'Stabil' };

const FILTER_OPTIONEN: { wert: KanalFilter; label: string }[] = [
  { wert: 'alle', label: 'Alle' },
  { wert: 'alpha', label: 'Alpha' },
  { wert: 'beta', label: 'Beta' },
  { wert: 'stabil', label: 'Stabil' },
];

/** `2026-10-11` → `11.10.2026`. Ohne Datum (ältere Einträge) bleibt die Zeile leer. */
function datumAnzeige(datum: string | null): string {
  return datum ? datum.split('-').reverse().join('.') : '';
}

/**
 * Die Neuigkeiten der Anwendung (Spec `neuigkeiten`): oben die Änderungen seit der zuletzt
 * gelaufenen Version, darunter das Archiv je Kanal. Öffnen markiert die laufende Version als
 * gelesen.
 */
export default function NeuigkeitenPage() {
  const { token } = theme.useToken();
  const { data: stand } = useVersionsstand();
  const { mutate: markiereGelesen } = useMarkiereGelesen();
  const [filter, setFilter] = useState<KanalFilter>('alle');

  // Gelesen ist nur, was diese Seite zeigen kann: ein altes Bundle kennt die Notizen der laufenden
  // Version nicht und lässt den Lesestand stehen, bis die App aktualisiert ist.
  const laufend = stand?.laufend;
  const notizenFehlen = !!laufend && !kenntVersion(EINTRAEGE, laufend);
  useEffect(() => {
    if (laufend && !notizenFehlen) markiereGelesen();
  }, [laufend, notizenFehlen, markiereGelesen]);

  const seitLetzter = stand
    ? seitLetzterVersion(EINTRAEGE, stand.laufend, stand.zuletzt_gestartet)
    : [];
  const archiv = nachKanal(EINTRAEGE, filter);

  return (
    // Seitenkopf der Ebene 1 (LLH-1731 D2): Ortspfad „Einsätze › Neuigkeiten“ und der Rückweg in
    // den Einsatz, wie auf Profil und Benachrichtigungen. Die Lesebreite bleibt 900 px.
    <AdminPage titel="Neuigkeiten">
      <div style={{ display: 'grid', gap: token.marginXL, maxWidth: 900 }}>
        {notizenFehlen && (
          <Alert
            type="info"
            showIcon
            title={`Die Notizen zu Version ${laufend} kommen mit der Aktualisierung der App.`}
          />
        )}

        {seitLetzter.length > 0 && (
          <Paneel titel="Seit der zuletzt gesehenen Version" koerperPolster>
            <Eintragsliste eintraege={seitLetzter} />
          </Paneel>
        )}

        <Paneel titel="Archiv" koerperPolster>
          <div style={{ marginBottom: token.marginLG }}>
            <Segmentleiste
              optionen={FILTER_OPTIONEN}
              wert={filter}
              onWechsel={setFilter}
              beschriftung="Einträge nach Kanal filtern"
            />
          </div>
          {archiv.length === 0 ? (
            <Typography.Text type="secondary">
              {filter === 'beta'
                ? 'Noch keine Beta-Versionen. Dieser Kanal füllt sich mit dem ersten Beta-Release.'
                : 'Keine Einträge in diesem Kanal.'}
            </Typography.Text>
          ) : (
            <Eintragsliste eintraege={archiv} />
          )}
        </Paneel>
      </div>
    </AdminPage>
  );
}

function Eintragsliste({ eintraege }: { eintraege: ChangelogEintrag[] }) {
  const { token } = theme.useToken();
  return (
    <div style={{ display: 'grid', gap: token.marginXL }}>
      {/* Die Position schlüsselt: die CHANGELOG führt historisch eine Version doppelt (alpha.55). */}
      {eintraege.map((e, i) => (
        <EintragAnzeige key={`${i}-${e.version}`} eintrag={e} />
      ))}
    </div>
  );
}

function EintragAnzeige({ eintrag }: { eintrag: ChangelogEintrag }) {
  const { token } = theme.useToken();
  const [vollstaendig, setVollstaendig] = useState(false);
  // Der erste Eintrag eines Kanals sammelt die ganze Historie davor (1.0.0-beta.1: 1,2 MB): Beta
  // und Stabil zeigen lange Einträge deshalb erst als Vorschau, Alpha-Einträge sind nie so lang.
  const lang = eintrag.kanal !== 'alpha' && eintrag.text.length > VORSCHAU_GRENZE;
  const { text, gekuerzt } =
    lang && !vollstaendig
      ? vorschau(eintrag.text, VORSCHAU_GRENZE)
      : { text: eintrag.text, gekuerzt: false };

  return (
    <article data-lfh="neuigkeit" data-version={eintrag.version}>
      <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="baseline">
        <Typography.Title level={2} style={{ margin: 0, ...schriftStil('kartentitel') }}>
          <span style={{ fontFamily: 'monospace' }}>{eintrag.version}</span>
        </Typography.Title>
        <Marke>{KANAL_TITEL[eintrag.kanal]}</Marke>
        {eintrag.datum && (
          <Typography.Text type="secondary">{datumAnzeige(eintrag.datum)}</Typography.Text>
        )}
      </Stapel>
      <div style={{ marginTop: token.marginSM }}>
        <Markdown unterEbene={3}>{text}</Markdown>
      </div>
      {lang && (
        <Button type="link" style={{ paddingInline: 0 }} onClick={() => setVollstaendig((v) => !v)}>
          {gekuerzt ? 'Vollständig anzeigen' : 'Weniger anzeigen'}
        </Button>
      )}
    </article>
  );
}
