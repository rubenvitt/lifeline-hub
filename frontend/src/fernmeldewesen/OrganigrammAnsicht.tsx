import { Button } from 'antd';
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { WeitereAktionen } from '../components/Datensicht';
import { Augenbraue, NUR_VORLESER } from '../components/instrument';
import { ZeilenMenueAusloeser } from '../components/ZeilenMenueAusloeser';
import { einsatzleiterKurz } from '../einsatz/einsatzleiter';
import { AmOrt, LueckeAmOrt, useEingabeAmOrt } from './eingabeAmOrt/EingabeAmOrt';
import type { AngabenFeld } from './eingabeAmOrt/kommunikationsangaben';
import {
  EXTERN_KEY,
  LUECKEN_WORT,
  OHNE_ABSCHNITT_KEY,
  type OrgAbschnitt,
  type OrgEinheit,
  type OrgEinsatzleitung,
  type OrgExtern,
  type OrgFunktion,
  type OrgLuecke,
  type Organigramm,
  type OrgSprechgruppe,
  type OrgVerbindung,
  type OrgVerbindungen,
} from './organigramm';
import './organigramm.css';

/**
 * Das Organigramm des Kommunikationsplans (LLH-2601, Entwurf LLH-2309 Bilder K1, H1): oben die
 * Einsatzleitung, rechts gestrichelt die externen Stellen, darunter je Abschnitt ein Kasten mit
 * Leitung, Einheiten und dem Langsechseck seiner Sprechgruppe. Reine Darstellung über
 * `organigramm.ts`; geschrieben wird über die Eingabe am Ort (LLH-2600) und die Handlungen der Seite.
 *
 * - **Lücken am Ort**: jede Marke trägt `data-luecke` (LLH-2603), gestrichelt mit Wort in Achtung.
 *   Ein leeres Feld ohne Lücken-Kategorie steht ruhig in Blau („+ Mobil“) und nur mit Schreibrecht
 *   (Ruben, 15.12.).
 * - **Handy** (`handy`): Kästen untereinander, Abschnitte und externe Stellen als aufklappbare
 *   Zeilen mit Lückenzahl, zu beim Öffnen; ‹ › klappt die Zeile der Ziel-Lücke auf (Seite).
 */

export interface OrganigrammHandlungen {
  /** ⋮ einer gepflegten Stelle (extern oder Führungsfunktion). */
  stellenMenue?: WeitereAktionen<OrgExtern | OrgFunktion>;
  /** ⋮ einer Einheit: Umgliedern. */
  einheitMenue?: WeitereAktionen<OrgEinheit>;
  onVerbindung?: (x: OrgExtern | OrgFunktion) => void;
  onEinheitAnlegen?: (abschnittId: number | null) => void;
  onExterneStelle?: () => void;
  onLeitstelle?: () => void;
  onZuordnen?: (sprechgruppeId: number) => void;
  /** Warum gerade nichts bedient werden kann (ohne Netz); `null` = bedienbar. */
  gesperrt?: string | null;
}

export interface OrganigrammAnsichtProps {
  o: Organigramm;
  handlungen: OrganigrammHandlungen;
  handy?: boolean;
  /** Aufgeklappte Zeilen am Handy (`ab-<id>`, `extern`, `ohne-abschnitt`). */
  offen?: ReadonlySet<string>;
  onUmschalten?: (key: string) => void;
}

const FELD_DER_ART: Partial<Record<OrgLuecke['art'], AngabenFeld>> = {
  'ohne-funkrufname': 'rufname',
  'ohne-telefon': 'mobil',
  'ohne-sprechgruppe': 'sprechgruppe',
  'keine-gemeinsame': 'sprechgruppe',
  leitstelle: 'telefon',
};

/** Eine Marke an einer Stelle mit Eingabe am Ort (Abschnitt, Einheit, externe Stelle). */
function MarkeAmOrt({ stelle, l }: { stelle: string; l: OrgLuecke }) {
  const feld = FELD_DER_ART[l.art] ?? 'sprechgruppe';
  const wort = l.art === 'leitstelle' ? '+ Verbindung' : LUECKEN_WORT[l.art](l.gegenstelle);
  return <LueckeAmOrt stelle={stelle} feld={feld} art={l.art} wort={wort} />;
}

/**
 * Eine Marke ohne Eingabe am Ort (Sprechgruppe, fehlende Leitstelle): eigener Knopf. Ohne Handlung
 * (Druck, ohne Schreibrecht) nur die Marke, kein Knopf; ‹ › erreicht sie trotzdem (`tabIndex -1`).
 */
function MarkeKnopf({
  l,
  wort,
  onKlick,
  gesperrt,
}: {
  l: OrgLuecke;
  wort: string;
  onKlick?: () => void;
  gesperrt?: string | null;
}) {
  const bedienbar = onKlick != null && !gesperrt;
  if (onKlick == null) {
    return (
      <span
        className="lfh-org__luecke"
        data-luecke={l.schluessel}
        data-lfh="luecke-am-ort"
        tabIndex={-1}
      >
        {wort}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="lfh-org__luecke"
      data-luecke={l.schluessel}
      data-lfh="luecke-am-ort"
      aria-disabled={bedienbar ? undefined : true}
      title={gesperrt ?? undefined}
      onClick={bedienbar ? onKlick : undefined}
    >
      {wort}
    </button>
  );
}

/** Ein leeres Feld ohne Lücken-Kategorie: ruhig in Blau, nur mit Schreibrecht (Ruben, 15.12.). */
function StillesPlus({ stelle, feld, wort }: { stelle: string; feld: AngabenFeld; wort: string }) {
  const amOrt = useEingabeAmOrt();
  if (!amOrt.recht(stelle, feld).darf) return null;
  return (
    <AmOrt stelle={stelle} feld={feld}>
      <span style={{ color: 'var(--lfh-bedien-text)' }}>{wort}</span>
    </AmOrt>
  );
}

function StillerKnopf({
  children,
  onClick,
  gesperrt,
  ...rest
}: {
  children: ReactNode;
  onClick?: () => void;
  gesperrt?: string | null;
  'aria-label'?: string;
}) {
  if (!onClick) return null;
  return (
    <Button
      type="link"
      disabled={!!gesperrt}
      title={gesperrt ?? undefined}
      onClick={onClick}
      aria-label={rest['aria-label']}
    >
      {children}
    </Button>
  );
}

/** Ein Wert in Mono, als Verweis (`tel:`/`mailto:`) nur, wenn er nicht zugleich die Eingabe öffnet. */
function Verbindungswert({
  stelle,
  feld,
  v,
}: {
  stelle: string;
  feld: AngabenFeld | null;
  v: OrgVerbindung;
}) {
  const amOrt = useEingabeAmOrt();
  const darf = feld != null && amOrt.recht(stelle, feld).darf;
  const text = (
    <span className="lfh-org__kennung" data-schrift="kennung">
      {v.wert}
    </span>
  );
  const inhalt =
    darf || !v.verweis ? (
      text
    ) : (
      <a href={v.verweis} className="lfh-org__kennung" data-schrift="kennung">
        {v.wert}
      </a>
    );
  return (
    <span className="lfh-org__zeile">
      {darf ? (
        <AmOrt stelle={stelle} feld={feld!}>
          {inhalt}
        </AmOrt>
      ) : (
        inhalt
      )}
      {v.hinweis && <span className="lfh-org__gedaempft">{v.hinweis}</span>}
    </span>
  );
}

/** Die Werte eines Mittels; das erste öffnet die Eingabe (sie ersetzt das erste je Mittel). */
function Werte({
  stelle,
  feld,
  liste,
}: {
  stelle: string;
  feld: AngabenFeld | null;
  liste: OrgVerbindung[];
}) {
  return (
    <>
      {liste.map((v, i) => (
        <Verbindungswert key={v.schluessel} stelle={stelle} feld={i === 0 ? feld : null} v={v} />
      ))}
    </>
  );
}

type Feldzeile = { etikett: string; wert: ReactNode; schluessel: string };

function Felder({ zeilen, doppelt }: { zeilen: Feldzeile[]; doppelt?: boolean }) {
  if (zeilen.length === 0) return null;
  return (
    <dl className={`lfh-org__felder${doppelt ? ' lfh-org__felder--doppelt' : ''}`}>
      {zeilen.map((z) => (
        <FeldPaar key={z.schluessel} z={z} />
      ))}
    </dl>
  );
}
function FeldPaar({ z }: { z: Feldzeile }) {
  return (
    <>
      <dt>{z.etikett}</dt>
      <dd>{z.wert}</dd>
    </>
  );
}

/**
 * Festnetz, Mobil, E-Mail und weitere Verbindungen einer Stelle als Feldzeilen. `stillesTelefon`:
 * ohne jede Rufnummer ein ruhiges „+ Mobil“ (Abschnitt, Einsatzleitung; keine Lücken-Kategorie).
 */
function verbindungsZeilen(
  stelle: string,
  v: OrgVerbindungen,
  { stillesTelefon, stillesMail }: { stillesTelefon?: boolean; stillesMail?: boolean } = {},
): Feldzeile[] {
  const zeilen: Feldzeile[] = [];
  if (v.festnetz.length > 0) {
    zeilen.push({
      schluessel: 'festnetz',
      etikett: 'Festnetz',
      wert: <Werte stelle={stelle} feld="telefon" liste={v.festnetz} />,
    });
  }
  if (v.mobil.length > 0 || (stillesTelefon && v.festnetz.length === 0)) {
    zeilen.push({
      schluessel: 'mobil',
      etikett: 'Mobil',
      wert:
        v.mobil.length > 0 ? (
          <Werte stelle={stelle} feld="mobil" liste={v.mobil} />
        ) : (
          <StillesPlus stelle={stelle} feld="mobil" wort="+ Mobil" />
        ),
    });
  }
  if (v.email.length > 0 || stillesMail) {
    zeilen.push({
      schluessel: 'email',
      etikett: 'E-Mail',
      wert:
        v.email.length > 0 ? (
          <Werte stelle={stelle} feld="email" liste={v.email} />
        ) : (
          <StillesPlus stelle={stelle} feld="email" wort="+ E-Mail" />
        ),
    });
  }
  for (const w of v.weitere) {
    zeilen.push({
      schluessel: w.schluessel,
      etikett: w.mittelLabel,
      wert: <Verbindungswert stelle={stelle} feld={null} v={w} />,
    });
  }
  return zeilen;
}

/** Das Langsechseck einer Sprechgruppe (BBK TZ J.5), mit Unterzeile und Marke. */
function Sechseck({
  sg,
  stelle,
  handlungen,
}: {
  sg: OrgSprechgruppe;
  stelle: string | null;
  handlungen: OrganigrammHandlungen;
}) {
  const zeichen = (
    <span
      className={`lfh-org__sechseck${sg.geplant ? ' lfh-org__sechseck--geplant' : ''}`}
      data-lfh="org-sprechgruppe"
    >
      <svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
        <polygon points="7,0.5 93,0.5 99.5,10 93,19.5 7,19.5 0.5,10" />
      </svg>
      <span>{sg.zeichen}</span>
      {sg.geplant && <span style={NUR_VORLESER}> (geplant)</span>}
    </span>
  );
  return (
    <div className="lfh-org__sg-spalte">
      {stelle ? (
        <AmOrt stelle={stelle} feld="sprechgruppe">
          {zeichen}
        </AmOrt>
      ) : (
        zeichen
      )}
      {sg.unterzeile && <span className="lfh-org__unterzeile">{sg.unterzeile}</span>}
      {sg.luecken.map((l) => (
        <MarkeKnopf
          key={l.schluessel}
          l={l}
          wort={LUECKEN_WORT[l.art]()}
          onKlick={handlungen.onZuordnen ? () => handlungen.onZuordnen!(sg.id) : undefined}
          gesperrt={handlungen.gesperrt}
        />
      ))}
    </div>
  );
}

/** Eine Sprechgruppe als kleine Marke an einer Zeile (Einheit, externe Stelle). */
function SgMarke({
  sg,
  stelle,
  handlungen,
}: {
  sg: OrgSprechgruppe;
  stelle: string | null;
  handlungen: OrganigrammHandlungen;
}) {
  const marke = (
    <span className="lfh-org__marke" data-lfh="org-sprechgruppe">
      {sg.zeichen}
      {sg.geplant ? ' (geplant)' : ''}
    </span>
  );
  return (
    <>
      {stelle ? (
        <AmOrt stelle={stelle} feld="sprechgruppe">
          {marke}
        </AmOrt>
      ) : (
        marke
      )}
      {sg.luecken.map((l) => (
        <MarkeKnopf
          key={l.schluessel}
          l={l}
          wort={LUECKEN_WORT[l.art]()}
          onKlick={handlungen.onZuordnen ? () => handlungen.onZuordnen!(sg.id) : undefined}
          gesperrt={handlungen.gesperrt}
        />
      ))}
    </>
  );
}

function Rufname({ stelle, rufname }: { stelle: string; rufname: string }) {
  return (
    <AmOrt stelle={stelle} feld="rufname">
      <span className="lfh-org__kennung" data-schrift="kennung">
        {rufname}
      </span>
    </AmOrt>
  );
}

// ── Einsatzleitung ─────────────────────────────────────────────────────────────────────────────

function Einsatzleitung({
  el,
  handlungen,
  handy,
}: {
  el: OrgEinsatzleitung;
  handlungen: OrganigrammHandlungen;
  handy: boolean;
}) {
  const links: Feldzeile[] = [
    {
      schluessel: 'leiter',
      etikett: 'Leiter',
      wert: <span>{einsatzleiterKurz(el.leiter)}</span>,
    },
    ...(el.fahrzeuge.length > 0
      ? [
          {
            schluessel: 'fahrzeug',
            etikett: el.fahrzeuge.length === 1 ? 'Fahrzeug' : 'Fahrzeuge',
            wert: <span className="lfh-org__kennung">{el.fahrzeuge.join(', ')}</span>,
          },
        ]
      : []),
    {
      schluessel: 'rufname',
      etikett: 'Rufname',
      wert: el.rufname ? (
        <Rufname stelle="fs" rufname={el.rufname} />
      ) : (
        <StillesPlus stelle="fs" feld="rufname" wort="+ Rufname" />
      ),
    },
  ];
  const rechts = el.erfasst
    ? verbindungsZeilen('fs', el.verbindungen, { stillesTelefon: true, stillesMail: true })
    : [];
  // Am Fükw zwei Paare je Zeile (Bild K1): links Person und Funk, rechts Telefon und Mail.
  const zeilen: Feldzeile[] = handy
    ? [...links, ...rechts]
    : Array.from({ length: Math.max(links.length, rechts.length) }).flatMap((_, i) => [
        links[i] ?? { schluessel: `l${i}`, etikett: '', wert: null },
        rechts[i] ?? { schluessel: `r${i}`, etikett: '', wert: null },
      ]);
  return (
    <section
      className="lfh-org__kasten lfh-org__el"
      aria-labelledby="org-el-titel"
      data-lfh="org-einsatzleitung"
    >
      <div className="lfh-org__kopf">
        <Augenbraue>Einsatzleitung</Augenbraue>
        <span className="lfh-org__titel" id="org-el-titel">
          {el.zusatz ?? 'Führungsstelle'}
        </span>
      </div>
      <div className="lfh-org__inhalt">
        {el.hinweis && (
          <span className="lfh-org__gedaempft">
            {el.ziel ? <Link to={el.ziel}>{el.hinweis}</Link> : el.hinweis}
          </span>
        )}
        <Felder zeilen={zeilen} doppelt={!handy && rechts.length > 0} />
        {(el.stab.length > 0 || el.funktionen.length > 0) && (
          <div className="lfh-org__trenner">
            <Felder
              zeilen={[
                {
                  schluessel: 'stab',
                  etikett: 'Stab',
                  wert: (
                    <div className="lfh-org__inhalt" style={{ padding: 0 }}>
                      {el.stab.length > 0 && (
                        <div className="lfh-org__stab">
                          {el.stab.map((s) => (
                            <span key={s.schluessel} title={s.titel}>
                              {s.text}
                            </span>
                          ))}
                        </div>
                      )}
                      {el.funktionen.map((f) => (
                        <GepflegteStelle
                          key={f.key}
                          x={f}
                          titel={f.kennung}
                          neben={null}
                          handlungen={handlungen}
                        />
                      ))}
                    </div>
                  ),
                },
              ]}
            />
          </div>
        )}
      </div>
    </section>
  );
}

/** Eine gepflegte Stelle: externe Stelle oder Führungsfunktion, mit ⋮ wie bisher. */
function GepflegteStelle({
  x,
  titel,
  neben,
  luecken = [],
  kanaele = [],
  handlungen,
}: {
  x: OrgExtern | OrgFunktion;
  titel: string;
  neben: string | null;
  luecken?: OrgLuecke[];
  kanaele?: OrgSprechgruppe[];
  handlungen: OrganigrammHandlungen;
}) {
  const v = x.verbindungen;
  const leer =
    v.festnetz.length + v.mobil.length + v.email.length + v.weitere.length === 0 &&
    luecken.length === 0;
  return (
    <div className="lfh-org__inhalt" style={{ padding: 0 }} data-lfh="org-stelle">
      <div className="lfh-org__zeile">
        <span className="lfh-org__fuellen">
          {titel}
          {neben && <span className="lfh-org__gedaempft">{` · ${neben}`}</span>}
        </span>
        {handlungen.stellenMenue && (
          <ZeilenMenueAusloeser
            menue={handlungen.stellenMenue}
            zeile={x}
            gesperrt={!!handlungen.gesperrt}
          />
        )}
      </div>
      {[...v.festnetz, ...v.mobil, ...v.email].map((w, i, alle) => (
        <Verbindungswert
          key={w.schluessel}
          stelle={x.key}
          // Die Eingabe am Ort kennt je Mittel die erste Verbindung (LLH-2600).
          feld={
            alle.findIndex((y) => y.mittel === w.mittel) === i
              ? w.mittel === 'festnetz'
                ? 'telefon'
                : w.mittel === 'mobil'
                  ? 'mobil'
                  : 'email'
              : null
          }
          v={w}
        />
      ))}
      {v.weitere.map((w) => (
        <span key={w.schluessel} className="lfh-org__zeile">
          <span className="lfh-org__gedaempft">{w.mittelLabel}</span>
          <Verbindungswert stelle={x.key} feld={null} v={w} />
        </span>
      ))}
      {(kanaele.length > 0 || luecken.length > 0) && (
        <span className="lfh-org__zeile">
          {kanaele.map((k) => (
            <SgMarke key={k.key} sg={k} stelle={null} handlungen={handlungen} />
          ))}
          {luecken.map((l) => (
            <MarkeAmOrt key={l.schluessel} stelle={x.key} l={l} />
          ))}
        </span>
      )}
      {leer && (
        <span>
          <StillerKnopf
            onClick={handlungen.onVerbindung ? () => handlungen.onVerbindung!(x) : undefined}
            gesperrt={handlungen.gesperrt}
            aria-label={`Verbindung zu ${titel} hinzufügen`}
          >
            + Verbindung
          </StillerKnopf>
        </span>
      )}
    </div>
  );
}

function ExterneStellen({
  o,
  handlungen,
  mitKopf = true,
}: {
  o: Organigramm;
  handlungen: OrganigrammHandlungen;
  mitKopf?: boolean;
}) {
  const inhalt = (
    <div className="lfh-org__inhalt">
      {o.extern.length === 0 && !o.leitstelleFehlt && (
        <span className="lfh-org__gedaempft">keine erfasst</span>
      )}
      {o.extern.map((x, i) => (
        <div key={x.key} className={i > 0 ? 'lfh-org__trenner' : undefined}>
          <GepflegteStelle
            x={x}
            titel={x.bezeichnung}
            neben={x.artLabel}
            luecken={x.luecken}
            kanaele={x.kanaele}
            handlungen={handlungen}
          />
        </div>
      ))}
      {o.leitstelleFehlt && (
        <span className={o.extern.length > 0 ? 'lfh-org__trenner' : undefined}>
          <MarkeKnopf
            l={o.leitstelleFehlt}
            wort="+ Leitstelle"
            onKlick={handlungen.onLeitstelle}
            gesperrt={handlungen.gesperrt}
          />
        </span>
      )}
      <span>
        <StillerKnopf onClick={handlungen.onExterneStelle} gesperrt={handlungen.gesperrt}>
          + Externe Stelle
        </StillerKnopf>
      </span>
    </div>
  );
  if (!mitKopf) return inhalt;
  return (
    <section
      className="lfh-org__kasten lfh-org__kasten--gestrichelt lfh-org__extern"
      aria-labelledby="org-extern-titel"
      data-lfh="org-extern"
    >
      <div className="lfh-org__kopf">
        <Augenbraue>
          <span id="org-extern-titel">Externe Stellen</span>
        </Augenbraue>
        <span className="lfh-org__kennung">{o.extern.length}</span>
      </div>
      {inhalt}
    </section>
  );
}

// ── Abschnitte und Einheiten ───────────────────────────────────────────────────────────────────

function EinheitZeile({ e, handlungen }: { e: OrgEinheit; handlungen: OrganigrammHandlungen }) {
  const telefone = [...e.verbindungen.festnetz, ...e.verbindungen.mobil];
  const marken = e.luecken;
  return (
    <li data-lfh="org-einheit" data-stelle={e.key}>
      <div className="lfh-org__zeile">
        <span className="lfh-org__fuellen lfh-org__name">
          {e.ziel ? <Link to={e.ziel}>{e.bezeichnung}</Link> : e.bezeichnung}
        </span>
        {handlungen.einheitMenue && (
          <ZeilenMenueAusloeser
            menue={handlungen.einheitMenue}
            zeile={e}
            gesperrt={!!handlungen.gesperrt}
          />
        )}
      </div>
      <div className="lfh-org__zeile">
        {e.rufname && <Rufname stelle={e.key} rufname={e.rufname} />}
        {e.sprechgruppen.map((s) => (
          <SgMarke key={s.key} sg={s} stelle={e.key} handlungen={handlungen} />
        ))}
        {telefone.map((v, i) => (
          <Verbindungswert
            key={v.schluessel}
            stelle={e.key}
            feld={
              telefone.findIndex((y) => y.mittel === v.mittel) === i
                ? v.mittel === 'festnetz'
                  ? 'telefon'
                  : 'mobil'
                : null
            }
            v={v}
          />
        ))}
        {marken.map((l) => (
          <MarkeAmOrt key={l.schluessel} stelle={e.key} l={l} />
        ))}
      </div>
      {e.kinder.length > 0 && (
        <ul className="lfh-org__einheiten">
          {e.kinder.map((k) => (
            <EinheitZeile key={k.key} e={k} handlungen={handlungen} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Einheiten({
  einheiten,
  handlungen,
}: {
  einheiten: OrgEinheit[];
  handlungen: OrganigrammHandlungen;
}) {
  if (einheiten.length === 0) return null;
  return (
    <div className="lfh-org__trenner">
      <Augenbraue als="div">Einheiten</Augenbraue>
      <ul className="lfh-org__einheiten" style={{ marginBlockStart: 'var(--lfh-luft-1)' }}>
        {einheiten.map((e) => (
          <EinheitZeile key={e.key} e={e} handlungen={handlungen} />
        ))}
      </ul>
    </div>
  );
}

/** Der Inhalt eines Abschnitts: Rufname, Leitung, Verbindungen, Unterabschnitte, Einheiten. */
function AbschnittInhalt({
  a,
  handlungen,
}: {
  a: OrgAbschnitt;
  handlungen: OrganigrammHandlungen;
}) {
  // Wie Bild K1: der Rufname steht ohne Etikett als erste Zeile, in voller Breite.
  const zeilen: Feldzeile[] = [
    ...(a.leitung ? [{ schluessel: 'leitung', etikett: 'Leitung', wert: a.leitung }] : []),
    ...verbindungsZeilen(a.key, a.verbindungen, { stillesTelefon: true }),
  ];
  return (
    <>
      <div className="lfh-org__rufzeile">
        {a.rufname ? (
          <Rufname stelle={a.key} rufname={a.rufname} />
        ) : (
          <StillesPlus stelle={a.key} feld="rufname" wort="+ Rufname" />
        )}
      </div>
      <Felder zeilen={zeilen} />
      {a.unterabschnitte.map((u) => (
        <Unterabschnitt key={u.key} a={u} handlungen={handlungen} />
      ))}
      <Einheiten einheiten={a.einheiten} handlungen={handlungen} />
    </>
  );
}

function AbschnittKopf({ a }: { a: OrgAbschnitt }) {
  return (
    <div className="lfh-org__kopf">
      {a.kurz && <Augenbraue>{a.kurz}</Augenbraue>}
      <span className="lfh-org__titel">
        {a.ziel ? <Link to={a.ziel}>{a.bezeichnung}</Link> : a.bezeichnung}
      </span>
    </div>
  );
}

/** Die Sprechgruppen unter einem Kasten und die Marken „Sprechgruppe fehlt“/„keine gemeinsame“. */
function AbschnittFunk({ a, handlungen }: { a: OrgAbschnitt; handlungen: OrganigrammHandlungen }) {
  if (a.sprechgruppen.length === 0 && a.luecken.length === 0) return null;
  return (
    <div className="lfh-org__strang">
      {a.sprechgruppen.map((s) => (
        <Fragment key={s.key}>
          <span className="lfh-org__stich" aria-hidden="true" />
          <Sechseck sg={s} stelle={a.key} handlungen={handlungen} />
        </Fragment>
      ))}
      {a.luecken.length > 0 && (
        <>
          <span className="lfh-org__stich" aria-hidden="true" />
          <div className="lfh-org__sg-spalte">
            {a.luecken.map((l) => (
              <MarkeAmOrt key={l.schluessel} stelle={a.key} l={l} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Unterabschnitt({ a, handlungen }: { a: OrgAbschnitt; handlungen: OrganigrammHandlungen }) {
  return (
    <div className="lfh-org__unterabschnitt" data-lfh="org-abschnitt" data-stelle={a.key}>
      <AbschnittKopf a={a} />
      <div className="lfh-org__inhalt">
        <AbschnittInhalt a={a} handlungen={handlungen} />
        {(a.sprechgruppen.length > 0 || a.luecken.length > 0) && (
          <div className="lfh-org__zeile">
            {a.sprechgruppen.map((s) => (
              <SgMarke key={s.key} sg={s} stelle={a.key} handlungen={handlungen} />
            ))}
            {a.luecken.map((l) => (
              <MarkeAmOrt key={l.schluessel} stelle={a.key} l={l} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AbschnittSpalte({
  a,
  handlungen,
}: {
  a: OrgAbschnitt;
  handlungen: OrganigrammHandlungen;
}) {
  return (
    <div className="lfh-org__spalte" data-lfh="org-abschnitt" data-stelle={a.key}>
      <section className="lfh-org__kasten" aria-label={a.kurz ?? a.bezeichnung}>
        <AbschnittKopf a={a} />
        <div className="lfh-org__inhalt">
          <AbschnittInhalt a={a} handlungen={handlungen} />
        </div>
      </section>
      <AbschnittFunk a={a} handlungen={handlungen} />
      <div className="lfh-org__spalte-fuss">
        <StillerKnopf
          onClick={
            handlungen.onEinheitAnlegen ? () => handlungen.onEinheitAnlegen!(a.id) : undefined
          }
          gesperrt={handlungen.gesperrt}
          aria-label={`Einheit in ${a.kurz ?? a.bezeichnung} hinzufügen`}
        >
          + Einheit
        </StillerKnopf>
      </div>
    </div>
  );
}

function OhneAbschnittSpalte({
  einheiten,
  handlungen,
}: {
  einheiten: OrgEinheit[];
  handlungen: OrganigrammHandlungen;
}) {
  return (
    <div className="lfh-org__spalte lfh-org__spalte--ohne" data-lfh="org-ohne-abschnitt">
      <section className="lfh-org__kasten lfh-org__kasten--gestrichelt" aria-label="Ohne Abschnitt">
        <div className="lfh-org__kopf">
          <span className="lfh-org__titel">Ohne Abschnitt</span>
        </div>
        <div className="lfh-org__inhalt">
          <ul className="lfh-org__einheiten">
            {einheiten.map((e) => (
              <EinheitZeile key={e.key} e={e} handlungen={handlungen} />
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

function WeitereSprechgruppen({
  o,
  handlungen,
}: {
  o: Organigramm;
  handlungen: OrganigrammHandlungen;
}) {
  if (o.weitereSprechgruppen.length === 0) return null;
  return (
    <div className="lfh-org__weitere" data-lfh="org-weitere-sprechgruppen">
      <Augenbraue als="div">Weitere Sprechgruppen</Augenbraue>
      {o.weitereSprechgruppen.map((s) => (
        <Sechseck key={s.key} sg={s} stelle={null} handlungen={handlungen} />
      ))}
    </div>
  );
}

// ── Handy ──────────────────────────────────────────────────────────────────────────────────────

function KlappZeile({
  schluessel,
  offen,
  onUmschalten,
  augenbraue,
  titel,
  unterzeile,
  zahl,
  children,
}: {
  schluessel: string;
  offen: boolean;
  onUmschalten?: (key: string) => void;
  augenbraue: string | null;
  titel: string;
  unterzeile: ReactNode;
  zahl: number;
  children: ReactNode;
}) {
  const inhaltId = `org-klapp-${schluessel}`;
  return (
    <div className="lfh-org__klapp-gruppe" data-lfh="org-klapp" data-stelle={schluessel}>
      <button
        type="button"
        className="lfh-org__klapp-kopf"
        aria-expanded={offen}
        aria-controls={inhaltId}
        onClick={() => onUmschalten?.(schluessel)}
      >
        <span aria-hidden="true">{offen ? '▾' : '▸'}</span>
        <span>
          {augenbraue && <Augenbraue>{augenbraue}</Augenbraue>}{' '}
          <span className="lfh-org__titel">{titel}</span>
          {/* Offen steht dasselbe im Inhalt: Rufname und Sprechgruppen nur einmal (Bild H1). */}
          {!offen && <span style={{ display: 'block' }}>{unterzeile}</span>}
        </span>
        {zahl > 0 ? (
          <span className="lfh-org__zahl" aria-label={`${zahl} ${zahl === 1 ? 'Lücke' : 'Lücken'}`}>
            {zahl}
          </span>
        ) : (
          <span />
        )}
      </button>
      {offen && (
        <div className="lfh-org__klapp-inhalt" id={inhaltId}>
          {children}
        </div>
      )}
    </div>
  );
}

function HandyAnsicht({
  o,
  handlungen,
  offen,
  onUmschalten,
}: Required<Pick<OrganigrammAnsichtProps, 'o' | 'handlungen'>> & {
  offen: ReadonlySet<string>;
  onUmschalten?: (key: string) => void;
}) {
  const externZahl =
    o.extern.reduce(
      (n, x) => n + x.luecken.length + x.kanaele.reduce((m, k) => m + k.luecken.length, 0),
      0,
    ) + (o.leitstelleFehlt ? 1 : 0);
  return (
    <div className="lfh-org lfh-org--handy" data-lfh="organigramm" data-form="handy">
      {o.einsatzleitung && <Einsatzleitung el={o.einsatzleitung} handlungen={handlungen} handy />}
      {o.einsatzleitung?.sprechgruppen.map((s) => (
        <Sechseck key={s.key} sg={s} stelle="fs" handlungen={handlungen} />
      ))}
      <div className="lfh-org__klapp" style={{ marginBlockStart: 'var(--lfh-luft-3)' }}>
        {o.abschnitte.map((a) => (
          <KlappZeile
            key={a.key}
            schluessel={a.key}
            offen={offen.has(a.key)}
            onUmschalten={onUmschalten}
            augenbraue={a.kurz}
            titel={a.bezeichnung}
            zahl={a.lueckenzahl}
            unterzeile={
              <span className="lfh-org__zeile">
                {a.rufname && <span className="lfh-org__kennung">{a.rufname}</span>}
                {a.sprechgruppen.map((s) => (
                  <span key={s.key} className="lfh-org__marke">
                    {s.zeichen}
                  </span>
                ))}
              </span>
            }
          >
            <AbschnittInhalt a={a} handlungen={handlungen} />
            {(a.sprechgruppen.length > 0 || a.luecken.length > 0) && (
              <Felder
                zeilen={[
                  {
                    schluessel: 'funk',
                    etikett: 'Funk',
                    wert: (
                      <span className="lfh-org__zeile">
                        {a.sprechgruppen.map((s) => (
                          <SgMarke key={s.key} sg={s} stelle={a.key} handlungen={handlungen} />
                        ))}
                        {a.luecken.map((l) => (
                          <MarkeAmOrt key={l.schluessel} stelle={a.key} l={l} />
                        ))}
                      </span>
                    ),
                  },
                ]}
              />
            )}
            <span>
              <StillerKnopf
                onClick={
                  handlungen.onEinheitAnlegen ? () => handlungen.onEinheitAnlegen!(a.id) : undefined
                }
                gesperrt={handlungen.gesperrt}
                aria-label={`Einheit in ${a.kurz ?? a.bezeichnung} hinzufügen`}
              >
                + Einheit
              </StillerKnopf>
            </span>
          </KlappZeile>
        ))}
        {o.ohneAbschnitt.length > 0 && (
          <KlappZeile
            schluessel={OHNE_ABSCHNITT_KEY}
            offen={offen.has(OHNE_ABSCHNITT_KEY)}
            onUmschalten={onUmschalten}
            augenbraue={null}
            titel="Ohne Abschnitt"
            zahl={o.ohneAbschnitt.reduce((n, e) => n + e.lueckenzahl, 0)}
            unterzeile={
              <span className="lfh-org__gedaempft">
                {o.ohneAbschnitt.map((e) => e.bezeichnung).join(' · ')}
              </span>
            }
          >
            <ul className="lfh-org__einheiten">
              {o.ohneAbschnitt.map((e) => (
                <EinheitZeile key={e.key} e={e} handlungen={handlungen} />
              ))}
            </ul>
          </KlappZeile>
        )}
      </div>
      <div
        className="lfh-org__klapp lfh-org__kasten--gestrichelt"
        style={{ marginBlockStart: 'var(--lfh-luft-3)', borderStyle: 'dashed' }}
      >
        <KlappZeile
          schluessel={EXTERN_KEY}
          offen={offen.has(EXTERN_KEY)}
          onUmschalten={onUmschalten}
          augenbraue="Extern"
          titel="Externe Stellen"
          zahl={externZahl}
          unterzeile={
            <span className="lfh-org__gedaempft">
              {o.extern.map((x) => x.bezeichnung).join(' · ')}
            </span>
          }
        >
          <ExterneStellen o={o} handlungen={handlungen} mitKopf={false} />
        </KlappZeile>
      </div>
      <WeitereSprechgruppen o={o} handlungen={handlungen} />
    </div>
  );
}

// ── Fükw und Tablet ────────────────────────────────────────────────────────────────────────────

export default function OrganigrammAnsicht({
  o,
  handlungen,
  handy = false,
  offen = new Set(),
  onUmschalten,
}: OrganigrammAnsichtProps) {
  if (handy) {
    return <HandyAnsicht o={o} handlungen={handlungen} offen={offen} onUmschalten={onUmschalten} />;
  }
  const elSg = o.einsatzleitung?.sprechgruppen ?? [];
  return (
    <div className="lfh-org" data-lfh="organigramm" data-form="breit">
      <div className="lfh-org__oben">
        {o.einsatzleitung && (
          <div className="lfh-org__el">
            <Einsatzleitung el={o.einsatzleitung} handlungen={handlungen} handy={false} />
            <div className="lfh-org__el-fuss">
              {elSg.map((s) => (
                <Fragment key={s.key}>
                  <span className="lfh-org__stich" aria-hidden="true" />
                  <Sechseck sg={s} stelle="fs" handlungen={handlungen} />
                </Fragment>
              ))}
              {(o.abschnitte.length > 0 || o.ohneAbschnitt.length > 0) && (
                <span className="lfh-org__senkrecht" aria-hidden="true" />
              )}
            </div>
          </div>
        )}
        <span className="lfh-org__extern-leitung" aria-hidden="true" />
        <ExterneStellen o={o} handlungen={handlungen} />
      </div>
      {(o.abschnitte.length > 0 || o.ohneAbschnitt.length > 0) && (
        <div className="lfh-org__reihe" data-lfh="org-reihe">
          {o.abschnitte.map((a) => (
            <AbschnittSpalte key={a.key} a={a} handlungen={handlungen} />
          ))}
          {o.ohneAbschnitt.length > 0 && (
            <OhneAbschnittSpalte einheiten={o.ohneAbschnitt} handlungen={handlungen} />
          )}
        </div>
      )}
      <WeitereSprechgruppen o={o} handlungen={handlungen} />
    </div>
  );
}
