import { isNichtGeladen } from '../api/abrufZustand';
import { Popover, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { loadAnrufFassungen } from '../api/infotelefon';
import { einsatzKeys } from '../api/queryKeys';
import type { InfotelefonAnruf, InfotelefonFassung } from '../api/types';
import { SeitenFehler } from '../components/SeitenZustand';
import { Status, Stapel, monoStil, useRollen } from '../components/instrument';
import { ANLIEGEN_LABEL } from './labels';

/**
 * Marke „bearbeitet“ am Anruf und die früheren Fassungen dahinter (LLH-2311, Entwurf D1/D6). Das
 * Anrufprotokoll ist selbst der Nachweis: wer bearbeitet, ersetzt nichts still. Die Marke öffnet
 * ein Popover; je abgelöster Fassung stehen Zeitpunkt und Person der Änderung, darunter die
 * Angaben, die sich mit ihr geändert haben, mit ihrem Wert davor. Geladen wird erst beim Öffnen,
 * und nichts davon kommt auf die Platte (Personenbezug, LFH-554 D8).
 */

type Angabe = 'anliegen' | 'notiz' | 'anrufer_name' | 'rueckruf' | 'eingang_at';

const ANGABEN: readonly { feld: Angabe; label: string }[] = [
  { feld: 'anliegen', label: 'Anliegen' },
  { feld: 'notiz', label: 'Notiz' },
  { feld: 'anrufer_name', label: 'Name' },
  { feld: 'rueckruf', label: 'Rückrufnummer' },
  { feld: 'eingang_at', label: 'Uhrzeit' },
];

type Stand = Pick<InfotelefonFassung, Angabe>;

/** Die Angaben, in denen sich `vorher` von `nachher` unterscheidet. */
export function geaenderteAngaben(vorher: Stand, nachher: Stand): Angabe[] {
  return ANGABEN.map((a) => a.feld).filter((f) => (vorher[f] ?? '') !== (nachher[f] ?? ''));
}

function wert(f: Angabe, s: Stand): ReactNode {
  if (f === 'anliegen') return ANLIEGEN_LABEL[s.anliegen];
  if (f === 'eingang_at') return <ZeitAnzeige wert={s.eingang_at} />;
  const text = s[f];
  return text ? text : <Typography.Text type="secondary">—</Typography.Text>;
}

function Fassungen({ einsatzId, anruf }: { einsatzId: number; anruf: InfotelefonAnruf }) {
  const { token } = useRollen();
  const query = useQuery({
    // Die Fassung im Schlüssel: eine neue Änderung lädt neu, auch ohne Live-Ereignis.
    queryKey: [...einsatzKeys.infotelefonFassungen(einsatzId, anruf.id), anruf.fassung],
    queryFn: () => loadAnrufFassungen(einsatzId, anruf.id),
  });
  if (isNichtGeladen(query)) {
    return (
      <SeitenFehler
        text="Frühere Fassungen konnten nicht geladen werden"
        ursache={query.error}
        onWiederholen={() => void query.refetch()}
      />
    );
  }
  if (!query.data) return <Typography.Text type="secondary">····</Typography.Text>;
  const fassungen = query.data;
  return (
    <ol
      aria-label="Frühere Fassungen"
      style={{ listStyle: 'none', margin: 0, padding: 0, maxWidth: 360 }}
    >
      {fassungen.map((f, i) => {
        const nachher: Stand = fassungen[i + 1] ?? anruf;
        const felder = geaenderteAngaben(f, nachher);
        return (
          <li
            key={f.fassung}
            data-fassung={f.fassung}
            style={{
              paddingBlock: token.paddingXS,
              borderTop: i > 0 ? `1px solid ${token.colorBorderSecondary}` : undefined,
            }}
          >
            <Stapel abstand="xs">
              <Typography.Text type="secondary">
                <span style={monoStil('monoKlein')}>
                  <ZeitAnzeige wert={f.ersetzt_at} />
                </span>
                {f.ersetzt_von_name ? ` · ${f.ersetzt_von_name}` : ''}
              </Typography.Text>
              <dl style={{ margin: 0 }}>
                {felder.map((feld) => (
                  <div key={feld} style={{ display: 'flex', gap: token.marginXS }}>
                    <dt style={{ flex: 'none' }}>
                      <Typography.Text type="secondary">
                        {ANGABEN.find((a) => a.feld === feld)!.label} vorher:
                      </Typography.Text>
                    </dt>
                    <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{wert(feld, f)}</dd>
                  </div>
                ))}
              </dl>
            </Stapel>
          </li>
        );
      })}
    </ol>
  );
}

export default function FruehereFassungen({
  einsatzId,
  anruf,
}: {
  einsatzId: number;
  anruf: InfotelefonAnruf;
}) {
  const [offen, setOffen] = useState(false);
  if (anruf.fassung <= 1) return null;
  return (
    <Popover
      trigger="click"
      open={offen}
      onOpenChange={setOffen}
      title="Frühere Fassungen"
      content={offen ? <Fassungen einsatzId={einsatzId} anruf={anruf} /> : null}
    >
      <button
        type="button"
        aria-expanded={offen}
        aria-label="bearbeitet, frühere Fassungen"
        data-lfh="anruf-bearbeitet"
        style={{
          background: 'none',
          border: 0,
          padding: 0,
          cursor: 'pointer',
          font: 'inherit',
          display: 'inline-flex',
        }}
      >
        <Status groesse="klein" ton="neutral" wort="bearbeitet" />
      </button>
    </Popover>
  );
}
