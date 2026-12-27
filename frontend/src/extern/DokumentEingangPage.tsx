import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Form, Input, Progress } from 'antd';
import { ApiError, fehlerText, type UploadFortschritt } from '../api/client';
import { DOKUMENT_ACCEPT } from '../api/dokumente';
import { pruefeEingangCode, sendeAnEingang } from '../api/dokumentEingang';
import { globalKeys } from '../api/queryKeys';
import {
  Feld,
  Knopfreihe,
  Stapel,
  Textstufe,
  schriftStil,
  useRollen,
} from '../components/instrument';
import { pflicht } from '../components/pflichtRegel';
import { formatGroesse } from '../karten/formatGroesse';
import { Bildmarke } from '../marke/Bildmarke';
import { IconHochladen, IconKamera } from '../icons';
import { seiteNeuLaden } from './seiteNeuLaden';

/** Wie der Server (`ABSENDER_MAX`, `HINWEIS_MAX` in `crates/lifeline-fachmodule/src/dokument/eingang/mod.rs`). */
const ABSENDER_MAX = 80;
const HINWEIS_MAX = 500;

export const CODE_UNGUELTIG = 'Dieser Code gilt nicht mehr.';
export const CODE_UNGUELTIG_WEITER = 'Den aktuellen Code am Bildschirm zeigen lassen.';

/** Code aus dem Fragment (`/eingang#llh_de_…`); er geht nie an den Server im Pfad. */
function codeAusFragment(): string {
  const roh = window.location.hash.replace(/^#/, '');
  try {
    return decodeURIComponent(roh);
  } catch {
    return roh;
  }
}

interface Absender {
  name: string;
  stelle: string;
  hinweis?: string;
}

interface Datei {
  schluessel: number;
  datei: File;
  stand: 'wartet' | 'sendet' | 'fertig' | 'fehler';
  anteil: number | null;
  fehler?: unknown;
}

const codeGiltNicht = (e: unknown) => e instanceof ApiError && e.status === 401;

/**
 * Seite für Externe (LLH-2292, ADR-0173): ohne Anmeldung, der Code steht im Fragment. Sie prüft
 * ihn beim Öffnen, nimmt Name, Stelle, Hinweis und eine oder mehrere Dateien und schickt jede
 * Datei als eigene Anfrage mit Fortschritt. Name und Stelle merkt sie sich nur bis zum Neuladen
 * (kein Browserspeicher). Einsatzdaten zeigt sie keine: der Code öffnet nichts außer dem Eingang.
 */
export default function DokumentEingangPage() {
  const [code] = useState(codeAusFragment);
  const { token, rollen } = useRollen();
  const [form] = Form.useForm<Absender>();
  const [dateien, setDateien] = useState<Datei[]>([]);
  const [sendet, setSendet] = useState(false);
  const [angekommen, setAngekommen] = useState<number | null>(null);
  const [ungueltig, setUngueltig] = useState(false);
  const naechster = useRef(1);
  const fotoRef = useRef<HTMLInputElement>(null);
  const dateiRef = useRef<HTMLInputElement>(null);

  const pruefung = useQuery({
    queryKey: globalKeys.dokumentEingangCode(),
    queryFn: () => pruefeEingangCode(code),
    enabled: code !== '',
    retry: (n, e) => !codeGiltNicht(e) && n < 2,
    staleTime: Infinity,
  });

  // Ein anderer Code im selben Tab ändert nur das Fragment: neu laden, damit nichts vom alten
  // Code unter dem neuen steht.
  useEffect(() => {
    window.addEventListener('hashchange', seiteNeuLaden);
    return () => window.removeEventListener('hashchange', seiteNeuLaden);
  }, []);

  const dazu = (liste: FileList | null) => {
    if (!liste) return;
    const neu = Array.from(liste).map((datei): Datei => ({
      schluessel: naechster.current++,
      datei,
      stand: 'wartet',
      anteil: null,
    }));
    setDateien((alt) => [...alt, ...neu]);
  };
  const aendere = (schluessel: number, teil: Partial<Datei>) =>
    setDateien((alt) => alt.map((d) => (d.schluessel === schluessel ? { ...d, ...teil } : d)));

  const senden = async (absender: Absender) => {
    const offen = dateien.filter((d) => d.stand !== 'fertig');
    if (offen.length === 0) return;
    setSendet(true);
    let gesendet = 0;
    try {
      for (const d of offen) {
        aendere(d.schluessel, { stand: 'sendet', anteil: 0, fehler: undefined });
        try {
          await sendeAnEingang(
            code,
            {
              datei: d.datei,
              senderName: absender.name,
              senderUnit: absender.stelle,
              note: absender.hinweis,
            },
            (stand: UploadFortschritt) =>
              aendere(d.schluessel, {
                anteil: stand.phase === 'senden' ? stand.anteil : 1,
              }),
          );
          aendere(d.schluessel, { stand: 'fertig', anteil: 1 });
          gesendet++;
        } catch (e) {
          if (codeGiltNicht(e)) {
            setUngueltig(true);
            return;
          }
          aendere(d.schluessel, { stand: 'fehler', fehler: e });
        }
      }
    } finally {
      setSendet(false);
    }
    setDateien((alt) => {
      const rest = alt.filter((d) => d.stand !== 'fertig');
      if (rest.length === 0) setAngekommen(gesendet);
      return rest;
    });
  };

  const rahmen = (inhalt: ReactNode) => (
    <div
      style={{
        minHeight: '100vh',
        background: rollen.grund,
        color: rollen.text,
        padding: token.padding,
        boxSizing: 'border-box',
      }}
    >
      <div style={{ maxWidth: 560, margin: '0 auto', display: 'grid', gap: token.margin }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: token.marginXS }}>
          <Bildmarke hoehe={18} linienFarbe="var(--lfh-text)" quadratFarbe="var(--lfh-marke)" />
          <Textstufe stufe="seitentitel">Dateien senden</Textstufe>
        </div>
        {inhalt}
      </div>
    </div>
  );

  if (code === '' || ungueltig || pruefung.data === false) {
    return rahmen(
      <Alert
        type="warning"
        showIcon
        data-lfh="eingang-ungueltig"
        title={CODE_UNGUELTIG}
        description={CODE_UNGUELTIG_WEITER}
      />,
    );
  }
  if (pruefung.isError) {
    return rahmen(
      <Alert
        type="error"
        showIcon
        title="Keine Verbindung zum Server"
        description={fehlerText(pruefung.error)}
        action={<Button onClick={() => void pruefung.refetch()}>Erneut prüfen</Button>}
      />,
    );
  }
  if (pruefung.data !== true) {
    return rahmen(<Textstufe ton="gedaempft">Lädt …</Textstufe>);
  }

  if (angekommen != null) {
    return rahmen(
      <Stapel abstand="md">
        <Textstufe stufe="ueberschrift" als="h2" data-lfh="eingang-danke">
          Danke, angekommen.
        </Textstufe>
        <Textstufe ton="text2">
          {angekommen === 1 ? '1 Datei gesendet.' : `${angekommen} Dateien gesendet.`}
        </Textstufe>
        <Button type="primary" size="large" block onClick={() => setAngekommen(null)}>
          Weitere Datei senden?
        </Button>
      </Stapel>,
    );
  }

  return rahmen(
    <Form<Absender>
      form={form}
      layout="vertical"
      requiredMark
      onFinish={(werte) => void senden(werte)}
      disabled={sendet}
    >
      <h1 style={{ ...schriftStil('ueberschrift'), margin: 0, marginBottom: token.margin }}>
        Fotos und Dateien senden
      </h1>
      <Feld name="name" label="Name" rules={[pflicht('Name', { whitespace: true })]}>
        <Input size="large" maxLength={ABSENDER_MAX} autoComplete="name" />
      </Feld>
      <Feld name="stelle" label="Stelle" rules={[pflicht('Stelle', { whitespace: true })]}>
        <Input size="large" maxLength={ABSENDER_MAX} autoComplete="organization" />
      </Feld>
      <Feld name="hinweis" label="Hinweis">
        <Input.TextArea maxLength={HINWEIS_MAX} autoSize={{ minRows: 2, maxRows: 5 }} />
      </Feld>
      <input
        ref={fotoRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => {
          dazu(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={dateiRef}
        type="file"
        accept={DOKUMENT_ACCEPT}
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          dazu(e.target.files);
          e.target.value = '';
        }}
      />
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: token.marginSM,
          marginBottom: token.margin,
        }}
      >
        <Button size="large" icon={<IconKamera />} onClick={() => fotoRef.current?.click()}>
          Foto aufnehmen
        </Button>
        <Button size="large" icon={<IconHochladen />} onClick={() => dateiRef.current?.click()}>
          Datei wählen
        </Button>
      </div>
      {dateien.length > 0 && (
        <ul
          aria-label="Gewählte Dateien"
          style={{ listStyle: 'none', padding: 0, margin: 0, marginBottom: token.margin }}
        >
          {dateien.map((d) => (
            <li
              key={d.schluessel}
              data-lfh="eingang-datei"
              style={{
                border: `1px solid ${rollen.linieStark}`,
                background: rollen.flaeche,
                padding: token.paddingSM,
                marginBottom: token.marginXS,
              }}
            >
              <div style={{ display: 'flex', gap: token.marginXS, alignItems: 'baseline' }}>
                <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                  <Textstufe stufe="mono">{d.datei.name}</Textstufe>
                </span>
                <Textstufe stufe="monoKlein" ton="schwach">
                  {formatGroesse(d.datei.size)}
                </Textstufe>
                {d.stand === 'wartet' || d.stand === 'fehler' ? (
                  <Button
                    type="link"
                    size="small"
                    onClick={() =>
                      setDateien((alt) => alt.filter((x) => x.schluessel !== d.schluessel))
                    }
                  >
                    Entfernen
                  </Button>
                ) : null}
              </div>
              {d.stand === 'sendet' && (
                <Progress
                  percent={d.anteil == null ? 0 : Math.round(d.anteil * 100)}
                  size="small"
                  status="active"
                />
              )}
              {d.stand === 'fehler' && (
                <Textstufe ton="alarm" als="div">
                  {fehlerText(d.fehler, 'Nicht gesendet')}
                </Textstufe>
              )}
            </li>
          ))}
        </ul>
      )}
      <Knopfreihe aria-label="Senden">
        <Button
          type="primary"
          size="large"
          block
          htmlType="submit"
          loading={sendet}
          disabled={dateien.length === 0}
        >
          Senden
        </Button>
      </Knopfreihe>
    </Form>,
  );
}
