/**
 * Dialog „Sprechgruppe bearbeiten“ (LLH-2413): Bezeichnung, Betriebsart, Hinweis, Netz und
 * Sicherheit einer einsatzlokalen Sprechgruppe, gespeichert über `SkizzenAktionen.aendereSprechgruppe`.
 * Gesendet wird nur, was sich gegenüber der Sprechgruppe geändert hat (Tri-State: ein geleertes
 * Textfeld wird `null`); ohne Änderung schließt „Speichern“ ohne Anfrage. Ein Namenskonflikt
 * (409) steht über der Aktionszeile, der Dialog bleibt offen.
 *
 * Fehlt der Schreibweg (ohne Verbindung, Schreibrecht entzogen), bleibt der Dialog mit seinen
 * Eingaben stehen: „Speichern“ ist gesperrt, `gesperrtGrund` sagt, warum (`offline/AGENTS.md`,
 * „Mutationen pausieren nie“). Montiert wird er nur, solange er offen ist.
 */
import { Collapse, Form, Input, Typography, theme } from 'antd';
import { useMemo, useState } from 'react';
import { leerZuNull } from '../api/patchTriState';
import { SPRECHGRUPPE_BEDINGUNG_MAX } from '../api/eingabegrenzen';
import type { SprechgruppeFelder } from '../api/sprechgruppen';
import type { Betriebsart, Sprechgruppe } from '../api/types';
import { ErfassungsModal, type Speicherung } from '../components/Erfassung';
import { Feld, Segmentleiste } from '../components/instrument';
import { pflicht } from '../components/pflichtRegel';
import type { SkizzenAktionen } from './skizzenAktionen';

interface BearbeitenWerte {
  bezeichnung: string;
  betriebsart: Betriebsart;
  hinweis?: string;
  netz?: string;
  sicherheit?: string;
}

const BETRIEBSARTEN = [
  { wert: 'TMO', label: 'TMO', name: 'TMO – Trunked Mode' },
  { wert: 'DMO', label: 'DMO', name: 'DMO – Direct Mode' },
] as const;

/** Die Segmentleiste als Formularfeld: `Feld` reicht `value`/`onChange` hinein. */
function BetriebsartFeld({
  value,
  onChange,
}: {
  value?: Betriebsart;
  onChange?: (art: Betriebsart) => void;
}) {
  return (
    <Segmentleiste<Betriebsart>
      beschriftung="Betriebsart"
      wert={value ?? 'TMO'}
      onWechsel={(art) => onChange?.(art)}
      optionen={BETRIEBSARTEN}
    />
  );
}

/** Nur die geänderten Felder; ein geleertes Textfeld wird `null` (leeren), nie weggelassen. */
function geaenderteFelder(alt: Sprechgruppe, w: BearbeitenWerte): SprechgruppeFelder {
  const felder: SprechgruppeFelder = {};
  const bezeichnung = w.bezeichnung.trim();
  if (bezeichnung !== alt.bezeichnung) felder.bezeichnung = bezeichnung;
  if (w.betriebsart !== alt.betriebsart) felder.betriebsart = w.betriebsart;
  for (const feld of ['hinweis', 'netz', 'sicherheit'] as const) {
    const neu = leerZuNull(w[feld]);
    if (neu !== (alt[feld] ?? null)) felder[feld] = neu;
  }
  return felder;
}

export default function SprechgruppeBearbeitenDialog({
  sprechgruppe: aktuell,
  aktionen,
  gesperrtGrund = null,
  onSchliessen,
}: {
  sprechgruppe: Sprechgruppe;
  /** Der Schreibweg; `null`, wenn er gerade fehlt (ohne Verbindung, Schreibrecht entzogen). */
  aktionen: SkizzenAktionen | null;
  /** Warum der Schreibweg fehlt; steht im Dialog, solange `aktionen` fehlt. */
  gesperrtGrund?: string | null;
  onSchliessen: () => void;
}) {
  const { token } = theme.useToken();
  // Der Stand beim Öffnen: Formular und Abgleich rechnen aus derselben Vorlage. Ändert ein anderer
  // Arbeitsplatz die Sprechgruppe, während der Dialog offen ist (Live), geht nur, was hier
  // angefasst wurde, in den Body; fremde Änderungen werden nicht zurückgedreht.
  const [sprechgruppe] = useState(aktuell);
  const [form] = Form.useForm<BearbeitenWerte>();
  const [fehler, setFehler] = useState<unknown>(null);
  const [laeuft, setLaeuft] = useState(false);
  const speicherung = useMemo<Speicherung>(
    () => ({ error: fehler, isPending: laeuft, reset: () => setFehler(null) }),
    [fehler, laeuft],
  );

  return (
    <ErfassungsModal<BearbeitenWerte>
      offen
      titel="Sprechgruppe bearbeiten"
      form={form}
      initialValues={{
        bezeichnung: sprechgruppe.bezeichnung,
        betriebsart: sprechgruppe.betriebsart,
        hinweis: sprechgruppe.hinweis ?? undefined,
        netz: sprechgruppe.netz ?? undefined,
        sicherheit: sprechgruppe.sicherheit ?? undefined,
      }}
      erfassenText="Speichern"
      laeuft={laeuft}
      gesperrt={aktionen === null}
      speicherung={speicherung}
      onErfassen={async (w) => {
        // Der Weg von jetzt: fällt er während des Speicherns weg, scheitert die Anfrage selbst.
        if (!aktionen) throw new Error(gesperrtGrund ?? 'Nicht änderbar');
        const felder = geaenderteFelder(sprechgruppe, w);
        if (Object.keys(felder).length === 0) return;
        setFehler(null);
        setLaeuft(true);
        try {
          await aktionen.aendereSprechgruppe(sprechgruppe.id, felder);
        } catch (e) {
          setFehler(e);
          throw e;
        } finally {
          setLaeuft(false);
        }
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      {aktionen === null && gesperrtGrund !== null && (
        <Typography.Paragraph type="secondary">{gesperrtGrund}</Typography.Paragraph>
      )}
      <Feld
        label="Bezeichnung"
        name="bezeichnung"
        rules={[pflicht('Bezeichnung', { whitespace: true })]}
      >
        <Input placeholder="z. B. 412_F_DRK" />
      </Feld>
      <Feld label="Betriebsart" name="betriebsart" rules={[pflicht('Betriebsart')]}>
        <BetriebsartFeld />
      </Feld>
      <Feld label="Hinweis" name="hinweis">
        <Input placeholder="Optionaler Hinweis" />
      </Feld>
      {/* Wie im Stammdaten-Formular (LFH-19): Netz und Sicherheit zugeklappt, offen bei Wert.
         `forceRender`: die Felder sind immer montiert, `onFinish` lässt keines aus, und der Abgleich
         mit der Sprechgruppe sieht ein geleertes Feld als „leeren“, nie als „nicht angefasst“. */}
      <Collapse
        ghost
        style={{ marginInline: -token.paddingSM }}
        defaultActiveKey={sprechgruppe.netz || sprechgruppe.sicherheit ? ['bedingung'] : []}
        items={[
          {
            key: 'bedingung',
            label: 'Netz und Sicherheit',
            forceRender: true,
            children: (
              <>
                <Feld label="Netz" name="netz">
                  <Input placeholder="z. B. Gateway" maxLength={SPRECHGRUPPE_BEDINGUNG_MAX} />
                </Feld>
                <Feld label="Sicherheit" name="sicherheit">
                  <Input placeholder="z. B. E2E" maxLength={SPRECHGRUPPE_BEDINGUNG_MAX} />
                </Feld>
              </>
            ),
          },
        ]}
      />
    </ErfassungsModal>
  );
}
