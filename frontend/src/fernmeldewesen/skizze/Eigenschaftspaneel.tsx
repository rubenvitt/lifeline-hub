/**
 * Eigenschaftspaneel des gewählten Elements (LFH-893, Spec „Eigenschaftspaneel des gewählten
 * Elements“): rechts neben der Fläche, inline bearbeitbar nach den Primitiven des Projekts
 * (`InlineAngabe`, `ZeitpunktEingabe`, `Segmentleiste`). Jede Änderung geht über die Handlungen
 * der Fläche (`useSkizzenHandlungen.ts`) und damit über `SkizzenAktionen` und den Befehlsstapel.
 *
 * - **Stelle:** Rufname im Datensatz der Stelle (LLH-1134: kein Telefon), Kanäle mit „Lösen“,
 *   Lücken, „Verbinden mit …“ und „zum Datensatz ›“ (ein Sprung, keine Handlung).
 * - **Ohne Recht** (D8) nennt das Paneel den Grund („Einheiten: kein Schreibrecht“) und zeigt
 *   die Werte nur lesend; ohne Schreibweg im Einsatz und mobil ebenso.
 * - **Schiene** (LLH-2413, das Ende „Sprechgruppe“): „Teilnehmer hinzufügen …“ öffnet den
 *   Zuordnen-Dialog. Eine einsatzlokale Sprechgruppe lässt sich hier ändern (Inline-Angaben über
 *   `aendereSprechgruppe`, mit Rückgängig) und entfernen (Rückfrage); Katalog-Einträge gelten
 *   org-weit und stehen lesend da. Dazu der Verweis auf die Kanalbelegung des Funkplans.
 */
import { Alert, Button, Flex, Input, theme } from 'antd';
import type { Dayjs } from 'dayjs';
import { forwardRef, useContext, type ReactNode } from 'react';
import { Link } from 'react-router';
import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import { ZeitpunktEingabe, type ZeitArt } from '../../anzeige/ZeitpunktEingabe';
import { ereignisZukunft } from '../../components/ungewoehnlich';
import { alsBackendZeit, alsZeitpunkt } from '../../anzeige/zeitEingabe';
import type { Betriebsart } from '../../api/types';
import type {
  Komponentenart,
  Verbindungsart,
  Verbindungsmedium,
  Verbindungsstatus,
  Verkehr,
  VsVermerk,
} from '../../api/fernmeldeskizzeVertrag';
import { InlineAngabe } from '../../components/InlineAngabe';
import {
  Augenbraue,
  Datenfeld,
  Datenraster,
  FELD_KLASSE,
  Paneel,
  Segmentleiste,
  Stapel,
  Textstufe,
  useRollen,
} from '../../components/instrument/index';
import { Select } from '../../components/Select';
import { SPRECHGRUPPE_BEDINGUNG_MAX } from '../../api/eingabegrenzen';
import Tastenkuerzel from '../../components/Tastenkuerzel';
import { funkplanPfad } from '../../routing/deeplinks';
import type { ElementLuecke, Fernmeldenetz, NetzStelle } from '../fernmeldeskizze';
import { STELLENART_LABEL } from '../kommunikationsplan';
import { entfernenLage } from '../sprechgruppeEntfernen';
import { HERKUNFT_LABEL, type SprechgruppenZeile } from '../sprechgruppenplan';
import { linkZeilenzielStil } from '../../components/linkZeilenziel';
import { KennungsLink } from '../../components/kennungsLink';
import {
  KOMPONENTENARTEN,
  VERBINDUNGSARTEN,
  komponentenartWort,
  verbindungsartWort,
} from '../skizzenZeichen';
import { flaechenGrund, griffGrund, lageGrund, type Bedienkontext } from './bedienung';
import { SCHRIFTFELD, stichleitungen, teileStichSchluessel } from './ebenen';
import { VS_NFD } from './schriftfeld';
import { SkizzenLueckenKontext, anzeigeName, rufnamenZeile } from './SkizzenElemente';
import type { SkizzenHandlungen } from './useSkizzenHandlungen';

const ART_WORT: Record<NetzStelle['art'], string> = {
  fuehrungsstelle: 'Führungsstelle',
  abschnitt: 'Abschnitt',
  einheit: 'Einheit',
  extern: 'Externe Stelle',
  komponente: 'Komponente',
};

export const MEDIUM_OPTIONEN = [
  { wert: 'funk', label: 'Funk' },
  { wert: 'leitung', label: 'Leitergebunden' },
] as const satisfies readonly { wert: Verbindungsmedium; label: string }[];

export const STATUS_OPTIONEN = [
  { wert: 'bestehend', label: 'Bestehend' },
  { wert: 'geplant', label: 'Geplant' },
] as const satisfies readonly { wert: Verbindungsstatus; label: string }[];

const VERKEHR_OPTIONEN = [
  { wert: 'keiner', label: '—' },
  { wert: 'wechsel', label: 'Wechselverkehr' },
  { wert: 'gegen', label: 'Gegenverkehr' },
] as const;

const VS_OPTIONEN = [
  { wert: 'keiner', label: 'Kein Vermerk' },
  { wert: 'vs_nfd', label: 'VS-NfD' },
] as const satisfies readonly { wert: VsVermerk; label: string }[];

const leerText = (s: string) => s.trim() === '';
const zuNull = (s: string) => (s.trim() === '' ? null : s.trim());

function TextAngabe({
  etikett,
  wert,
  darf,
  mehrzeilig,
  maxLaenge,
  onSpeichern,
}: {
  etikett: string;
  wert: string | null;
  darf: boolean;
  mehrzeilig?: boolean;
  maxLaenge?: number;
  /** `beimOeffnen`: der Wert beim Öffnen, Altwert des Feld-CAS (LLH-1945). */
  onSpeichern: (w: string | null, beimOeffnen: string | null) => Promise<unknown>;
}) {
  return (
    <InlineAngabe<string>
      etikett={etikett}
      wert={wert ?? ''}
      anzeige={wert}
      leer={leerText}
      gleich={(a, b) => a.trim() === b.trim()}
      darfSchreiben={darf}
      mehrzeilig={mehrzeilig}
      onSpeichern={(w, { beimOeffnen }) => onSpeichern(zuNull(w), zuNull(beimOeffnen))}
      eingabe={({ feld, value, onChange }) =>
        mehrzeilig ? (
          <Input.TextArea
            {...feld}
            rows={3}
            maxLength={maxLaenge}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        ) : (
          <Input
            {...feld}
            maxLength={maxLaenge}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        )
      }
    />
  );
}

function AuswahlAngabe<W extends string>({
  etikett,
  wert,
  optionen,
  darf,
  onSpeichern,
}: {
  etikett: string;
  wert: W | null;
  optionen: readonly { value: W; label: string }[];
  darf: boolean;
  onSpeichern: (w: W | null) => Promise<unknown>;
}) {
  return (
    <InlineAngabe<W | null>
      etikett={etikett}
      wert={wert}
      anzeige={optionen.find((o) => o.value === wert)?.label ?? wert}
      leer={(w) => w == null}
      darfSchreiben={darf}
      onSpeichern={onSpeichern}
      eingabe={({ feld, popup, value, onChange }) => (
        // Die Hülle trägt die Feldbreite (`frontend/AGENTS.md`, Bausteine, `Feld`).
        <div className={FELD_KLASSE}>
          <Select<W | null>
            {...feld}
            {...popup}
            allowClear
            value={value}
            options={optionen.map((o) => ({ value: o.value, label: o.label }))}
            onChange={(w) => onChange(w ?? null)}
          />
        </div>
      )}
    />
  );
}

function ZeitAngabe({
  etikett,
  wert,
  darf,
  art,
  onSpeichern,
}: {
  etikett: string;
  wert: string | null;
  darf: boolean;
  /** Feldart der Zeiteingabe; ohne Art eine Planungszeit (`frontend/AGENTS.md`). */
  art?: ZeitArt;
  onSpeichern: (w: string | null) => Promise<unknown>;
}) {
  // Eine Ereigniszeit in der Zukunft fragt einmal nach (LLH-2468, `frontend/AGENTS.md`, „Knapp
  // voraus bleibt heute“); eine Planungszeit („Gültig ab“) darf in der Zukunft liegen.
  const ereignis = art === 'ereignis';
  return (
    <InlineAngabe<Dayjs | null>
      etikett={etikett}
      ungewoehnlich={
        ereignis
          ? (d) => {
              const grund = ereignisZukunft(d);
              return grund && `„${etikett}“ ${grund}`;
            }
          : undefined
      }
      wert={alsZeitpunkt(wert) ?? null}
      anzeige={wert ? <ZeitAnzeige wert={wert} rolle="zeitpunkt" /> : null}
      leer={(d) => d == null}
      gleich={(a, b) => (a == null || b == null ? a === b : a.valueOf() === b.valueOf())}
      darfSchreiben={darf}
      onSpeichern={(d) => onSpeichern(d ? alsBackendZeit(d) : null)}
      eingabe={({ feld, popup, value, onChange }) => (
        <ZeitpunktEingabe
          {...feld}
          {...popup}
          art={art}
          ohneZukunftHinweis={ereignis}
          style={{ width: '100%' }}
          value={value}
          onChange={(d) => onChange(d ?? null)}
        />
      )}
    />
  );
}

/** Lesender Wert oder „—“. */
function Wert({ children }: { children: ReactNode }) {
  const { rollen } = useRollen();
  return children == null || children === '' ? (
    <span style={{ color: rollen.gedaempft }}>—</span>
  ) : (
    <>{children}</>
  );
}

function Sprung({ ziel, children }: { ziel: string; children: ReactNode }) {
  // Handgebautes Ziel in einer Textzeile: Trefffläche der Stab-Ziele (Gate 3, LFH-893).
  const { token } = theme.useToken();
  return (
    <Link to={ziel} data-lfh="inspector-sprung" style={linkZeilenzielStil(token)}>
      {children}{' '}
      <span aria-hidden="true" className="lfh-sprung-zeichen">
        ›
      </span>
    </Link>
  );
}

/**
 * Die Lücken des gewählten Elements (LLH-2603): jede öffnet dieselbe Eingabe wie ihr Feld am Bild
 * (`SkizzenLueckenKontext`); ohne Weg bleibt sie Wort. Kein `data-luecke`: das trägt nur das Feld.
 */
function LueckenListe({
  element,
  luecken,
}: {
  element: string;
  luecken: readonly ElementLuecke[];
}) {
  const { token, rollen } = useRollen();
  const bedienung = useContext(SkizzenLueckenKontext);
  return (
    <>
      {luecken.map((l) => {
        const sperre = bedienung ? bedienung.sperre(element, l.art) : '';
        return (
          <div key={l.art} style={{ color: rollen.achtungText }}>
            {bedienung && sperre == null ? (
              <button
                type="button"
                data-lfh="skizze-paneel-luecke"
                aria-haspopup="dialog"
                onClick={(e) => bedienung.oeffne(element, l.art, e.currentTarget)}
                style={{
                  ...linkZeilenzielStil(token),
                  background: 'none',
                  border: 'none',
                  font: 'inherit',
                  color: 'inherit',
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
              >
                {l.text}
              </button>
            ) : (
              l.text
            )}
          </div>
        );
      })}
    </>
  );
}

export interface EigenschaftspaneelProps {
  netz: Fernmeldenetz;
  gewaehlt: string | null;
  einsatzbezeichnung: string;
  kontext: Bedienkontext;
  handlungen: SkizzenHandlungen;
  meldung: string | null;
  /** Quittiert die Meldung am gewählten Element (Prüfliste O4). */
  onQuittieren: () => void;
  onVerbinden: (stelle: string) => void;
  /** Rückfrage vor Unumkehrbarem (Komponente, Bereich entfernen). */
  onEntfernenFrage: (key: string) => void;
  /** Wählt ein Element der Fläche (Leerzustand: das Schriftfeld). */
  onWahl: (key: string) => void;
  /** Öffnet den Dialog „Teilnehmer hinzufügen“ für die Sprechgruppe (LLH-2413). */
  onZuordnen: (sprechgruppeId: number) => void;
  /** Öffnet die Rückfrage „Sprechgruppe entfernen“ (LLH-2413). */
  onEntfernenSprechgruppe: (sprechgruppeId: number) => void;
  /**
   * Die Kanalbelegung des Funkplans (`baueSprechgruppenplan`): aus ihr kommt, ob die Teilnehmer
   * vollständig bekannt sind. Fehlt sie, ist „Entfernen“ gesperrt.
   */
  sprechgruppenplan?: readonly SprechgruppenZeile[];
}

const BETRIEBSART_OPTIONEN = [
  { wert: 'TMO', label: 'TMO' },
  { wert: 'DMO', label: 'DMO' },
] as const satisfies readonly { wert: Betriebsart; label: string }[];

/** Das Paneel; die Überschrift ist das Ziel von Enter auf der Fläche (`ref`). */
const Eigenschaftspaneel = forwardRef<HTMLHeadingElement, EigenschaftspaneelProps>(
  function Eigenschaftspaneel(props, ref) {
    const {
      netz,
      gewaehlt,
      kontext,
      handlungen: h,
      meldung,
      onQuittieren,
      onVerbinden,
      onEntfernenFrage,
      onWahl,
      onZuordnen,
      onEntfernenSprechgruppe,
      sprechgruppenplan,
    } = props;
    const { token, rollen } = useRollen();
    const stiche = stichleitungen(netz);

    const kopf = (titel: string, art: string) => (
      <div style={{ marginBlockEnd: token.marginSM }}>
        <Augenbraue>{art}</Augenbraue>
        <h3
          ref={ref}
          tabIndex={-1}
          data-lfh="skizze-paneel-titel"
          style={{ margin: 0, fontSize: token.fontSizeLG, overflowWrap: 'anywhere' }}
        >
          {titel}
        </h3>
      </div>
    );
    const grundHinweis = (grund: string | null) =>
      grund ? (
        <Alert
          type="info"
          showIcon
          title={grund}
          data-lfh="skizze-rechte-grund"
          style={{ marginBlockEnd: token.marginSM }}
        />
      ) : null;
    // Quittieren als Knopf im `action`-Platz, nicht antds Schließkreuz: der Knopf hält die
    // Dichte-Staffel (Gate 3), das Kreuz nicht.
    const meldungHinweis = meldung ? (
      <Alert
        type="warning"
        showIcon
        title={meldung}
        action={
          <Button onClick={onQuittieren} aria-label="Meldung quittieren">
            Quittieren
          </Button>
        }
        data-lfh="skizze-meldung"
        style={{ marginBlockEnd: token.marginSM }}
      />
    ) : null;

    let inhalt: ReactNode;
    const stelle = gewaehlt ? netz.stellen.find((s) => s.key === gewaehlt) : undefined;
    const schiene = gewaehlt ? netz.schienen.find((s) => s.key === gewaehlt) : undefined;
    const verbindung = gewaehlt ? netz.verbindungen.find((v) => v.key === gewaehlt) : undefined;
    const bereich = gewaehlt ? netz.bereiche.find((b) => b.key === gewaehlt) : undefined;
    const stich = gewaehlt ? teileStichSchluessel(gewaehlt) : null;
    const skizzeGrund = lageGrund(netz, kontext);

    if (stelle) {
      const grund = griffGrund(netz, stelle.key, kontext);
      const darf = grund == null;
      const kanaele = stiche.filter((s) => s.stelle === stelle.key);
      inhalt = (
        <>
          {kopf(anzeigeName(stelle), ART_WORT[stelle.art])}
          {grundHinweis(grund)}
          {meldungHinweis}
          <Datenraster spalten={1} beschriftung={`Angaben zu ${stelle.bezeichnung}`}>
            {stelle.art === 'extern' ? (
              <>
                <Datenfeld label="Stellenart">{STELLENART_LABEL[stelle.stellenart]}</Datenfeld>
                <Datenfeld label="Bezeichnung">{stelle.bezeichnung}</Datenfeld>
              </>
            ) : null}
            {stelle.art === 'komponente' ? (
              <>
                <Datenfeld label="Art">
                  <AuswahlAngabe<Komponentenart>
                    etikett="Art"
                    wert={stelle.komponentenart}
                    optionen={KOMPONENTENARTEN.map((a) => ({
                      value: a,
                      label: komponentenartWort(a),
                    }))}
                    darf={darf}
                    onSpeichern={(art) =>
                      art == null
                        ? Promise.reject(new Error('Art fehlt'))
                        : h.aendereKomponente(
                            stelle.key,
                            stelle.id,
                            { art },
                            { art: stelle.komponentenart },
                          )
                    }
                  />
                </Datenfeld>
                <Datenfeld label="Bezeichnung">
                  <TextAngabe
                    etikett="Bezeichnung"
                    wert={stelle.bezeichnung}
                    darf={darf}
                    maxLaenge={100}
                    onSpeichern={(b) =>
                      h.aendereKomponente(
                        stelle.key,
                        stelle.id,
                        { bezeichnung: b },
                        { bezeichnung: stelle.bezeichnung },
                      )
                    }
                  />
                </Datenfeld>
              </>
            ) : null}
            {stelle.art === 'fuehrungsstelle' ||
            stelle.art === 'abschnitt' ||
            stelle.art === 'einheit' ? (
              <Datenfeld label="Rufname" mono>
                {stelle.art === 'fuehrungsstelle' && !stelle.erfasst ? (
                  <Wert>{stelle.hinweis}</Wert>
                ) : (
                  <TextAngabe
                    etikett="Rufname"
                    wert={stelle.rufname}
                    darf={darf}
                    onSpeichern={(r, beimOeffnen) => h.setzeRufname(stelle.key, r, beimOeffnen)}
                  />
                )}
              </Datenfeld>
            ) : null}
            <Datenfeld label="Kanäle">
              {kanaele.length === 0 ? (
                <Wert>{null}</Wert>
              ) : (
                <ul
                  data-lfh="skizze-kanaele"
                  style={{ margin: 0, paddingInlineStart: 0, listStyle: 'none' }}
                >
                  {kanaele.map((k) => {
                    const sch = netz.schienen.find((s) => s.key === k.schiene);
                    if (!sch) return null;
                    return (
                      <li key={k.key} style={{ marginBlockEnd: token.marginXS }}>
                        <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
                          <span style={{ fontFamily: token.fontFamilyCode }}>{sch.zeichen}</span>
                          {stelle.art === 'extern' && darf ? (
                            <Segmentleiste<Verbindungsstatus>
                              beschriftung={`Status ${sch.zeichen}`}
                              optionen={STATUS_OPTIONEN}
                              wert={k.status}
                              onWechsel={(st) =>
                                void h.kanalStatus(stelle.key, sch.id, st, k.status).catch(() => {})
                              }
                            />
                          ) : k.status === 'geplant' ? (
                            <span>geplant</span>
                          ) : null}
                          {darf ? (
                            <Button
                              danger
                              onClick={() => void h.loesen(stelle.key, sch.id).catch(() => {})}
                              aria-label={`${sch.zeichen} von ${stelle.bezeichnung} lösen`}
                            >
                              Lösen
                            </Button>
                          ) : null}
                        </Stapel>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Datenfeld>
            {stelle.luecken.length > 0 ? (
              <Datenfeld label="Lücken">
                <LueckenListe element={stelle.key} luecken={stelle.luecken} />
              </Datenfeld>
            ) : null}
          </Datenraster>
          <Flex
            gap={token.marginSM}
            wrap
            align="center"
            style={{ marginBlockStart: token.marginSM }}
          >
            {darf || skizzeGrund == null ? (
              <Button onClick={() => onVerbinden(stelle.key)} data-lfh="skizze-verbinden">
                Verbinden mit …{' '}
                <Tastenkuerzel style={{ marginInlineStart: token.marginXXS }}>V</Tastenkuerzel>
              </Button>
            ) : null}
            {stelle.art === 'komponente' && darf ? (
              <Button danger onClick={() => onEntfernenFrage(stelle.key)}>
                Entfernen
              </Button>
            ) : null}
          </Flex>
          {stelle.ziel ? (
            <div style={{ marginBlockStart: token.marginSM }}>
              {/* Externe Stellen pflegt der Kommunikationsplan (eine Wahrheit, LFH-893). */}
              <Sprung ziel={stelle.ziel}>
                {stelle.art === 'extern' ? 'zum Kommunikationsplan' : 'zum Datensatz'}
              </Sprung>
            </div>
          ) : null}
        </>
      );
    } else if (schiene) {
      // Zuordnen, Ändern und Entfernen brauchen den Schreibweg (der Server verlangt nur
      // Schreibzugriff im Einsatz), nicht das Recht auf Skizzeneigenes; mobil nur lesen wie jede
      // Fläche. Katalog-Einträge ändert und entfernt nur die Stammdatenpflege.
      const schreibGrund = flaechenGrund(kontext);
      const darf = schreibGrund == null;
      const lokal = schiene.herkunft === 'einsatzlokal';
      const vorher = {
        bezeichnung: schiene.bezeichnung,
        betriebsart: schiene.betriebsart,
        hinweis: schiene.hinweis,
        netz: schiene.netz,
        sicherheit: schiene.sicherheit,
      };
      const aendere = (felder: Parameters<typeof h.aendereSprechgruppe>[2]) =>
        h
          .aendereSprechgruppe(
            schiene.key,
            schiene.id,
            felder,
            Object.fromEntries(
              Object.keys(felder).map((k) => [k, vorher[k as keyof typeof vorher]]),
            ),
          )
          .catch(() => {});
      const entfernenGrund = !darf
        ? schreibGrund
        : (entfernenLage(
            netz,
            schiene.id,
            sprechgruppenplan?.find((z) => z.id === schiene.id)?.teilnehmer ?? {
              art: 'unbekannt',
              fehlend: [],
            },
          )?.gesperrt ?? null);
      const textFeld = (etikett: string, feld: 'hinweis' | 'netz' | 'sicherheit') => (
        <TextAngabe
          etikett={etikett}
          wert={schiene[feld]}
          darf={lokal && darf}
          // Wie im Dialog: Netz und Sicherheit sind kurz (`SPRECHGRUPPE_BEDINGUNG_MAX`), der Hinweis frei.
          maxLaenge={feld === 'hinweis' ? undefined : SPRECHGRUPPE_BEDINGUNG_MAX}
          onSpeichern={(w) => aendere({ [feld]: w })}
        />
      );
      inhalt = (
        <>
          {kopf(schiene.zeichen, 'Sammelschiene')}
          {grundHinweis(schreibGrund)}
          {meldungHinweis}
          <Datenraster spalten={1} beschriftung={`Angaben zu ${schiene.zeichen}`}>
            <Datenfeld label="Betriebsart">
              {lokal && darf ? (
                <Segmentleiste<Betriebsart>
                  beschriftung="Betriebsart"
                  optionen={BETRIEBSART_OPTIONEN}
                  wert={schiene.betriebsart}
                  onWechsel={(betriebsart) => {
                    if (betriebsart !== schiene.betriebsart) void aendere({ betriebsart });
                  }}
                />
              ) : (
                schiene.betriebsart
              )}
            </Datenfeld>
            <Datenfeld label="Bezeichnung" mono>
              {lokal && darf ? (
                <TextAngabe
                  etikett="Bezeichnung"
                  wert={schiene.bezeichnung}
                  darf
                  onSpeichern={(w) =>
                    w == null
                      ? Promise.reject(new Error('Bezeichnung fehlt'))
                      : aendere({ bezeichnung: w })
                  }
                />
              ) : (
                schiene.bezeichnung
              )}
            </Datenfeld>
            <Datenfeld label="Netz">{textFeld('Netz', 'netz')}</Datenfeld>
            <Datenfeld label="Sicherheit">{textFeld('Sicherheit', 'sicherheit')}</Datenfeld>
            <Datenfeld label="Hinweis">{textFeld('Hinweis', 'hinweis')}</Datenfeld>
            <Datenfeld label="Herkunft">{HERKUNFT_LABEL[schiene.herkunft]}</Datenfeld>
            <Datenfeld label="Teilnehmer">
              {schiene.teilnehmer.length === 0 ? (
                <Wert>{null}</Wert>
              ) : (
                <ul style={{ margin: 0, paddingInlineStart: token.paddingMD }}>
                  {schiene.teilnehmer.map((t) => {
                    const s = netz.stellen.find((x) => x.key === t.element);
                    return (
                      <li key={t.element}>
                        {/* Jeder Teilnehmer führt auf seinen Datensatz wie in der Kanalbelegung
                            (LLH-2275): `ziel` der Stelle, dasselbe Modell. Eine Komponente lebt
                            nur in der Skizze und bleibt Text. */}
                        {s?.ziel ? (
                          <KennungsLink to={s.ziel}>{anzeigeName(s)}</KennungsLink>
                        ) : s ? (
                          anzeigeName(s)
                        ) : (
                          t.element
                        )}
                        {s && rufnamenZeile(s) && s.art !== 'extern'
                          ? ` · ${rufnamenZeile(s)}`
                          : ''}
                        {t.status === 'geplant' ? ' · geplant' : ''}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Datenfeld>
            {schiene.luecken.length > 0 ? (
              <Datenfeld label="Lücken">
                <LueckenListe element={schiene.key} luecken={schiene.luecken} />
              </Datenfeld>
            ) : null}
          </Datenraster>
          <Flex
            gap={token.marginSM}
            wrap
            align="center"
            style={{ marginBlockStart: token.marginSM }}
          >
            <Button disabled={!darf} onClick={() => onZuordnen(schiene.id)}>
              Teilnehmer hinzufügen …
            </Button>
            {lokal ? (
              <Button
                danger
                disabled={entfernenGrund != null}
                onClick={() => onEntfernenSprechgruppe(schiene.id)}
              >
                Entfernen
              </Button>
            ) : null}
          </Flex>
          {lokal && darf && entfernenGrund ? (
            <div style={{ color: rollen.gedaempft, marginBlockStart: token.marginXS }}>
              {entfernenGrund}
            </div>
          ) : null}
          <div style={{ marginBlockStart: token.marginSM }}>
            <Sprung ziel={funkplanPfad(netz.einsatzId)}>Sprechgruppe im Funkplan</Sprung>
          </div>
        </>
      );
    } else if (stich && gewaehlt) {
      const st = netz.stellen.find((s) => s.key === stich.stelle);
      const sch = netz.schienen.find((s) => s.key === stich.schiene);
      const t = sch?.teilnehmer.find((x) => x.element === stich.stelle);
      const grund = st ? griffGrund(netz, st.key, kontext) : null;
      inhalt =
        st && sch && t ? (
          <>
            {kopf(`${st.bezeichnung} an ${sch.zeichen}`, 'Stichleitung')}
            {grundHinweis(grund)}
            {meldungHinweis}
            <Datenraster spalten={1}>
              <Datenfeld label="Status">
                {t.status === 'geplant' ? 'geplant' : 'bestehend'}
              </Datenfeld>
            </Datenraster>
            {grund == null ? (
              <Button
                danger
                style={{ marginBlockStart: token.marginSM }}
                onClick={() => void h.loesen(st.key, sch.id).catch(() => {})}
              >
                Lösen{' '}
                <Tastenkuerzel style={{ marginInlineStart: token.marginXXS }}>Entf</Tastenkuerzel>
              </Button>
            ) : null}
          </>
        ) : null;
    } else if (verbindung) {
      const darf = skizzeGrund == null;
      const von = netz.stellen.find((s) => s.key === verbindung.von);
      const nach = netz.stellen.find((s) => s.key === verbindung.nach);
      const aendere = (felder: Parameters<typeof h.aendereVerbindung>[1]) =>
        void h.aendereVerbindung(verbindung, felder).catch(() => {});
      inhalt = (
        <>
          {kopf(`${von?.bezeichnung ?? '—'} – ${nach?.bezeichnung ?? '—'}`, 'Verbindung')}
          {grundHinweis(skizzeGrund)}
          {meldungHinweis}
          <Datenraster spalten={1} beschriftung="Angaben zur Verbindung">
            <Datenfeld label="Art">
              <AuswahlAngabe<Verbindungsart>
                etikett="Art"
                wert={verbindung.art}
                optionen={VERBINDUNGSARTEN.map((a) => ({ value: a, label: verbindungsartWort(a) }))}
                darf={darf}
                onSpeichern={(art) =>
                  art == null
                    ? Promise.reject(new Error('Art fehlt'))
                    : h.aendereVerbindung(verbindung, { art })
                }
              />
            </Datenfeld>
            <Datenfeld label="Medium">
              {darf ? (
                <Segmentleiste<Verbindungsmedium>
                  beschriftung="Medium"
                  optionen={MEDIUM_OPTIONEN}
                  wert={verbindung.medium}
                  onWechsel={(medium) => aendere({ medium })}
                />
              ) : (
                MEDIUM_OPTIONEN.find((o) => o.wert === verbindung.medium)?.label
              )}
            </Datenfeld>
            <Datenfeld label="Status">
              {darf ? (
                <Segmentleiste<Verbindungsstatus>
                  beschriftung="Status"
                  optionen={STATUS_OPTIONEN}
                  wert={verbindung.status}
                  onWechsel={(status) => aendere({ status })}
                />
              ) : (
                STATUS_OPTIONEN.find((o) => o.wert === verbindung.status)?.label
              )}
            </Datenfeld>
            <Datenfeld label="Betriebsart">
              {darf ? (
                <Segmentleiste<'keiner' | Verkehr>
                  beschriftung="Betriebsart"
                  optionen={VERKEHR_OPTIONEN}
                  wert={verbindung.verkehr ?? 'keiner'}
                  onWechsel={(v) => aendere({ verkehr: v === 'keiner' ? null : v })}
                />
              ) : (
                VERKEHR_OPTIONEN.find((o) => o.wert === (verbindung.verkehr ?? 'keiner'))?.label
              )}
            </Datenfeld>
            <Datenfeld label="Hinweis">
              <TextAngabe
                etikett="Hinweis"
                wert={verbindung.hinweis}
                darf={darf}
                mehrzeilig
                maxLaenge={200}
                onSpeichern={(hinweis) => h.aendereVerbindung(verbindung, { hinweis })}
              />
            </Datenfeld>
          </Datenraster>
          {darf ? (
            <Button
              danger
              style={{ marginBlockStart: token.marginSM }}
              onClick={() => void h.entferneVerbindung(verbindung).catch(() => {})}
            >
              Entfernen{' '}
              <Tastenkuerzel style={{ marginInlineStart: token.marginXXS }}>Entf</Tastenkuerzel>
            </Button>
          ) : null}
        </>
      );
    } else if (bereich) {
      const darf = skizzeGrund == null;
      inhalt = (
        <>
          {kopf(bereich.bezeichnung, 'Bereich')}
          {grundHinweis(skizzeGrund)}
          {meldungHinweis}
          <Datenraster spalten={1}>
            <Datenfeld label="Bezeichnung">
              <TextAngabe
                etikett="Bezeichnung"
                wert={bereich.bezeichnung}
                darf={darf}
                maxLaenge={100}
                onSpeichern={(b) =>
                  b == null
                    ? Promise.reject(new Error('Bezeichnung fehlt'))
                    : h.aendereBereich(bereich, { bezeichnung: b })
                }
              />
            </Datenfeld>
            <Datenfeld label="Größe" mono>
              {`${bereich.breite} × ${bereich.hoehe}`}
            </Datenfeld>
          </Datenraster>
          {darf ? (
            <Button
              danger
              style={{ marginBlockStart: token.marginSM }}
              onClick={() => onEntfernenFrage(bereich.key)}
            >
              Entfernen
            </Button>
          ) : null}
        </>
      );
    } else if (gewaehlt === SCHRIFTFELD) {
      const sf = netz.schriftfeld;
      const darf = skizzeGrund == null && sf != null;
      inhalt = (
        <>
          {kopf('Schriftfeld', 'Fernmeldeskizze')}
          {grundHinweis(sf == null ? 'Daten der Skizze: nicht geladen' : skizzeGrund)}
          {meldungHinweis}
          <Datenraster spalten={1} beschriftung="Schriftfeld">
            <Datenfeld label="Herausgeber">
              <TextAngabe
                etikett="Herausgeber"
                wert={sf?.herausgeber ?? null}
                darf={darf}
                onSpeichern={(v) =>
                  h.setzeSchriftfeld({ herausgeber: v }, { herausgeber: sf?.herausgeber ?? null })
                }
              />
              {!sf?.herausgeber ? (
                <Textstufe als="div" ton="gedaempft">
                  {`Vorgabe: ${props.einsatzbezeichnung}`}
                </Textstufe>
              ) : null}
            </Datenfeld>
            <Datenfeld label="VS-Vermerk">
              {darf && sf ? (
                <Segmentleiste<VsVermerk>
                  beschriftung="VS-Vermerk"
                  optionen={VS_OPTIONEN}
                  wert={sf.vs_vermerk}
                  onWechsel={(vs) =>
                    void h
                      .setzeSchriftfeld({ vs_vermerk: vs }, { vs_vermerk: sf.vs_vermerk })
                      .catch(() => {})
                  }
                />
              ) : sf?.vs_vermerk === 'vs_nfd' ? (
                VS_NFD
              ) : (
                'Kein Vermerk'
              )}
            </Datenfeld>
            <Datenfeld label="Gültig ab" mono>
              <ZeitAngabe
                etikett="Gültig ab"
                wert={sf?.gueltig_ab ?? null}
                darf={darf}
                onSpeichern={(v) =>
                  h.setzeSchriftfeld({ gueltig_ab: v }, { gueltig_ab: sf?.gueltig_ab ?? null })
                }
              />
            </Datenfeld>
            <Datenfeld label="gez. (Name)">
              <TextAngabe
                etikett="gez. Name"
                wert={sf?.gez_name ?? null}
                darf={darf}
                onSpeichern={(v) =>
                  h.setzeSchriftfeld({ gez_name: v }, { gez_name: sf?.gez_name ?? null })
                }
              />
            </Datenfeld>
            <Datenfeld label="gez. (DTG)" mono>
              <ZeitAngabe
                etikett="gez. DTG"
                wert={sf?.gez_at ?? null}
                darf={darf}
                art="ereignis"
                onSpeichern={(v) =>
                  h.setzeSchriftfeld({ gez_at: v }, { gez_at: sf?.gez_at ?? null })
                }
              />
            </Datenfeld>
            <Datenfeld label="Stand" mono>
              {netz.stand ? (
                <ZeitAnzeige wert={netz.stand} rolle="zeitpunkt" />
              ) : (
                <Wert>{null}</Wert>
              )}
            </Datenfeld>
          </Datenraster>
        </>
      );
    } else {
      inhalt = (
        <div data-lfh="skizze-paneel-leer">
          <Stapel abstand="sm" ausrichten="start">
            <Textstufe ton="gedaempft">Kein Element gewählt</Textstufe>
            <Button onClick={() => onWahl(SCHRIFTFELD)}>Schriftfeld wählen</Button>
          </Stapel>
        </div>
      );
    }

    return (
      <Paneel
        titel="Eigenschaften"
        ueberschrift="h2"
        koerperPolster
        className="lfh-skizze-bedienung"
      >
        <div data-lfh="skizze-paneel">{inhalt}</div>
      </Paneel>
    );
  },
);

export default Eigenschaftspaneel;
