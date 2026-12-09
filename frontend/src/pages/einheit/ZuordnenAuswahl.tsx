import { useId } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ordneFahrzeugZu, ordnePersonalZu } from '../../api/einheiten';
import {
  disponiereAdhoc as disponiereAdhocFahrzeug,
  disponiereFahrzeugeSammel,
  listEntlasseneFahrzeuge,
} from '../../api/einsatzFahrzeuge';
import {
  disponiereAdhoc as disponiereAdhocPerson,
  disponierePersonalSammel,
  listEntlassenesPersonal,
} from '../../api/einsatzPersonal';
import { listeFahrzeuge } from '../../api/fahrzeuge';
import { listePersonal } from '../../api/personal';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import type { EinsatzFahrzeug, EinsatzPersonal } from '../../api/types';
import { FELD_KLASSE, Textstufe, useRollen } from '../../components/instrument';
import { MODUL_FAHRZEUGE_GESPERRT, MODUL_PERSONAL_GESPERRT } from '../../components/nurAnsicht';
import { nichtGefundenInhalt } from '../../components/SeitenZustand';
import { AnlegenFehler, useAnlegenInAuswahl } from '../../components/anlegenInAuswahl';
import { Select } from '../../components/Select';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { useZeilenFehler } from '../../components/useZeilenFehler';
import { DemoLabel, SUCHTEXT_SUCHE } from '../../stammdaten/demoAuswahl';
import {
  buildFahrzeugZuordnenGroups,
  buildPersonZuordnenGroups,
  toKraftError,
  parseZuordnenWert,
  type EinheitRechte,
  type ZuordnenGroup,
  type ZuordnenSelection,
} from './einheitAnsichtKern';

/**
 * „Person zuordnen …“ und „Fahrzeug zuordnen …“ der Einheit-Ansicht (LLH-1036 Teil II, design.md
 * D7, D8; Spec `einheit-ansicht`, „Person und Fahrzeug aus Einsatz oder Stamm zuordnen“). Eine
 * Form für beide Arten: bis zu drei Gruppen aus dem Kern („Im Einsatz frei“, „Aus dem Stamm“,
 * „Demo-Daten“ hinten), gesucht über den Suchtext aus LLH-1100.
 *
 * - Einsatz-Eintrag → Zuordnungsweg der Einheit (`ordnePersonalZu`/`ordneFahrzeugZu`).
 * - Stamm-Eintrag → Sammel-Disposition (LLH-1100) mit genau dieser Kraft und `einheit_id`, ohne
 *   Fahrzeug: Disponieren, Initialstatus und Zuordnung in einem Schritt, alles oder nichts.
 *
 * Die Stammliste wird nur mit Freigabe des Zielmoduls abgefragt. Fehlt jede Gruppe, steht die
 * Auswahl gesperrt mit Kurzgrund daneben (`aria-describedby`, LFH-966); ohne Schreibrecht in der
 * Einheit gibt es sie nicht (D14). Der Grund einer Ablehnung steht unter der Auswahl, bis zur
 * nächsten Wahl (LFH-1077), mit dem Grund der Kraft aus `ApiError.zeilen`.
 *
 * Gibt es die Kraft weder im Einsatz noch im Stamm, bietet die Auswahl zum getippten Namen bzw.
 * Funkrufnamen „„…“ als Person/Fahrzeug anlegen“ an (LLH-2275, „Eine Verknüpfung steht an beiden
 * Enden“, Punkt 4): ad hoc disponieren, dann in die Einheit. Zwei Schritte, weil der Ad-hoc-Weg
 * keine Einheit kennt; scheitert der zweite, steht die Kraft frei im Einsatz und der Grund hier.
 */

/** Wert des Eintrags „… anlegen“; die Werte der Kräfte heißen `einsatz:<id>`/`stamm:<id>`. */
const ANLEGEN = 'neu:anlegen';

/** Was die Seite von der Einsatzliste weiß: Daten und ob ihr Abruf scheiterte. */
interface EinsatzList<T> {
  data: readonly T[] | undefined;
  isError: boolean;
  error: unknown;
}

interface CommonProps {
  einsatzId: number;
  einheitId: number;
  rechte: EinheitRechte;
}

type ZuordnenAuswahlProps =
  | (CommonProps & { art: 'personal'; einsatzList: EinsatzList<EinsatzPersonal> })
  | (CommonProps & { art: 'fahrzeug'; einsatzList: EinsatzList<EinsatzFahrzeug> });

export default function ZuordnenAuswahl(props: ZuordnenAuswahlProps) {
  const { art, einsatzId, einheitId, rechte } = props;
  const qc = useQueryClient();
  const { token } = useRollen();
  const reasonId = useId();
  const isPerson = art === 'personal';
  const canEinsatz = isPerson
    ? rechte.canZuordnenPersonalEinsatz
    : rechte.canZuordnenFahrzeugEinsatz;
  const canStamm = isPerson ? rechte.canZuordnenPersonalStamm : rechte.canZuordnenFahrzeugStamm;

  // Stamm im Dienst und die Entlassenen des Einsatzes (die der Sammelweg ablehnte, LLH-1100).
  const stammPersonal = useQuery({
    queryKey: globalKeys.personalListe('im-dienst'),
    queryFn: () => listePersonal(true),
    enabled: isPerson && canStamm,
  });
  const entlassenesPersonal = useQuery({
    queryKey: einsatzKeys.personalEntlassene(einsatzId),
    queryFn: () => listEntlassenesPersonal(einsatzId),
    enabled: isPerson && canStamm,
  });
  const stammFahrzeuge = useQuery({
    queryKey: globalKeys.fahrzeugeListe('im-dienst'),
    queryFn: () => listeFahrzeuge(true),
    enabled: !isPerson && canStamm,
  });
  const entlasseneFahrzeuge = useQuery({
    queryKey: einsatzKeys.fahrzeugeEntlassene(einsatzId),
    queryFn: () => listEntlasseneFahrzeuge(einsatzId),
    enabled: !isPerson && canStamm,
  });

  const errors = useZeilenFehler<'zuordnen'>();
  function invalidate() {
    for (const key of [
      einsatzKeys.einheiten(einsatzId),
      einsatzKeys.personal(einsatzId),
      einsatzKeys.fahrzeuge(einsatzId),
      einsatzKeys.etb(einsatzId),
      einsatzKeys.kraefteZeitachse(einsatzId),
    ])
      void qc.invalidateQueries({ queryKey: key });
  }
  const zuordnen = useMutation({
    mutationFn: async (w: ZuordnenSelection) => {
      if (w.source === 'einsatz') {
        await (isPerson
          ? ordnePersonalZu(einsatzId, einheitId, w.id)
          : ordneFahrzeugZu(einsatzId, einheitId, w.id));
      } else if (isPerson) {
        await disponierePersonalSammel(einsatzId, { personal_ids: [w.id], einheit_id: einheitId });
      } else {
        await disponiereFahrzeugeSammel(einsatzId, { fahrzeug_ids: [w.id], einheit_id: einheitId });
      }
    },
    onMutate: () => errors.beginne('zuordnen'),
    onSuccess: invalidate,
    onError: (e, w) => errors.melde('zuordnen', toKraftError(e, art, w.id)),
  });

  const anlegen = useAnlegenInAuswahl<string, unknown>({
    sache: isPerson ? 'Person' : 'Fahrzeug',
    wert: ANLEGEN,
    // Ad hoc disponieren schreibt im Modul der Kraft wie der Stamm-Weg, dann in die Einheit
    // (LLH-2525).
    darfAnlegen: rechte.canEditEinheit && canEinsatz && canStamm,
    vorhandene: isPerson
      ? [
          ...(props.art === 'personal' ? (props.einsatzList.data ?? []) : []).map((p) => p.name),
          ...(stammPersonal.data ?? []).map((p) => p.name),
        ]
      : [
          ...(props.art === 'fahrzeug' ? (props.einsatzList.data ?? []) : []).map(
            (f) => f.funkrufname ?? '',
          ),
          ...(stammFahrzeuge.data ?? []).map((f) => f.funkrufname),
        ],
    anlegen: async (name) => {
      try {
        if (isPerson) {
          const ep = await disponiereAdhocPerson(einsatzId, { name });
          await ordnePersonalZu(einsatzId, einheitId, ep.id);
        } else {
          const ef = await disponiereAdhocFahrzeug(einsatzId, { funkrufname: name });
          await ordneFahrzeugZu(einsatzId, einheitId, ef.id);
        }
      } finally {
        invalidate();
      }
    },
  });

  if (!rechte.canEditEinheit) return null;

  const groups: ZuordnenGroup[] =
    props.art === 'personal'
      ? buildPersonZuordnenGroups({
          einsatz: props.einsatzList.data ?? [],
          entlassene: entlassenesPersonal.data ?? [],
          stamm: stammPersonal.data ?? [],
          canEinsatz,
          canStamm,
        })
      : buildFahrzeugZuordnenGroups({
          einsatz: props.einsatzList.data ?? [],
          entlassene: entlasseneFahrzeuge.data ?? [],
          stamm: stammFahrzeuge.data ?? [],
          canEinsatz,
          canStamm,
        });

  const placeholderText = isPerson ? 'Person zuordnen …' : 'Fahrzeug zuordnen …';
  const isLocked = !canEinsatz && !canStamm;
  const lockedReason = isPerson ? MODUL_PERSONAL_GESPERRT : MODUL_FAHRZEUGE_GESPERRT;

  /*
   * Ein leeres Feld nennt den Ausfall, wenn eine Liste nicht ankam; sonst behauptete es „Keine
   * freien …“. Kein `kein403`: die Stamm-Routen sind org-lesbar ohne Admin-Schranke.
   */
  const stamm = isPerson ? stammPersonal : stammFahrzeuge;
  const emptyContent =
    (canEinsatz
      ? nichtGefundenInhalt(props.einsatzList, {
          allgemein: isPerson
            ? 'Kräfte konnten nicht geladen werden'
            : 'Fahrzeuge konnten nicht geladen werden',
        })
      : undefined) ??
    (canStamm
      ? nichtGefundenInhalt(stamm, {
          allgemein: isPerson
            ? 'Personalliste konnte nicht geladen werden'
            : 'Fahrzeugliste konnte nicht geladen werden',
        })
      : undefined) ??
    (isPerson ? 'Keine freien Personen' : 'Keine freien Fahrzeuge');

  const options = [
    ...groups.map((g) => ({
      label: g.title,
      title: g.title,
      options: g.entries.map((e) => ({
        value: e.value,
        label: g.key === 'demo' ? <DemoLabel>{e.label}</DemoLabel> : e.label,
        suchtext: e.suchtext,
      })),
    })),
    ...(anlegen.eintrag ? [anlegen.eintrag] : []),
  ];
  const reason = errors.grund('zuordnen');

  return (
    <div className={FELD_KLASSE} style={{ marginTop: token.marginSM }}>
      <Select<string>
        placeholder={placeholderText}
        aria-label={isPerson ? 'Person zuordnen' : 'Fahrzeug zuordnen'}
        value={null}
        loading={zuordnen.isPending || anlegen.laeuft}
        disabled={isLocked}
        aria-describedby={isLocked ? reasonId : undefined}
        showSearch={{ ...SUCHTEXT_SUCHE, onSearch: anlegen.beiSuche }}
        notFoundContent={emptyContent}
        options={options}
        onSelect={(value) => {
          if (anlegen.waehle(value)) return;
          anlegen.raeume();
          const selection = parseZuordnenWert(String(value));
          if (selection) zuordnen.mutate(selection);
        }}
      />
      <AnlegenFehler sache={isPerson ? 'Person' : 'Fahrzeug'} fehler={anlegen.fehler} />
      {isLocked && (
        <Textstufe ton="gedaempft" id={reasonId}>
          {lockedReason}
        </Textstufe>
      )}
      {reason && (
        <div style={{ marginTop: token.marginSM }}>
          <SpeicherFehler
            fehler={reason.fehler}
            titel="Nicht zugeordnet"
            fallback="Zuordnen fehlgeschlagen"
          />
        </div>
      )}
    </div>
  );
}
