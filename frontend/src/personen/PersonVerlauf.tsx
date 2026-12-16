import SichtungsTag from '../components/SichtungsTag';
import { Typography, theme } from 'antd';
import type { ReactNode } from 'react';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import type { PersonDetail } from '../api/types';
import { nummeriere, regionName } from './koerperschema/koerperschemaKern';
import {
  ANLASS_WORT,
  MASSNAHME_WORT,
  VERLETZUNG_ART_WORT,
  VERLETZUNG_SCHWERE_WORT,
  istNachgetragen,
  transportText,
} from './personMeta';
import VerbleibText from './VerbleibText';
import { Marke } from '../components/instrument/Marke';
import { pzcStandText } from './pzc';
import { vorsichtungText } from './vorsichtung';

const { useToken } = theme;

/** Namentliche Bestätigung am Gerät (LFH-1046) als Zusatz einer Verlaufszeile. */
function Bestaetigt({ name }: { name?: string | null }) {
  if (!name) return null;
  return <Typography.Text type="secondary"> · bestätigt: {name}</Typography.Text>;
}

/** Verfahren und Grund der geführten Vorsichtung in der Helfer-App (LLH-2449). */
function Vorsichtung({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <Typography.Text type="secondary" data-lfh="vorsichtung">
      {' '}
      · {text}
    </Typography.Text>
  );
}

/** Sichtung aus der Helfer-App (LLH-2444), mit dem Namen „gesichtet von“, falls bekannt. */
function HelferApp({ herkunft, name }: { herkunft?: string | null; name?: string | null }) {
  if (herkunft !== 'helfer_app') return null;
  return (
    <Typography.Text type="secondary"> · über Helfer-App{name ? ` · ${name}` : ''}</Typography.Text>
  );
}

/** Ein nachgereichter Eintrag (Spec `personen-verlauf`): angekommen nach seiner Erfassungszeit. */
function Nachgetragen({ erfassung, eingang }: { erfassung: string; eingang?: string | null }) {
  if (!istNachgetragen(erfassung, eingang)) return null;
  return (
    <Typography.Text type="secondary" data-lfh="nachgetragen">
      {' '}
      · nachgetragen <ZeitAnzeige wert={eingang} rolle="kurz" />
    </Typography.Text>
  );
}

/** Aufgehoben (Maßnahme, Verletzung): die Zeile bleibt, mit Zeitpunkt des Aufhebens. */
function Aufgehoben({ am }: { am?: string | null }) {
  if (!am) return null;
  return (
    <Typography.Text type="secondary" data-lfh="aufgehoben">
      {' '}
      · aufgehoben <ZeitAnzeige wert={am} rolle="zeitpunkt" />
    </Typography.Text>
  );
}

/**
 * Chronologischer Verlauf einer Person (neueste zuerst) — Sichtungen, Verlaufsnotizen, Verbleib,
 * Anlass, Transport, Maßnahmen und Verletzungen in einer Spur, für Drawer und Detailseite.
 * Aufgehobene Maßnahmen und Verletzungen bleiben stehen und sind als solche gekennzeichnet; ein nachgereichter
 * Eintrag steht zu seiner Erfassungszeit und trägt „nachgetragen“ (Change `y18v58dt-pat-kern`).
 * Die Überschrift bleibt beim Aufrufer. Zeitstempel über `ZeitAnzeige`, nie als roher Wire-String.
 */
export default function PersonVerlauf({ person }: { person: PersonDetail }) {
  const { token } = useToken();

  const eintraege: Array<{ key: string; at: string; node: ReactNode }> = [
    ...(person.sichtungen ?? []).map((s) => ({
      key: `s-${s.id}`,
      at: s.gesichtet_at,
      node: (
        <span>
          <SichtungsTag kategorie={s.kategorie} />
          {s.notiz && <Typography.Text type="secondary"> — {s.notiz}</Typography.Text>}
          <Bestaetigt name={s.bestaetigt_name} />
          <Vorsichtung text={vorsichtungText(s.verfahren, s.grund, s.blutung_gestoppt)} />
          <HelferApp herkunft={s.herkunft} name={s.herkunft_name} />
          <Nachgetragen erfassung={s.gesichtet_at} eingang={s.eingegangen_at} />
        </span>
      ),
    })),
    ...(person.notizen ?? []).map((n) => ({
      key: `n-${n.id}`,
      at: n.erfasst_at,
      node: (
        <span>
          <Marke>Notiz</Marke> {n.text}
          <Nachgetragen erfassung={n.erfasst_at} eingang={n.eingegangen_at} />
        </span>
      ),
    })),
    ...(person.verbleib ?? []).map((v) => ({
      key: `v-${v.id}`,
      at: v.zeitpunkt_at,
      node: (
        <span>
          <Marke>Verbleib</Marke> <VerbleibText verbleib={v} />
          <Bestaetigt name={v.bestaetigt_name} />
          <Nachgetragen erfassung={v.zeitpunkt_at} eingang={v.eingegangen_at} />
        </span>
      ),
    })),
    // Anlass der Hilfeleistung (LLH-1566): jeder Stand, ein leerer heißt „aufgehoben“.
    ...(person.anlaesse ?? []).map((a) => ({
      key: `a-${a.id}`,
      at: a.zeitpunkt_at,
      node: (
        <span>
          <Marke>Anlass</Marke> {a.anlass ? ANLASS_WORT[a.anlass] : 'aufgehoben'}
          <Nachgetragen erfassung={a.zeitpunkt_at} eingang={a.erfasst_at} />
        </span>
      ),
    })),
    ...(person.transporte ?? []).map((t) => ({
      key: `t-${t.id}`,
      at: t.zeitpunkt_at,
      node: (
        <span>
          <Marke>Transport</Marke>{' '}
          {[
            transportText({
              transport_prioritaet: t.prioritaet,
              transport_art: t.art,
              transport_fachrichtung: t.fachrichtung,
            }),
            pzcStandText({ indikation: t.pzc_indikation, dringlichkeit: t.pzc_dringlichkeit }),
            // Die Zuweisung der Leitstelle (LLH-2552) gehört zum Stand.
            t.zielklinik ? `Zielklinik ${t.zielklinik}` : null,
          ]
            .filter(Boolean)
            .join(' · ') || 'aufgehoben'}
          <Bestaetigt name={t.bestaetigt_name} />
          <Nachgetragen erfassung={t.zeitpunkt_at} eingang={t.erfasst_at} />
        </span>
      ),
    })),
    ...(person.massnahmen ?? []).map((m) => ({
      key: `m-${m.id}`,
      at: m.zeitpunkt_at,
      node: (
        <span data-aufgehoben={m.aufgehoben_at ? '' : undefined}>
          <Marke>Maßnahme</Marke> {MASSNAHME_WORT[m.art]}
          <Bestaetigt name={m.bestaetigt_name} />
          <Aufgehoben am={m.aufgehoben_at} />
          <Nachgetragen erfassung={m.zeitpunkt_at} eingang={m.erfasst_at} />
        </span>
      ),
    })),
    ...nummeriere(person.verletzungen ?? []).map(({ nummer, verletzung: v }) => ({
      key: `l-${v.id}`,
      at: v.zeitpunkt_at,
      node: (
        <span data-aufgehoben={v.aufgehoben_at ? '' : undefined}>
          <Marke>Verletzung</Marke> {nummer} {regionName(v.ansicht, v.region)} ·{' '}
          {VERLETZUNG_ART_WORT[v.art]}
          {v.schwere && ` · ${VERLETZUNG_SCHWERE_WORT[v.schwere]}`}
          {v.notiz && <Typography.Text type="secondary"> — {v.notiz}</Typography.Text>}
          <Bestaetigt name={v.bestaetigt_name} />
          <Aufgehoben am={v.aufgehoben_at} />
          <Nachgetragen erfassung={v.zeitpunkt_at} eingang={v.erfasst_at} />
        </span>
      ),
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  if (eintraege.length === 0) {
    return <Typography.Text type="secondary">noch kein Verlauf</Typography.Text>;
  }

  return (
    <ul style={{ listStyle: 'none', paddingLeft: 0, margin: 0 }}>
      {eintraege.map((e) => (
        <li
          key={e.key}
          style={{
            padding: `${token.paddingXXS}px 0`,
            borderBottom: `1px solid ${token.colorSplit}`,
          }}
        >
          <Typography.Text
            type="secondary"
            style={{ fontSize: token.fontSizeSM, marginRight: token.marginXS }}
          >
            <ZeitAnzeige wert={e.at} rolle="zeitpunkt" />
          </Typography.Text>
          {e.node}
        </li>
      ))}
    </ul>
  );
}
