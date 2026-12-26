import { useMemo, useRef, useState } from 'react';
import { Alert, App, Button, Flex, Spin } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { listeEinheiten } from '../api/einheiten';
import {
  ladeUhsZiele,
  legePersonAn,
  listePersonen,
  registrierAnzeige,
  type PersonAnlegenEingabe,
} from '../api/einsatzPerson';
import { listeMeldungen } from '../api/meldungen';
import { angehaltenOhneStand, isNichtGeladen } from '../api/abrufZustand';
import { einsatzKeys } from '../api/queryKeys';
import type { Meldung, Person, UhsZielAuswahl } from '../api/types';
import { isAntragAngenommen, type AntragAngenommen } from '../api/antragEreignis';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import EinsatzSeite from '../components/EinsatzSeite';
import { SeitenLeer } from '../components/SeitenZustand';
import { Paneel, Stapel, Status, monoStil, useRollen } from '../components/instrument';
import type { StatusTon } from '../components/instrument/statusFlaeche';
import { darfBeantragen, darfZielmodulBeantragen, hatModulrecht } from '../einsatz/schreibrecht';
import { IconPersonPlus } from '../icons';
import { navigationZeigt } from './GeraeteLayout';
import { neueClientId } from '../offline/clientId';
import { erfassePersonOfflineFaehig, type OfflineSchreibErgebnis } from '../offline/schreiben';
import { useVorgemerkteSchreibaktionen } from '../offline/useVorgemerkteSchreibaktionen';
import LeichterFallModal, {
  KONTAKT_TITEL,
  type LeichterFallStelle,
} from '../personen/LeichterFallModal';
import { ANLASS_WORT } from '../personen/personMeta';
import { vorgemerktDauer, vorgemerktText } from '../offline/vorgemerktText';

/** Ausgang eines Kontakts als Marke (LLH-1580, Entwurf K5/K8). */
export interface KontaktMarke {
  ton: StatusTon;
  wort: string;
}

/**
 * Was die Liste am Handy zum Ausgang eines Kontakts zeigt: entlassen, Transport, der Stand der
 * RTW-Meldung (offen mit Frist, bestätigt, nach der Frist „Funk“), die UHS oder offen. Rein.
 */
export function kontaktMarke(
  person: Pick<
    Person,
    'aktuelle_verbleib_art' | 'aktuelle_uhs_id' | 'rtw_angefordert' | 'versorgung'
  >,
  meldung: Pick<Meldung, 'ist_bestaetigt' | 'ist_ueberfaellig' | 'eskaliert'> | undefined,
  uhsName: string | undefined,
  fristText: string | undefined,
): KontaktMarke {
  if (person.aktuelle_verbleib_art === 'entlassung') return { ton: 'neutral', wort: 'entlassen' };
  if (person.aktuelle_verbleib_art === 'transport') return { ton: 'neutral', wort: 'Transport' };
  // Nur die RTW-Anforderung des Geräts, nicht die Meldung, aus der die Leitung anlegte (LLH-1567).
  if (person.rtw_angefordert) {
    // Die Meldung lädt noch oder ist nicht lesbar: angefordert ist er trotzdem.
    if (!meldung) return { ton: 'achtung', wort: 'RTW angefordert' };
    if (meldung.ist_bestaetigt) return { ton: 'normal', wort: 'RTW bestätigt' };
    if (meldung.ist_ueberfaellig || meldung.eskaliert) return { ton: 'alarm', wort: 'RTW · Funk' };
    return { ton: 'achtung', wort: fristText ? `RTW offen bis ${fristText}` : 'RTW offen' };
  }
  if (person.aktuelle_uhs_id != null) return { ton: 'bedien', wort: uhsName ?? 'UHS' };
  if (person.versorgung === 'abgeschlossen') return { ton: 'neutral', wort: 'abgeschlossen' };
  return { ton: 'achtung', wort: 'offen' };
}

/**
 * Ob der Server einen anderen Stand gespeichert hat als gesendet: eine RTW-Wiederholung mit
 * derselben `client_id` liefert den ersten Versuch zurück. Rein.
 */
export function weichtAb(
  person: Pick<Person, 'anlass' | 'antreff_ort' | 'antreff_lat' | 'antreff_lon'>,
  daten: Pick<PersonAnlegenEingabe, 'anlass' | 'antreff_ort' | 'antreff_lat' | 'antreff_lon'>,
): boolean {
  return (
    (person.anlass ?? null) !== (daten.anlass ?? null) ||
    (person.antreff_ort ?? null) !== (daten.antreff_ort?.trim() || null) ||
    (person.antreff_lat ?? null) !== (daten.antreff_lat ?? null) ||
    (person.antreff_lon ?? null) !== (daten.antreff_lon ?? null)
  );
}

/**
 * Kontakte am Einheitengerät (LLH-1580, Konzept LLH-1571 S2): „Kontakt“ öffnet die
 * Schnellerfassung aus LLH-1572 mit fester Einheit und drei Ausgängen (Entlassen, Zur UHS, RTW
 * nötig); darunter die Personen, die die Einheit versorgt, ohne Namen (K5). Entlassen und Zur UHS
 * merkt die Warteschlange ohne Netz vor; der RTW geht nur mit Netz und nie über die
 * Warteschlange (K2), sonst über Funk.
 */
export default function GeraetKontaktePage() {
  const { geraet, benutzer } = useAuth();
  const einsatzId = geraet?.einsatz_id ?? 0;
  const einheitId = geraet?.stelle_id ?? null;
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { konventionen } = useAnzeigeKonventionen();
  const [offen, setOffen] = useState(false);
  // Ein Schlüssel je RTW-Anforderung: geht die Antwort verloren und wird erneut gesendet, legt
  // der Server keine zweite Person und keine zweite Sofortmeldung an.
  const rtwClientId = useRef<string | null>(null);
  // Eine Wiederholung mit geänderten Angaben bekommt den ersten Stand zurück: die Änderung geht
  // dann über Funk (K4: am Gerät wird ein Kontakt nicht geändert).
  const rtwAbweichung = useRef(false);

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: geraet != null,
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: geraet != null,
  });
  const personenQuery = useQuery({
    queryKey: einsatzKeys.personen(einsatzId),
    queryFn: () => listePersonen(einsatzId),
    enabled: geraet != null,
  });
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
    enabled: geraet != null,
  });
  // Ohne Freigabe oder ohne Erfassungsrecht in Meldungen nimmt der Server keine RTW-Anforderung
  // an (LLH-2525, `fordere_zielmodul_erfassen`): es bleibt Funk.
  const ohneMeldungen =
    !navigationZeigt('meldungen', freigabenQuery.data) ||
    !hatModulrecht(einsatzQuery.data, 'meldungen', 'record');
  const meldungenQuery = useQuery({
    queryKey: einsatzKeys.meldungen(einsatzId),
    queryFn: () => listeMeldungen(einsatzId),
    enabled: geraet != null,
  });
  // Das Gerät bekommt das Ereignis `uhs` nicht: beim Öffnen des Kontakts frisch laden.
  const uhsQuery = useQuery({
    queryKey: einsatzKeys.personenUhs(einsatzId),
    queryFn: () => ladeUhsZiele(einsatzId),
    enabled: geraet != null,
    refetchOnMount: 'always',
  });
  const vorgemerkt = useVorgemerkteSchreibaktionen(benutzer?.id, einsatzId, 'person');

  // Ohne geladene Liste (Neustart ohne Netz, LLH-2493: die Liste steht nicht im Stand des
  // Geräts) gilt die Einheit der Bindung; den Rest setzt der Server. Fehlt sie in der geladenen
  // Liste, ist sie aufgelöst (Muster `GeraetMeldenPage`).
  const einheitenListe = einheitenQuery.data;
  const bindungName = geraet?.stelle ?? geraet?.bezeichnung ?? '';
  const einheit = useMemo(
    () =>
      einheitenListe
        ? einheitenListe.find((e) => e.id === einheitId)
        : einheitId != null
          ? { id: einheitId, name: bindungName, abschnitt_name: null }
          : undefined,
    [einheitenListe, einheitId, bindungName],
  );
  const uhsZiele: readonly UhsZielAuswahl[] = useMemo(() => uhsQuery.data ?? [], [uhsQuery.data]);
  // „Zur UHS“ belegt die UHS: ohne Schreibrecht dort fehlt der Ausgang (LLH-2525, Server
  // `einsatz_person.rs`, Anlage mit `uhs_id`). Die Namen in der Liste bleiben.
  const zurUhs = darfZielmodulBeantragen(
    einsatzQuery.data,
    'unfallhilfsstellen',
    freigabenQuery.data,
  );
  const stelle: LeichterFallStelle | null = useMemo(
    () =>
      einheit
        ? {
            art: 'einheit',
            einheit: {
              id: einheit.id,
              name: einheit.name,
              abschnitt_name: einheit.abschnitt_name ?? undefined,
            },
            uhsZiele: zurUhs ? uhsZiele : [],
            ohneMeldungen,
          }
        : null,
    [einheit, uhsZiele, zurUhs, ohneMeldungen],
  );

  const anlegen = useMutation({
    networkMode: 'always',
    mutationFn: async (daten: PersonAnlegenEingabe): Promise<OfflineSchreibErgebnis<Person>> => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      // Der RTW geht nie über die Warteschlange (K2): ein Fehler bleibt im Dialog, dann Funk.
      if (daten.rtw) {
        const wiederholt = rtwClientId.current != null;
        rtwClientId.current ??= neueClientId();
        const person: Person | AntragAngenommen = await legePersonAn(einsatzId, {
          ...daten,
          client_id: rtwClientId.current,
        });
        rtwClientId.current = null;
        // Am Spiegel (LLH-1492) wird auch der RTW zum Antrag, noch ohne Person und ohne Meldung.
        if (isAntragAngenommen(person)) return { zustand: 'beantragt', antrag: person.antrag };
        rtwAbweichung.current = wiederholt && weichtAb(person, daten);
        return { zustand: 'gesendet', daten: person };
      }
      return erfassePersonOfflineFaehig(benutzer.id, einsatzId, daten);
    },
    onSuccess: (ergebnis, daten) => {
      if (ergebnis.zustand === 'vorgemerkt') {
        void message.warning(
          vorgemerktText(ergebnis.grund, 'R-…', ' · '),
          vorgemerktDauer(ergebnis.grund),
        );
        return;
      }
      // Am Spiegel (LLH-1492): ein Antrag an die führende Instanz, noch ohne Nummer.
      // Ein RTW wartet als Antrag auf die führende Instanz: er gehört sofort über Funk.
      if (ergebnis.zustand === 'beantragt') {
        if (daten.rtw) void message.warning('Beantragt · RTW über Funk anfordern');
        else void message.info('Beantragt · R-…');
        return;
      }
      const reg = registrierAnzeige(ergebnis.daten.registrier_nr);
      if (daten.rtw && rtwAbweichung.current) {
        void message.warning(`${reg} · RTW angefordert · Änderung über Funk`);
      } else {
        void message.success(
          daten.rtw ? `${reg} · RTW angefordert` : daten.uhs_id != null ? `${reg} · UHS` : reg,
        );
      }
      void qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
      if (daten.rtw) void qc.invalidateQueries({ queryKey: einsatzKeys.meldungen(einsatzId) });
    },
  });

  const meldungen = useMemo(
    () => new Map((meldungenQuery.data ?? []).map((m) => [m.id, m])),
    [meldungenQuery.data],
  );
  const uhsNamen = useMemo(() => new Map(uhsZiele.map((u) => [u.id, u.bezeichnung])), [uhsZiele]);
  const kontakte = [...(personenQuery.data ?? [])].sort((a, b) =>
    b.erfasst_at.localeCompare(a.erfasst_at),
  );
  // Anträge am Spiegel (LLH-1492) tragen die Einheit nur mit fremder Kennung; das Gerätekonto gehört
  // zu dieser Einheit, also sind seine Anträge ihre Kontakte.
  const eigeneVorgemerkt = vorgemerkt.filter(
    (v) => v.antrag != null || v.aktion.daten.versorgende_einheit_id === einheitId,
  );
  // Am Spiegel wird die Erfassung zum Antrag (LLH-1492, D13).
  const darfErfassen = darfBeantragen(einsatzQuery.data, 'personen') && stelle != null;

  // Die eigenen vorgemerkten Kontakte stehen auch ohne geladenen Stand (LLH-2376).
  const vorgemerkteZeilen = eigeneVorgemerkt.map((v) => (
    <KontaktZeile
      key={v.antrag ? `antrag-${v.antrag.id}` : (v.id ?? v.erstellt_at)}
      reg="R-…"
      zeit={
        v.aktion.daten.zeitpunkt_at
          ? zeitKurz(v.aktion.daten.zeitpunkt_at, konventionen)
          : v.antrag
            ? zeitKurz(v.erstellt_at, konventionen)
            : ''
      }
      anlass={v.aktion.daten.anlass ? ANLASS_WORT[v.aktion.daten.anlass] : undefined}
      marke={{ ton: 'achtung', wort: v.antrag ? 'beantragt' : 'vorgemerkt' }}
    />
  ));
  const personenAngehalten = angehaltenOhneStand(personenQuery);

  return (
    <EinsatzSeite
      titel="Kontakte"
      dataUpdatedAt={personenQuery.dataUpdatedAt}
      aktionen={
        <Button
          type="primary"
          icon={<IconPersonPlus />}
          disabled={!darfErfassen}
          onClick={() => {
            void uhsQuery.refetch();
            rtwClientId.current = null;
            setOffen(true);
          }}
        >
          {KONTAKT_TITEL}
        </Button>
      }
    >
      <Paneel titel="Kontakte der Einheit" koerperPolster>
        {/* Ohne Netz angehalten ist die Liste nicht geladen, nicht leer (LLH-2376); die eigenen
            vorgemerkten stehen darunter. Ein alter Stand bleibt nach einem Verbindungsfehler. */}
        {isNichtGeladen(personenQuery) ? (
          <Stapel abstand="xs">
            <Alert type="error" showIcon title="Kontakte konnten nicht geladen werden" />
            {personenAngehalten && vorgemerkteZeilen}
          </Stapel>
        ) : personenQuery.isLoading ? (
          <Spin />
        ) : kontakte.length === 0 && eigeneVorgemerkt.length === 0 ? (
          <SeitenLeer titel="Noch keine Kontakte" />
        ) : (
          <div data-lfh="kontakt-liste">
            <Stapel abstand="xs">
              {vorgemerkteZeilen}
              {kontakte.map((p) => {
                const meldung = p.meldung_id != null ? meldungen.get(p.meldung_id) : undefined;
                const frist = meldung?.bestaetigung_frist_at
                  ? zeitKurz(meldung.bestaetigung_frist_at, konventionen)
                  : undefined;
                return (
                  <KontaktZeile
                    key={p.id}
                    reg={registrierAnzeige(p.registrier_nr)}
                    zeit={zeitKurz(p.erfasst_at, konventionen)}
                    anlass={
                      p.anlass ? ANLASS_WORT[p.anlass as keyof typeof ANLASS_WORT] : undefined
                    }
                    marke={kontaktMarke(
                      p,
                      meldung,
                      p.aktuelle_uhs_id != null ? uhsNamen.get(p.aktuelle_uhs_id) : undefined,
                      frist,
                    )}
                  />
                );
              })}
            </Stapel>
          </div>
        )}
      </Paneel>
      {stelle && (
        <LeichterFallModal
          einsatzId={einsatzId}
          offen={offen}
          stelle={stelle}
          laeuft={anlegen.isPending}
          speicherung={anlegen}
          onErfassen={(daten) => anlegen.mutateAsync(daten)}
          onFertig={() => setOffen(false)}
          onAbbrechen={() => setOffen(false)}
        />
      )}
    </EinsatzSeite>
  );
}

function KontaktZeile({
  reg,
  zeit,
  anlass,
  marke,
}: {
  reg: string;
  zeit: string;
  anlass: string | undefined;
  marke: KontaktMarke;
}) {
  const { token, rollen } = useRollen();
  return (
    <Flex
      align="center"
      gap="small"
      wrap
      data-lfh="kontakt-zeile"
      style={{
        paddingBlock: token.paddingXS,
        borderBottom: `1px solid ${rollen.linie}`,
      }}
    >
      <span style={monoStil('monoGross', 500)}>{reg}</span>
      <span style={{ ...monoStil('mono'), color: rollen.gedaempft }}>{zeit}</span>
      {anlass && <span>{anlass}</span>}
      <Status groesse="klein" ton={marke.ton} wort={marke.wort} style={{ marginLeft: 'auto' }} />
    </Flex>
  );
}
