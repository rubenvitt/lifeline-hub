import { IconDokument, IconPlus } from '../icons';
import HauptPlatz from '../components/HauptPlatz';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { Button, Form, Input } from 'antd';
import { Select } from '../components/Select';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { legeBefehlAn, listeBefehle, type NeuerBefehl } from '../api/befehle';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinheiten } from '../api/einheiten';
import { angehaltenOhneStand, isNichtGeladen } from '../api/abrufZustand';
import { einsatzKeys } from '../api/queryKeys';
import type { BefehlKopf } from '../api/types';
import { NEW_SELECTABLE } from '../befehle/vorlagen';
import { befehlDetailPfad } from '../routing/deeplinks';
import { useAdressSuche, useAdressText, useAdressWahl } from '../routing/useAdressWert';
import { deeplinkStand, useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import Bereichskopf from '../kommunikation/Bereichskopf';
import { ErfassungsModal } from '../components/Erfassung';
import { anzahl, segmentLabel } from '../anzeige/anzahl';
import ListeDetail from '../components/ListeDetail';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import { SeitenLeer } from '../components/SeitenZustand';
import { FELD_KLASSE, Feld, Segmentleiste, useRollen } from '../components/instrument';
import BefehlListenKarte from './BefehlListenKarte';
import BefehlDetail from './BefehlDetail';
import { befehlSchemaLabel } from './befehlTexte';
import EmpfaengerFilter from './EmpfaengerFilter';
import {
  empfaengerFilterName,
  istEmpfaengerFilter,
  matchesEmpfaenger,
} from './empfaengerFilterKern';
import FilterBereich, { type GesetzteWahl } from '../components/FilterBereich';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { pflicht } from '../components/pflichtRegel';

/**
 * Befehlsliste des Reiters „Einsatzbefehle“ im Muster „Liste + Detailpaneel“ (Spec
 * `auftraege-befehle`; design.md D5): gleich gebaut wie die Einzelaufträge — Bereichskopf,
 * Status-Segmente mit Zahl, Suche, Karten aus `KommKarte`, Detail neben bzw. unter der Karte.
 *
 * DIE V-NUMMER IST KEIN ZIERRAT: die Fortschreibung legt eine neue Zeile mit gleichem Titel an,
 * der Vorgänger bleibt freigegeben liegen. Die Segmente Entwürfe/Freigegeben zerschneiden die Kette
 * bewusst: nur der Entwurf ist bearbeitbar.
 *
 * Die Befehle kommen ungeblättert; Suche über Titel und Schema und der Empfängerfilter über den
 * Verteiler (LLH-1173, dieselbe Komponente wie bei den Aufträgen) laufen deshalb im Client. Der
 * Bereichskopf zählt den Bestand, die Segmente das Gefundene.
 */

/** Neueste Fassung zuerst: absteigend nach Zeitstand (UTC-Wirestring, lexikografisch korrekt). */
function compareZeitstand(a: BefehlKopf, b: BefehlKopf): number {
  return b.zeitstand.localeCompare(a.zeitstand);
}

function trifft(b: BefehlKopf, begriff: string): boolean {
  if (begriff === '') return true;
  const b2 = begriff.toLocaleLowerCase('de');
  return (
    b.titel.toLocaleLowerCase('de').includes(b2) ||
    befehlSchemaLabel(b.vorlage).toLocaleLowerCase('de').includes(b2)
  );
}

type BefehlStatus = BefehlKopf['status'];
/** Exhaustiv: ein neuer Status wird hier zur Typfrage, nicht zum stillen Verwerfen. */
const BEFEHLE_SICHT_ERLAUBT: Record<BefehlStatus, true> = { entwurf: true, freigegeben: true };

const befehlSchluessel = (b: BefehlKopf) => b.id;

export default function BefehlListe({
  einsatzId,
  darfSchreiben,
  isSichtbar = true,
  rechteGrund = null,
}: {
  einsatzId: number;
  darfSchreiben: boolean;
  /** Der Reiter bleibt verborgen montiert: Unten am Handy steht nur die Taste des sichtbaren. */
  isSichtbar?: boolean;
  /** Warum nicht geschrieben werden darf; steht an der gesperrten Startfläche (LLH-2640). */
  rechteGrund?: string | null;
}) {
  const qc = useQueryClient();
  const [anlegenOffen, setAnlegenOffen] = useState(false);
  const [form] = Form.useForm<NeuerBefehl>();

  const befehleQuery = useQuery({
    queryKey: einsatzKeys.befehle(einsatzId),
    queryFn: () => listeBefehle(einsatzId),
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: einsatzKeys.befehle(einsatzId) });

  const navigate = useNavigate();
  // Schliessen und Leeren besorgt die Erfassungshülle (`onFertig`), den Grund einer Ablehnung zeigt
  // sie über `speicherung` im Dialog; kein Toast (`frontend/AGENTS.md`, „Rückwege und Fehler“).
  const anlegenMutation = useMutation({
    mutationFn: (daten: NeuerBefehl) => legeBefehlAn(einsatzId, daten),
    onSuccess: invalidate,
  });
  /*
   * Angelegt ist nur ein ENTWURF; bearbeitet und freigegeben wird er auf der Detailseite (LFH-972).
   * Die Kennung wartet hier bis `onFertig`: erst dann hat die Hülle Abbruchprüfung und Reset
   * hinter sich, ein Sprung schon in `onSuccess` liefe einem Abbruch während der Mutation davon.
   */
  const neuerEntwurf = useRef<number | null>(null);
  // Wer die Seite während des Anlegens verlassen hat (Zurück, Hardware-Taste), wird nicht
  // zurückgeholt: `navigate` liefe auch nach dem Abhängen noch.
  const eingehaengt = useRef(true);
  useEffect(() => {
    eingehaengt.current = true;
    return () => {
      eingehaengt.current = false;
    };
  }, []);

  const befehle = useMemo(
    () => [...(befehleQuery.data ?? [])].sort(compareZeitstand),
    [befehleQuery.data],
  );
  const entwuerfe = befehle.filter((b) => b.status === 'entwurf').length;
  // Ohne Netz angehalten lädt nichts: Ladefehler statt endlosem Skelett (LLH-2376).
  const befehleAngehalten = angehaltenOhneStand(befehleQuery);
  const freigegebene = befehle.length - entwuerfe;

  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
  });
  // Suche, Empfänger und Segment sind Zustand der Adresse (LLH-1826). Eigene Namen mit `befehle_`:
  // die Aufträge stehen auf derselben Seite montiert, ihr `q` filtert hier nicht (Entwurf D3a).
  const [suche, setSuche] = useAdressSuche('befehle_q');
  const [empfFilter, setEmpfFilter] = useAdressText('befehle_empf', istEmpfaengerFilter);
  const gefunden = useMemo(
    () =>
      befehle.filter(
        (b) => trifft(b, suche.trim()) && matchesEmpfaenger(b.verteiler ?? [], empfFilter),
      ),
    [befehle, suche, empfFilter],
  );
  /*
   * Vorgabe des Segments (design.md D5): „Entwürfe“, wenn es beim ersten Datenstand einen gibt,
   * sonst „Freigegeben“. Eine Wahl der Person steht in der Adresse und geht vor; sie wird immer
   * geschrieben, auch wenn sie gerade der Vorgabe entspricht (LLH-1826, Entwurf D3a): sonst zeigte
   * das Zurück nach der Freigabe des letzten Entwurfs still die andere Sicht.
   */
  const [segment, setSegment] = useAdressWahl('befehle_sicht', BEFEHLE_SICHT_ERLAUBT);
  const [abgeleitet, setAbgeleitet] = useState<BefehlStatus | null>(null);
  useEffect(() => {
    if (abgeleitet === null && befehleQuery.isSuccess) {
      setAbgeleitet(
        befehleQuery.data.some((b) => b.status === 'entwurf') ? 'entwurf' : 'freigegeben',
      );
    }
  }, [abgeleitet, befehleQuery.isSuccess, befehleQuery.data]);
  const aktivesSegment: BefehlStatus = segment ?? abgeleitet ?? 'entwurf';
  const eintraege = useMemo(
    () => gefunden.filter((b) => b.status === aktivesSegment),
    [gefunden, aktivesSegment],
  );

  // Wahl und Sprung wie bei den Aufträgen; `?befehl=` wählt aus dem Ortspfad der Vollseite (D6).
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const [sprung, setSprung] = useState<{ id: number; nr: number } | null>(null);
  const sprungNr = useRef(0);
  // Einen unbekannten Befehl meldet die Hinweisleiste (LLH-1827); nichts ist dann gewählt.
  const deeplinkHinweis = useQueryParamSelektion('befehl', deeplinkStand([befehleQuery]), (id) => {
    const ziel = (befehleQuery.data ?? []).find((b) => b.id === id);
    if (!ziel) {
      // Die Vorauswahl der Liste kam dem Deeplink zuvor; sie gilt nicht.
      setGewaehlt(null);
      setSprung(null);
      return false;
    }
    setSuche('');
    setEmpfFilter(undefined);
    setSegment(ziel.status);
    setGewaehlt(id);
    sprungNr.current += 1;
    setSprung({ id, nr: sprungNr.current });
  });
  const { schliesse: schliesseHinweis } = deeplinkHinweis;
  const select = useCallback(
    (id: number | null) => {
      setGewaehlt(id);
      setSprung(null);
      schliesseHinweis();
    },
    [schliesseHinweis],
  );
  // Wie die Ansicht der Aufträge: bis die Adresse das neue Segment trägt, ruht die Vorauswahl.
  const [segmentZiel, setSegmentZiel] = useState<BefehlStatus | null>(null);
  if (segmentZiel !== null && aktivesSegment === segmentZiel) setSegmentZiel(null);
  const changeSegment = (neu: BefehlStatus) => {
    setSegment(neu);
    setSegmentZiel(neu === aktivesSegment ? null : neu);
    select(null);
  };
  const { token } = useRollen();
  const isHandy = useHandyRahmen() !== null;
  const abschnitte = (abschnitteQuery.data ?? []).map((a) => ({ id: a.id, name: a.name }));
  const einheiten = (einheitenQuery.data ?? []).map((e) => ({ id: e.id, name: e.name }));

  const statusWahl = (
    <Segmentleiste
      beschriftung="Status"
      wert={aktivesSegment}
      onWechsel={changeSegment}
      optionen={[
        {
          wert: 'entwurf',
          label: segmentLabel(
            'Entwürfe',
            befehleQuery.isSuccess ? gefunden.filter((b) => b.status === 'entwurf').length : null,
          ),
        },
        {
          wert: 'freigegeben',
          label: segmentLabel(
            'Freigegeben',
            befehleQuery.isSuccess
              ? gefunden.filter((b) => b.status === 'freigegeben').length
              : null,
          ),
        },
      ]}
    />
  );
  const gesetzt: GesetzteWahl[] = [];
  if (abgeleitet !== null && aktivesSegment !== abgeleitet)
    gesetzt.push({
      text: `Status: ${aktivesSegment === 'entwurf' ? 'Entwürfe' : 'Freigegeben'}`,
      onAufheben: () => changeSegment(abgeleitet),
    });
  if (empfFilter)
    gesetzt.push({
      text: `Empfänger: ${empfaengerFilterName(empfFilter, abschnitte, einheiten) ?? 'gewählt'}`,
      onAufheben: () => setEmpfFilter(undefined),
    });

  return (
    <div>
      <Bereichskopf
        titel="Befehle"
        isEng={isHandy}
        meta={
          // Vor der ersten Lieferung keine Menge (wie bei den Aufträgen).
          // Leer keine Nullen: die Startfläche sagt, dass es keinen Befehl gibt (LLH-2640).
          befehleQuery.isSuccess && befehle.length > 0
            ? `${anzahl(entwuerfe, 'Entwurf', 'Entwürfe')} · ${freigegebene} freigegeben`
            : undefined
        }
        dataUpdatedAt={befehleQuery.dataUpdatedAt}
        aktion={
          darfSchreiben && (
            // `aria-label` ist PFLICHT: antds Icon schiebt `aria-label="plus"` in den berechneten Namen,
            // sonst hieße der Knopf „plus Befehl entwerfen". „Entwerfen", nicht „erteilen": der
            // Knopf legt einen Entwurf an, erteilt ist der Befehl erst mit der Freigabe (LFH-972).
            <HauptPlatz isSichtbar={isSichtbar}>
              <Button
                type="primary"
                icon={<IconPlus />}
                aria-label="Befehl entwerfen"
                onClick={() => setAnlegenOffen(true)}
              >
                Befehl entwerfen
              </Button>
            </HauptPlatz>
          )
        }
      />
      <FilterBereich
        name="Befehle filtern"
        gesetzt={gesetzt}
        onSucheLeeren={suche.trim() === '' ? undefined : () => setSuche('')}
        davor={!isHandy && statusWahl}
        suche={
          <div
            className={FELD_KLASSE}
            style={{ width: '100%', maxWidth: 'var(--lfh-feld-mittel)' }}
          >
            <Input
              allowClear
              aria-label="Befehle durchsuchen"
              placeholder="Titel oder Schema"
              value={suche}
              onChange={(e) => setSuche(e.target.value)}
            />
          </div>
        }
        data-lfh="befehle-filter"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: token.marginSM,
          marginBottom: token.margin,
          alignItems: 'center',
        }}
      >
        {isHandy && statusWahl}
        <EmpfaengerFilter
          abschnitte={abschnitte}
          einheiten={einheiten}
          value={empfFilter}
          onChange={setEmpfFilter}
        />
      </FilterBereich>

      <DeeplinkHinweis lage={deeplinkHinweis} sache="Befehl" />
      <ListeDetail<BefehlKopf>
        bezeichnung={aktivesSegment === 'entwurf' ? 'Befehlsentwürfe' : 'Freigegebene Befehle'}
        eintraege={eintraege}
        schluessel={befehlSchluessel}
        gewaehlt={gewaehlt}
        onWahl={select}
        sprung={sprung}
        vorauswahl={deeplinkHinweis.unbekannt == null && segmentZiel === null}
        ladend={befehleQuery.isPending && !befehleAngehalten}
        fehler={
          // Auch mit altem Stand: Dann spricht der Hinweis über der Liste, nicht der Kopf.
          befehleQuery.isError || isNichtGeladen(befehleQuery)
            ? {
                nichtGeladen: isNichtGeladen(befehleQuery),
                text: 'Befehle konnten nicht geladen werden',
                ursache: befehleQuery.error,
                deckt: [einsatzKeys.befehle(einsatzId)],
                onWiederholen: () => void befehleQuery.refetch(),
              }
            : null
        }
        leer={
          befehle.length === 0 ? (
            // Startfläche des leeren Bestands (LLH-2640, Variante A): der Weg des Kopfes.
            <SeitenAnfang
              titel="Noch keine Befehle"
              gesperrt={darfSchreiben ? null : (rechteGrund ?? null)}
              einstiege={[
                {
                  label: 'Ersten Befehl entwerfen',
                  icon: IconDokument,
                  onClick: () => setAnlegenOffen(true),
                },
              ]}
            />
          ) : (
            <SeitenLeer
              titel={
                aktivesSegment === 'entwurf' ? 'Keine Entwürfe' : 'Keine freigegebenen Befehle'
              }
              aktion={
                darfSchreiben
                  ? { label: 'Befehl entwerfen', onClick: () => setAnlegenOffen(true) }
                  : undefined
              }
            />
          )
        }
        karte={(b, z) => (
          <BefehlListenKarte
            befehl={b}
            gewaehlt={z.gewaehlt}
            hervorgehoben={z.hervorgehoben}
            auswahl={z.auswahl}
          />
        )}
        detail={(b, { entfallen }) => (
          <BefehlDetail
            befehl={b}
            einsatzId={einsatzId}
            darfSchreiben={darfSchreiben}
            entfallen={entfallen}
          />
        )}
      />

      {/* Erfassungshülle (`frontend/AGENTS.md`, Erfassungs-Norm): sie setzt auf JEDEM Weg hinaus
          zurück. Ein handgebautes `onCancel` ohne Reset liess Titel und Schema eines verworfenen
          Befehls im Formularspeicher stehen, der nächste Befehl wurde damit angelegt (LFH-796). */}
      <ErfassungsModal<NeuerBefehl>
        offen={anlegenOffen}
        titel="Neuer Befehlsentwurf"
        form={form}
        erfassenText="Entwurf anlegen"
        laeuft={anlegenMutation.isPending}
        speicherung={anlegenMutation}
        speicherFehlerTitel="Entwurf nicht angelegt"
        speicherFehlerFallback="Anlegen fehlgeschlagen"
        initialValues={{ vorlage: 'befehl_lad' }}
        onErfassen={async (w) => {
          neuerEntwurf.current = (await anlegenMutation.mutateAsync(w)).id;
        }}
        onFertig={() => {
          setAnlegenOffen(false);
          const id = neuerEntwurf.current;
          neuerEntwurf.current = null;
          if (id != null && eingehaengt.current) navigate(befehlDetailPfad(einsatzId, id));
        }}
        onAbbrechen={() => setAnlegenOffen(false)}
      >
        <Feld label="Schema" name="vorlage" rules={[pflicht('Schema')]}>
          {/* Nur Vorlagen für neue Befehle; der Bestand liest weiter `VORLAGEN` (LLH-1091). */}
          <Select options={NEW_SELECTABLE.map((v) => ({ value: v.schluessel, label: v.label }))} />
        </Feld>
        <Feld label="Titel" name="titel" rules={[pflicht('Titel')]}>
          <Input placeholder="z. B. Befehl an 2. Zug 10:30" />
        </Feld>
      </ErfassungsModal>
    </div>
  );
}
