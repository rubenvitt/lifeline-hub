import type { Dayjs } from 'dayjs';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { dauer } from '../../anzeige/dauer';
import { zeitMitTagwort } from '../../anzeige/zeitDarstellung';
import { ladeEinstellungen } from '../../api/einsaetze';
import { AUFTRAG_EMPFAENGER_MAX } from '../../api/eingabegrenzen';
import { einsatzKeys } from '../../api/queryKeys';
import type { Auftrag } from '../../api/types';
import { EXTERN_KATEGORIE_OPTIONS } from '../../fuehrung/empfaengerKern';
import { useFunktionsVorschlaege } from '../../fuehrung/useFunktionsVorschlaege';
import { PRIO_META } from '../../kommunikation/phase';
import { hasGeltendenAuftrag } from '../../meldungen/meldungKennzahlen';
import { serverJetzt } from '../../offline/serveruhr';
import { auftraegePfad, etbPfad, meldungenPfad } from '../../routing/deeplinks';
import {
  Akte,
  Feld,
  Haekchen,
  scheiterText,
  Taste,
  useAkteEntwurf,
  useQuittung,
  Verweis,
  Wahl,
} from '../bausteine';
import { EntwurfZeile } from '../kraefte/EntwurfZeile';
import { FormularFuss, FormularMeldung, kurzText } from '../kraefte/FormularFuss';
import { useSchritte } from '../kraefte/SchritteContext';
import { useEntwurf } from '../kraefte/useEntwurf';
import { useFormular } from '../kraefte/useFormular';
import { meldungWeg } from '../kraefte/useRueckwege';
import { OrtFeld } from '../meldungen/OrtFeld';
import { useUmstaende } from '../rahmen/useUmstaende';
import { FristWahl } from './FristWahl';
import {
  ANGABE_TEXT,
  ANGABEN,
  buildDaten,
  buildErledigenOptionen,
  buildQuittierenOptionen,
  buildStart,
  buildVormerkung,
  checkEingaben,
  findGesetzte,
  getSignatur,
  isUmformuliert,
  isTextfeld,
  isVollstaendig,
  keepWerte,
  readZeiten,
  SELTENE,
  tasteText,
  toErteilen,
  type Angabe,
  type Eingaben,
  type Herkunft,
} from './neuerAuftragKern';
import { nameStellen, StellenWahl, useStellen } from './StellenWahl';
import type { AuftraegeAdresse } from './useAuftraegeAdresse';
import { ErteilenUngewiss, NichtGesendet, useAuftragErteilen } from './useAuftragErteilen';
import { useVormerken } from './useVormerken';
import { auftragName, joinNamen } from './zeilenText';
import './NeuerAuftrag.css';

interface NeuerAuftragProps {
  einsatzId: number;
  /** Woraus er wird; fehlt, wenn frei. */
  herkunft?: Herkunft;
  /** Was vom vorigen bleibt („Werte behalten“). */
  behalten: Eingaben | null;
  /** Beginnt das Formular neu, leer oder mit diesen Werten. */
  onNeu: (werte: Eingaben | null) => void;
  /** Die Aufträge des Einsatzes; `undefined`, solange sie laden. */
  auftraege: readonly Auftrag[] | undefined;
  /** Die Uhr des Servers. */
  jetzt: Dayjs;
  isOhneNetz: boolean;
  /** Darf die Person ins Tagebuch schreiben? */
  darfVormerken: boolean;
  openAuftrag: AuftraegeAdresse['openAuftrag'];
  /** Der Server hat ihn angenommen. */
  onErteilt: (neu: Auftrag, bleibtOffen: boolean) => void;
}

const DRINGLICHKEITEN = (['normal', 'dringend', 'sofort'] as const).map((wert) => ({
  wert,
  text: PRIO_META[wert].label,
}));
const EXTERNE = EXTERN_KATEGORIE_OPTIONS.map((o) => ({ wert: o.value, text: o.label }));

/** „Auftrag erteilen“ im Platz der Seite: an wen, was, bis wann. Alles andere steht erst auf Druck da. */
export function NeuerAuftrag({
  einsatzId,
  herkunft,
  behalten,
  onNeu,
  auftraege,
  jetzt,
  isOhneNetz,
  darfVormerken,
  openAuftrag,
  onErteilt,
}: NeuerAuftragProps) {
  const { konventionen, formatKoordinate, serverText } = useAnzeigeKonventionen();
  const { hand } = useUmstaende();
  const { begin } = useAkteEntwurf();
  const melde = useQuittung();
  const { wege } = useSchritte();
  const erteile = useAuftragErteilen(einsatzId, herkunft);
  const merkeVor = useVormerken(einsatzId);
  const vorschlaege = useFunktionsVorschlaege(einsatzId);
  const { katalog } = vorschlaege;
  const { stellen } = useStellen(einsatzId);
  const { data: einstellungen } = useQuery({
    queryKey: einsatzKeys.einstellungen(einsatzId),
    queryFn: () => ladeEinstellungen(einsatzId),
  });

  // Nicht an Filter oder Suche der Liste: Der Entwurf gehört zum Einsatz und zu seiner Herkunft.
  const meldung = herkunft?.art === 'meldung' ? herkunft.aus : undefined;
  const ziel = auftraegePfad(einsatzId, { erteilen: toErteilen(herkunft) });
  const entwurf = useEntwurf<Eingaben>(ziel, behalten ?? buildStart(herkunft));
  const { werte, grund } = entwurf;
  const [offen, setOffen] = useState<readonly Angabe[]>(() => findGesetzte(werte, []));
  const [isWeitere, setIsWeitere] = useState(false);
  const [isGeprueft, setIsGeprueft] = useState(false);
  const [pruefung, setPruefung] = useState(0);
  /** Was gerade erteilt ist: Bleibt das Formular stehen, sendet es dasselbe nicht noch einmal. */
  const [erteilt, setErteilt] = useState<string>();
  /** Hält auch zwischen zwei Drücken vor dem nächsten Bild. */
  const isZu = useRef(false);

  const lage = { zone: konventionen.zeitzone, jetzt };
  const fehler = isGeprueft ? checkEingaben(werte, katalog, lage) : {};
  const {
    flaeche,
    senden,
    track,
    isUnterwegs: laeuft,
    isEbenGeoeffnet,
  } = useFormular({ ziel, hasFehler: !isVollstaendig(fehler), pruefung });

  const change = (neu: Partial<Eingaben>) => {
    setErteilt(undefined);
    entwurf.change(neu);
  };
  const extern = werte.extern.bezeichnung.trim();
  const namen = [
    ...nameStellen(werte.empfaenger, stellen, vorschlaege),
    ...(extern ? [extern] : []),
  ];

  useEffect(() => {
    // Die `Akte` hat den Fokus beim Öffnen genommen. Hat sie ihn nicht, steht etwas vor ihr.
    if (!document.activeElement?.matches('.ll-akte')) return;
    const an = flaeche.current?.querySelector<HTMLElement>('.ll-stellen');
    const ziel =
      namen.length > 0
        ? !werte.text.trim() && flaeche.current?.querySelector('textarea')
        : // Eine Bildschirmtastatur verdeckte die Einheiten, die ein Druck wählt.
          hand === 'maus'
          ? an?.querySelector('input')
          : an;
    if (ziel) ziel.focus({ preventScroll: true });
    // Nur beim Öffnen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const gedrueckt = useRef<Angabe | null>(null);
  useLayoutEffect(() => {
    if (!gedrueckt.current) return;
    const feld = flaeche.current?.querySelector(`[data-angabe='${gedrueckt.current}']`);
    gedrueckt.current = null;
    feld?.querySelector<HTMLElement>('textarea, input, [role="radio"][tabindex="0"]')?.focus();
  });
  const openAngabe = (angabe: Angabe) => {
    gedrueckt.current = angabe;
    setOffen((alt) => [...alt, angabe]);
  };

  // Die Routen der Meldung und des Eintrags setzen am Server keine.
  const vorgabe = herkunft
    ? null
    : einstellungen &&
      (einstellungen.auftrag_quittierung_frist_min ??
        einstellungen.org_defaults?.auftrag_quittierung_frist_min ??
        null);
  const zeiten = readZeiten(werte, lage);
  const zeit = (at: Dayjs) => zeitMitTagwort(at, konventionen, jetzt);
  const bis = (at: Dayjs | undefined) => at && `Also bis ${zeit(at)}`;

  const isSchonErteilt = !!meldung && hasGeltendenAuftrag(meldung) && !laeuft && !erteilt;
  // Ohne Katalog ginge eine Funktion als freier Text hinaus.
  const isOhneKatalog =
    katalog.length === 0 && werte.empfaenger.some((wert) => wert.startsWith('funktion:'));
  const sperre = isOhneNetz
    ? 'ohne Netz'
    : isSchonErteilt
      ? `Nr. ${meldung.lfd_nr} hat schon einen Auftrag`
      : erteilt
        ? `${erteilt} ist erteilt`
        : isOhneKatalog
          ? 'Funktionen laden noch'
          : undefined;

  /** Fehlt etwas, geht der Fokus dorthin. */
  const check = () => {
    setIsGeprueft(true);
    setPruefung((n) => n + 1);
    return isVollstaendig(checkEingaben(werte, katalog, { ...lage, jetzt: serverJetzt() }));
  };
  const submit = async () => {
    if (isZu.current || laeuft || sperre || isEbenGeoeffnet() || !check()) return;
    isZu.current = true;
    // Unverändert vorbelegt hat noch kein Feld eine Eingabe gemeldet.
    begin();
    entwurf.reject(null);
    const daten = buildDaten(werte, katalog, { ...lage, jetzt: serverJetzt() });
    const wen = joinNamen(namen);
    let neu: Auftrag | undefined;
    try {
      await track(() =>
        senden({
          vorgang: 'erteilen',
          send: async () => {
            neu = await erteile(daten, getSignatur(werte), werte.ungewiss);
          },
          ablehnung: (warum, e) =>
            e instanceof NichtGesendet || e instanceof ErteilenUngewiss
              ? `Auftrag an ${wen}: ${e.message}`
              : scheiterText(`Auftrag an ${wen} nicht erteilt`, e, warum),
        }),
      );
    } catch (e) {
      if (e instanceof NichtGesendet || e instanceof ErteilenUngewiss)
        entwurf.reject(e.message, { werte: { ungewiss: e.ungewiss } });
      else entwurf.reject(scheiterText('Nicht erteilt', e), { werte: { ungewiss: null } });
      return;
    } finally {
      isZu.current = false;
    }
    const { id } = neu!;
    setErteilt(auftragName(neu!));
    const isWeiter = werte.isBehalten && !herkunft;
    onErteilt(neu!, isWeiter);
    const text = `${auftragName(neu!)} an ${joinNamen(neu!.empfaenger.map((e) => e.snap_anzeige))} erteilt`;
    // Ein Rückweg von davor gehört nicht mehr zum letzten Schritt an der Meldung.
    if (meldung) wege.end(meldungWeg(meldung.id), text);
    else melde({ text });
    if (!isWeiter) return entwurf.verwerfen(() => openAuftrag(id, { ersetzt: true }));
    entwurf.verwerfen(() => undefined);
    onNeu(keepWerte(werte));
  };

  const isVorgemerkt = werte.vorgemerkt === getSignatur(werte);
  const vormerken = async () => {
    if (isZu.current || isEbenGeoeffnet() || !check()) return;
    isZu.current = true;
    try {
      await merkeVor(
        buildVormerkung(werte, namen, { ...lage, jetzt: serverJetzt() }, zeit, {
          herkunft,
          formatKoordinate,
        }),
      );
      entwurf.reject(null, { werte: { vorgemerkt: getSignatur(werte) } });
      melde({ text: 'Vorgemerkt, noch nicht erteilt' });
    } catch (e) {
      entwurf.reject(`Nicht vorgemerkt: ${e instanceof Error ? e.message : 'Speicher voll'}`);
    } finally {
      isZu.current = false;
    }
  };

  const renderAngabe = (angabe: Angabe) => {
    const name = ANGABE_TEXT[angabe];
    if (isTextfeld(angabe))
      return (
        <Feld
          name={name}
          mehrzeilig
          wert={werte.felder[angabe] ?? ''}
          onWert={(text) => change({ felder: { ...werte.felder, [angabe]: text } })}
          laeuft={laeuft}
          fehler={fehler[angabe]}
        />
      );
    switch (angabe) {
      case 'quittieren':
        return (
          <FristWahl
            name={name}
            wert={werte.quittieren}
            onWert={(quittieren) => change({ quittieren })}
            optionen={buildQuittierenOptionen(vorgabe)}
            deutung={
              bis(zeiten.quittieren.at) ??
              (vorgabe && werte.quittieren.wahl === null
                ? `Ohne Wahl gilt die Vorgabe, ${dauer(vorgabe)}`
                : undefined)
            }
            laeuft={laeuft}
            fehler={fehler.quittieren}
          />
        );
      case 'prioritaet':
        return (
          <Wahl
            name={name}
            wert={werte.prioritaet}
            optionen={DRINGLICHKEITEN}
            laeuft={laeuft}
            onWahl={(prioritaet) => change({ prioritaet })}
          />
        );
      case 'ort':
        return (
          <OrtFeld
            einsatzId={einsatzId}
            name={name}
            etikett="Zielort des Auftrags"
            wert={werte.ort}
            onWert={(ort) => change({ ort })}
            sucheGesperrt={isOhneNetz ? 'ohne Netz' : undefined}
            laeuft={laeuft}
            fehler={fehler.ort}
          />
        );
      case 'extern':
        return (
          <div className="ll-frist">
            <Feld
              name={name}
              wert={werte.extern.bezeichnung}
              onWert={(bezeichnung) => change({ extern: { ...werte.extern, bezeichnung } })}
              laeuft={laeuft}
              fehler={fehler.extern}
            />
            <Wahl
              name="Welche Stelle"
              wert={werte.extern.kategorie}
              optionen={EXTERNE}
              laeuft={laeuft}
              onWahl={(kategorie) => change({ extern: { ...werte.extern, kategorie } })}
            />
          </div>
        );
      case 'erteiltAm':
        return (
          <div className="ll-frist">
            <Feld
              name={name}
              art="zeit"
              beispiel="1405"
              wert={werte.erteiltAm}
              onWert={(erteiltAm) => change({ erteiltAm })}
              laeuft={laeuft}
              fehler={fehler.erteiltAm}
            />
            {zeiten.erteilt.at && <p className="ll-akte-neben">Also {zeit(zeiten.erteilt.at)}</p>}
          </div>
        );
    }
  };
  const renderWortlaut = ({ art, aus }: Herkunft) =>
    art === 'meldung' ? `${aus.absender}: ${aus.inhalt}` : serverText(aus.inhalt, aus.zeitstellen);
  const gesetzte = findGesetzte(werte, offen);
  const uebrige = ANGABEN.filter((a) => !gesetzte.includes(a));
  const saetze = Object.values(fehler);
  const meldungImFuss = grund ? kurzText(grund) : (saetze[0] ?? null);

  return (
    <Akte
      titel="Neuer Auftrag"
      kopf={null}
      ersetztHaupt
      fuss={
        <FormularFuss flaeche={flaeche} meldung={meldungImFuss} folge={null}>
          <Taste
            haupt
            gesperrt={laeuft ? undefined : sperre}
            laeuft={laeuft}
            laeuftText="Wird erteilt"
            kuerzel="Strg+Enter"
            onClick={() => void submit()}
          >
            {tasteText(namen)}
          </Taste>
          {isOhneNetz && darfVormerken && !isVorgemerkt && !laeuft && (
            <Taste onClick={() => void vormerken()}>Als Tagebucheintrag vormerken</Taste>
          )}
        </FormularFuss>
      }
    >
      <div
        ref={flaeche}
        className="ll-formular"
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.repeat || e.defaultPrevented)
            return;
          e.preventDefault();
          void submit();
        }}
      >
        <FormularMeldung
          ablehnung={grund}
          hinweis={
            isVorgemerkt
              ? 'Als Tagebucheintrag vorgemerkt, noch nicht erteilt.'
              : werte.ungewiss &&
                !grund &&
                `Ungewiss, ob „${werte.ungewiss.text}“ schon erteilt ist.`
          }
        />
        <EntwurfZeile
          seit={entwurf.seitVorher}
          laeuft={laeuft}
          onVerwerfen={() => {
            entwurf.verwerfen(() => undefined);
            onNeu(null);
          }}
        />
        {herkunft && (
          <p className="ll-akte-satz">
            {meldung ? (
              <Verweis ziel={meldungenPfad(einsatzId, { meldung: meldung.id })}>
                Aus Nr. {meldung.lfd_nr}
              </Verweis>
            ) : (
              <Verweis ziel={etbPfad(einsatzId, { eintrag: herkunft.aus.id })}>
                Aus Nr. {herkunft.aus.lfd_nr} im Tagebuch
              </Verweis>
            )}
          </p>
        )}
        {isSchonErteilt && meldung.auftrag_id != null && (
          <div className="ll-akte-reihe">
            <Taste onClick={() => openAuftrag(meldung.auftrag_id!, { ersetzt: true })}>
              Diesen Auftrag öffnen
            </Taste>
          </div>
        )}
        <StellenWahl
          einsatzId={einsatzId}
          vorschlaege={vorschlaege}
          wert={werte.empfaenger}
          suche={werte.suche}
          onWert={change}
          auftraege={auftraege}
          max={AUFTRAG_EMPFAENGER_MAX}
          laeuft={laeuft}
          fehler={fehler.an}
        />
        <div className="ll-frist">
          <Feld
            name="Auftrag"
            mehrzeilig
            wert={werte.text}
            onWert={(text) => change({ text })}
            onUebernehmen={() => void submit()}
            laeuft={laeuft}
            fehler={fehler.text}
            grundImFuss={!!fehler.text && meldungImFuss === fehler.text}
          />
          {/* Erst danach: Gleich lautend stünde er zweimal da und nähme am Handy den Platz der Einheiten. */}
          {herkunft && isUmformuliert(herkunft, werte.text) && (
            <p className="ll-akte-wort ll-akte-neben">Wortlaut: {renderWortlaut(herkunft)}</p>
          )}
        </div>
        <FristWahl
          name="Erledigen bis"
          wert={werte.erledigen}
          onWert={(erledigen) => change({ erledigen })}
          optionen={buildErledigenOptionen()}
          deutung={bis(zeiten.erledigen.at)}
          laeuft={laeuft}
          fehler={fehler.erledigen}
        />
        {gesetzte.map((angabe) => (
          <div key={angabe} data-angabe={angabe}>
            {renderAngabe(angabe)}
          </div>
        ))}
        {uebrige.length > 0 && (
          <div className="ll-akte-reihe">
            {uebrige
              .filter((a) => isWeitere || !SELTENE.has(a))
              .map((a) => (
                <Taste key={a} laeuft={laeuft} onClick={() => openAngabe(a)}>
                  {ANGABE_TEXT[a]}
                </Taste>
              ))}
            {!isWeitere && uebrige.some((a) => SELTENE.has(a)) && (
              <Taste onClick={() => setIsWeitere(true)}>Weitere Angaben</Taste>
            )}
          </div>
        )}
        {!herkunft && (
          <Haekchen
            name="Werte behalten"
            neben="Stellen und Dringlichkeit, für den nächsten"
            an={werte.isBehalten}
            laeuft={laeuft}
            onWert={(isBehalten) => change({ isBehalten })}
          />
        )}
      </div>
    </Akte>
  );
}
