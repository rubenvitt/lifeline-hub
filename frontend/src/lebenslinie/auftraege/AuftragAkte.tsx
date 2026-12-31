import { useId } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import type { Auftrag, AuftragEmpfaenger } from '../../api/types';
import { dropEmpty, READ_LABEL, READ_ORDER } from '../../auftraege/auftragsschemaKern';
import { useEmpfaengerPfad } from '../../auftraege/empfaengerPfad';
import { zustellHinweis } from '../../auftraege/helferZustellung';
import { useSprungSperre } from '../../einsatz/useSprungSperre';
import { EXTERN_KATEGORIE_LABEL } from '../../fuehrung/empfaengerKern';
import { besetzungText } from '../../fuehrung/funktionsOptionenKern';
import { useGeraetDarf } from '../../geraet/geraetSicht';
import { etbPfad, lagekartePfad, meldungenPfad } from '../../routing/deeplinks';
import { Akte, Stand, Taste, Verweis, Zustandszeile } from '../bausteine';
import { AkteWert } from '../kraefte/AkteAngabe';
import { AkteTeil } from '../kraefte/AkteTeil';
import { useLetzterStand } from '../kraefte/useLetzterStand';
import { Verlauf, type VerlaufEintrag } from '../liste/Verlauf';
import type { Bearbeiter } from '../meldungen/naechsterSchritt';
import { findOhneQuittung, getSchritt, isOffen } from './schritt';
import { auftragName, buildAuftragStand, type StandUhr } from './zeilenText';
import '../kraefte/EinheitAkte.css';
import '../liste/Akteninhalt.css';
import './AuftragAkte.css';

interface AuftragAkteProps {
  einsatzId: number;
  /** Fehlt, solange er einzeln geladen wird. */
  auftrag: Auftrag | undefined;
  zustand: AbrufZustand;
  fehler: unknown;
  onErneut: () => void;
  uhr: StandUhr;
  getBearbeiter: (a: Auftrag) => Bearbeiter | undefined;
}

/** Ein Auftrag ganz: der Wortlaut, was fehlt, wer ihn hat, bis wann, die Angaben und sein Weg. */
export function AuftragAkte(props: AuftragAkteProps) {
  // Nimmt ihn jemand anders ab, verlässt er die Liste und lädt einzeln neu: Der Text bleibt stehen.
  const { ding: a } = useLetzterStand(props.auftrag);
  const { zustand, fehler, onErneut } = props;
  if (a) return <Geladen {...props} auftrag={a} />;
  return (
    <Akte titel="Auftrag" kopf={null} fuss={null}>
      {zustand === 'fehler' ? (
        <div className="ll-akte-fehler">
          <Zustandszeile zustand="nichtGeladen" text="Auftrag" />
          <p>{fehlerText(fehler)}</p>
          <Taste onClick={onErneut}>Erneut laden</Taste>
        </div>
      ) : (
        <Zustandszeile
          zustand={zustand === 'gesperrt' ? 'keineFreigabe' : 'laedt'}
          text="Auftrag"
        />
      )}
    </Akte>
  );
}

function Geladen({
  einsatzId,
  auftrag: a,
  uhr,
  getBearbeiter,
}: Omit<AuftragAkteProps, 'auftrag'> & { auftrag: Auftrag }) {
  const { zeit } = uhr;
  const isGesperrt = useSprungSperre(einsatzId);
  const darfFremdeModule = useGeraetDarf()('fremde-module');
  const isFrei = (modul: string) => darfFremdeModule && !isGesperrt(modul);
  const bearbeiter = getBearbeiter(a);
  const schritt = getSchritt(a);
  const isDa = isOffen(a) || schritt === 'abnahme';
  const kopf = [
    `erteilt ${zeit(a.erteilt_at)}`,
    a.prioritaet !== 'normal' && a.prioritaet,
    a.richtung === 'extern' && 'nach außen',
    isOffen(a) && a.bearbeitungsstatus === 'in_arbeit' && 'in Arbeit',
    isDa && bearbeiter && `bei ${bearbeiter.isIch ? 'mir' : bearbeiter.wer}`,
  ].filter(Boolean);
  const hasOrt = a.ort_lat != null && a.ort_lon != null;
  const angaben = dropEmpty(READ_ORDER.map((key) => ({ etikett: READ_LABEL[key], wert: a[key] })));
  return (
    <Akte titel={auftragName(a)} kopf={<span>{kopf.join(', ')}</span>} fuss={null}>
      <p className="ll-akte-wortlaut">{a.auftrag_text}</p>
      {isDa && (
        <div className="ll-auftrag-fehlt">
          {buildAuftragStand(a, { ...uhr, isInArbeit: bearbeiter !== undefined }).map((s) => (
            <Stand key={s.text} art={s.art} inArbeit={s.inArbeit}>
              {s.text}
            </Stand>
          ))}
        </div>
      )}
      {schritt === 'aufgehoben' && (
        <AkteTeil titel="Aufgehoben">
          <p className="ll-auftrag-wort">{a.aufhebungsgrund}</p>
          <p className="ll-akte-neben">
            {[a.aufgehoben_von_name, a.aufgehoben_at && zeit(a.aufgehoben_at)]
              .filter(Boolean)
              .join(', ')}
          </p>
        </AkteTeil>
      )}
      {a.vollzugsmeldung?.trim() && (
        <AkteTeil titel="Vollzugsmeldung">
          <p className="ll-auftrag-wort">{a.vollzugsmeldung}</p>
        </AkteTeil>
      )}
      <Empfaenger einsatzId={einsatzId} auftrag={a} zeit={zeit} />
      <AkteTeil titel="Fristen">
        <AkteWert name="Quittieren bis">{a.frist_at ? zeit(a.frist_at) : 'ohne Frist'}</AkteWert>
        <AkteWert name="Erledigen bis">
          {a.erledigungsfrist_at ? zeit(a.erledigungsfrist_at) : 'ohne Frist'}
        </AkteWert>
      </AkteTeil>
      {(angaben.length > 0 || hasOrt) && (
        <AkteTeil titel="Angaben">
          {angaben.map(({ etikett, wert }) => (
            <AkteWert key={etikett} name={etikett}>
              {wert}
            </AkteWert>
          ))}
          {hasOrt && isFrei('lagekarte') && (
            <Verweis
              ziel={lagekartePfad(einsatzId, { zentrum: { lat: a.ort_lat!, lon: a.ort_lon! } })}
            >
              Auf der Lagekarte zeigen
            </Verweis>
          )}
        </AkteTeil>
      )}
      <Herkunft einsatzId={einsatzId} auftrag={a} isFrei={isFrei} />
      <AkteTeil titel="Verlauf">
        <Verlauf eintraege={buildVerlauf(a, bearbeiter)} zeit={zeit} />
      </AkteTeil>
    </Akte>
  );
}

function Empfaenger({
  einsatzId,
  auftrag: a,
  zeit,
}: {
  einsatzId: number;
  auftrag: Auftrag;
  zeit: (utc: string) => string;
}) {
  const id = useId();
  const pfadVon = useEmpfaengerPfad(einsatzId);
  const alle = a.empfaenger;
  if (alle.length === 0) return null;
  return (
    <AkteTeil titel="Empfänger">
      {alle.length > 1 && (
        <p id={id} className="ll-akte-neben">
          {alle.length - findOhneQuittung(alle).length} von {alle.length} quittiert
        </p>
      )}
      <ul className="ll-akte-liste" aria-describedby={alle.length > 1 ? id : undefined}>
        {alle.map((e) => {
          const pfad = pfadVon(e);
          return (
            <li key={e.id} className="ll-auftrag-empfaenger">
              <span>{pfad ? <Verweis ziel={pfad}>{e.snap_anzeige}</Verweis> : e.snap_anzeige}</span>
              <span className="ll-akte-neben">{describeEmpfaenger(e, zeit)}</span>
              {[e.ablehnungsgrund, e.rueckmeldung].map(
                (wort, i) =>
                  wort?.trim() && (
                    <span key={i} className="ll-auftrag-wort">
                      {wort}
                    </span>
                  ),
              )}
            </li>
          );
        })}
      </ul>
    </AkteTeil>
  );
}

/** „Schulz, quittiert 1849“; „ohne Quittung, ohne Zustellung“. */
function describeEmpfaenger(e: AuftragEmpfaenger, zeit: (utc: string) => string): string {
  const durch = e.quittiert_von_helfer ? ` durch ${e.quittiert_von_helfer} (Helfer-App)` : '';
  return [
    e.extern_kategorie && EXTERN_KATEGORIE_LABEL[e.extern_kategorie],
    besetzungText(e.aktuelle_besetzung ?? undefined),
    e.quittiert_at ? `quittiert ${zeit(e.quittiert_at)}${durch}` : 'ohne Quittung',
    !durch && zustellHinweis(e),
    e.angenommen_at && `angenommen ${zeit(e.angenommen_at)}`,
    e.abgelehnt_at && `abgelehnt ${zeit(e.abgelehnt_at)}`,
    e.erledigt_at && `erledigt ${zeit(e.erledigt_at)}`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** Woraus er wurde und wo er im Tagebuch steht. Ohne Freigabe des Moduls bleibt es weg. */
function Herkunft({
  einsatzId,
  auftrag: a,
  isFrei,
}: {
  einsatzId: number;
  auftrag: Auftrag;
  isFrei: (modul: string) => boolean;
}) {
  const wege = [
    a.meldung_id != null &&
      isFrei('meldungen') && {
        ziel: meldungenPfad(einsatzId, { meldung: a.meldung_id }),
        text: `Aus Meldung${a.meldung_lfd_nr == null ? '' : ` Nr. ${a.meldung_lfd_nr}`}`,
      },
    a.quell_etb_eintrag_id != null &&
      isFrei('etb') && {
        ziel: etbPfad(einsatzId, { eintrag: a.quell_etb_eintrag_id }),
        text: 'Aus dem Tagebuch',
      },
    a.etb_anordnung_id != null &&
      isFrei('etb') && {
        ziel: etbPfad(einsatzId, { eintrag: a.etb_anordnung_id }),
        text: 'Anordnung im Tagebuch',
      },
  ].filter((w) => w !== false);
  if (wege.length === 0) return null;
  return (
    <AkteTeil titel="Dazu gehört">
      <ul className="ll-akte-liste">
        {wege.map(({ ziel, text }) => (
          <li key={text}>
            <Verweis ziel={ziel}>{text}</Verweis>
          </li>
        ))}
      </ul>
    </AkteTeil>
  );
}

/** Was der Server belegt. Wer erteilte, abnahm oder einen Vollzug eintrug, liefert er nur als Kennung. */
function buildVerlauf(a: Auftrag, bearbeiter: Bearbeiter | undefined): VerlaufEintrag[] {
  return [
    { at: a.erteilt_at, was: 'Erteilt' },
    ...a.empfaenger.flatMap((e) => [
      { at: e.quittiert_at, was: `Quittiert von ${e.snap_anzeige}` },
      { at: e.angenommen_at, was: `Angenommen von ${e.snap_anzeige}` },
      { at: e.abgelehnt_at, was: `Abgelehnt von ${e.snap_anzeige}` },
      { at: e.erledigt_at, was: `Erledigt gemeldet von ${e.snap_anzeige}` },
    ]),
    {
      at: bearbeiter?.seit,
      was: `Übernommen von ${bearbeiter?.isIch ? 'mir' : bearbeiter?.wer}`,
    },
    { at: a.in_arbeit_at, was: 'In Arbeit' },
    { at: a.vollzogen_at, was: 'Vollzogen' },
    { at: a.abgenommen_at, was: 'Abgenommen' },
    {
      at: a.aufgehoben_at,
      was: ['Aufgehoben', a.aufgehoben_von_name].filter(Boolean).join(', '),
    },
  ];
}
