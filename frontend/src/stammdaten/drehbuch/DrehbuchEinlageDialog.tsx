import { Button, Checkbox, Form, Input, Modal } from 'antd';
import { useEffect, useState } from 'react';
import { Select } from '../../components/Select';
import { Feld, Knopfreihe, Stapel } from '../../components/instrument';
import type { DrehbuchEinlage, Einlageweg, Reaktion } from '../../api/types';
import {
  DREHBUCH_GRENZEN,
  REAKTION,
  REAKTIONEN,
  WEG,
  WEGE,
  leseUebungszeit,
  zeitFeld,
} from './drehbuchText';

/** Absender im Formular: eine Rolle der Besetzung oder ein freier Absender ohne Stelle. */
const FREI = '\u0000frei';

interface Entwurf {
  zeit: string;
  channel: Einlageweg;
  absender: string;
  name: string;
  to: string;
  text: string;
  expect: Reaktion[];
  expectNote: string;
  note: string;
}

function entwurfAus(e: DrehbuchEinlage | null, rollen: string[]): Entwurf {
  return {
    zeit: zeitFeld(e?.at_ms ?? 0),
    channel: e?.channel ?? 'funk',
    absender: e ? (e.from.role ?? FREI) : (rollen[0] ?? FREI),
    name: e?.from.name ?? '',
    to: e?.to ?? '',
    text: e?.text ?? '',
    expect: e?.expect ?? [],
    expectNote: e?.expect_note ?? '',
    note: e?.note ?? '',
  };
}

const ohneLeer = (s: string) => (s.trim() === '' ? undefined : s.trim());

/**
 * Dialog einer Einlage im Drehbuch-Editor (LLH-2716). Übernommen wird in den Stand der Seite;
 * gespeichert wird das Drehbuch als Ganzes, geprüft vom Server.
 */
export default function DrehbuchEinlageDialog({
  offen,
  nr,
  einlage,
  rollen,
  nurLesen,
  onClose,
  onUebernehmen,
  onEntfernen,
}: {
  offen: boolean;
  nr: number;
  einlage: DrehbuchEinlage | null;
  rollen: string[];
  nurLesen: boolean;
  onClose: () => void;
  onUebernehmen: (e: DrehbuchEinlage) => void;
  onEntfernen?: () => void;
}) {
  const [e, setE] = useState<Entwurf>(() => entwurfAus(einlage, rollen));
  // Jedes Öffnen beginnt beim Stand der Einlage.
  useEffect(() => {
    if (offen) setE(entwurfAus(einlage, rollen));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Öffnen
  }, [offen, einlage]);

  const setze = (teil: Partial<Entwurf>) => setE((alt) => ({ ...alt, ...teil }));
  const ms = leseUebungszeit(e.zeit);
  const zeitFalsch = ms == null || ms > DREHBUCH_GRENZEN.zeitMs;
  const frei = e.absender === FREI;
  const fehlt = e.text.trim() === '' || (frei && e.name.trim() === '');

  function uebernehmen() {
    if (ms == null) return;
    onUebernehmen({
      at_ms: ms,
      channel: e.channel,
      from: frei ? { name: e.name.trim() } : { role: e.absender },
      to: ohneLeer(e.to),
      text: e.text.trim(),
      expect: REAKTIONEN.filter((r) => e.expect.includes(r)),
      expect_note: ohneLeer(e.expectNote),
      note: ohneLeer(e.note),
    });
  }

  return (
    <Modal
      open={offen}
      title={`Einlage ${nr}`}
      onCancel={onClose}
      mask={{ closable: false }}
      destroyOnHidden
      footer={
        nurLesen ? (
          <Button onClick={onClose}>Schließen</Button>
        ) : (
          <Stapel richtung="zeile" abstand="sm" verteilen="between">
            <span>
              {onEntfernen && (
                <Button danger type="text" onClick={onEntfernen}>
                  Einlage entfernen
                </Button>
              )}
            </span>
            <Knopfreihe>
              <Button onClick={onClose}>Abbrechen</Button>
              <Button type="primary" disabled={zeitFalsch || fehlt} onClick={uebernehmen}>
                Übernehmen
              </Button>
            </Knopfreihe>
          </Stapel>
        )
      }
    >
      <Form layout="vertical" component="div">
        <fieldset disabled={nurLesen} style={{ border: 0, margin: 0, padding: 0 }}>
          <Stapel richtung="zeile" abstand="md" umbruch>
            <Feld
              label="Zeit (T+)"
              htmlFor="einlage-zeit"
              zeile="kurz"
              validateStatus={zeitFalsch ? 'error' : undefined}
              help={zeitFalsch ? 'mm:ss oder h:mm:ss' : undefined}
            >
              <Input
                id="einlage-zeit"
                value={e.zeit}
                inputMode="numeric"
                data-schrift="kennung"
                onChange={(ev) => setze({ zeit: ev.target.value })}
              />
            </Feld>
            <Feld label="Weg" zeile="schmal">
              <Select
                aria-label="Weg"
                value={e.channel}
                options={WEGE.map((w) => ({ value: w, label: WEG[w] }))}
                onChange={(channel: Einlageweg) => setze({ channel })}
              />
            </Feld>
          </Stapel>
          <Stapel richtung="zeile" abstand="md" umbruch>
            <Feld label="Absender" zeile="schmal">
              <Select
                aria-label="Absender"
                value={e.absender}
                options={[
                  ...rollen.map((r) => ({ value: r, label: r })),
                  { value: FREI, label: 'Freier Absender' },
                ]}
                onChange={(absender: string) => setze({ absender })}
              />
            </Feld>
            {frei && (
              <Feld label="Name" htmlFor="einlage-name" zeile="schmal" required>
                <Input
                  id="einlage-name"
                  value={e.name}
                  maxLength={DREHBUCH_GRENZEN.empfaenger}
                  placeholder="Polizei"
                  onChange={(ev) => setze({ name: ev.target.value })}
                />
              </Feld>
            )}
          </Stapel>
          <Feld label="Empfänger" htmlFor="einlage-empfaenger">
            <Input
              id="einlage-empfaenger"
              value={e.to}
              maxLength={DREHBUCH_GRENZEN.empfaenger}
              onChange={(ev) => setze({ to: ev.target.value })}
            />
          </Feld>
          <Feld label="Wortlaut" htmlFor="einlage-wortlaut" required>
            <Input.TextArea
              id="einlage-wortlaut"
              value={e.text}
              maxLength={DREHBUCH_GRENZEN.wortlaut}
              autoSize={{ minRows: 3, maxRows: 8 }}
              onChange={(ev) => setze({ text: ev.target.value })}
            />
          </Feld>
          <Feld label="Erwartet">
            <Checkbox.Group
              value={e.expect}
              options={REAKTIONEN.map((r) => ({ value: r, label: REAKTION[r] }))}
              onChange={(v) => setze({ expect: v as Reaktion[] })}
            />
          </Feld>
          <Feld label="Erwartet im Wortlaut" htmlFor="einlage-erwartet-wortlaut">
            <Input
              id="einlage-erwartet-wortlaut"
              value={e.expectNote}
              maxLength={DREHBUCH_GRENZEN.notiz}
              onChange={(ev) => setze({ expectNote: ev.target.value })}
            />
          </Feld>
          <Feld label="Regie-Notiz" htmlFor="einlage-notiz" abstand="ohne">
            <Input.TextArea
              id="einlage-notiz"
              value={e.note}
              maxLength={DREHBUCH_GRENZEN.notiz}
              autoSize={{ minRows: 2, maxRows: 6 }}
              onChange={(ev) => setze({ note: ev.target.value })}
            />
          </Feld>
        </fieldset>
      </Form>
    </Modal>
  );
}
