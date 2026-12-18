import { Link } from 'react-router';
import type { Einheit, Einsatzabschnitt, SchichtplanGrenzwerte } from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import StaerkeAnzeige from '../../anzeige/StaerkeAnzeige';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { MenueAusloeser } from '../../components/MenueAusloeser';
import { Datenfeld, Datenraster, useRollen } from '../../components/instrument';
import type { EinheitPatchHandler } from '../../pages/einheit/EinheitKopf';
import { collectNachfahren } from '../../pages/einheit/einheitAnsichtKern';
import DauerMitEinstufung from '../DauerMitEinstufung';
import type { AbloesungPlanen } from '../meldebild/abloesungAusweg';
import type { Einstufung, LaufendeDauer } from '../zeitachse';
import type { ReactNode } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import { useUhr } from '../../abloesung/useUhr';
import {
  istRueckmeldungAlarm,
  MELDEWEG_WORT,
  RUECKMELDUNG_WORT,
} from '../../meldungen/rueckmeldung';
import type { RueckmeldungAnzeige } from '../meldebildRaster';
import { rueckmeldungText, RueckmeldungWert } from '../meldebild/einheitenSpalten';
import { RueckmeldungKnopf, type RueckmeldungErfassen } from './Ausweg';

/** Wert der Wahl „ohne“ in den Menüs (ein Menüschlüssel ist Text). */
const OHNE = 'ohne';

interface EinheitFelderProps {
  einheit: Einheit;
  einheiten: readonly Einheit[];
  abschnitte: readonly Einsatzabschnitt[] | undefined;
  /** Schreiben + Freigabe Einheiten; ohne stehen die Werte als Text. */
  canEdit: boolean;
  onPatch: EinheitPatchHandler;
  dienst: { dauer: LaufendeDauer; einstufung: Einstufung | null } | null;
  grenzwerte: SchichtplanGrenzwerte | undefined;
  /** Ausweg „Ablösung planen“, wenn die Dienstzeit einen Hinweis trägt. */
  abloesung: AbloesungPlanen | null;
  /**
   * Feld „Rückmeldung“ (LLH-2559): letzte Rückmeldung mit Zeit und Meldeweg. `erfassen` ist der
   * Knopf am Feld; steht ein Hinweis zur Rückmeldung, trägt der Hinweis ihn (`imHinweis`). Ohne
   * Freigabe der Meldungen fehlt das Feld.
   */
  rueckmeldung: {
    zustand: AbrufZustand;
    anzeige: RueckmeldungAnzeige | null;
    erfassen: RueckmeldungErfassen | null;
    imHinweis: boolean;
  };
  /** Feld „Status“ einer Einheit ohne Fahrzeug (LLH-2559): der Handstatus; sonst `null`. */
  status: ReactNode | null;
}

/**
 * Die Felder unter dem Kopf des Arbeitsplatzes (LLH-2542, Entwurf LLH-2294): Abschnitt,
 * Unterstellt, Stärke Ist/Soll, Dienst; seit LLH-2559 auch Rückmeldung und, ohne Fahrzeug, der
 * Status (vorher im Seitenblick der Seite „Kräfte“). Abschnitt und Unterstellt wählt ein Menü am Wert und
 * schicken genau ihr Feld über denselben Weg wie die Kopfdaten (Feld-CAS, `onPatch`); die übrigen
 * Angaben bleiben im Reiter „Angaben“.
 */
export default function EinheitFelder({
  einheit: e,
  einheiten,
  abschnitte,
  canEdit,
  onPatch,
  dienst,
  grenzwerte,
  abloesung,
  rueckmeldung,
  status,
}: EinheitFelderProps) {
  const { rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const abschnittName = e.abschnitt_name ?? null;
  const ueber = einheiten.find((x) => x.id === e.ueber_einheit_id) ?? null;
  const gesperrt = collectNachfahren(einheiten, e.id);
  const ueberWahl = einheiten
    .filter((x) => !gesperrt.has(x.id))
    .map((x) => ({ key: String(x.id), label: x.name }));
  const abschnittWahl = [...(abschnitte ?? [])]
    .sort((a, b) => a.sortier - b.sortier || a.id - b.id)
    .map((a) => ({ key: String(a.id), label: a.name }));

  return (
    <Datenraster spalten={4} beschriftung="Einheit im Überblick">
      <Datenfeld label="Abschnitt">
        {canEdit && abschnitte ? (
          <MenueAusloeser
            label={abschnittName ?? 'ohne Abschnitt'}
            winkel
            zugaenglicherName={`Abschnitt von ${e.name}`}
            gewaehlt={e.abschnitt_id != null ? String(e.abschnitt_id) : OHNE}
            eintraege={[{ key: OHNE, label: 'Ohne Abschnitt' }, ...abschnittWahl]}
            onWahl={(k) =>
              void onPatch(
                'Abschnitt',
                { abschnitt_id: k === OHNE ? null : Number(k) },
                { abschnitt_id: e.abschnitt_id ?? null },
              )
            }
          />
        ) : (
          (abschnittName ?? '—')
        )}
      </Datenfeld>
      <Datenfeld label="Unterstellt">
        {canEdit ? (
          <MenueAusloeser
            label={ueber?.name ?? 'keiner Einheit'}
            winkel
            zugaenglicherName={`${e.name} unterstellen`}
            gewaehlt={e.ueber_einheit_id != null ? String(e.ueber_einheit_id) : OHNE}
            eintraege={[{ key: OHNE, label: 'Keiner Einheit' }, ...ueberWahl]}
            onWahl={(k) =>
              void onPatch(
                'Über-Einheit',
                { ueber_einheit_id: k === OHNE ? null : Number(k) },
                { ueber_einheit_id: e.ueber_einheit_id ?? null },
              )
            }
          />
        ) : (
          (ueber?.name ?? '—')
        )}
      </Datenfeld>
      <Datenfeld label="Stärke Ist / Soll" mono>
        <StaerkeAnzeige wert={e.ist} />
        {' / '}
        {e.soll ? <StaerkeAnzeige wert={e.soll} /> : '—'}
      </Datenfeld>
      <Datenfeld label="Dienst">
        {dienst ? (
          <DauerMitEinstufung
            minuten={dienst.dauer.minuten}
            einstufung={dienst.einstufung}
            grenzwerte={grenzwerte}
            zeit={(utc) => zeitKurz(utc, konventionen)}
            lfh="einheit-dienst"
          />
        ) : (
          '—'
        )}
        {abloesung && 'ziel' in abloesung && (
          <>
            {' · '}
            <Link to={abloesung.ziel} style={{ color: rollen.bedienText }}>
              Ablösung planen
            </Link>
          </>
        )}
      </Datenfeld>
      {rueckmeldung.zustand !== 'gesperrt' && (
        <Datenfeld label="Rückmeldung">
          <RueckmeldungFeld {...rueckmeldung} />
        </Datenfeld>
      )}
      {status != null && <Datenfeld label="Status">{status}</Datenfeld>}
    </Datenraster>
  );
}

/** Wie die Spalte der Tafel: Laden und Fehler heißen nicht „keine Rückmeldung“. */
function RueckmeldungFeld({
  zustand,
  anzeige,
  erfassen,
  imHinweis,
}: EinheitFelderProps['rueckmeldung']) {
  const { rollen, token } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const jetzt = useUhr();
  if (zustand === 'laden') return <>…</>;
  if (zustand === 'fehler') {
    return <span style={{ color: rollen.gedaempft }}>nicht abrufbar</span>;
  }
  const letzte = anzeige?.letzte ?? null;
  return (
    <>
      <span
        data-lfh="einheit-rueckmeldung"
        style={{
          color: anzeige && istRueckmeldungAlarm(anzeige.zustand) ? rollen.alarmText : undefined,
        }}
        data-zustand={anzeige?.zustand}
        title={anzeige?.zustand === 'ohne_pflicht' ? RUECKMELDUNG_WORT.ohne_pflicht : undefined}
      >
        {anzeige ? (
          <RueckmeldungWert zustand={anzeige.zustand} text={rueckmeldungText(anzeige, jetzt)} />
        ) : (
          '—'
        )}
        {letzte &&
          `, ${zeitKurz(letzte.ereigniszeit, konventionen)} · ${MELDEWEG_WORT[letzte.meldeweg]}`}
      </span>
      {/* Einmal je Seite: steht ein Hinweis zur Rückmeldung, trägt er den Knopf. */}
      {erfassen && !imHinweis && (
        <div style={{ marginTop: token.marginXXS }}>
          <RueckmeldungKnopf erfassen={erfassen} />
        </div>
      )}
    </>
  );
}
