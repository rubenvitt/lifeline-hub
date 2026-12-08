import { useEffect } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ladeMitglieder } from '../../api/einsaetze';
import { einsatzKeys } from '../../api/queryKeys';
import { useAuth } from '../../auth/AuthContext';
import { SeitenFehler, SeitenSkeleton } from '../../components/SeitenZustand';
import { RechteHinweis } from '../../components/SpeicherHinweis';
import { useRollen } from '../../components/instrument';
import {
  darfEinsatzleitungBestimmen,
  darfZugriffVerwalten,
  mitgliedVerwaltetZugriff,
  rechtegrenze,
} from '../../einsatz/schreibrecht';
import EinsatzleitungBestimmen from './EinsatzleitungBestimmen';
import MitgliederAbschnitt from '../MitgliederAbschnitt';
import { useEinstellungenAuftrag, useEinstellungenDaten } from '../EinsatzEinstellungenPage';

/**
 * Sektion `…/einstellungen/zugriff` — Mitglieder, Rollen und Führungsstelle je Person (LFH-1170,
 * Spec `einsatz-zugriff`). Bis dahin ein Paneel der Einsatzdaten; wer in den Einsatz darf, ist
 * Verwaltung wie die Gerätekopplung und hat dieselbe Rechtegrenze.
 *
 * Die Rechte sind die des Paneels: bedienen darf, wer den Zugriff eines laufenden Einsatzes
 * verwaltet (`darfZugriffVerwalten`, `incident:members`, ohne Admin-Zweig wie der Server); das
 * deckt auch die Führungsstelle je Person, denn `mitglied_setzen` fordert dasselbe Recht. Alle anderen lesen die Liste mit
 * dem Grund. Am abgeschlossenen Einsatz steht „Einsatz abgeschlossen“ schon über den Reitern.
 *
 * Der Auftrag der Schnellaktion „Mitglied aufnehmen“ (`?neu=1`, LFH-1170) öffnet die
 * Personenauswahl einmal, beim Einhängen; danach räumt die Sektion ihn aus der Adresse. Ohne
 * dieses Recht gibt es keine Auswahl, der Auftrag verfällt ebenso.
 */
export default function EinsatzZugriff() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { token } = useRollen();
  const daten = useEinstellungenDaten(einsatzId);
  const { mitgliedAufnehmen, clearAuftrag } = useEinstellungenAuftrag();
  const geladen = !daten.laedt && daten.einsatz != null;
  const { benutzer } = useAuth();
  // Derselbe Schlüssel wie die Liste in `MitgliederAbschnitt`: ein Abruf für beide.
  const mitgliederQuery = useQuery({
    queryKey: einsatzKeys.mitglieder(einsatzId),
    queryFn: () => ladeMitglieder(einsatzId),
  });
  // LLH-2198: verwaltet keine aktive Person den Zugriff (`incident:members`, LLH-2282), bestimmt
  // der Admin der Einsatz-Org eine Einsatzleitung (Rückweg).
  const ohneAktiveLeitung =
    mitgliederQuery.isSuccess &&
    !mitgliederQuery.data.some((m) => mitgliedVerwaltetZugriff(m) && m.aktiv);

  // Erst räumen, wenn die Auswahl mit dem Auftrag eingehängt ist: vorher stünde die Sektion noch
  // im Laden, und der Auftrag wäre weg, bevor er wirkt.
  useEffect(() => {
    if (geladen && mitgliedAufnehmen) clearAuftrag();
  }, [geladen, mitgliedAufnehmen, clearAuftrag]);

  if (daten.laedt) return <SeitenSkeleton />;
  if (!daten.einsatz) {
    return <SeitenFehler text="Zugriff nicht ladbar" onWiederholen={daten.neuLaden} />;
  }
  const darfVerwalten = darfZugriffVerwalten(daten.einsatz);
  const zeigeBestimmen =
    ohneAktiveLeitung && darfEinsatzleitungBestimmen(daten.einsatz, benutzer ?? null);

  return (
    <>
      {zeigeBestimmen && (
        <div style={{ marginBottom: token.margin }}>
          <EinsatzleitungBestimmen einsatzId={einsatzId} />
        </div>
      )}
      {daten.istAktiv && !darfVerwalten && (
        <div style={{ marginBottom: token.margin }}>
          <RechteHinweis sichtbar text={daten.rechteGrund('incident:members')} />
        </div>
      )}
      <MitgliederAbschnitt
        key={einsatzId}
        einsatzId={einsatzId}
        darfVerwalten={darfVerwalten}
        darfFuehrungsstelleVerwalten={darfVerwalten}
        rechtegrenze={rechtegrenze(daten.einsatz, benutzer)}
        openAuswahl={mitgliedAufnehmen}
      />
    </>
  );
}
