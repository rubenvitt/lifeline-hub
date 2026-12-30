import { useTrenner } from '../components/instrument/kette';
import { Button, Flex, Space, Typography, theme } from 'antd';
import { memo, useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type {
  Einheit,
  EinsatzMaterial,
  Nachforderung,
  NachforderungStatus,
  NachforderungZusageEingabe,
  PatchNachforderung,
} from '../api/types';
import {
  NACHFORDERUNG_HANDLUNG,
  NACHFORDERUNG_STATUS,
  PrioBadge,
  StatusBadge,
} from '../kommunikation';
import KommKarte from '../kommunikation/KommKarte';
import { MenueAusloeser, type MenueEintrag } from '../components/MenueAusloeser';
import type { KartenAktion } from '../components/kartenKontext';
import { useKartenKontext } from '../components/useKartenKontext';
import type { Speicherung } from '../components/Erfassung';
import { vorText } from '../anzeige/dauer';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { Status, Textstufe, monoStil, schriftStil, useRollen } from '../components/instrument';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import type { ZeilenGrund } from '../components/useZeilenFehler';
import { KennungsLink } from '../components/kennungsLink';
import { registrierAnzeige } from '../api/einsatzPerson';
import { KEINE_BERECHTIGUNG } from '../einsatz/modulRegistry';
import { useMaterialOrtKontext } from '../kraefte/MaterialOrtAngabe';
import { mengeText, ortText, ortVon } from '../kraefte/materialPosten';
import {
  bereitstellungsraumDetailPfad,
  einheitDetailPfad,
  einsatzabschnittePfad,
  materialPfad,
} from '../routing/deeplinks';
import {
  isWeitereEinheit,
  kannEinheitUebernehmen,
  uebernommeneEinheiten,
} from './einheitUebernahme';
import { EINHEITEN_STUFE, einheitenSprungAufbau } from './einheitenSprung';
import { isErgaenzen, uebernommenePosten, uebernommeneMenge } from './materialUebernahme';
import { istUeberfaellig, kartenZeiten } from './nachforderungStufen';
import { adressatText, nachforderungName } from './nachforderungName';
import {
  EINHEITEN_VERKNUEPFT,
  einheitenGruppen,
  kannAbschliessen,
  ruecknahmeSperre,
  type EinheitenEinleitung,
} from './nurVorwaerts';
import { zielZeile, type ZielAbschnitt, type ZielNamen, type ZielRaum } from './zielVorschlaege';
import { zusageZeilen } from './zusage';
import ZusageFormular from './ZusageFormular';
import BearbeitenFormular from './BearbeitenFormular';
import SendenDialog from '../ausgang/SendenDialog';
import Versandliste from '../ausgang/Versandliste';

const { Text } = Typography;

/** Nächster linearer Status (für die Weiterschalten-Aktion). */
const NAECHSTER: Partial<Record<NachforderungStatus, NachforderungStatus>> = {
  angefordert: 'zugesagt',
  zugesagt: 'unterwegs',
  unterwegs: 'eingetroffen',
};

/** Ein übernommener Posten, wie die Karte ihn aus der Material-Query liest (LLH-1226 D10). */
export type UebernahmePosten = Pick<
  EinsatzMaterial,
  | 'id'
  | 'bezeichnung'
  | 'art'
  | 'menge'
  | 'ausgegeben'
  | 'einheit_id'
  | 'einsatz_fahrzeug_id'
  | 'uhs_id'
  | 'br_id'
  | 'beendet_at'
>;

/** Eine übernommene Einheit, wie die Karte sie aus der Einheiten-Query liest (LLH-1383 D9). */
export type UebernahmeEinheit = Pick<Einheit, 'id' | 'name' | 'funkrufname'>;

/** Eine Betreuungsstelle, wie die Karte ihren Bezug zeigt (LLH-1082): Name und Sprung dorthin. */
export interface StellenVerweis {
  name: string;
  pfad: string;
}

/** Das Formular, das an einer Karte offen ist (LLH-1097 D10): höchstens eines je Seite. */
export type KartenFormular = 'zusage' | 'bearbeiten';

/**
 * Die Einträge des ⋮-Menüs: an einer offenen Karte Bearbeiten und die Abschlüsse (D10), an einer
 * eingetroffenen die Rücknahme des Eintreffens (LLH-1539).
 */
type MenueAktion =
  'bearbeiten' | 'senden' | 'zurueckziehen' | 'ablehnen' | 'eintreffen-zuruecknehmen';

/** Zustand eines aus dem Einsatz genommenen Postens, Wortlaut der Materialliste (LLH-1093). */
const AUS_DEM_EINSATZ = 'aus dem Einsatz genommen';

/**
 * Ziel von „Material ›“ (LLH-1260): der Posten, wenn genau einer noch im Einsatz steht. Bei
 * mehreren gibt es kein eindeutiges Ziel, ein herausgenommener steht nicht in der Liste; dann
 * führt der Sprung in die Liste, wo die Zeilen „aus Nachforderung: …“ tragen.
 */
function sprungZiel(posten: readonly UebernahmePosten[]): number | undefined {
  const aktiv = posten.filter((p) => p.beendet_at == null);
  return aktiv.length === 1 ? aktiv[0].id : undefined;
}

/**
 * Die übernommenen Posten mit Bezeichnung, Menge und Ort (D10), darunter „übernommen 1200 von
 * 2000“ und der Sprung in die Materialliste. Eigene Komponente, damit die Orte (Einheiten, UHS …)
 * nur geladen werden, wenn eine Karte Posten zeigt; die Abrufe teilen die Schlüssel der
 * Materialliste.
 */
function UebernommenePosten({
  nachforderung: n,
  posten,
}: {
  nachforderung: Pick<Nachforderung, 'einsatz_id' | 'anzahl' | 'material_ids'>;
  posten: readonly UebernahmePosten[];
}) {
  const { kontext } = useMaterialOrtKontext(n.einsatz_id, false, posten);
  return (
    <div data-lfh="nachforderung-posten">
      {posten.map((p) => (
        <Textstufe key={p.id} als="div">
          {[
            p.bezeichnung,
            mengeText(p),
            p.beendet_at ? AUS_DEM_EINSATZ : ortText(ortVon(p), kontext.namen),
          ].join(' · ')}
        </Textstufe>
      ))}
      {n.anzahl != null && (
        <Textstufe stufe="textKlein" ton="gedaempft" als="div">
          übernommen {uebernommeneMenge(n, posten)} von {n.anzahl}
        </Textstufe>
      )}
      {/* Ein Sprung ist keine Handlung (LFH-616): eine Zeile, abgesetzt von den Knöpfen. */}
      <div data-lfh="inspector-sprung">
        <KennungsLink to={materialPfad(n.einsatz_id, { material: sprungZiel(posten) })}>
          Material{' '}
          <span aria-hidden="true" className="lfh-sprung-zeichen">
            ›
          </span>
        </KennungsLink>
      </div>
    </div>
  );
}

/**
 * Die verknüpften Einheiten (LLH-1383 D9): „Als Einheit übernommen: 83-1 ›, 83-2 ›“, je Einheit
 * der Sprung in ihr Detail; am Raum verknüpfte in einer eigenen Zeile „Am Raum eingetroffen: …“
 * davor (LLH-1395, LLH-1445, `einheitenGruppen`).
 */
function UebernommeneEinheiten({
  nachforderung: n,
  einheitenJeId,
}: {
  nachforderung: Pick<
    Nachforderung,
    'einsatz_id' | 'einheit_ids' | 'einheit_ids_am_raum' | 'status'
  >;
  einheitenJeId: ReadonlyMap<number, UebernahmeEinheit> | null | undefined;
}) {
  return einheitenGruppen(n).map((g) => (
    <EinheitenZeile
      key={g.einleitung}
      einsatzId={n.einsatz_id}
      einleitung={g.einleitung}
      ids={g.ids}
      einheitenJeId={einheitenJeId}
    />
  ));
}

/**
 * Eine Zeile verknüpfter Einheiten eines Wegs. Kennt die Seite keine davon (Modul nicht
 * freigegeben, Liste noch nicht da), steht nur die Zahl; eine unbekannte (aufgelöste) zählt als
 * „weitere“.
 */
function EinheitenZeile({
  einsatzId,
  einleitung,
  ids,
  einheitenJeId,
}: {
  einsatzId: number;
  einleitung: EinheitenEinleitung;
  ids: number[];
  einheitenJeId: ReadonlyMap<number, UebernahmeEinheit> | null | undefined;
}) {
  const { token } = theme.useToken();
  const bekannt = einheitenJeId ? uebernommeneEinheiten({ einheit_ids: ids }, einheitenJeId) : [];
  if (bekannt.length === 0) {
    const zahl = ids.length === 1 ? '1 Einheit' : `${ids.length} Einheiten`;
    return (
      <Text
        type="secondary"
        // Block: mit zwei Wegen stehen beide Zeilen im selben Space-Item der Karte (LLH-1445).
        style={{ display: 'block', ...schriftStil(EINHEITEN_STUFE) }}
        data-lfh="nachforderung-einheiten"
      >
        {zahl} {einleitung === 'Am Raum eingetroffen' ? 'am Raum eingetroffen' : 'übernommen'}
      </Text>
    );
  }
  // Eine aufgelöste Einheit kennt die Liste der aktiven nicht: sie zählt mit.
  const weitere = ids.length - bekannt.length;
  // Fließend im Satz (kompakt) oder gereiht mit vollem Boden (Tablet, Handschuh), LLH-1410.
  const aufbau = einheitenSprungAufbau(token);
  const gereiht = aufbau.art === 'gereiht';
  return (
    <Text
      style={
        gereiht
          ? {
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              columnGap: token.marginXXS,
              ...schriftStil(EINHEITEN_STUFE),
            }
          : { display: 'block', ...schriftStil(EINHEITEN_STUFE) }
      }
      data-lfh="nachforderung-einheiten"
    >
      {einleitung}:{' '}
      {bekannt.map((e, i) => {
        const ziel = einheitDetailPfad(einsatzId, e.id);
        const inhalt = (
          <>
            {e.funkrufname?.trim() || e.name}{' '}
            <span aria-hidden="true" className="lfh-sprung-zeichen">
              ›
            </span>
          </>
        );
        // Das Komma hängt am Link, damit es nie allein eine Zeile beginnt.
        const komma = i < bekannt.length - 1 || weitere > 0 ? ',' : null;
        return (
          <span key={e.id}>
            {i > 0 && ' '}
            {aufbau.art === 'fliessend' ? (
              <Link to={ziel} style={aufbau.link}>
                {inhalt}
              </Link>
            ) : (
              <KennungsLink to={ziel}>{inhalt}</KennungsLink>
            )}
            {komma}
          </span>
        );
      })}
      {weitere > 0 && ` ${weitere} weitere`}
    </Text>
  );
}

/**
 * Ein gesperrter Übernahme-Knopf mit dem Grund sichtbar daneben (M16, LFH-1078); ohne eigenen
 * Grund „Keine Berechtigung“, an der Einheit der aus `zielmodulGrund` (LLH-2525).
 */
function GesperrterKnopf({
  etikett,
  grundId,
  grund = KEINE_BERECHTIGUNG,
}: {
  etikett: string;
  grundId: string;
  grund?: string;
}) {
  const { token } = theme.useToken();
  return (
    <Space size={token.marginSM} wrap>
      <Button disabled title={grund} aria-describedby={grundId}>
        {etikett}
      </Button>
      <Text type="secondary" id={grundId}>
        {grund}
      </Text>
    </Space>
  );
}

interface NachforderungKarteProps {
  nachforderung: Nachforderung;
  /**
   * Die Stufe der Spalte, in der die Karte steht (LLH-1078). Weicht der Status ab, weil die
   * Zuflussschleuse die Karte an ihrem Ort hält, nennt die Karte ihren Status selbst.
   */
  spaltenStufe?: NachforderungStatus;
  /** Takt der Seite in ms für das Alter „vor 42 min“ (primitiv, `memo` bleibt wirksam). */
  jetzt?: number;
  darfSchreiben?: boolean;
  onStatus?: (id: number, status: NachforderungStatus) => void;
  /**
   * Öffnet den Dialog „Eintreffen“ der Seite (LLH-2296): „Eintreffen melden“ in „Unterwegs“ und
   * als zweiter Knopf in „Zugesagt“. Ohne schaltet „Eintreffen melden“ direkt über `onStatus`.
   */
  onEintreffen?: (id: number) => void;
  onAblehnen?: (id: number) => void;
  /** Öffnet den Dialog „Zurückziehen“ der Seite (LLH-1097 D8). */
  onZurueckziehen?: (id: number) => void;
  /**
   * Das an dieser Karte offene Formular (LLH-1097 D10), `null` ohne. Den Zustand hält die Seite:
   * offen ist höchstens eines, und solange hält das Board still.
   */
  formular?: KartenFormular | null;
  /** Öffnet (`art`) oder schließt (`null`) das Formular dieser Karte. */
  onFormular?: (id: number, art: KartenFormular | null) => void;
  /** Zusage senden; **muss bei Ablehnung ablehnen** (`mutateAsync`). */
  onZusage?: (id: number, zusage: NachforderungZusageEingabe) => Promise<unknown>;
  /** Änderung senden; **muss bei Ablehnung ablehnen** (`mutateAsync`). */
  onBearbeiten?: (id: number, aenderung: PatchNachforderung) => Promise<unknown>;
  /** Die Mutation des offenen Formulars: ihr Fehler steht im Formular. Nur an dessen Karte. */
  formularSpeicherung?: Speicherung;
  /** Räume und Abschnitte für „Wohin“ beim Bearbeiten; nur an der Karte mit offenem Formular. */
  raeume?: readonly ZielRaum[];
  abschnitte?: readonly ZielAbschnitt[];
  /** „Wohin“ beim Bearbeiten: Raum anlegen (LLH-2412); ohne Recht fehlt es. */
  onRaumAnlegen?: ((name: string) => Promise<unknown>) | null;
  /** Grund der zuletzt abgelehnten Fortschaltung, aus `components/useZeilenFehler.ts`. */
  fehlerGrund?: ZeilenGrund | null;
  /**
   * Bekannte Posten der Materialliste je Kennung (LLH-1226 D8/D10), stabil über den Datenstand
   * der Seite. `null`/fehlend: Modul Material nicht freigegeben oder Liste nicht da — dann nur
   * die Zahl der übernommenen Posten.
   */
  materialJeId?: ReadonlyMap<number, UebernahmePosten> | null;
  /**
   * Grund, wenn „Als Material übernehmen“ gesperrt steht: Modul Material nicht freigegeben oder
   * ohne Schreibrecht dort (LLH-2525); fehlt = frei.
   */
  materialGesperrt?: string;
  /** Öffnet den Dialog „Als Material übernehmen“ (an eingetroffenen Karten). */
  onMaterialUebernehmen?: (id: number) => void;
  /**
   * Öffnet den Dialog „Erfassten Posten zuordnen …“ (LLH-1259 D5): ein schon erfasster Posten
   * bekommt den Bezug, statt dass die Übernahme einen zweiten anlegt.
   */
  onPostenZuordnen?: (id: number) => void;
  /**
   * Bekannte Einheiten je Kennung (LLH-1383 D9), stabil über den Datenstand der Seite.
   * `null`/fehlend: Modul Einheiten nicht freigegeben oder Liste nicht da — dann nur die Zahl.
   */
  einheitenJeId?: ReadonlyMap<number, UebernahmeEinheit> | null;
  /**
   * Grund, wenn „Als Einheit übernehmen“ gesperrt steht: Freigabe oder Schreibrecht Einheiten
   * fehlt (`zielmodulGrund`, LLH-2525). Fehlt = frei.
   */
  einheitGesperrt?: string;
  /** Öffnet den Dialog „Als Einheit übernehmen“ (an eingetroffenen Karten). */
  onEinheitUebernehmen?: (id: number) => void;
  /** Vorschläge für „Wer“ an Zusage und Bearbeiten (D10), stabil über den Datenstand. */
  werVorschlaege?: readonly string[];
  /** Deeplink-Hervorhebung `?nachforderung=` (LLH-1226 D10, Spec `deeplink-hervorhebung`). */
  hervorgehoben?: boolean;
  /** Die Fortschaltung dieser Karte läuft: der Knopf zeigt es sofort (Kriterium 3). */
  laeuft?: boolean;
  /**
   * Bekannte Betreuungsstellen je Kennung (LLH-1082, design.md D7), stabil über den Datenstand
   * der Seite. `null`/fehlend: Modul Betreuung nicht freigegeben oder Übersicht nicht da — dann
   * „Für eine Betreuungsstelle“ ohne Namen und Sprung.
   */
  stellenJeId?: ReadonlyMap<number, StellenVerweis> | null;
  /**
   * Namen der Ziele (LLH-1089, design.md D10), stabil über den Datenstand der Seite. Ohne Namen
   * steht „→ Bereitstellungsraum“ bzw. „→ Einsatzabschnitt“.
   */
  zielNamen?: ZielNamen | null;
  /**
   * Sprung auf eine Person (LLH-1573, design.md D7), nur mit Freigabe Personen; ohne steht „Für
   * R-12“ als Text (die Registriernummer ist pseudonym wie im ETB).
   */
  personPfad?: ((personId: number) => string) | null;
}

/** Pfad auf das Ziel einer Nachforderung (Raum oder Abschnitt mit bekanntem Namen), sonst `null`. */
function zielVerweis(n: Nachforderung, namen: ZielNamen | null | undefined): string | null {
  if (n.ziel_br_id != null) {
    return namen?.raeume?.has(n.ziel_br_id)
      ? bereitstellungsraumDetailPfad(n.einsatz_id, n.ziel_br_id)
      : null;
  }
  if (n.ziel_abschnitt_id != null) {
    return namen?.abschnitte?.has(n.ziel_abschnitt_id)
      ? einsatzabschnittePfad(n.einsatz_id, { abschnitt: n.ziel_abschnitt_id })
      : null;
  }
  return null;
}

/** Zeile „Für R-12“ einer Nachforderung mit Personenbezug (LLH-1573, design.md D7). */
function PersonBezugZeile({
  nr,
  pfad,
}: {
  nr: number | null | undefined;
  pfad: string | undefined;
}) {
  const kennung = nr != null ? registrierAnzeige(nr) : 'eine Person';
  return (
    <Text type="secondary" style={schriftStil('text')} data-lfh="nachforderung-person">
      Für{' '}
      {pfad && nr != null ? (
        <KennungsLink to={pfad}>
          {kennung}{' '}
          <span aria-hidden="true" className="lfh-sprung-zeichen">
            ›
          </span>
        </KennungsLink>
      ) : (
        kennung
      )}
    </Text>
  );
}

/** Zeile „Für Betreuungsstelle …“ einer Nachforderung mit Stellenbezug (LLH-1082). */
function StellenBezug({ verweis }: { verweis: StellenVerweis | undefined }) {
  if (!verweis) {
    return (
      <Text type="secondary" style={schriftStil('text')} data-lfh="nachforderung-stelle">
        Für eine Betreuungsstelle
      </Text>
    );
  }
  return (
    <Text type="secondary" style={schriftStil('text')} data-lfh="nachforderung-stelle">
      Für Betreuungsstelle{' '}
      <KennungsLink to={verweis.pfad}>
        {verweis.name}{' '}
        <span aria-hidden="true" className="lfh-sprung-zeichen">
          ›
        </span>
      </KennungsLink>
    </Text>
  );
}

/**
 * Karte einer Nachforderung im Board (LLH-1078, Spec `nachforderungen-board`): kompakt —
 * Priorität und Alter seit der Anforderung, „Menge × Art“, Adressat, Bedarf, Zusage (Wer,
 * Teilung, LLH-1097 D11), Zeitzeilen (`kartenZeiten`, mit dem erwarteten Eintreffen),
 * übernommenes Material, Grund einer Ablehnung oder des Zurückziehens. Genau eine Primäraktion:
 * die Fortschaltung um eine Stufe; „Zusage erfassen“ öffnet dafür das Formular an der Karte.
 * Bearbeiten, Zurückziehen und Ablehnen stehen im ⋮-Menü (D10), an der eingetroffenen Karte
 * „Eintreffen zurücknehmen“ (LLH-1539).
 */
export default memo(NachforderungKarte);

/** `memo` (LFH-949, D7): ein Live-Ereignis mit einer geänderten Nachforderung rendert eine Karte. */
function NachforderungKarte({
  nachforderung: n,
  spaltenStufe,
  jetzt,
  darfSchreiben,
  onStatus,
  onEintreffen,
  onAblehnen,
  onZurueckziehen,
  formular = null,
  onFormular,
  onZusage,
  onBearbeiten,
  formularSpeicherung,
  raeume,
  abschnitte,
  onRaumAnlegen,
  fehlerGrund,
  materialJeId,
  materialGesperrt,
  onMaterialUebernehmen,
  onPostenZuordnen,
  einheitenJeId,
  einheitGesperrt,
  onEinheitUebernehmen,
  werVorschlaege,
  hervorgehoben = false,
  laeuft = false,
  stellenJeId,
  zielNamen,
  personPfad,
}: NachforderungKarteProps) {
  const { zeitpunkt } = useAnzeigeKonventionen();
  const { token, rollen } = useRollen();
  const sperrgrundId = useId();
  const einheitSperrgrundId = useId();
  const [sendenOffen, setSendenOffen] = useState(false);
  const status = NACHFORDERUNG_STATUS[n.status] ?? NACHFORDERUNG_STATUS.angefordert;
  const next = NAECHSTER[n.status];
  const abgelehnt = n.status === 'abgelehnt';
  const zurueckgezogen = n.status === 'zurueckgezogen';
  const ueberfaellig = jetzt != null && istUeberfaellig(n, jetzt);
  const name = nachforderungName(n);
  const menge = n.anzahl != null ? `${n.anzahl}× ` : '';
  const adressat = adressatText(n);
  // Im Board nennt die Stufe der Spaltenkopf bzw. das gewählte Segment; eine gehaltene Karte, die
  // inzwischen weiter ist, trägt ihre neue Stufe selbst. Ohne Spalte steht sie immer.
  const statusZeigen = spaltenStufe !== n.status;
  const zeiten = kartenZeiten(n, zeitpunkt, jetzt, useTrenner());
  const ziel = zielZeile(n, zielNamen);
  // Das Ziel ist das andere Ende der Verknüpfung (LLH-2275, „Eine Verknüpfung steht an beiden
  // Enden“): Raum und Abschnitt führen auf ihre Ansicht. Nur mit bekanntem Namen — ohne ist das
  // Modul nicht freigegeben oder die Liste nicht da, „→ Bereitstellungsraum“ bleibt Text. Ein frei
  // getipptes Ziel hat keine Ansicht.
  const zielPfad = zielVerweis(n, zielNamen);
  const zusage = zusageZeilen(n);
  // Die Zusage geht über das Formular an der Karte, sobald die Seite es führt (LLH-1097 D10).
  const zusageAlsFormular = next === 'zugesagt' && onFormular != null && onZusage != null;
  const offenesFormular = darfSchreiben && n.ist_offen ? formular : null;

  /*
   * Bearbeiten, Zurückziehen und Ablehnen gebündelt (D10, ab drei Aktionen): beide Abschlüsse sind
   * unumkehrbar und stehen rot hinter dem Trenner; jeder fragt im Dialog der Seite mit Grund. Mit
   * verknüpfter Einheit lehnt der Server beide ab (LLH-1387 D5): sie stehen gesperrt mit dem Grund
   * im Eintrag (LLH-1395, Muster LFH-966), statt in eine 422 zu führen.
   */
  const abschlussGesperrt = !kannAbschliessen(n);
  const abschluss = (
    key: 'zurueckziehen' | 'ablehnen',
    label: string,
  ): MenueEintrag<MenueAktion> =>
    abschlussGesperrt
      ? { key, label: `${label} (${EINHEITEN_VERKNUEPFT})`, gefahr: true, gesperrt: true }
      : { key, label, gefahr: true };
  // Senden per E-Mail (LLH-2093): jede Nachforderung, die nicht zurückgezogen oder abgelehnt ist
  // (der Server lehnt sonst mit 422 ab); schreibt der Ausgangskorb, nicht die Nachforderung.
  const sendenEintrag: MenueEintrag<MenueAktion> | null =
    darfSchreiben && !abgelehnt && !zurueckgezogen ? { key: 'senden', label: 'Senden' } : null;
  const menue: MenueEintrag<MenueAktion>[] =
    darfSchreiben && n.ist_offen
      ? [
          ...(onFormular && onBearbeiten
            ? [{ key: 'bearbeiten' as const, label: 'Bearbeiten' }]
            : []),
          ...(sendenEintrag ? [sendenEintrag] : []),
          ...(onZurueckziehen ? [abschluss('zurueckziehen', 'Zurückziehen')] : []),
          ...(onAblehnen ? [abschluss('ablehnen', 'Ablehnen')] : []),
        ]
      : [];
  // Gesperrt, wo der Server die Rücknahme ablehnt (übernommenes Material, verknüpfte Einheit).
  const eintreffenSperre = n.status === 'eingetroffen' ? ruecknahmeSperre(n) : null;
  const waehle = (key: MenueAktion) => {
    if (key === 'senden') setSendenOffen(true);
    else if (key === 'eintreffen-zuruecknehmen') {
      if (eintreffenSperre == null) onStatus?.(n.id, 'unterwegs');
    } else if (key === 'bearbeiten') onFormular?.(n.id, 'bearbeiten');
    else if (abschlussGesperrt) return;
    else if (key === 'zurueckziehen') onZurueckziehen?.(n.id);
    else onAblehnen?.(n.id);
  };

  /*
   * Die Handlungen der Karte als Daten (LLH-1598, Spec `datensatz-aktionsmenue`, „Eine Karte mit
   * mehreren Knöpfen …“): die Knöpfe und das ⋮ unten lesen Etikett, Sperre und Wirkung von hier,
   * das Kontextmenü zeigt alle, erst die Knöpfe, dann die Einträge der ⋮-Menüs.
   *
   * Solange ein Formular an der Karte offen ist, stehen seine Knöpfe allein: der Öffner ist weg.
   *
   * Fortschaltung mit EINEM Klick; der Rückweg steht im Rückgängig-Toast, und `uebergang_erlaubt`
   * nimmt die Rücknahme um genau eine Stufe an. Der Knopf nennt die Handlung („Zusage erfassen"),
   * nicht den Zielstatus (LFH-959). Umrandet, nicht gefüllt: gefüllt ist nur die Primäraktion im
   * Seitenkopf, sonst stünde das Board voller Blau.
   */
  const offenSchreibbar = !!(darfSchreiben && n.ist_offen && offenesFormular == null);
  const fortschalten: KartenAktion | null = !offenSchreibbar
    ? null
    : zusageAlsFormular
      ? {
          key: 'next',
          label: NACHFORDERUNG_HANDLUNG.zugesagt,
          onWahl: () => onFormular(n.id, 'zusage'),
        }
      : next === 'eingetroffen' && onEintreffen
        ? {
            key: 'next',
            label: NACHFORDERUNG_HANDLUNG.eingetroffen,
            onWahl: () => onEintreffen(n.id),
          }
        : next && onStatus
          ? {
              key: 'next',
              label: NACHFORDERUNG_HANDLUNG[next],
              onWahl: () => onStatus(n.id, next),
            }
          : null;
  /*
   * „Eintreffen melden“ schon in „Zugesagt“ (LLH-2296, Frage 4): viele Kräfte melden keine Abfahrt.
   * Zweiter Knopf neben „Abfahrt melden“; der Dialog schaltet direkt auf „Eingetroffen“.
   */
  const eintreffenAktion: KartenAktion | null =
    offenSchreibbar && n.status === 'zugesagt' && onEintreffen
      ? {
          key: 'eintreffen',
          label: NACHFORDERUNG_HANDLUNG.eingetroffen,
          onWahl: () => onEintreffen(n.id),
        }
      : null;
  const menueAktionen: KartenAktion<MenueAktion>[] = offenSchreibbar
    ? menue.map((e) => ({ ...e, onWahl: () => waehle(e.key) }))
    : [];
  /*
   * Übernahme an der eingetroffenen Karte (LLH-1226 D10, LLH-1383 D9): der Knopf nennt die
   * Handlung, „Weiteren Posten übernehmen“ bzw. „Weitere Einheit übernehmen“, sobald schon etwas
   * verknüpft ist (LFH-959). Material und Einheit schließen sich aus: wer eines übernommen hat,
   * sieht den anderen Knopf nicht mehr. Ohne Freigabe steht der Knopf gesperrt mit dem Grund
   * sichtbar daneben, nicht nur im Tooltip (M16, LFH-1078).
   */
  const eingetroffen = !!darfSchreiben && n.status === 'eingetroffen';
  const einheitAktion: KartenAktion | null =
    eingetroffen && onEinheitUebernehmen && kannEinheitUebernehmen(n)
      ? {
          key: 'einheit',
          label: isWeitereEinheit(n) ? 'Weitere Einheit übernehmen' : 'Als Einheit übernehmen',
          onWahl: () => onEinheitUebernehmen(n.id),
          ...(einheitGesperrt != null
            ? { gesperrt: true as const, sperrgrund: einheitGesperrt }
            : {}),
        }
      : null;
  const materialAktion: KartenAktion | null =
    eingetroffen && onMaterialUebernehmen && n.einheit_ids.length === 0
      ? {
          key: 'material',
          label: isErgaenzen(n) ? 'Weiteren Posten übernehmen' : 'Als Material übernehmen',
          onWahl: () => onMaterialUebernehmen(n.id),
          ...(materialGesperrt != null
            ? { gesperrt: true as const, sperrgrund: materialGesperrt }
            : {}),
        }
      : null;
  // Der zweite Weg (LLH-1259 D5); gesperrt nennt „Als Material übernehmen“ schon den Grund.
  const zuordnenAktion: KartenAktion | null =
    eingetroffen && onPostenZuordnen && n.einheit_ids.length === 0 && materialGesperrt == null
      ? {
          key: 'zuordnen',
          label: 'Erfassten Posten zuordnen …',
          onWahl: () => onPostenZuordnen(n.id),
        }
      : null;
  /*
   * Rückweg aus „Eingetroffen“ (LLH-1539): dauerhaft im ⋮-Menü, nicht nur im Rückgängig-Toast
   * direkt nach dem Eintreffen. Der Server nimmt genau eine Stufe zurück (`uebergang_erlaubt`);
   * mit übernommenem Material oder verknüpfter Einheit lehnt er ab, dann steht der Eintrag
   * gesperrt mit dem Grund (Muster LLH-1395). Nicht rot: der Rückgängig-Toast danach führt
   * wieder vor. Eine Ablehnung steht über den Knöpfen dieser Karte (`fehlerGrund`).
   */
  const ruecknahmeEintrag: MenueEintrag<MenueAktion> | null =
    eingetroffen && onStatus
      ? eintreffenSperre == null
        ? { key: 'eintreffen-zuruecknehmen', label: 'Eintreffen zurücknehmen' }
        : {
            key: 'eintreffen-zuruecknehmen',
            label: `Eintreffen zurücknehmen (${eintreffenSperre})`,
            gesperrt: true,
          }
      : null;
  // Am eingetroffenen Satz hängt „Senden“ am Menü der Rücknahme (kein offenes Menü dort).
  const sendenAmEingetroffenen = eingetroffen && sendenEintrag ? sendenEintrag : null;
  const kartenAktionen: KartenAktion[] = [
    ...(fortschalten ? [{ ...fortschalten, ...(laeuft ? { gesperrt: true as const } : {}) }] : []),
    ...(eintreffenAktion
      ? [{ ...eintreffenAktion, ...(laeuft ? { gesperrt: true as const } : {}) }]
      : []),
    ...[einheitAktion, materialAktion, zuordnenAktion].filter((a) => a != null),
    ...menueAktionen,
    ...(sendenAmEingetroffenen
      ? [{ ...sendenAmEingetroffenen, onWahl: () => waehle('senden') }]
      : []),
    ...(ruecknahmeEintrag
      ? [
          {
            ...ruecknahmeEintrag,
            ...(laeuft ? { gesperrt: true as const } : {}),
            onWahl: () => waehle('eintreffen-zuruecknehmen'),
          },
        ]
      : []),
  ];
  const { ausloeser, menue: kontextMenue } = useKartenKontext({
    aktionen: kartenAktionen,
    zugaenglicherName: `Aktionen zu Nachforderung ${name}`,
  });

  const knopf = (a: KartenAktion, grundId: string) =>
    a.gesperrt ? (
      <GesperrterKnopf key={a.key} etikett={a.label} grundId={grundId} grund={a.sperrgrund} />
    ) : (
      <Button key={a.key} onClick={a.onWahl}>
        {a.label}
      </Button>
    );
  const aktionen: ReactNode[] = [
    fortschalten ? (
      <Button key="next" loading={laeuft} onClick={fortschalten.onWahl}>
        {fortschalten.label}
      </Button>
    ) : null,
    eintreffenAktion ? (
      <Button key="eintreffen" disabled={laeuft} onClick={eintreffenAktion.onWahl}>
        {eintreffenAktion.label}
      </Button>
    ) : null,
    menueAktionen.length > 0 ? (
      <MenueAusloeser<MenueAktion>
        key="menue"
        eintraege={menue}
        zugaenglicherName={`Aktionen zu Nachforderung ${name}`}
        onWahl={waehle}
      />
    ) : null,
    einheitAktion ? knopf(einheitAktion, einheitSperrgrundId) : null,
    materialAktion ? knopf(materialAktion, sperrgrundId) : null,
    zuordnenAktion ? knopf(zuordnenAktion, sperrgrundId) : null,
    ruecknahmeEintrag ? (
      <MenueAusloeser<MenueAktion>
        key="ruecknahme"
        eintraege={[ruecknahmeEintrag, ...(sendenAmEingetroffenen ? [sendenAmEingetroffenen] : [])]}
        zugaenglicherName={`Aktionen zu Nachforderung ${name}`}
        laeuft={laeuft}
        onWahl={waehle}
      />
    ) : null,
  ].filter(Boolean);
  const posten = materialJeId ? uebernommenePosten(n, [...materialJeId.values()]) : [];

  return (
    // Abgelehnt trägt den Alarmrand. Ziel des Fokus, wenn die eigene Fortschaltung die Karte in
    // eine andere Spalte trägt (`tabIndex -1`, nicht in der Tab-Folge).
    <KommKarte
      {...ausloeser}
      alarm={abgelehnt}
      hervorgehoben={hervorgehoben}
      data-nachforderung-id={n.id}
      data-status={n.status}
      tabIndex={-1}
    >
      <Flex
        justify="space-between"
        align="center"
        style={{ marginBottom: token.marginXS }}
        gap={token.marginSM}
        wrap
      >
        <Space size={token.marginSM} wrap>
          <PrioBadge prio={n.prioritaet} />
          {statusZeigen && (
            <StatusBadge phase={status.phase} label={status.label} ton={status.ton} />
          )}
          {/* Das Wort ist der zweite Kanal neben dem Ton (LLH-1097 D7); kein Alarm. */}
          {ueberfaellig && <Status groesse="klein" ton="achtung" wort="überfällig" />}
        </Space>
        {jetzt != null && (
          <span
            data-lfh="nachforderung-alter"
            style={{ ...monoStil(token.fontSizeSM), color: rollen.gedaempft }}
          >
            {vorText(n.angefordert_at, jetzt)}
          </span>
        )}
      </Flex>

      <Textstufe stufe="kartentitel" als="div">
        {menge}
        {n.art}
      </Textstufe>
      {ziel && (
        <Text
          data-lfh="nachforderung-ziel"
          style={{ display: 'block', ...schriftStil('text'), overflowWrap: 'anywhere' }}
        >
          {zielPfad ? (
            <>
              →{' '}
              <KennungsLink to={zielPfad} style={{ overflowWrap: 'anywhere' }}>
                {/* Wie die übrigen Sprünge der Karte (Stelle, Person, Einheiten) mit ›. */}
                {ziel.replace(/^→ /, '')}{' '}
                <span aria-hidden="true" className="lfh-sprung-zeichen">
                  ›
                </span>
              </KennungsLink>
            </>
          ) : (
            ziel
          )}
        </Text>
      )}
      <Text
        type="secondary"
        style={{ display: 'block', ...schriftStil('text'), marginBottom: token.marginXS }}
      >
        an {adressat}
      </Text>

      <Space
        orientation="vertical"
        size={2}
        style={{ width: '100%', marginBottom: token.marginXS }}
      >
        {n.bezeichnung && <Text style={{ overflowWrap: 'anywhere' }}>{n.bezeichnung}</Text>}
        {n.betreuungsstelle_id != null && (
          <StellenBezug verweis={stellenJeId?.get(n.betreuungsstelle_id)} />
        )}
        {n.person_id != null && (
          <PersonBezugZeile
            nr={n.person_registrier_nr}
            pfad={personPfad ? personPfad(n.person_id) : undefined}
          />
        )}
        {n.begruendung && <Text type="secondary">{n.begruendung}</Text>}
        {zusage.length > 0 && (
          <Space orientation="vertical" size={0} data-lfh="nachforderung-zusage-angaben">
            {zusage.map((z) => (
              <Textstufe key={z} umbruch="ueberall">
                {z}
              </Textstufe>
            ))}
          </Space>
        )}
        <Space orientation="vertical" size={0} data-lfh="nachforderung-zeiten">
          {zeiten.map((z) => (
            <Text
              key={z.schluessel}
              type={z.ton === 'achtung' ? 'warning' : 'secondary'}
              style={schriftStil('textKlein')}
            >
              {z.text}
            </Text>
          ))}
        </Space>
        {/* Übernommenes Material (D10): mit Freigabe je Posten, sonst nur die Zahl. */}
        {posten.length > 0 ? (
          <UebernommenePosten nachforderung={n} posten={posten} />
        ) : (
          n.material_ids.length > 0 && (
            <Textstufe ton="gedaempft">{n.material_ids.length} Posten übernommen</Textstufe>
          )
        )}
        {n.einheit_ids.length > 0 && (
          <UebernommeneEinheiten nachforderung={n} einheitenJeId={einheitenJeId} />
        )}
        {abgelehnt && (
          <Text type="danger">
            Abgelehnt{n.abgelehnt_at ? ` (${zeitpunkt(n.abgelehnt_at)})` : ''}
            {n.abgelehnt_grund ? `: ${n.abgelehnt_grund}` : ''}
          </Text>
        )}
        {zurueckgezogen && (
          <Text type="secondary" style={{ overflowWrap: 'anywhere' }}>
            Zurückgezogen{n.zurueckgezogen_at ? ` (${zeitpunkt(n.zurueckgezogen_at)})` : ''}
            {n.zurueckgezogen_grund ? `: ${n.zurueckgezogen_grund}` : ''}
          </Text>
        )}
      </Space>

      {offenesFormular === 'zusage' && onFormular && onZusage && (
        <div style={{ marginTop: token.marginSM }}>
          <ZusageFormular
            nachforderung={n}
            werVorschlaege={werVorschlaege}
            onSenden={(z) => onZusage(n.id, z)}
            onSchliessen={() => onFormular(n.id, null)}
            speicherung={formularSpeicherung}
          />
        </div>
      )}
      {offenesFormular === 'bearbeiten' && onFormular && onBearbeiten && (
        <div style={{ marginTop: token.marginSM }}>
          <BearbeitenFormular
            nachforderung={n}
            zielNamen={zielNamen}
            raeume={raeume}
            abschnitte={abschnitte}
            onRaumAnlegen={onRaumAnlegen}
            werVorschlaege={werVorschlaege}
            onSpeichern={(a) => onBearbeiten(n.id, a)}
            onSchliessen={() => onFormular(n.id, null)}
            speicherung={formularSpeicherung}
          />
        </div>
      )}

      {/* Grund einer abgelehnten Fortschaltung über den Knöpfen, bis zur nächsten an dieser Karte
         (LFH-1077). */}
      {fehlerGrund && (
        <div style={{ marginTop: token.marginSM }}>
          <ZeilenFehler fehler={fehlerGrund.fehler} fallback={fehlerGrund.fallback} />
        </div>
      )}
      {/* Fortschaltung und ⋮-Menü; „Zurückziehen“ und „Ablehnen“ stehen rot hinter dem Trenner des
         Menüs (LLH-1097 D10), nicht in der Reihe. */}
      {aktionen.length > 0 && (
        <Space size="middle" wrap style={{ marginTop: token.marginSM, width: '100%' }}>
          {aktionen}
        </Space>
      )}
      {/* Versand (LLH-2093): nur mit mindestens einem Versand. */}
      <Versandliste
        einsatzId={n.einsatz_id}
        quelle={{ kind: 'nachforderung', id: n.id }}
        darfSchreiben={!!darfSchreiben}
      />
      {sendenOffen && (
        <SendenDialog
          offen
          onClose={() => setSendenOffen(false)}
          einsatzId={n.einsatz_id}
          quelle={{ kind: 'nachforderung', id: n.id }}
          vorschlagNamen={n.adressat_bezeichnung ? [n.adressat_bezeichnung] : []}
          vorschauText={[nachforderungName(n), n.begruendung ?? ''].join('\n')}
        />
      )}
      {kontextMenue}
    </KommKarte>
  );
}
