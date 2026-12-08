import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Alert, Button, Modal } from 'antd';
import { fehlerText } from '../../api/client';
import type { DocumentInboxItem } from '../../api/types';
import { dokumentEingangAdresse } from '../../routing/deeplinks';
import {
  Augenbraue,
  Knopfreihe,
  MetaZeile,
  Textstufe,
  monoStil,
  schriftStil,
  useRollen,
} from '../../components/instrument';
import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import { restMinSek } from '../../anzeige/dauer';
import { useQrTakt } from './useQrTakt';

/**
 * QR-Anzeige für Externe (LLH-2292, Spec „Oberfläche“): groß, für einen Bildschirm, den Externe
 * sehen. Der Code wechselt im Takt von `useQrTakt`; daneben die Dateien, die seit dem Öffnen von
 * Externen eingegangen sind (live über den Eingang der Seite). „Sperren“ beendet die Codes sofort,
 * „Schließen“ lässt den letzten auslaufen. Der Einsatzname steht nur hier, nie auf der Seite der
 * Externen.
 *
 * Eingehängt nur, solange sie offen ist: Aushängen schließt die Anzeige (`useQrTakt`).
 */
export default function QrAnzeige({
  einsatzId,
  einsatzName,
  eingaenge,
  onSchliessen,
}: {
  einsatzId: number;
  einsatzName: string;
  /** Der Eingang der Seite; gezeigt werden die externen, die nach dem Öffnen kamen. */
  eingaenge: readonly DocumentInboxItem[];
  onSchliessen: () => void;
}) {
  const { token, rollen } = useRollen();
  const takt = useQrTakt(einsatzId);
  // Was beim Öffnen schon da war, zählt nicht als „eingegangen“. Ids wachsen mit der Zeit.
  const [abId] = useState(() => eingaenge.reduce((max, e) => Math.max(max, e.id), 0));
  const neue = eingaenge
    .filter((e) => e.origin === 'external' && e.id > abId)
    .sort((a, b) => b.id - a.id);
  const [beendet, setBeendet] = useState<'schliessen' | 'sperren' | null>(null);
  const [beendenFehler, setBeendenFehler] = useState<string | null>(null);

  const beenden = async (wie: 'schliessen' | 'sperren') => {
    setBeendet(wie);
    setBeendenFehler(null);
    try {
      await (wie === 'sperren' ? takt.sperren() : takt.schliessen());
      onSchliessen();
    } catch (e) {
      setBeendenFehler(fehlerText(e, wie === 'sperren' ? 'Nicht gesperrt' : 'Nicht geschlossen'));
    } finally {
      setBeendet(null);
    }
  };

  const adresse =
    takt.code != null ? dokumentEingangAdresse(window.location.origin, takt.code.code) : null;

  return (
    <Modal
      open
      title={<Augenbraue>QR-Eingang für Externe</Augenbraue>}
      width="100vw"
      style={{ top: 0, maxWidth: '100vw', margin: 0, paddingBottom: 0 }}
      styles={{
        container: { minHeight: '100vh', display: 'flex', flexDirection: 'column' },
        body: { flex: 1 },
      }}
      closable={false}
      mask={{ closable: false }}
      onCancel={() => void beenden('schliessen')}
      footer={
        <Knopfreihe fuss aria-label="QR-Anzeige">
          {takt.phase === 'zeigt' && (
            <Button danger loading={beendet === 'sperren'} onClick={() => void beenden('sperren')}>
              Sperren
            </Button>
          )}
          <Button loading={beendet === 'schliessen'} onClick={() => void beenden('schliessen')}>
            Schließen
          </Button>
        </Knopfreihe>
      }
    >
      {beendenFehler && (
        <Alert
          type="error"
          showIcon
          title={beendenFehler}
          style={{ marginBottom: token.margin }}
          data-lfh="qr-eingang-beenden-fehler"
        />
      )}
      {takt.phase === 'beendet' || takt.phase === 'fehler' ? (
        <div
          style={{
            maxWidth: 560,
            margin: '0 auto',
            paddingTop: token.paddingXL,
            display: 'grid',
            gap: token.margin,
          }}
        >
          {takt.phase === 'beendet' ? (
            <Alert
              type="info"
              showIcon
              title="Anzeige beendet"
              description={
                takt.code && (
                  <>
                    Letzter Code gilt bis <ZeitAnzeige wert={takt.code.valid_until} rolle="kurz" />
                  </>
                )
              }
            />
          ) : (
            <Alert
              type="error"
              showIcon
              title="QR-Code nicht geöffnet"
              description={fehlerText(takt.fehler)}
            />
          )}
          <Knopfreihe aria-label="Anzeige neu öffnen">
            <Button type="primary" onClick={takt.neuOeffnen}>
              Neu öffnen
            </Button>
          </Knopfreihe>
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: token.marginXL,
            alignItems: 'flex-start',
          }}
        >
          <div
            style={{
              flex: '999 1 480px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: token.marginLG,
            }}
          >
            <div style={{ lineHeight: 0 }} data-lfh="qr-eingang-code">
              {adresse ? (
                <QRCodeSVG
                  value={adresse}
                  size={460}
                  marginSize={4}
                  title="QR-Code für Externe"
                  style={{ width: 'min(460px, 70vw)', height: 'auto' }}
                />
              ) : (
                <div style={{ width: 'min(460px, 70vw)', aspectRatio: '1' }} />
              )}
            </div>
            <div style={{ ...schriftStil('ueberschrift'), maxWidth: 640 }}>
              Dateien an <strong>{einsatzName}</strong> senden: Handy-Kamera auf den Code richten
            </div>
            {takt.restSekunden != null && (
              <div style={{ ...schriftStil('kartentitel'), color: rollen.gedaempft }}>
                neuer Code in{' '}
                <span
                  data-lfh="qr-eingang-rest"
                  style={{ ...monoStil('monoGross'), color: rollen.text }}
                >
                  {restMinSek(takt.restSekunden)}
                </span>
              </div>
            )}
          </div>
          <div style={{ flex: '1 1 280px', minWidth: 0, display: 'grid', gap: token.marginSM }}>
            <Augenbraue>{`Eingegangen (${neue.length})`}</Augenbraue>
            {neue.map((e) => (
              <div key={e.id} data-lfh="qr-eingang-neu">
                <Textstufe stufe="kartentitel" als="div">
                  {e.sender_unit ?? 'Extern'}
                </Textstufe>
                <MetaZeile>
                  <MetaZeile.Teil mono>
                    <ZeitAnzeige wert={e.received_at} rolle="kurz" />
                  </MetaZeile.Teil>
                  <MetaZeile.Teil mono>{e.file_name ?? 'Datei'}</MetaZeile.Teil>
                </MetaZeile>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
