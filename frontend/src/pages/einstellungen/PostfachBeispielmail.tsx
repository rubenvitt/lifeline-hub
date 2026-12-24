import { useRef, useState } from 'react';
import { Button, Input } from 'antd';
import { useMutation } from '@tanstack/react-query';
import {
  Datenfeld,
  Datenraster,
  Knopfreihe,
  Paneel,
  Stapel,
  Status,
  Textstufe,
  monoStil,
} from '../../components/instrument';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { formatiere } from '../../anzeige/koordinaten';
import { SOFORT_ODER_NIE, checkPostfachMail, type PostfachMailEingabe } from '../../api/adapter';
import type { AdapterAbgewiesen, PostfachMailTest } from '../../api/types';
import {
  MELDUNG_ART_TEXT,
  POSTFACH_MAIL_MAX,
  POSTFACH_MAIL_ZU_GROSS,
  POSTFACH_PROFIL_TEXT,
  base64Von,
  ortZeile,
} from './postfachAnzeige';

/**
 * „Beispielmail“ einer Anbindung „Postfach“ (LLH-1195): Quelltext einfügen oder eine `.eml`
 * wählen, der Server liest sie nach den gespeicherten Einstellungen und zeigt, was er erkennt.
 * Nichts wird gespeichert; ein Vorschlag entsteht nicht.
 */
export default function PostfachBeispielmail({
  adapterId,
  darfPruefen,
}: {
  adapterId: string;
  darfPruefen: boolean;
}) {
  const [text, setText] = useState('');
  const [datei, setDatei] = useState<string | null>(null);
  const [zuGross, setZuGross] = useState(false);
  const eingabe = useRef<HTMLInputElement>(null);
  const pruefen = useMutation({
    mutationFn: (mail: PostfachMailEingabe) => checkPostfachMail(adapterId, mail),
    ...SOFORT_ODER_NIE,
  });

  const dateiGewaehlt = async (f: File | undefined) => {
    if (!f) return;
    pruefen.reset();
    setDatei(f.name);
    if (f.size > POSTFACH_MAIL_MAX) {
      setZuGross(true);
      return;
    }
    setZuGross(false);
    const bytes = new Uint8Array(await f.arrayBuffer());
    pruefen.mutate({ base64: base64Von(bytes) });
  };

  return (
    <Paneel titel="Beispielmail" koerperPolster>
      <div data-lfh="postfach-beispielmail">
        <Stapel abstand="sm">
          <Input.TextArea
            aria-label="Quelltext der Mail"
            placeholder="Quelltext der Mail"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setDatei(null);
              setZuGross(false);
            }}
            autoSize={{ minRows: 6, maxRows: 16 }}
            style={monoStil('monoKlein')}
            disabled={!darfPruefen}
          />
          <Knopfreihe>
            <Button
              type="primary"
              disabled={!darfPruefen || text.trim() === ''}
              loading={pruefen.isPending && datei == null}
              onClick={() => {
                setDatei(null);
                setZuGross(false);
                if (new TextEncoder().encode(text).length > POSTFACH_MAIL_MAX) {
                  setZuGross(true);
                  return;
                }
                pruefen.mutate({ text });
              }}
            >
              Prüfen
            </Button>
            <Button
              disabled={!darfPruefen}
              loading={pruefen.isPending && datei != null}
              onClick={() => eingabe.current?.click()}
            >
              Datei prüfen …
            </Button>
            <input
              ref={eingabe}
              type="file"
              accept=".eml,message/rfc822,text/plain"
              hidden
              data-lfh="postfach-beispielmail-datei"
              onChange={(e) => {
                void dateiGewaehlt(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {datei && (
              <Textstufe stufe="textKlein" ton="gedaempft">
                <span style={monoStil('monoKlein')}>{datei}</span>
              </Textstufe>
            )}
          </Knopfreihe>
          {zuGross && (
            <Textstufe stufe="textKlein" ton="alarm">
              {POSTFACH_MAIL_ZU_GROSS}
            </Textstufe>
          )}
          <SpeicherFehler fehler={pruefen.error} titel="Nicht gelesen" />
          {pruefen.data && <Ergebnis ergebnis={pruefen.data} />}
        </Stapel>
      </div>
    </Paneel>
  );
}

function Ergebnis({ ergebnis: e }: { ergebnis: PostfachMailTest }) {
  const { konventionen: konv } = useAnzeigeKonventionen();
  const a = e.alarm;
  const ort = a ? ortZeile(a.ort) : null;
  return (
    <div data-lfh="postfach-beispielmail-ergebnis" role="status">
      <Stapel abstand="sm">
        <Datenraster spalten={3} beschriftung="Mail">
          <Datenfeld label="Absender">
            <Stapel abstand="xxs" ausrichten="start">
              <span style={monoStil('mono')}>{e.sender ?? '–'}</span>
              <Status
                groesse="klein"
                ton={e.sender_allowed ? 'normal' : 'achtung'}
                wort={e.sender_allowed ? 'freigegeben' : 'nicht freigegeben'}
              />
            </Stapel>
          </Datenfeld>
          <Datenfeld label="Betreff">{e.subject ?? '–'}</Datenfeld>
          <Datenfeld label="Profil">
            <Stapel abstand="xxs">
              <span>{POSTFACH_PROFIL_TEXT[e.profile]}</span>
              {e.attachment && (
                <Textstufe stufe="textKlein" ton="gedaempft">
                  <span style={monoStil('monoKlein')}>{e.attachment}</span>
                </Textstufe>
              )}
            </Stapel>
          </Datenfeld>
        </Datenraster>
        {a ? (
          <Datenraster spalten={3} beschriftung="Erkannt">
            <Datenfeld label="Art">
              {MELDUNG_ART_TEXT[a.kind]}
              {a.is_test ? ' · Probe' : ''}
            </Datenfeld>
            <Datenfeld label="Stichwort">{a.stichwort ?? '–'}</Datenfeld>
            <Datenfeld label="Einsatznummer" mono>
              {a.einsatznummer ?? '–'}
            </Datenfeld>
            <Datenfeld label="Alarmzeit" mono>
              {a.alarmiert_at ? zeitKurz(a.alarmiert_at, konv) : '–'}
            </Datenfeld>
            <Datenfeld label="Einsatzort" breit>
              {ort ?? '–'}
              {a.lat != null && a.lon != null && (
                <Textstufe als="div" ton="gedaempft">
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatiere(a.lat, a.lon, konv.koordinatenformat ?? 'wgs84')}
                  </span>
                </Textstufe>
              )}
            </Datenfeld>
            {a.meldung && (
              <Datenfeld label="Meldung" breit>
                <span style={{ whiteSpace: 'pre-wrap' }}>{a.meldung}</span>
              </Datenfeld>
            )}
            {a.meldebild && (
              <Datenfeld label="Meldebild" breit>
                {a.meldebild}
              </Datenfeld>
            )}
            {(a.meldender_name || a.meldender_telefon) && (
              <Datenfeld label="Meldender" breit>
                {[a.meldender_name, a.meldender_telefon].filter(Boolean).join(' · ')}
              </Datenfeld>
            )}
          </Datenraster>
        ) : (
          <Status groesse="klein" ton="achtung" wort="nichts erkannt" />
        )}
      </Stapel>
    </div>
  );
}

/** Mails, die das Postfach liegen ließ: Anzahl, zuletzt, Absender der letzten (nur Admin). */
export function PostfachAbgewiesen({
  abgewiesen,
  zeit,
}: {
  abgewiesen: AdapterAbgewiesen | null | undefined;
  zeit: (w: string) => string;
}) {
  if (!abgewiesen) return <Datenfeld label="Abgewiesen">keine</Datenfeld>;
  return (
    <Datenfeld label="Abgewiesen">
      <span data-lfh="postfach-abgewiesen">
        <Stapel abstand="xxs">
          <span style={monoStil('mono')}>{abgewiesen.count}</span>
          {abgewiesen.last_at && (
            <Textstufe stufe="textKlein" ton="gedaempft">
              zuletzt <span style={monoStil('monoKlein')}>{zeit(abgewiesen.last_at)}</span>
            </Textstufe>
          )}
          {abgewiesen.last_sender && (
            <Textstufe stufe="textKlein" ton="gedaempft">
              <span style={monoStil('monoKlein')}>{abgewiesen.last_sender}</span>
            </Textstufe>
          )}
        </Stapel>
      </span>
    </Datenfeld>
  );
}
