import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'antd';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { useUhr } from '../abloesung/useUhr';
import { abrufZustand } from '../api/abrufZustand';
import { ladeEinsatz } from '../api/einsaetze';
import { listeBr } from '../api/einsatzBereitstellungsraum';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinheiten } from '../api/einheiten';
import { listeNachforderungen } from '../api/nachforderungen';
import { einsatzKeys } from '../api/queryKeys';
import type { Nachforderung } from '../api/types';
import { KennungsLink } from '../components/kennungsLink';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { Kennung, Paneel, paneelZeileStil, schriftStil, useRollen } from '../components/instrument';
import PaneelZustand from '../components/instrument/PaneelZustand';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { useModulFreigabenStand } from '../einsatz/useSprungSperre';
import { NACHFORDERUNG_STATUS, StatusBadge } from '../kommunikation';
import EintreffenModal from '../nachforderungen/EintreffenModal';
import { zielZeile, type ZielNamen } from '../nachforderungen/zielVorschlaege';
import { nachforderungenPfad } from '../routing/deeplinks';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { erwarteteNachforderungen, erwarteteRufnamen, type ErwarteteZeile } from './erwartet';
import { AlarmRueckmeldungenKarte, useAlarmRueckmeldungen } from '../einsatzvorschlag/DiveraZahlen';

/** Wortlaut der Augenbraue — exportiert, damit Tests und Seiten ihn nicht nachschreiben. */
export const ERWARTET_TITEL = 'Erwartet';
/** Der Knopf, der eine erwartete Kraft in den Einsatz holt (D4). */
export const EINTREFFEN_BUCHEN = 'Eintreffen buchen';
/** Anker des Blocks für den Sprung der Kachel „Zulauf“ (D5). */
export const ERWARTET_ANKER = 'kraefte-erwartet';
/** Der Link-Auftrag `?erwartet=1` (`kraefteuebersichtPfad`, D5). */
const ERWARTET_PARAM = 'erwartet';

export type ErwartetLesart = 'nachforderung' | 'rufname';

interface ErwartetBlockProps {
  einsatzId: number;
  /** `nachforderung`: Kräfteübersicht; `rufname`: Fahrzeuge und Einheiten (D3). */
  lesart: ErwartetLesart;
}

/**
 * Block „Erwartet“ unter der Liste der Kräfteseiten (LLH-2295, Design
 * `docs/superpowers/specs/2026-12-08-ampbungd-erwartete-kraefte-design.md`, D1/D4/D6): was zugesagt
 * oder unterwegs ist, getrennt von dem, was da ist. Lädt seine Quellen selbst (derselbe Cache wie
 * Board und Kachel „Zulauf“), damit jede Seite ihn ohne Durchreichen einsetzt und ein Neuentwurf der
 * Seiten (LLH-2294) ihn übernehmen kann. Ohne Freigabe des Moduls Nachforderungen und ohne Zeile
 * steht nichts da; ein Fehler steht als Fehlerzustand, nie als leere Liste.
 */
export default function ErwartetBlock({ einsatzId, lesart }: ErwartetBlockProps) {
  const { freigaben } = useModulFreigabenStand(einsatzId);
  const frei = istKeyFreigegeben('nachforderungen', freigaben);
  const einheitenFrei = istKeyFreigegeben('einheiten', freigaben);
  const raeumeFrei = istKeyFreigegeben('bereitstellungsraeume', freigaben);
  const abschnitteFrei = istKeyFreigegeben('einsatzabschnitte', freigaben);

  const nfQuery = useQuery({
    queryKey: einsatzKeys.nachforderungen(einsatzId),
    queryFn: () => listeNachforderungen(einsatzId, {}),
    enabled: frei,
  });
  const liste = frei ? nfQuery.data : undefined;
  const mitRufnamen = (liste ?? []).some((n) => n.zusage_rufnamen.length > 0);
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei && mitRufnamen,
  });
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const jetzt = useUhr();
  const einheiten = einheitenFrei ? (einheitenQuery.data ?? null) : null;

  const zeilen = useMemo(() => {
    if (!liste) return [];
    const bilde = lesart === 'rufname' ? erwarteteRufnamen : erwarteteNachforderungen;
    return bilde(liste, einheiten, jetzt.valueOf());
  }, [liste, einheiten, lesart, jetzt]);

  const mitRaum = zeilen.some((z) => z.nachforderung.ziel_br_id != null);
  const mitAbschnitt = zeilen.some((z) => z.nachforderung.ziel_abschnitt_id != null);
  const raeumeQuery = useQuery({
    queryKey: einsatzKeys.br(einsatzId),
    queryFn: () => listeBr(einsatzId),
    enabled: raeumeFrei && mitRaum,
  });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: abschnitteFrei && mitAbschnitt,
  });
  const zielNamen = useMemo<ZielNamen>(
    () => ({
      raeume:
        raeumeFrei && raeumeQuery.data
          ? new Map(raeumeQuery.data.map((r) => [r.id, r.bezeichnung]))
          : null,
      abschnitte:
        abschnitteFrei && abschnitteQuery.data
          ? new Map(abschnitteQuery.data.map((a) => [a.id, a.name]))
          : null,
    }),
    [raeumeFrei, raeumeQuery.data, abschnitteFrei, abschnitteQuery.data],
  );

  // Rückmeldungen der Divera-Alarme des Einsatzes (LLH-2739): stehen auch ohne Nachforderung.
  const alarme = useAlarmRueckmeldungen(einsatzId);

  const { token, rollen } = useRollen();
  // Die Id, nicht die Zeile: der Dialog sieht den aktuellen Stand aus der Liste (wie das Board).
  const [buchenId, setBuchenId] = useState<number | null>(null);
  const buchen = buchenId != null ? (liste?.find((n) => n.id === buchenId) ?? null) : null;

  // Sprung der Kachel „Zulauf“ (D5): einmal je Verlaufseintrag in Sicht rollen und räumen, sobald
  // feststeht, ob der Block steht. Ohne Freigabe oder Zeile räumt er nur.
  const [searchParams] = useSearchParams();
  const sprung = useLinkAuftrag();
  const ankerRef = useRef<HTMLDivElement>(null);
  const entschieden = freigaben !== undefined && (!frei || !nfQuery.isPending);
  useEffect(() => {
    if (searchParams.get(ERWARTET_PARAM) !== '1') return;
    if (sprung.verbraucht() || !entschieden) return;
    ankerRef.current?.scrollIntoView?.({ block: 'start' });
    sprung.raeume(ERWARTET_PARAM);
  }, [searchParams, sprung, entschieden]);

  // Ohne geladenen Einsatz wartet der Knopf ohne Grund; ohne Schreibrecht nennt er ihn (M16).
  // Das Eintreffen schreibt die Nachforderung (Server `nachforderung::eintreffen`, LLH-2282).
  const einsatz = einsatzQuery.data;
  const sperre: string | null =
    einsatz && !darfImEinsatzSchreiben(einsatz, 'nachforderungen')
      ? einsatzRechteGrund(einsatz, 'nachforderungen')
      : null;
  const wartet = !einsatz;
  // Der Dialog steht neben dem Block, nicht darin: nach dem Eintreffen verschwindet die Zeile,
  // mit der letzten auch der Block, und der Dialog schlösse mitten in seiner Quittung.
  const dialog = (
    <EintreffenModal
      einsatzId={einsatzId}
      nachforderung={frei && sperre == null && !wartet ? buchen : null}
      onSchliessen={() => setBuchenId(null)}
    />
  );

  const zustand = abrufZustand(nfQuery);
  if (
    !frei ||
    zustand === 'laden' ||
    zustand === 'gesperrt' ||
    (zustand === 'daten' && zeilen.length === 0 && alarme.length === 0)
  ) {
    return dialog;
  }

  return (
    <>
      <div
        ref={ankerRef}
        id={ERWARTET_ANKER}
        data-lfh="kraefte-erwartet"
        className="kraefte-no-print"
      >
        <Paneel
          titel={ERWARTET_TITEL}
          meta={zustand === 'daten' && zeilen.length > 0 ? String(zeilen.length) : undefined}
          style={{ marginTop: token.margin }}
        >
          <PaneelZustand
            zustand={zustand === 'fehler' ? 'fehler' : 'daten'}
            titel={ERWARTET_TITEL}
            leerText=""
            onNeuladen={() => void nfQuery.refetch()}
          >
            <ul aria-label={ERWARTET_TITEL} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {alarme.map((a) => (
                <li key={`alarm-${a.vorschlag_id}`} style={paneelZeileStil(rollen, token)}>
                  <AlarmRueckmeldungenKarte eintrag={a} />
                </li>
              ))}
              {zeilen.map((z) => (
                <ErwartetZeile
                  key={z.schluessel}
                  einsatzId={einsatzId}
                  zeile={z}
                  lesart={lesart}
                  ziel={zielZeile(z.nachforderung, zielNamen)}
                  sperre={sperre}
                  wartet={wartet}
                  onBuchen={() => setBuchenId(z.nachforderung.id)}
                />
              ))}
            </ul>
          </PaneelZustand>
        </Paneel>
      </div>
      {dialog}
    </>
  );
}

function ErwartetZeile({
  einsatzId,
  zeile,
  lesart,
  ziel,
  sperre,
  wartet,
  onBuchen,
}: {
  einsatzId: number;
  zeile: ErwarteteZeile<Nachforderung>;
  lesart: ErwartetLesart;
  ziel: string | null;
  sperre: string | null;
  wartet: boolean;
  onBuchen: () => void;
}) {
  const { token, rollen } = useRollen();
  const leise: CSSProperties = { color: rollen.gedaempft };
  const n = zeile.nachforderung;
  const teile: { key: string; inhalt: ReactNode; stil?: CSSProperties }[] = [];
  if (lesart === 'rufname') teile.push({ key: 'art', inhalt: zeile.art, stil: leise });
  if (zeile.wer.length > 0) {
    teile.push({ key: 'wer', inhalt: <>Wer: {zeile.wer.join(', ')}</> });
  }
  const status = NACHFORDERUNG_STATUS[zeile.stufe];
  teile.push({
    key: 'stufe',
    inhalt: <StatusBadge phase={status.phase} label={status.label} ton={status.ton} />,
  });
  if (zeile.eintreffen) {
    teile.push({
      key: 'eintreffen',
      inhalt: (
        <>
          Eintreffen <ZeitAnzeige wert={zeile.eintreffen} rolle="kurz" />
        </>
      ),
    });
  }
  if (zeile.ueberfaellig) {
    teile.push({ key: 'ueberfaellig', inhalt: 'überfällig', stil: { color: rollen.achtungText } });
  }
  if (ziel) teile.push({ key: 'ziel', inhalt: ziel, stil: leise });

  const titel =
    lesart === 'rufname' ? <Kennung>{zeile.titel}</Kennung> : <span>{zeile.titel}</span>;
  return (
    <li
      data-lfh="erwartet-zeile"
      style={{
        ...paneelZeileStil(rollen, token),
        ...schriftStil('text'),
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: token.marginSM,
        rowGap: token.marginXXS,
      }}
    >
      <KennungsLink
        to={nachforderungenPfad(einsatzId, { nachforderung: n.id })}
        aria-label={`Nachforderung ${zeile.titel} ansehen`}
      >
        {titel}
      </KennungsLink>
      {teile.map((t) => (
        <span key={t.key} style={t.stil}>
          {t.inhalt}
        </span>
      ))}
      <span
        style={{
          marginInlineStart: 'auto',
          display: 'inline-flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: token.marginXS,
        }}
      >
        <Button
          data-lfh="erwartet-eintreffen"
          aria-label={`${EINTREFFEN_BUCHEN}: ${zeile.titel}`}
          disabled={sperre != null || wartet}
          onClick={onBuchen}
        >
          {EINTREFFEN_BUCHEN}
        </Button>
        {sperre && (
          <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>{sperre}</span>
        )}
      </span>
    </li>
  );
}
