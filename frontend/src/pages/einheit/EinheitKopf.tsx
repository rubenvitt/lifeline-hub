import { StaerkeSchreibweise } from '../../anzeige/KuerzelErklaerung';
import { useState } from 'react';
import { Input } from 'antd';
import { useQuery } from '@tanstack/react-query';
import {
  EINHEIT_BEMERKUNG_MAX,
  EINHEIT_FUNKRUFNAME_MAX,
  EINHEIT_NAME_MAX,
} from '../../api/eingabegrenzen';
import type { EinheitPatch } from '../../api/einheiten';
import { listeFahrzeugStatus } from '../../api/fahrzeugStatus';
import { leerZuNull } from '../../api/patchTriState';
import { globalKeys } from '../../api/queryKeys';
import type { Einheit, Einsatzabschnitt, EinheitTyp, Staerke } from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import StaerkeAnzeige from '../../anzeige/StaerkeAnzeige';
import StaerkeEingabe from '../../anzeige/StaerkeEingabe';
import QualiSollFeld, { vollstaendig, type QualiSollZeile } from '../../kraefte/QualiSollFeld';
import { juengsterVermerk } from '../../components/feldVermerk';
import { PaneelVermerk, VermerkZeile } from '../../components/FeldVermerkAnzeige';
import { gleichesQualiSoll, qualiSollEingabe, qualiSollText } from '../../kraefte/qualiSoll';
import { mitVorgabe } from '../../components/vorgabeText';
import { InlineAngabe } from '../../components/InlineAngabe';
import { KennungsLink } from '../../components/kennungsLink';
import {
  Datenfeld,
  Datenraster,
  Paneel,
  Stapel,
  Status,
  monoStil,
  schriftStil,
  useRollen,
  Kennung,
} from '../../components/instrument';
import { nichtGefundenInhalt } from '../../components/SeitenZustand';
import { Select } from '../../components/Select';
import { ZeilenFehler } from '../../components/SpeicherHinweis';
import StatusWahl from '../../components/StatusWahl';
import { grenzeText, istZuLang, zeichenGrenze } from '../../components/zeichenGrenze';
import EinheitZeichen from '../../kraefte/EinheitZeichen';
import NichtUebernommenMarke from '../../kraefte/NichtUebernommenMarke';
import GespieltMarke from '../../einsatz/GespieltMarke';
import { handStatusOptionen, KEIN_HANDSTATUS } from '../../kraefte/fmsTableauKern';
import { einheitStaerkeUrteilVon } from '../../kraefte/kraeftebaumKern';
import { einheitStatusAnzeige } from '../../kraefte/meldebildRaster';
import { einheitStaerkeUrteil, kategorieDarstellung } from '../../theme/statusFarben';
import { collectNachfahren } from './einheitAnsichtKern';
import { hatNamen, mitNamen } from '../../kraefte/besatzungNamen';
import AbschnittWahl from '../einsatzabschnitte/AbschnittWahl';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { einsatzabschnittePfad, type EinheitFeld } from '../../routing/deeplinks';
import type { PraesenzSchluessel } from '../../live/praesenz';

/**
 * Speichert EINE Angabe der Einheit (LLH-1036, design.md D1): `etikett` nennt sie in der
 * Erfolgsmeldung, der Patch trägt genau ihr Feld (die Soll-Stärke ihre drei). Erfüllt erst, wenn
 * der neue Stand im Cache steht; lehnt bei Ablehnung ab, dann zeigt die Zeile den Grund.
 */
/**
 * Speichert eine Angabe der Einheit. `alt` = der Wert der Zeile beim Öffnen in Patch-Form; daraus
 * gehen die Schlüssel des Patches als `erwartet` mit (Feld-CAS, LLH-1831).
 */
export type EinheitPatchHandler = (
  etikett: string,
  patch: EinheitPatch,
  alt?: Partial<EinheitPatch>,
) => Promise<unknown>;

/** Setzt oder leert den Handstatus einer Einheit ohne Fahrzeug; lehnt bei Ablehnung ab. */
export type HandStatusHandler = (statusId: number | null) => Promise<unknown>;

/** Was eine Katalog-Query dem Auswahlfeld liefert: die Daten und ob ihr Abruf scheiterte. */
interface Katalog<T> {
  data: readonly T[] | undefined;
  isError: boolean;
  error: unknown;
}

interface EinheitKopfProps {
  einheit: Einheit;
  /** Alle Einheiten des Einsatzes: Über-Einheit und „kumuliert“. */
  einheiten: readonly Einheit[];
  typen: Katalog<EinheitTyp>;
  abschnitte: Katalog<Einsatzabschnitt>;
  /** Schreiben + Freigabe Einheiten (`EinheitRechte.canEditEinheit`). */
  canEdit: boolean;
  /** Organisations-Vorgabe des Zeichens aus `/api/organization`. */
  orgDefault: string | null;
  onPatch: EinheitPatchHandler;
  onSetHandStatus: HandStatusHandler;
  /**
   * Sprung zur Nachforderung, aus der die Einheit stammt (LLH-1383 D9); `null` ohne Freigabe
   * Nachforderungen — dann steht die Herkunft ohne Sprung.
   */
  nachforderungPfad?: string | null;
  /** Deckung des Qualifikationssolls unter dem Soll (LLH-2548); die Seite rechnet sie mit der
   *  Besatzung samt Untereinheiten (`QualiDeckung`). */
  qualiDeckung?: React.ReactNode;
  /** Das Feld, auf das eine Feldmarke `?feld=` gesprungen ist (LLH-2432, `routing/useFeldmarke.ts`). */
  feldmarke?: EinheitFeld | null;
  /** Im Feld „Abschnitt“ einen fehlenden anlegen (`EinheitRechte.canAnlegenAbschnitt`). */
  canAnlegenAbschnitt?: boolean;
}

/** Leer ist ein Text, der nach dem Trimmen nichts übrig lässt — wie `leerZuNull` beim Senden. */
const isEmptyText = (w: string) => w.trim() === '';
const isSameText = (a: string, b: string) => a.trim() === b.trim();
const isSameStaerke = (a: Staerke | null, b: Staerke | null) =>
  a == null || b == null
    ? a == null && b == null
    : a.fuehrer === b.fuehrer && a.unterfuehrer === b.unterfuehrer && a.mannschaft === b.mannschaft;

/**
 * Der Kopf einer Einheit (LLH-1036, design.md D1–D4): links das taktische Zeichen groß im
 * gespeicherten Stand, rechts jede Angabe an ihrem Wert. Eine Zeile schickt genau ihr Feld; die
 * Seite hat kein Formular, keine Speichern-Leiste und damit keinen Verlassen-Schutz (wie der
 * Abschnitt, LFH-1208). So überschreibt keine Zeile, was ein anderer Arbeitsplatz oder die
 * Fernmeldeskizze inzwischen geändert hat.
 *
 * Funkrufname und Bemerkung stehen hier, weil sie die Einheit benennen bzw. sie ganz betreffen;
 * womit man sie erreicht, steht in den Paneelen „Funk“ und „Telefon und weitere Verbindungen“
 * (D2, LLH-1134). Die Einsatzdauer steht nur im Paneel „Zeitachse“ (eine Heimat je Zahl).
 */
/** Die Angaben der Kopfdaten mit Vermerk, für den Paneelkopf (LLH-1834). */
const KOPF_FELDER = [
  'name',
  'typ_id',
  'funkrufname',
  'abschnitt_id',
  'ueber_einheit_id',
  'fuehrer_id',
  'soll',
  'quali_soll',
  'bemerkung',
] as const;

export default function EinheitKopf({
  einheit: e,
  einheiten,
  typen,
  abschnitte,
  canEdit,
  orgDefault,
  onPatch,
  onSetHandStatus,
  nachforderungPfad,
  qualiDeckung = null,
  feldmarke = null,
  canAnlegenAbschnitt = false,
}: EinheitKopfProps) {
  // Präsenz an einer Angabe der Einheit (LLH-1946).
  const praesenz = (feld: string): PraesenzSchluessel => ({
    einsatzId: e.einsatz_id,
    objekt: 'einheit',
    einheitId: e.id,
    felder: [feld],
  });
  // Grenzen wie der Server (Spec `eingabegrenzen`, LLH-1242): der kurze Funkrufname über
  // `maxLength`, die mehrzeilige Bemerkung mit Zähler und Prüfung, nie gekürzt
  // (`frontend/AGENTS.md`, „Freitext nie länger als der Server erlaubt“).
  const textRow = (
    etikett: string,
    feld: 'funkrufname' | 'bemerkung',
    max: number,
    mehrzeilig: boolean,
    placeholder?: string,
  ) => (
    <InlineAngabe<string>
      etikett={etikett}
      vermerk={e.vermerke?.[feld]}
      praesenz={praesenz(feld)}
      wert={e[feld] ?? ''}
      anzeige={
        feld === 'funkrufname' ? (
          <Kennung>{e[feld]}</Kennung>
        ) : (
          <span style={{ whiteSpace: 'pre-wrap' }}>{e[feld]}</span>
        )
      }
      leer={isEmptyText}
      gleich={isSameText}
      darfSchreiben={canEdit}
      mehrzeilig={mehrzeilig}
      pruefe={(w) =>
        mehrzeilig && istZuLang(w, max)
          ? `${etikett} darf höchstens ${grenzeText(max)} Zeichen lang sein`
          : null
      }
      onSpeichern={(w, { beimOeffnen }) =>
        onPatch(etikett, { [feld]: leerZuNull(w) }, { [feld]: leerZuNull(beimOeffnen) })
      }
      eingabe={({ feld: f, value, onChange }) =>
        mehrzeilig ? (
          <Input.TextArea
            {...f}
            autoSize={{ minRows: 2 }}
            count={zeichenGrenze(max)}
            value={value}
            onChange={(ev) => onChange(ev.target.value)}
          />
        ) : (
          <Input
            {...f}
            placeholder={placeholder}
            maxLength={max}
            value={value}
            onChange={(ev) => onChange(ev.target.value)}
          />
        )
      }
    />
  );

  // Über-Einheit: weder die Einheit selbst noch einer ihrer Nachfahren, sonst entstünde ein Kreis.
  const gesperrt = collectNachfahren(einheiten, e.id);
  const ueberOptionen = einheiten
    .filter((x) => !gesperrt.has(x.id))
    .map((x) => ({ value: x.id, label: x.name }));
  const ueberName = einheiten.find((x) => x.id === e.ueber_einheit_id)?.name ?? null;
  const hasUntereinheiten = einheiten.some((x) => x.ueber_einheit_id === e.id);
  const urteil = einheitStaerkeUrteilVon(e.ist_kumuliert, e.soll ?? null);

  return (
    <Paneel
      titel="Kopfdaten"
      meta={
        <>
          {e.nicht_uebernommen_seit != null ? <NichtUebernommenMarke /> : null}
          <PaneelVermerk vermerk={juengsterVermerk(e.vermerke, KOPF_FELDER)} />
        </>
      }
      koerperPolster
    >
      <Stapel richtung="zeile" umbruch ausrichten="start" abstand="md">
        {/* Der gespeicherte Stand; die Vorschau beim Ändern steht im Eingabefeld (D4). */}
        <EinheitZeichen
          tz={{
            typLabel: e.typ_label ?? null,
            fachaufgabe: e.tz_fachaufgabe ?? null,
            organisation: e.tz_organisation ?? null,
          }}
          groesse={64}
          orgDefault={orgDefault}
        />
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <Datenraster spalten={2} beschriftung="Kopfdaten">
            <Datenfeld label="Name">
              <InlineAngabe<string>
                etikett="Name"
                vermerk={e.vermerke?.name}
                praesenz={praesenz('name')}
                wert={e.name}
                anzeige={e.name}
                leer={isEmptyText}
                gleich={isSameText}
                darfSchreiben={canEdit}
                pflicht
                onSpeichern={(w, { beimOeffnen }) =>
                  onPatch('Name', { name: w.trim() }, { name: beimOeffnen.trim() })
                }
                eingabe={({ feld, value, onChange }) => (
                  <Input
                    {...feld}
                    maxLength={EINHEIT_NAME_MAX}
                    value={value}
                    onChange={(ev) => onChange(ev.target.value)}
                  />
                )}
              />
              <VermerkZeile vermerk={e.vermerke?.name} praesenz={praesenz('name')} />
            </Datenfeld>
            <Datenfeld label="Typ">
              <InlineAngabe<number | null>
                etikett="Typ"
                vermerk={e.vermerke?.typ_id}
                praesenz={praesenz('typ_id')}
                wert={e.typ_id ?? null}
                anzeige={e.typ_label}
                leer={(w) => w == null}
                darfSchreiben={canEdit}
                onSpeichern={(w, { beimOeffnen }) =>
                  onPatch('Typ', { typ_id: w }, { typ_id: beimOeffnen })
                }
                eingabe={({ feld, popup, value, onChange }) => (
                  // Der Typkatalog ist eine Fremdquelle: fällt er aus, steht der Ausfall im Feld,
                  // statt dass die Auswahl stumm leer bleibt.
                  <Select<number>
                    {...feld}
                    {...popup}
                    allowClear
                    placeholder="Typ wählen"
                    notFoundContent={nichtGefundenInhalt(typen, {
                      allgemein: 'Einheitentypen konnten nicht geladen werden',
                    })}
                    options={(typen.data ?? []).map((t) => ({ value: t.id, label: t.label }))}
                    value={value ?? undefined}
                    onChange={(w) => onChange(w ?? null)}
                  />
                )}
              />
              <VermerkZeile vermerk={e.vermerke?.typ_id} praesenz={praesenz('typ_id')} />
            </Datenfeld>
            {/* Der Rufname der Einheit, nicht eines ihrer Fahrzeuge. Leer zeigt das Meldebild
                höchstens den Rufnamen des einzigen Fahrzeugs. */}
            <Datenfeld
              label="Funkrufname"
              feldmarke="funkrufname"
              hervorgehoben={feldmarke === 'funkrufname'}
            >
              {textRow(
                'Funkrufname',
                'funkrufname',
                EINHEIT_FUNKRUFNAME_MAX,
                false,
                'z. B. Florian HM 12/44',
              )}
              <VermerkZeile vermerk={e.vermerke?.funkrufname} praesenz={praesenz('funkrufname')} />
            </Datenfeld>
            <Datenfeld label="Abschnitt">
              <InlineAngabe<number | null>
                etikett="Abschnitt"
                vermerk={e.vermerke?.abschnitt_id}
                praesenz={praesenz('abschnitt_id')}
                wert={e.abschnitt_id ?? null}
                anzeige={e.abschnitt_name}
                // Der Abschnitt ist das andere Ende der Verknüpfung (LLH-2275): sein Name führt auf
                // ihn, bearbeitet wird über den Stift daneben.
                verweis={
                  e.abschnitt_id != null
                    ? einsatzabschnittePfad(e.einsatz_id, { abschnitt: e.abschnitt_id })
                    : undefined
                }
                leer={(w) => w == null}
                darfSchreiben={canEdit}
                onSpeichern={(w, { beimOeffnen }) =>
                  onPatch('Abschnitt', { abschnitt_id: w }, { abschnitt_id: beimOeffnen })
                }
                // Fehlt der Abschnitt, legt die Auswahl ihn mit dem getippten Namen an (LLH-2410).
                eingabe={({ feld, popup, value, onChange }) => (
                  <AbschnittWahl
                    {...feld}
                    {...popup}
                    einsatzId={e.einsatz_id}
                    abschnitte={abschnitte}
                    darfAnlegen={canEdit && canAnlegenAbschnitt}
                    value={value}
                    onChange={onChange}
                  />
                )}
              />
              <VermerkZeile
                vermerk={e.vermerke?.abschnitt_id}
                praesenz={praesenz('abschnitt_id')}
              />
            </Datenfeld>
            <Datenfeld label="Über-Einheit">
              <InlineAngabe<number | null>
                etikett="Über-Einheit"
                vermerk={e.vermerke?.ueber_einheit_id}
                praesenz={praesenz('ueber_einheit_id')}
                wert={e.ueber_einheit_id ?? null}
                anzeige={ueberName}
                leer={(w) => w == null}
                darfSchreiben={canEdit}
                onSpeichern={(w, { beimOeffnen }) =>
                  onPatch(
                    'Über-Einheit',
                    { ueber_einheit_id: w },
                    { ueber_einheit_id: beimOeffnen },
                  )
                }
                eingabe={({ feld, popup, value, onChange }) => (
                  <Select<number>
                    {...feld}
                    {...popup}
                    allowClear
                    placeholder="Unterstellung"
                    options={ueberOptionen}
                    value={value ?? undefined}
                    onChange={(w) => onChange(w ?? null)}
                  />
                )}
              />
              <VermerkZeile
                vermerk={e.vermerke?.ueber_einheit_id}
                praesenz={praesenz('ueber_einheit_id')}
              />
            </Datenfeld>
            {/* Herkunft (LLH-1383 D9): fest, nicht änderbar; ein Sprung ist keine Handlung. */}
            {e.nachforderung_id != null && (
              <Datenfeld label="Herkunft">
                <span data-lfh="einheit-herkunft">
                  {nachforderungPfad ? (
                    <KennungsLink to={nachforderungPfad}>
                      aus Nachforderung #{e.nachforderung_id}{' '}
                      <span aria-hidden="true" className="lfh-sprung-zeichen">
                        ›
                      </span>
                    </KennungsLink>
                  ) : (
                    <>aus Nachforderung #{e.nachforderung_id}</>
                  )}
                </span>
              </Datenfeld>
            )}
            {/* Eine Person der Einheit; der Server schreibt den Wechsel ins Tagebuch. Die leere
                Zeile „Einheitsführer eintragen“ zeigt die Lücke (D9); der Ausweg „Einheitsführer
                eintragen“ im Organigramm springt mit der Feldmarke hierher (LLH-2467). */}
            <Datenfeld
              label="Einheitsführer"
              feldmarke="fuehrer"
              hervorgehoben={feldmarke === 'fuehrer'}
            >
              <InlineAngabe<number | null>
                etikett="Einheitsführer"
                vermerk={e.vermerke?.fuehrer_id}
                praesenz={praesenz('fuehrer_id')}
                wert={e.fuehrer_id ?? null}
                anzeige={e.fuehrer_name}
                leer={(w) => w == null}
                // Wählen braucht die Namen, also die Freigabe Personal (LLH-2694); lesen nicht.
                darfSchreiben={canEdit && hatNamen(e.personal_mitglieder)}
                onSpeichern={(w, { beimOeffnen }) =>
                  onPatch('Einheitsführer', { fuehrer_id: w }, { fuehrer_id: beimOeffnen })
                }
                eingabe={({ feld, popup, value, onChange }) => (
                  <Select<number>
                    {...feld}
                    {...popup}
                    allowClear
                    placeholder="Person der Einheit"
                    notFoundContent="Keine Personen in der Einheit"
                    options={mitNamen(e.personal_mitglieder).map((m) => ({
                      value: m.ep_id,
                      label: m.name,
                    }))}
                    value={value ?? undefined}
                    onChange={(w) => onChange(w ?? null)}
                  />
                )}
              />
              <VermerkZeile vermerk={e.vermerke?.fuehrer_id} praesenz={praesenz('fuehrer_id')} />
            </Datenfeld>
            {/* BOS-Fachsprache: Soll-Stärke (Führer / Unterführer / Mannschaft). Die drei gehen in
                EINER Anfrage: der Server verlangt alle drei oder keinen. */}
            <Datenfeld
              label={
                <>
                  Soll-Stärke (<StaerkeSchreibweise />)
                </>
              }
            >
              <InlineAngabe<Staerke | null>
                etikett="Soll-Stärke"
                vermerk={e.vermerke?.soll}
                praesenz={praesenz('soll')}
                wert={e.soll ?? null}
                anzeige={
                  <span style={monoStil('mono')}>
                    <StaerkeAnzeige wert={e.soll ?? null} />
                  </span>
                }
                leer={(w) => w == null}
                gleich={isSameStaerke}
                darfSchreiben={canEdit}
                onSpeichern={(w, { beimOeffnen }) =>
                  onPatch(
                    'Soll-Stärke',
                    {
                      soll_fuehrer: w?.fuehrer ?? null,
                      soll_unterfuehrer: w?.unterfuehrer ?? null,
                      soll_mannschaft: w?.mannschaft ?? null,
                    },
                    // Der wirksame Wert beim Öffnen (eigener oder vom Typ); so prüft ihn der Server.
                    {
                      soll_fuehrer: beimOeffnen?.fuehrer ?? null,
                      soll_unterfuehrer: beimOeffnen?.unterfuehrer ?? null,
                      soll_mannschaft: beimOeffnen?.mannschaft ?? null,
                    },
                  )
                }
                eingabe={({ feld, value, onChange }) => (
                  <div role="group" id={feld.id} aria-label={feld['aria-label']}>
                    <StaerkeEingabe value={value} onChange={onChange} autoFocus />
                  </div>
                )}
              />
              <VermerkZeile vermerk={e.vermerke?.soll} praesenz={praesenz('soll')} />
            </Datenfeld>
            {/* Qualifikationssoll (LLH-1553): ohne eigenes gilt das des Typs, mit „(Vorgabe)“.
                Leere Zeilen gehen zurück auf den Typ. */}
            <Datenfeld label="Qualifikationssoll">
              <InlineAngabe<QualiSollZeile[]>
                etikett="Qualifikationssoll"
                vermerk={e.vermerke?.quali_soll}
                praesenz={praesenz('quali_soll')}
                wert={qualiSollEingabe(e.quali_soll)}
                anzeige={
                  e.quali_soll_eigen
                    ? qualiSollText(e.quali_soll)
                    : mitVorgabe(qualiSollText(e.quali_soll))
                }
                leer={(w) => vollstaendig(w).length === 0}
                gleich={(a, b) => gleichesQualiSoll(vollstaendig(a), vollstaendig(b))}
                darfSchreiben={canEdit}
                onSpeichern={(w, { beimOeffnen }) =>
                  onPatch(
                    'Qualifikationssoll',
                    { quali_soll: vollstaendig(w) },
                    { quali_soll: vollstaendig(beimOeffnen) },
                  )
                }
                eingabe={({ feld, value, onChange }) => (
                  <div role="group" id={feld.id} aria-label={feld['aria-label']}>
                    <QualiSollFeld value={value} onChange={onChange} bekannt={e.quali_soll} />
                  </div>
                )}
              />
              {qualiDeckung}
              <VermerkZeile vermerk={e.vermerke?.quali_soll} praesenz={praesenz('quali_soll')} />
            </Datenfeld>
            <Datenfeld
              label={
                <>
                  Ist (<StaerkeSchreibweise />)
                </>
              }
            >
              <IstAnzeige
                ist={e.ist}
                kumuliert={hasUntereinheiten ? e.ist_kumuliert : null}
                urteil={urteil}
              />
            </Datenfeld>
            {/* Ohne Fahrzeug steht der Status oben in den Feldern des Arbeitsplatzes (LLH-2559,
                `EinheitFelder`); hier nur der abgeleitete einer Einheit mit Fahrzeugen. */}
            {e.fahrzeug_mitglieder.length > 0 && (
              <Datenfeld label="Status">
                <StatusZeile einheit={e} canEdit={canEdit} onSetHandStatus={onSetHandStatus} />
              </Datenfeld>
            )}
            <Datenfeld label="Bemerkung" breit>
              {textRow('Bemerkung', 'bemerkung', EINHEIT_BEMERKUNG_MAX, true)}
              <VermerkZeile vermerk={e.vermerke?.bemerkung} praesenz={praesenz('bemerkung')} />
            </Datenfeld>
          </Datenraster>
        </div>
      </Stapel>
    </Paneel>
  );
}

/**
 * Ist vom Server (D3): die eigene, mit Untereinheiten auch die kumulierte, dazu das Urteil der
 * kumulierten gegen das Soll mit Wort (zweiter Kanal). Ohne Soll kein Urteil.
 */
function IstAnzeige({
  ist,
  kumuliert,
  urteil,
}: {
  ist: Staerke;
  kumuliert: Staerke | null;
  urteil: ReturnType<typeof einheitStaerkeUrteilVon>;
}) {
  return (
    <Stapel als="span" richtung="zeile" umbruch ausrichten="mitte" abstand="xs">
      <span style={schriftStil('text')}>
        <span style={monoStil('mono')}>
          <StaerkeAnzeige wert={ist} />
        </span>
        {kumuliert && (
          <>
            {' · kumuliert '}
            <span style={monoStil('mono')}>
              <StaerkeAnzeige wert={kumuliert} />
            </span>
          </>
        )}
      </span>
      {urteil !== 'kein_soll' && <Status darstellung={einheitStaerkeUrteil[urteil]} umbrechen />}
    </Stapel>
  );
}

/**
 * Status wie im Meldebild (`einheitStatusAnzeige`) mit „seit“. Ohne Fahrzeug und mit Schreibrecht
 * setzt die Zeile den Handstatus über dasselbe Menü wie das Meldebild; mit Fahrzeugen ist der
 * Status abgeleitet und nur Anzeige (der Server lehnte das Setzen mit 422 ab). Eine Ablehnung
 * steht an der Zeile.
 */
export function StatusZeile({
  einheit: e,
  canEdit,
  onSetHandStatus,
}: {
  einheit: Einheit;
  canEdit: boolean;
  onSetHandStatus: HandStatusHandler;
}) {
  const { rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const isHand = canEdit && e.fahrzeug_mitglieder.length === 0;
  const katalogQuery = useQuery({
    queryKey: globalKeys.fahrzeugStatus(),
    queryFn: listeFahrzeugStatus,
    enabled: isHand,
  });
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<unknown>(null);
  const s = einheitStatusAnzeige(e.status);
  const seit = e.status.seit ? (
    <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>
      seit <span style={monoStil('monoKlein')}>{zeitKurz(e.status.seit, konventionen)}</span>
    </span>
  ) : null;

  let status: React.ReactNode;
  if (isHand) {
    const hand = e.status.quelle === 'hand' ? (e.status.status ?? null) : null;
    status = (
      <StatusWahl<number>
        darstellung={
          hand
            ? {
                ...kategorieDarstellung(hand.kategorie, hand.fms_anker),
                label: s.code ? `${s.code} · ${s.wort}` : s.wort,
              }
            : null
        }
        aktuell={hand?.status_id ?? null}
        farbe={hand?.farbe ?? null}
        optionen={handStatusOptionen(katalogQuery.data ?? [])}
        kennung={e.name}
        laeuft={laeuft}
        darfSchreiben
        onWaehlen={(wert) => {
          if (laeuft) return;
          setLaeuft(true);
          setFehler(null);
          onSetHandStatus(wert === KEIN_HANDSTATUS ? null : wert)
            .catch((err: unknown) => setFehler(err))
            .finally(() => setLaeuft(false));
        }}
      />
    );
  } else {
    status = (
      <Status groesse="klein" ton={s.ton} code={s.code ?? undefined} wort={s.wort} trenner />
    );
  }

  return (
    <Stapel als="span" abstand="xxs">
      <Stapel als="span" richtung="zeile" umbruch ausrichten="mitte" abstand="xs">
        {status}
        {seit}
        <GespieltMarke rolle={e.status_played_by} />
      </Stapel>
      {s.verteilung && (
        <span style={{ ...schriftStil('meta'), color: rollen.gedaempft }}>{s.verteilung}</span>
      )}
      {fehler != null && <ZeilenFehler fehler={fehler} fallback="Status nicht gesetzt" />}
    </Stapel>
  );
}
