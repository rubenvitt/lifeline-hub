import { useState, type ReactNode } from 'react';
import { Button } from 'antd';
import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useUhr } from '../../../abloesung/useUhr';
import { relativ, uebungszeit } from '../../../anzeige/dauer';
import { useAnzeigeKonventionen } from '../../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../../anzeige/zeitDarstellung';
import { einsatzKeys } from '../../../api/queryKeys';
import type {
  EinlageAusgabe,
  UebungAnzeige,
  UebungEinlage,
  UebungEinlagen,
} from '../../../api/types';
import {
  nimmEinlageWiederAuf,
  setzeAusgabe,
  spieleEinlageEin,
  ueberspringeEinlage,
} from '../../../api/uebung';
import {
  Augenbraue,
  augenbraueStil,
  monoStil,
  Paneel,
  Segmentleiste,
  Stapel,
  Textstufe,
  schriftStil,
  useRollen,
  useTrenner,
} from '../../../components/instrument';
import { KennungsLink } from '../../../components/kennungsLink';
import { SpeicherFehler } from '../../../components/SpeicherHinweis';
import { uebungszeitJetzt } from '../../../einsatz/uebungUhr';
import { meldungenPfad } from '../../../routing/deeplinks';
import { REAKTION, WEG } from '../../../stammdaten/drehbuch/drehbuchText';
import { innenRahmen, kartenkante, stattKante } from '../../../theme/randkante';
import {
  absender,
  ausgabeWahl,
  einlageNr,
  empfaenger,
  gruppiere,
  vorgabeAusgabe,
} from './regieModell';

/** So viele kommende Einlagen stehen, bevor „n weitere“ den Rest aufklappt. */
const KOMMEND_SICHTBAR = 3;

const AUSGABE_OPTIONEN = [
  { wert: 'sprechzettel' as const, label: 'Sprechzettel' },
  { wert: 'digital' as const, label: 'Digital' },
];

type Schritt =
  | { art: 'spielen'; nr: number }
  | { art: 'ueberspringen'; nr: number }
  | { art: 'wieder'; nr: number }
  | { art: 'ausgabe'; nr: number; ausgabe: EinlageAusgabe | null };

/**
 * Einlagen der Regie (LLH-2717): „Fällig“ (Zeit erreicht, wartet auf die Regie), „Kommend“ und
 * „Gelaufen“. Eine Einlage mit Ausgabe „Sprechzettel“ liest die Regie vor und hakt sie mit
 * „Vorgelesen“ ab; eine digitale spielt der Server zur Zeit selbst ein, „Jetzt einspielen“ holt
 * sie vor. Jede Änderung antwortet mit der ganzen Liste.
 */
export default function RegieEinlagen({
  einsatzId,
  uebung,
  abfrage,
  steuert,
}: {
  einsatzId: number;
  uebung: UebungAnzeige;
  abfrage: UseQueryResult<UebungEinlagen>;
  steuert: boolean;
}) {
  const qc = useQueryClient();
  const jetzt = useUhr(1000);
  const [alleKommend, setAlleKommend] = useState(false);
  const [gelaufenOffen, setGelaufenOffen] = useState(true);
  const schritt = useMutation({
    mutationFn: (s: Schritt) => {
      switch (s.art) {
        case 'spielen':
          return spieleEinlageEin(einsatzId, s.nr);
        case 'ueberspringen':
          return ueberspringeEinlage(einsatzId, s.nr);
        case 'wieder':
          return nimmEinlageWiederAuf(einsatzId, s.nr);
        case 'ausgabe':
          return setzeAusgabe(einsatzId, s.nr, s.ausgabe);
      }
    },
    onSuccess: (neu) => qc.setQueryData(einsatzKeys.uebungEinlagen(einsatzId), neu),
    // Nach einer Ablehnung (die Einlage lief schon) den Stand des Servers holen.
    onError: () => qc.invalidateQueries({ queryKey: einsatzKeys.uebungEinlagen(einsatzId) }),
  });

  const { rollen } = useRollen();
  const daten = abfrage.data;
  if (!daten) {
    return (
      <Paneel titel="Einlagen" koerperPolster>
        {abfrage.isError ? (
          <Stapel richtung="zeile" abstand="sm" ausrichten="mitte">
            <Textstufe ton="alarm">Einlagen nicht geladen</Textstufe>
            <Button onClick={() => void abfrage.refetch()}>Neu laden</Button>
          </Stapel>
        ) : (
          <Textstufe ton="gedaempft">Lädt …</Textstufe>
        )}
      </Paneel>
    );
  }

  const uhr = uebungszeitJetzt(uebung, jetzt.valueOf());
  const { faellig, kommend, gelaufen } = gruppiere(daten.injects, uhr);
  const sichtbar = alleKommend ? kommend : kommend.slice(0, KOMMEND_SICHTBAR);
  const gesperrt = !steuert || schritt.isPending;
  const tun = (s: Schritt) => schritt.mutate(s);
  const aktionen = (e: UebungEinlage) => ({
    gesperrt,
    selbstlauf: daten.self_run,
    onSpielen: () => tun({ art: 'spielen', nr: e.nr }),
    onUeberspringen: () => tun({ art: 'ueberspringen', nr: e.nr }),
    onAusgabe: (wert: EinlageAusgabe) =>
      tun({
        art: 'ausgabe',
        nr: e.nr,
        ausgabe: ausgabeWahl(wert, vorgabeAusgabe(daten.self_run, e.channel)),
      }),
  });

  return (
    <Paneel titel="Einlagen" meta={daten.injects.length}>
      <div data-lfh="regie-einlagen">
        <SpeicherFehler fehler={schritt.error} titel="Einlage nicht geändert" />
        {daten.injects.length === 0 && (
          <Abschnitt>
            <Textstufe ton="gedaempft">Keine Einlagen im Drehbuch</Textstufe>
          </Abschnitt>
        )}
        {faellig.length > 0 && (
          <Abschnitt kennung="faellig">
            <Augenbraue als="h3" style={{ color: rollen.achtungText }}>
              Fällig <Zahl>{faellig.length}</Zahl>
            </Augenbraue>
            {faellig.map((e) => (
              <FaelligKarte
                key={e.nr}
                einlage={e}
                seitMs={uhr - e.at_ms}
                steuert={steuert}
                {...aktionen(e)}
              />
            ))}
          </Abschnitt>
        )}
        {kommend.length > 0 && (
          <Abschnitt kennung="kommend" ohnePolster>
            <Kopf>
              <Augenbraue als="h3">
                Kommend <Zahl>{kommend.length}</Zahl>
              </Augenbraue>
            </Kopf>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {sichtbar.map((e) => (
                <KommendZeile key={e.nr} einlage={e} steuert={steuert} {...aktionen(e)} />
              ))}
            </ul>
            {!alleKommend && kommend.length > KOMMEND_SICHTBAR && (
              <Kopf>
                <Button type="link" onClick={() => setAlleKommend(true)}>
                  {kommend.length - KOMMEND_SICHTBAR} weitere
                </Button>
              </Kopf>
            )}
          </Abschnitt>
        )}
        {gelaufen.length > 0 && (
          <Abschnitt kennung="gelaufen" ohnePolster>
            <Kopf>
              <Button
                type="text"
                aria-expanded={gelaufenOffen}
                onClick={() => setGelaufenOffen((o) => !o)}
              >
                <Augenbraue>
                  {gelaufenOffen ? '▾' : '▸'} Gelaufen <Zahl>{gelaufen.length}</Zahl>
                </Augenbraue>
              </Button>
            </Kopf>
            {gelaufenOffen && (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {gelaufen.map((e) => (
                  <GelaufenZeile
                    key={e.nr}
                    einsatzId={einsatzId}
                    einlage={e}
                    steuert={steuert}
                    gesperrt={gesperrt}
                    onWiederAufnehmen={() => tun({ art: 'wieder', nr: e.nr })}
                  />
                ))}
              </ul>
            )}
          </Abschnitt>
        )}
      </div>
    </Paneel>
  );
}

interface Aktionen {
  gesperrt: boolean;
  selbstlauf: boolean;
  steuert: boolean;
  onSpielen: () => void;
  onUeberspringen: () => void;
  onAusgabe: (wert: EinlageAusgabe) => void;
}

function Abschnitt({
  children,
  kennung,
  ohnePolster,
}: {
  children: ReactNode;
  kennung?: string;
  ohnePolster?: boolean;
}) {
  const { token, rollen } = useRollen();
  return (
    <section
      data-lfh={kennung ? `regie-${kennung}` : undefined}
      style={{
        borderTop: `1px solid ${rollen.linie}`,
        padding: ohnePolster ? 0 : `${token.paddingSM}px ${token.padding}px`,
        display: 'flex',
        flexDirection: 'column',
        gap: token.marginSM,
      }}
    >
      {children}
    </section>
  );
}

function Kopf({ children }: { children: ReactNode }) {
  const { token } = useRollen();
  return <div style={{ padding: `${token.paddingXS}px ${token.padding}px` }}>{children}</div>;
}

function Zahl({ children }: { children: ReactNode }) {
  const { token } = useRollen();
  return <span style={{ ...monoStil('monoFein'), marginLeft: token.marginXXS }}>{children}</span>;
}

/** Nummer, Übungszeit, Weg und „Von → An“ einer Einlage in einer Zeile. */
function Kennzeile({ einlage, gross }: { einlage: UebungEinlage; gross?: boolean }) {
  const { token } = useRollen();
  // In der Zeile bleibt alles auf einer Höhe, „Von → An“ kürzt; auf der Karte bricht es um.
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: token.marginXS,
        flexWrap: gross ? 'wrap' : 'nowrap',
        minWidth: 0,
      }}
    >
      <span style={monoStil(gross ? 'monoGross' : 'mono')}>{einlageNr(einlage.nr)}</span>
      <span style={monoStil(gross ? 'monoGross' : 'mono')}>{uebungszeit(einlage.at_ms)}</span>
      <WegMarke einlage={einlage} />
      <span
        title={gross ? undefined : `${absender(einlage)} → ${empfaenger(einlage)}`}
        style={{
          ...schriftStil(gross ? 'kartentitel' : 'text'),
          marginLeft: token.marginXXS,
          minWidth: 0,
          ...(gross
            ? {}
            : { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }),
        }}
      >
        {absender(einlage)} → {empfaenger(einlage)}
      </span>
    </div>
  );
}

function WegMarke({ einlage }: { einlage: UebungEinlage }) {
  const { token, rollen } = useRollen();
  return (
    <span
      style={{
        ...schriftStil('textKlein'),
        border: `1px solid ${rollen.linie}`,
        color: rollen.gedaempft,
        padding: `0 ${token.paddingXXS}px`,
      }}
    >
      {WEG[einlage.channel]}
    </span>
  );
}

/** Erwartete Reaktion und Regie-Notiz als Begriffsliste. */
function Hinweise({ einlage }: { einlage: UebungEinlage }) {
  const { token, rollen } = useRollen();
  const trenner = useTrenner();
  const erwartet = [einlage.expect.map((r) => REAKTION[r]).join(trenner), einlage.expect_note ?? '']
    .filter(Boolean)
    .join(' – ');
  if (!erwartet && !einlage.note) return null;
  return (
    <dl
      style={{
        display: 'grid',
        gridTemplateColumns: 'max-content 1fr',
        columnGap: token.marginMD,
        rowGap: token.marginXXS,
        margin: 0,
      }}
    >
      {erwartet && (
        <>
          <dt style={augenbraueStil(rollen)}>Erwartet</dt>
          <dd style={{ ...schriftStil('textKlein'), margin: 0 }}>{erwartet}</dd>
        </>
      )}
      {einlage.note && (
        <>
          <dt style={augenbraueStil(rollen)}>Regie-Notiz</dt>
          <dd style={{ ...schriftStil('textKlein'), margin: 0 }}>{einlage.note}</dd>
        </>
      )}
    </dl>
  );
}

/** „Vorgelesen“ für einen Sprechzettel, „Jetzt einspielen“ für eine digitale Einlage. */
function spielWort(einlage: UebungEinlage): string {
  return einlage.output === 'sprechzettel' ? 'Vorgelesen' : 'Jetzt einspielen';
}

function AusgabeWahl({
  einlage,
  gesperrt,
  selbstlauf,
  onAusgabe,
}: Pick<Aktionen, 'gesperrt' | 'selbstlauf' | 'onAusgabe'> & { einlage: UebungEinlage }) {
  return (
    <Segmentleiste
      beschriftung={`Ausgabe der Einlage ${einlageNr(einlage.nr)}`}
      optionen={AUSGABE_OPTIONEN.map((o) => ({
        ...o,
        gesperrt: selbstlauf && o.wert === 'sprechzettel' ? 'Selbstlauf an' : undefined,
      }))}
      wert={einlage.output}
      onWechsel={(w) => {
        if (!gesperrt && w !== einlage.output) onAusgabe(w);
      }}
    />
  );
}

function FaelligKarte({
  einlage,
  seitMs,
  steuert,
  gesperrt,
  selbstlauf,
  onSpielen,
  onUeberspringen,
  onAusgabe,
}: Aktionen & { einlage: UebungEinlage; seitMs: number }) {
  const { token, rollen } = useRollen();
  const minuten = Math.floor(seitMs / 60_000);
  return (
    <article
      data-lfh="regie-faellig-karte"
      aria-label={`Einlage ${einlageNr(einlage.nr)}`}
      style={{
        background: rollen.achtungFlaeche,
        border: innenRahmen(rollen.linie),
        borderLeft: kartenkante(rollen.achtung),
        padding: `${token.paddingSM}px ${token.padding}px`,
        display: 'flex',
        flexDirection: 'column',
        gap: token.marginSM,
      }}
    >
      <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Kennzeile einlage={einlage} gross />
        </div>
        <span
          {...stattKante('achtung')}
          style={{ ...schriftStil('textKlein'), color: rollen.achtungText }}
        >
          {minuten < 1 ? 'fällig' : `fällig ${relativ(minuten, 'seit')}`}
        </span>
      </Stapel>
      <p
        data-lfh="regie-wortlaut"
        style={{
          ...schriftStil('seitentitel'),
          fontWeight: 400,
          lineHeight: 1.5,
          margin: 0,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
        }}
      >
        „{einlage.text}“
      </p>
      <Hinweise einlage={einlage} />
      {steuert && (
        <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
          <Button type="primary" disabled={gesperrt} onClick={onSpielen}>
            {spielWort(einlage)}
          </Button>
          <Button disabled={gesperrt} onClick={onUeberspringen}>
            Überspringen
          </Button>
          <span style={{ flex: 1 }} />
          <Stapel richtung="zeile" abstand="sm" ausrichten="mitte">
            <Augenbraue>Ausgabe</Augenbraue>
            <AusgabeWahl
              einlage={einlage}
              gesperrt={gesperrt}
              selbstlauf={selbstlauf}
              onAusgabe={onAusgabe}
            />
          </Stapel>
        </Stapel>
      )}
    </article>
  );
}

function KommendZeile({
  einlage,
  steuert,
  gesperrt,
  selbstlauf,
  onSpielen,
  onUeberspringen,
  onAusgabe,
}: Aktionen & { einlage: UebungEinlage }) {
  const { token, rollen } = useRollen();
  const [offen, setOffen] = useState(false);
  return (
    <li
      data-lfh="regie-kommend-zeile"
      style={{
        borderTop: `1px solid ${rollen.linie}`,
        padding: `${token.paddingXS}px ${token.padding}px`,
        display: 'flex',
        flexDirection: 'column',
        gap: token.marginXXS,
      }}
    >
      <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
        <Button
          type="text"
          aria-expanded={offen}
          aria-label={`Einlage ${einlageNr(einlage.nr)} ${offen ? 'zuklappen' : 'aufklappen'}`}
          onClick={() => setOffen((o) => !o)}
        >
          {offen ? '▾' : '▸'}
        </Button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Kennzeile einlage={einlage} />
        </div>
        {steuert && (
          <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
            <AusgabeWahl
              einlage={einlage}
              gesperrt={gesperrt}
              selbstlauf={selbstlauf}
              onAusgabe={onAusgabe}
            />
            <Button type="link" disabled={gesperrt} onClick={onSpielen}>
              {spielWort(einlage)}
            </Button>
            <Button type="text" disabled={gesperrt} onClick={onUeberspringen}>
              Überspringen
            </Button>
          </Stapel>
        )}
      </Stapel>
      {offen ? (
        <Stapel abstand="xs">
          <Textstufe stufe="textKlein" umbruch="ueberall">
            {einlage.text}
          </Textstufe>
          <Hinweise einlage={einlage} />
        </Stapel>
      ) : (
        <span
          title={einlage.text}
          style={{
            ...schriftStil('textKlein'),
            color: rollen.gedaempft,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {einlage.text}
        </span>
      )}
    </li>
  );
}

function GelaufenZeile({
  einsatzId,
  einlage,
  steuert,
  gesperrt,
  onWiederAufnehmen,
}: {
  einsatzId: number;
  einlage: UebungEinlage;
  steuert: boolean;
  gesperrt: boolean;
  onWiederAufnehmen: () => void;
}) {
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const trenner = useTrenner();
  const wann = einlage.done_at ? zeitKurz(einlage.done_at, konventionen) : '';
  const tplus =
    einlage.done_exercise_time_ms != null ? uebungszeit(einlage.done_exercise_time_ms) : '';
  const stand = [wann, tplus].filter(Boolean).join(trenner);
  const wort =
    einlage.state === 'uebersprungen'
      ? 'übersprungen'
      : einlage.report_id != null
        ? 'eingespielt'
        : 'vorgelesen';
  return (
    <li
      data-lfh="regie-gelaufen-zeile"
      style={{
        borderTop: `1px solid ${rollen.linie}`,
        padding: `${token.paddingXS}px ${token.padding}px`,
      }}
    >
      <Stapel richtung="zeile" abstand="md" ausrichten="mitte" umbruch>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Kennzeile einlage={einlage} />
        </div>
        <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>
          {wort} <span style={monoStil('monoKlein')}>{stand}</span>
        </span>
        {einlage.report_id != null && (
          <KennungsLink to={meldungenPfad(einsatzId, { meldung: einlage.report_id })}>
            Meldung {einlage.report_no ?? ''}
          </KennungsLink>
        )}
        {steuert && einlage.state === 'uebersprungen' && (
          <Button type="link" disabled={gesperrt} onClick={onWiederAufnehmen}>
            Wieder aufnehmen
          </Button>
        )}
      </Stapel>
    </li>
  );
}
