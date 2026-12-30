import { Breadcrumb } from 'antd';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { Einheit, EinsatzAnzeige, LetztePerson, LetztesFahrzeug } from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { fahrzeugeText, kraefteText } from '../../anzeige/staerke';
import EinsatzSeite from '../../components/EinsatzSeite';
import {
  Augenbraue,
  Datenfeld,
  Datenraster,
  monoStil,
  schriftStil,
  Paneel,
  Stapel,
  Textstufe,
  useRollen,
  Kennung,
  Wortlaut,
} from '../../components/instrument';
import { KennungsLink } from '../../components/kennungsLink';
import { funktionText } from '../../kraefte/einsatzfunktionKern';
import KraftZeitachse from '../../kraefte/KraftZeitachse';
import { modulName } from '../../einsatz/modulRegistry';
import { einsatzkraftPfad, fahrzeugePfad, kraefteuebersichtPfad } from '../../routing/deeplinks';
import { groupLetzteBesetzung, type EinheitRechte } from './einheitAnsichtKern';
import { ListenRueckweg } from '../../components/ListenRueckweg';
import { hatNamen, NAMEN_GESPERRT } from '../../kraefte/besatzungNamen';

/** Satz an Stelle der Kräfte, wenn die Einheit vor dem Festhalten aufgelöst wurde. */
export const BESETZUNG_NICHT_FESTGEHALTEN =
  'Letzte Besetzung nicht festgehalten: die Einheit wurde aufgelöst, bevor das System sie festhielt.';

interface EinheitAufgeloestAnsichtProps {
  einsatzId: number;
  einsatz: EinsatzAnzeige;
  /** Eine aufgelöste Einheit aus `GET …/einheiten?aufgeloeste=1` (`aufgeloest_at` gesetzt). */
  einheit: Einheit;
  /** Nur die Links zählen: `hasPersonalLink`, `hasFahrzeugLink`. */
  rechte: Pick<EinheitRechte, 'hasPersonalLink' | 'hasFahrzeugLink'>;
  /** `dataUpdatedAt` der Liste der aufgelösten Einheiten. */
  stand: number;
  /** Hinweis über der Seite, etwa ein gescheiterter Neuabruf (LLH-1975). */
  hinweis?: ReactNode;
}

/**
 * Lesende Ansicht einer aufgelösten Einheit (LLH-1266, Change
 * `oq1yp0k5-aufgeloeste-einheit-lesend`, design.md D3, Spec `einheit-ansicht`, „Aufgelöste Einheit
 * nur lesend“): Kopf mit „aufgelöst“ und Zeitpunkt, Kopfdaten, die beim Auflösen festgehaltene
 * Besatzung nach Fahrzeugen, Material und Zeitachse. Kein Bedienelement außer Links, auch mit
 * Schreibrecht: der Server lehnt jeden Schreibweg an einer aufgelösten Einheit ab (409), und die
 * Kräfte gehören inzwischen anderswohin. Darum liest die Ansicht nur `letzte_besetzung`, nie die
 * Live-Listen von Personal und Fahrzeugen.
 */
export default function EinheitAufgeloestAnsicht({
  einsatzId,
  einsatz,
  einheit,
  rechte,
  stand,
  hinweis,
}: EinheitAufgeloestAnsichtProps) {
  const { token, rollen } = useRollen();
  const { zeitKurz } = useAnzeigeKonventionen();
  const aufgeloest = einheit.aufgeloest_at ? zeitKurz(einheit.aufgeloest_at) : '—';
  const besetzung = einheit.letzte_besetzung;

  const zeile = {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: token.marginXS,
    minHeight: token.controlHeight,
  } as const;
  const nebentext = (text: string | null | undefined) =>
    text ? (
      <Textstufe stufe="textKlein" ton="gedaempft">
        {text}
      </Textstufe>
    ) : null;
  const leer = (text: string) => (
    <Textstufe stufe="textKlein" ton="gedaempft">
      {text}
    </Textstufe>
  );

  const person = (p: LetztePerson) => (
    <li key={p.ep_id} data-lfh="aufgeloest-person" style={zeile}>
      <span>
        {rechte.hasPersonalLink ? (
          <KennungsLink to={einsatzkraftPfad(einsatzId, p.ep_id)}>{p.name}</KennungsLink>
        ) : (
          p.name
        )}
      </span>
      {p.ist_fuehrer && (
        <span style={{ ...schriftStil('meta'), color: rollen.text2 }} title="Einheitsführer">
          EF
        </span>
      )}
      {nebentext(funktionText(p))}
    </li>
  );
  const personen = (liste: readonly LetztePerson[]) =>
    liste.length > 0 &&
    // Ohne Freigabe Personal kommen keine Namen (LLH-2694): dann nur die Zahl.
    (!hatNamen(liste) ? (
      <div
        data-lfh="aufgeloest-personen-gesperrt"
        style={{ ...zeile, paddingInlineStart: token.paddingLG }}
      >
        {leer(`${kraefteText(liste.length)} · ${NAMEN_GESPERRT}`)}
      </div>
    ) : (
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, paddingInlineStart: token.paddingLG }}>
        {liste.map(person)}
      </ul>
    ));
  const fahrzeug = (f: LetztesFahrzeug) => (
    <Kennung>
      {rechte.hasFahrzeugLink ? (
        <KennungsLink to={fahrzeugePfad(einsatzId, { fahrzeug: f.ef_id })}>
          {f.funkrufname}
        </KennungsLink>
      ) : (
        f.funkrufname
      )}
    </Kennung>
  );

  let kraefte: ReactNode;
  if (!besetzung) {
    kraefte = (
      <Paneel titel="Letzte Besatzung" koerperPolster>
        {leer(BESETZUNG_NICHT_FESTGEHALTEN)}
      </Paneel>
    );
  } else {
    const { fahrzeuge, ohneFahrzeug } = groupLetzteBesetzung(besetzung);
    kraefte = (
      <>
        <Paneel
          titel="Letzte Besatzung"
          meta={`${fahrzeugeText(besetzung.fahrzeuge.length)} · ${kraefteText(besetzung.personal.length)}`}
          koerperPolster
        >
          {fahrzeuge.length === 0 && ohneFahrzeug.length === 0 && leer('Keine Kräfte')}
          {fahrzeuge.map(({ fahrzeug: f, besatzung }) => (
            <div key={f.ef_id} role="group" aria-label={`Fahrzeug ${f.funkrufname}`}>
              <div data-lfh="aufgeloest-fahrzeug" style={zeile}>
                {fahrzeug(f)}
                {nebentext(f.fahrzeugtyp)}
              </div>
              {personen(besatzung)}
            </div>
          ))}
          {ohneFahrzeug.length > 0 && (
            <div role="group" aria-label="Ohne Fahrzeug">
              {fahrzeuge.length > 0 && (
                <div style={zeile}>
                  <Augenbraue>Ohne Fahrzeug</Augenbraue>
                </div>
              )}
              {personen(ohneFahrzeug)}
            </div>
          )}
        </Paneel>
        <Paneel titel="Material" meta={`${besetzung.material.length} Posten`} koerperPolster>
          {besetzung.material.length === 0 ? (
            leer('Kein Material')
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {besetzung.material.map((m) => (
                <li key={m.em_id} data-lfh="aufgeloest-material" style={zeile}>
                  {m.bezeichnung}
                  <span style={monoStil('mono')}>×{m.menge}</span>
                </li>
              ))}
            </ul>
          )}
        </Paneel>
      </>
    );
  }

  return (
    <EinsatzSeite
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            {
              title: (
                <ListenRueckweg to={kraefteuebersichtPfad(einsatzId)}>
                  {modulName('kraefteuebersicht')}
                </ListenRueckweg>
              ),
            },
            { title: einheit.name },
          ]}
        />
      }
      titel={einheit.name}
      meta={
        <>
          {einheit.typ_label && (
            <>
              <Wortlaut>{einheit.typ_label}</Wortlaut> ·{' '}
            </>
          )}
          aufgelöst {aufgeloest}
        </>
      }
      dataUpdatedAt={stand}
      // Nur mit Inhalt gesetzt: ein leerer Slot rendert in `EinsatzSeite` trotzdem seinen Rahmen.
      hinweis={hinweis ?? undefined}
    >
      <Stapel abstand="md">
        <Paneel titel="Kopfdaten">
          <Datenraster beschriftung="Kopfdaten">
            <Datenfeld label="Aufgelöst" mono>
              {aufgeloest}
            </Datenfeld>
            <Datenfeld label="Typ">{einheit.typ_label ?? '—'}</Datenfeld>
            <Datenfeld label="Abschnitt">{einheit.abschnitt_name ?? '—'}</Datenfeld>
            <Datenfeld label="Funkrufname" mono>
              {einheit.funkrufname ?? '—'}
            </Datenfeld>
            <Datenfeld label="Bemerkung" breit>
              {einheit.bemerkung ?? '—'}
            </Datenfeld>
          </Datenraster>
        </Paneel>

        {kraefte}

        {/* Eintreffen und Entlassung bleiben an der Einheit (Spec `kraefte-entlassung`). */}
        <Paneel titel="Zeitachse" koerperPolster>
          <KraftZeitachse
            einsatzId={einsatzId}
            art="einheit"
            id={einheit.id}
            kennung={einheit.name}
            darfSchreiben={false}
            lesend
          />
        </Paneel>
      </Stapel>
    </EinsatzSeite>
  );
}
