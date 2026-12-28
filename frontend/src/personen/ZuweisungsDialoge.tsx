import { isNichtGeladen } from '../api/abrufZustand';
import { App, Form, Input } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { einsatzKeys } from '../api/queryKeys';
import { aktualisiereTier, listeTiere, tierRegistrierAnzeige } from '../api/einsatzTier';
import {
  aktualisiereSchaden,
  listeSchadenAuswahl,
  schadenRegistrierAnzeige,
} from '../api/einsatzSchaden';
import { aenderePersonBelegung, ladeUhs, listeUhs, setzeUhsStatus } from '../api/einsatzUhs';
import type { Uhs } from '../api/types';
import { ErfassungsModal } from '../components/Erfassung';
import { Select } from '../components/Select';
import { SPEZIES_META } from '../pages/tiere/tierHelfer';
import { Feld } from '../components/instrument';
import { pflicht } from '../components/pflichtRegel';
import { anlegenEintrag } from '../components/anlegenInAuswahl';
import { belegtePlaetze } from '../pages/uhs/uhsLage';
import { useUhsPersonen } from '../pages/uhs/useUhsPersonen';
import {
  OHNE_PLATZ,
  aufgeloesteUhsOptionen,
  istUnveraendert,
  platzWahlOptionen,
  uhsWahlOptionen,
  vorgewaehlterPlatz,
  type AktuellerAufenthalt,
} from './uhsAufnahmeKern';

/**
 * Zuweisungsdialoge der Personen-Detailseite (Aufenthalt in einer UHS, Bezug zu Tier oder Schaden), auf
 * der Erfassungshülle (`frontend/AGENTS.md`, Erfassungs-Norm; LFH-796). Alle drei sind reine
 * Auswahlmasken: Enter schluckt der `Select`, die Struktur belegt der Seitentest.
 *
 * Jeder Dialog besitzt seine Mutation; was danach ungültig wird, sagt die Seite über
 * `onZugewiesen`. Schliessen und Leeren besorgt die Hülle, ebenso den Grund einer Ablehnung: er
 * steht im Dialog, kein Toast (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“).
 */

interface ZuweisungsDialogProps {
  einsatzId: number;
  personId: number;
  offen: boolean;
  /** Nach erfolgreichem Schreiben (Invalidierung); der Dialog schließt danach selbst. */
  onZugewiesen: () => void;
  onSchliessen: () => void;
}

interface UhsWerte {
  uhs_id: number;
  platz_id: number;
  notiz?: string;
}

/** Wert des Eintrags „… als UHS anlegen“: keine UHS trägt eine negative Kennung. */
const UHS_ANLEGEN = -1;

/**
 * UHS-Zuweisung von der Personen-Seite und aus der Betroffenenliste (Gegenrichtung zum Grundriss).
 * `art` spiegelt die Belegungslogik des Grundrisses: bereits belegt → `wechsel`, sonst `eintritt`.
 * Austragen ist kein Dialog, sondern eine Handlung der Seite (`useUhsAustragen`).
 *
 * LLH-2414 (Paket G aus LLH-2275, `frontend/AGENTS.md`, „Eine Verknüpfung steht an beiden
 * Enden“; Entscheidungen 05.12.2026):
 * - **Platzwahl:** unter der UHS das Feld „Platz“, vorbelegt mit dem Wartebereich oder einem für
 *   die Person reservierten Platz; nicht belegbare Plätze stehen gesperrt mit Grund
 *   (`uhsAufnahmeKern.ts`). Den Platz prüft der Server noch einmal (belegt 409, gesperrt 422).
 * - **Geplante UHS** sind wählbar (eine frisch angelegte steht auf „geplant“); der Knopf heißt
 *   dann „Aktivieren und …“ und setzt die UHS vor der Belegung aktiv.
 * - **UHS anlegen:** mit `onUhsAnlegen` (nur mit Recht zum Anlegen) steht hinten „„‹Name›“ als UHS
 *   anlegen“, ohne UHS „UHS anlegen“. Die Seite springt in die UHS-Erfassung und kommt danach mit
 *   `vorwahlUhsId` zurück (schweres Ziel, Regel Punkt 4).
 *
 * Die Listen lädt der Dialog selbst und erst offen: UHS, Plätze der gewählten UHS (Detail) und die
 * Personen des Einsatzes für die belegten Plätze, wie der Grundriss sie zählt.
 */
export function UhsZuweisenDialog({
  einsatzId,
  personId,
  offen,
  aktuell,
  vorwahlUhsId,
  onUhsAnlegen,
  onZugewiesen,
  onSchliessen,
}: ZuweisungsDialogProps & {
  /** Wo die Person gerade liegt; `null` ohne UHS („In UHS aufnehmen“). */
  aktuell: AktuellerAufenthalt | null;
  /** Rückweg aus der UHS-Erfassung: diese UHS ist beim Öffnen gewählt. */
  vorwahlUhsId?: number | null;
  /** „UHS anlegen“ mit dem getippten Namen (leer ohne); fehlt ohne Recht zum Anlegen. */
  onUhsAnlegen?: (name: string) => void;
}) {
  const [form] = Form.useForm<UhsWerte>();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const belegt = aktuell != null;
  /** Name der UHS, die dieser Versuch aktiviert hat (Hinweis, falls die Belegung danach scheitert). */
  const aktiviert = useRef<string | null>(null);
  const [suche, setSuche] = useState('');
  const uhsQuery = useQuery({
    queryKey: einsatzKeys.uhs(einsatzId),
    queryFn: () => listeUhs(einsatzId),
    enabled: offen,
  });
  const uhsOptionen = uhsWahlOptionen(uhsQuery.data ?? []);
  const uhsId = Form.useWatch('uhs_id', form);
  const gewaehlt = uhsOptionen.find((o) => o.value === uhsId);
  const detailQuery = useQuery({
    queryKey: einsatzKeys.uhsDetail(einsatzId, uhsId ?? 0),
    queryFn: () => ladeUhs(einsatzId, uhsId!),
    enabled: offen && uhsId != null && uhsId > 0,
  });
  const { personen, zustand: personenZustand } = useUhsPersonen(einsatzId, offen);
  const plaetze = uhsId != null && detailQuery.data?.id === uhsId ? detailQuery.data.plaetze : null;
  const platzOptionen = platzWahlOptionen({
    plaetze: plaetze ?? [],
    belegt: uhsId != null ? belegtePlaetze({ id: uhsId }, personen) : new Set<number>(),
    personId,
    uhsId: uhsId ?? null,
    aktuell,
  });
  // Ein Ladefehler sagt es am Feld, statt still „keine UHS“ oder nur den Wartebereich zu zeigen
  // (Review LLH-2414): sonst legte man eine vorhandene UHS ein zweites Mal an.
  const platzHinweis = isNichtGeladen(detailQuery)
    ? 'Plätze nicht geladen: nur der Wartebereich ist wählbar.'
    : personenZustand === 'fehler'
      ? 'Belegung nicht geladen: ein Platz kann schon belegt sein.'
      : undefined;

  // Vorwahl des Platzes je gewählter UHS, einmal, sobald ihre Plätze da sind: ein reservierter
  // Platz, sonst der Wartebereich. Ein Live-Stand danach ändert die Wahl nicht mehr.
  const vorgewaehltFuer = useRef<number | null>(null);
  useEffect(() => {
    if (!offen) {
      vorgewaehltFuer.current = null;
      return;
    }
    if (uhsId == null || vorgewaehltFuer.current === uhsId) return;
    if (!plaetze) {
      form.setFieldValue('platz_id', OHNE_PLATZ);
      return;
    }
    vorgewaehltFuer.current = uhsId;
    form.setFieldValue('platz_id', vorgewaehlterPlatz(plaetze, personId));
  }, [offen, uhsId, plaetze, personId, form]);

  const belegungMutation = useMutation({
    mutationFn: async (v: UhsWerte & { aktivieren: boolean }) => {
      // Zwei Anfragen: scheitert die Belegung, bleibt die UHS aktiv (gewollt, sie nimmt ja auf);
      // der Grund steht im Dialog, ein zweiter Versuch aktiviert nicht noch einmal.
      if (v.aktivieren) {
        const neu = await setzeUhsStatus(einsatzId, v.uhs_id, 'aktiv');
        aktiviert.current = neu.bezeichnung;
        // Sofort in die Liste: ein zweiter Versuch aktiviert nicht noch einmal (aktiv → aktiv
        // lehnt der Server ab), auch bevor die Liste neu geladen ist (Review LLH-2414).
        qc.setQueryData<Uhs[]>(einsatzKeys.uhs(einsatzId), (alt) =>
          alt?.map((u) => (u.id === neu.id ? neu : u)),
        );
      }
      return aenderePersonBelegung(einsatzId, personId, {
        art: belegt ? 'wechsel' : 'eintritt',
        uhs_id: v.uhs_id,
        platz_id: v.platz_id === OHNE_PLATZ ? null : v.platz_id,
        notiz: v.notiz ?? null,
      });
    },
    onMutate: () => {
      aktiviert.current = null;
    },
    onSettled: (_d, _e, v) => {
      if (v.aktivieren) void qc.invalidateQueries({ queryKey: einsatzKeys.uhs(einsatzId) });
    },
    // Halb geschrieben, aber nicht still: die UHS ist aktiv, die Aufnahme ist gescheitert.
    onError: () => {
      if (aktiviert.current) void message.info(`${aktiviert.current} ist jetzt aktiv`);
    },
    onSuccess: () => {
      setSuche('');
      onZugewiesen();
    },
  });

  const anlegen =
    onUhsAnlegen && uhsQuery.isSuccess
      ? (anlegenEintrag(
          suche,
          'UHS',
          UHS_ANLEGEN,
          (uhsQuery.data ?? []).map((u) => u.bezeichnung),
        ) ??
        (uhsOptionen.length === 0 && !suche.trim()
          ? { value: UHS_ANLEGEN, label: 'UHS anlegen', suchtext: 'UHS anlegen' }
          : null))
      : null;
  const verb = belegt ? 'Verlegen' : 'Aufnehmen';
  const erfassenText = gewaehlt?.geplant ? `Aktivieren und ${verb.toLowerCase()}` : verb;

  return (
    <ErfassungsModal<UhsWerte>
      offen={offen}
      titel={belegt ? 'Verlegen' : 'In UHS aufnehmen'}
      form={form}
      erfassenText={erfassenText}
      laeuft={belegungMutation.isPending}
      speicherung={belegungMutation}
      speicherFehlerTitel="Nicht zugewiesen"
      initialValues={{
        uhs_id: vorwahlUhsId ?? aktuell?.uhsId,
        platz_id: OHNE_PLATZ,
      }}
      onErfassen={(v) =>
        belegungMutation.mutateAsync({
          ...v,
          aktivieren: uhsOptionen.find((o) => o.value === v.uhs_id)?.geplant === true,
        })
      }
      onFertig={onSchliessen}
      onAbbrechen={() => {
        setSuche('');
        onSchliessen();
      }}
    >
      <Feld
        label="Unfallhilfsstelle"
        name="uhs_id"
        rules={[
          pflicht('Unfallhilfsstelle'),
          {
            // Vorwahl vom Rückweg oder ein veralteter Stand: gesendet wird nur eine UHS der Liste.
            validator: (_r, v: number | undefined) =>
              v == null || uhsOptionen.some((o) => o.value === v)
                ? Promise.resolve()
                : Promise.reject(
                    new Error(
                      uhsQuery.isFetching
                        ? 'Die UHS wird noch geladen.'
                        : 'Diese UHS nimmt niemanden auf.',
                    ),
                  ),
          },
        ]}
        // Der Eintrag „anlegen“ ist keine Wahl: das Feld behält seinen Wert, die Seite springt.
        normalize={(neu: number | undefined, alt: number | undefined) =>
          neu === UHS_ANLEGEN ? alt : neu
        }
      >
        <Select<number>
          placeholder="UHS wählen"
          loading={uhsQuery.isLoading}
          showSearch={{ optionFilterProp: 'label', onSearch: setSuche }}
          notFoundContent={
            uhsQuery.isLoading
              ? '…'
              : isNichtGeladen(uhsQuery)
                ? 'UHS nicht geladen'
                : 'keine aktive oder geplante UHS'
          }
          onSelect={(v) => {
            if (v === UHS_ANLEGEN) onUhsAnlegen?.(suche.trim());
            // Die Auswahl meldet das Leeren der Suche nicht: der getippte Text bliebe sonst stehen.
            setSuche('');
          }}
          options={[
            ...uhsOptionen.map((o) => ({ value: o.value, label: o.label })),
            // Aufgelöste UHS beim Suchen gesperrt mit Grund (LLH-2506): ihr Name ist vergeben.
            ...aufgeloesteUhsOptionen(uhsQuery.data ?? [], suche),
            ...(anlegen ? [{ value: anlegen.value, label: anlegen.label }] : []),
          ]}
        />
      </Feld>
      {uhsId != null && (
        <Feld
          label="Platz"
          name="platz_id"
          dependencies={['uhs_id']}
          extra={platzHinweis}
          rules={[
            {
              validator: (_r, platz: number) =>
                istUnveraendert(aktuell, uhsId, platz)
                  ? Promise.reject(
                      new Error('Die Person ist schon dort: anderen Platz oder andere UHS wählen.'),
                    )
                  : Promise.resolve(),
            },
          ]}
        >
          <Select<number> loading={detailQuery.isLoading} options={platzOptionen} />
        </Feld>
      )}
      <Feld label="Notiz (optional)" name="notiz">
        <Input />
      </Feld>
    </ErfassungsModal>
  );
}

/** Wert einer Wahl in der Bezugssuche: Art und Kennung in einem String (`tier:5`, `schaden:7`). */
type BezugWahl = `tier:${number}` | `schaden:${number}`;

/**
 * „Bezug hinzufügen“ (LLH-1129, Spec `personen-detail`, „Bezüge zu Tier und Schaden in einer
 * Liste“): EINE Suche über freie Tiere und freie Schäden, gruppiert. Ersetzt die beiden Dialoge
 * „Tier zuweisen“ und „Schaden zuweisen“. Die Kandidaten laden erst mit dem offenen Dialog und
 * sind nur FREIE (kein stilles Überschreiben fremder Zuordnungen). Zuweisen leert den
 * konkurrierenden XOR-Slot im selben PATCH (sonst 500 durch den Mehrspalten-CHECK): am Tier den
 * Halter-Kontakt, am Schaden Personal, Organisation und Kontakt.
 */
export function BezugHinzufuegenDialog({
  einsatzId,
  personId,
  offen,
  onZugewiesen,
  onSchliessen,
}: ZuweisungsDialogProps) {
  const [form] = Form.useForm<{ bezug: BezugWahl }>();
  const tiereQuery = useQuery({
    queryKey: einsatzKeys.tiere(einsatzId),
    queryFn: () => listeTiere(einsatzId),
    enabled: offen,
  });
  // Die Auswahl kennt alle nicht stornierten Schäden, auch bei großem Bestand (LFH-1075).
  const schaedenQuery = useQuery({
    queryKey: einsatzKeys.schaedenAuswahl(einsatzId),
    queryFn: () => listeSchadenAuswahl(einsatzId),
    enabled: offen,
  });
  const freieTiere = (tiereQuery.data ?? []).filter(
    (t) => t.halter_person_id == null && t.halter_kontakt == null && t.storniert_at == null,
  );
  const freieSchaeden = (schaedenQuery.data ?? []).filter(
    (sch) => sch.frei && sch.status !== 'abgeschlossen',
  );
  const zuweisenMutation = useMutation({
    mutationFn: (wahl: BezugWahl): Promise<unknown> => {
      const [art, roh] = wahl.split(':');
      const id = Number(roh);
      return art === 'tier'
        ? aktualisiereTier(einsatzId, id, { halter_person_id: personId, halter_kontakt: null })
        : aktualisiereSchaden(einsatzId, id, {
            geschaedigt_person_id: personId,
            geschaedigt_personal_id: null,
            geschaedigt_organisation_id: null,
            geschaedigt_kontakt: null,
          });
    },
    onSuccess: onZugewiesen,
  });
  const laedt = tiereQuery.isLoading || schaedenQuery.isLoading;

  return (
    <ErfassungsModal<{ bezug: BezugWahl }>
      offen={offen}
      titel="Bezug hinzufügen"
      form={form}
      erfassenText="Zuordnen"
      laeuft={zuweisenMutation.isPending}
      speicherung={zuweisenMutation}
      speicherFehlerTitel="Bezug nicht hinzugefügt"
      onErfassen={(v) => zuweisenMutation.mutateAsync(v.bezug)}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Feld label="Tier oder Schaden" name="bezug" rules={[pflicht('Tier oder Schaden')]}>
        <Select
          showSearch={{ optionFilterProp: 'label' }}
          placeholder="Kennung, Art, Name oder Ort suchen"
          loading={laedt}
          notFoundContent={laedt ? '…' : 'keine freien Tiere oder Schäden'}
          options={[
            {
              label: 'Tiere (als Halter)',
              options: freieTiere.map((t) => ({
                value: `tier:${t.id}`,
                label: [
                  tierRegistrierAnzeige(t.registrier_nr),
                  SPEZIES_META[t.spezies] ?? t.spezies,
                  t.rufname ? `„${t.rufname}“` : null,
                  t.antreff_ort,
                ]
                  .filter(Boolean)
                  .join(' · '),
              })),
            },
            {
              label: 'Schäden (als Geschädigte)',
              options: freieSchaeden.map((sch) => ({
                value: `schaden:${sch.id}`,
                label: `${schadenRegistrierAnzeige(sch.registrier_nr)} · ${sch.typ} (${sch.ausmass})`,
              })),
            },
          ].filter((g) => g.options.length > 0)}
        />
      </Feld>
    </ErfassungsModal>
  );
}
