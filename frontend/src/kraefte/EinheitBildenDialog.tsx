import { App, Form, Input } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { EINHEIT_NAME_MAX } from '../api/eingabegrenzen';
import { bildeEinheit } from '../api/einheiten';
import { listeEinheitTypen } from '../api/einheitTypen';
import { loadEinheitVorlagen } from '../api/einheitVorlagen';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type { EinheitVorlage, EinsatzAnzeige } from '../api/types';
import { ErfassungsModal } from '../components/Erfassung';
import { Feld } from '../components/instrument';
import { pflicht } from '../components/pflichtRegel';
import { nichtGefundenInhalt } from '../components/SeitenZustand';
import { Select } from '../components/Select';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { useSprungSperre } from '../einsatz/useSprungSperre';
import AbschnittWahl from '../pages/einsatzabschnitte/AbschnittWahl';
import { einheitAusVorlagePfad, einheitDetailPfad } from '../routing/deeplinks';
import { demoGroupedOptions, SUCHTEXT_SUCHE } from '../stammdaten/demoAuswahl';
import { orderAsTree, vorlagePfad } from '../stammdaten/einheitVorlagenBaum';

/**
 * Feldsatz des Dialogs — bewusst wenige Felder (siehe `bilden`). Mit Vorlage (LLH-1049) weichen
 * Name und Typ, die die Seite „Aus Vorlage“ fragt; der Abschnitt bleibt und geht dorthin mit
 * (LLH-2410).
 */
interface BildenWerte {
  vorlage_id?: number | null;
  name: string;
  typ_id?: number | null;
  abschnitt_id?: number | null;
}

/**
 * Optionen des Feldes „Vorlage“ (LLH-1049, design.md D1): Baumfolge, Untervorlagen mit Pfad (sie
 * sind allein bildbar), Demo-Vorlagen hinten über `demoGroupedOptions`. Der Pfad steht auch als
 * `title`, weil das Demo-Label ein Element ist und Auswahl wie Tooltip sonst keinen Text hätten.
 */
function vorlagenOptionen(vorlagen: readonly EinheitVorlage[]) {
  const geordnet = orderAsTree(vorlagen).map((r) => r.vorlage);
  const pfad = new Map(geordnet.map((v) => [v.id, vorlagePfad(vorlagen, v)] as const));
  const text = (v: EinheitVorlage) => pfad.get(v.id) ?? v.name;
  return demoGroupedOptions(geordnet, text, text).map((o) =>
    'options' in o
      ? { ...o, options: o.options.map((x) => ({ ...x, title: pfad.get(x.value) })) }
      : { ...o, title: pfad.get(o.value) },
  );
}

interface EinheitBildenDialogProps {
  einsatzId: number;
  einsatz: EinsatzAnzeige;
  offen: boolean;
  onSchliessen: () => void;
  /**
   * „Untereinheit bilden“ im Arbeitsplatz (LLH-2542): die neue Einheit steht unter dieser und
   * erbt ihren Abschnitt. Ohne Vorlage, denn die Seite „Aus Vorlage“ kennt keine Obereinheit.
   */
  unter?: { einheitId: number; name: string; abschnittId: number | null } | null;
}

/**
 * „Einheit bilden“ (LLH-1029, aus `EinheitenPage` gelöst mit LLH-2542): fragt zuerst, denn ein
 * sofort geschriebener Platzhalter stünde nach einem Fehlklick in jedem Baum, jeder Zuordnungsliste
 * und jeder Stärkeaggregation. Drei Felder: Name (Pflicht), Typ und Abschnitt (LLH-2410: die
 * Einheit steht von Anfang an in ihrem Abschnitt); alles Weitere gehört in den Arbeitsplatz
 * (Feldbudget ~3, mit „Vorlage“ vier). Kein `serie`: eine Einheit zu bilden ist keine
 * Minutentakt-Erfassung. Danach öffnet der Arbeitsplatz der neuen Einheit.
 */
export default function EinheitBildenDialog({
  einsatzId,
  einsatz,
  offen,
  onSchliessen,
  unter = null,
}: EinheitBildenDialogProps) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [form] = Form.useForm<BildenWerte>();
  const sprungGesperrt = useSprungSperre(einsatzId);
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'einheiten');

  const typenQuery = useQuery({
    queryKey: globalKeys.einheitTypen(),
    queryFn: listeEinheitTypen,
    enabled: offen,
  });
  const vorlagenQuery = useQuery({
    queryKey: globalKeys.einheitVorlagenListe('aktiv'),
    queryFn: () => loadEinheitVorlagen('aktiv'),
    enabled: offen && unter == null,
  });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: offen,
  });
  const vorlagen = unter == null ? (vorlagenQuery.data ?? []) : [];
  const gewaehlteVorlage = Form.useWatch('vorlage_id', form);

  const bilden = useMutation({
    mutationFn: (werte: Omit<BildenWerte, 'vorlage_id'>) =>
      bildeEinheit(einsatzId, {
        name: werte.name.trim(),
        typ_id: werte.typ_id ?? null,
        abschnitt_id: werte.abschnitt_id ?? null,
        ...(unter ? { ueber_einheit_id: unter.einheitId } : {}),
      }),
    onSuccess: (e) => {
      qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      message.success(unter ? 'Untereinheit gebildet' : 'Einheit gebildet');
      void navigate(einheitDetailPfad(einsatzId, e.id));
    },
  });

  return (
    <ErfassungsModal<BildenWerte>
      offen={offen}
      titel={unter ? `Untereinheit von ${unter.name} bilden` : 'Einheit bilden'}
      form={form}
      laeuft={bilden.isPending}
      speicherung={bilden}
      speicherFehlerTitel="Einheit nicht gebildet"
      speicherFehlerFallback="Bilden fehlgeschlagen"
      initialValues={unter ? { abschnitt_id: unter.abschnittId } : undefined}
      onErfassen={(w) => {
        if (w.vorlage_id != null) {
          void navigate(einheitAusVorlagePfad(einsatzId, w.vorlage_id, w.abschnitt_id));
          return Promise.resolve();
        }
        return bilden.mutateAsync(w);
      }}
      erfassenText={gewaehlteVorlage != null ? 'Weiter' : 'Bilden'}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      {vorlagen.length > 0 && (
        <Feld label="Vorlage" name="vorlage_id">
          <Select<number>
            allowClear
            showSearch={SUCHTEXT_SUCHE}
            placeholder="ohne Vorlage"
            options={vorlagenOptionen(vorlagen)}
          />
        </Feld>
      )}
      {gewaehlteVorlage == null && (
        <>
          <Feld label="Name" name="name" rules={[pflicht('Name', { whitespace: true })]}>
            <Input placeholder="z. B. 2. Zug" maxLength={EINHEIT_NAME_MAX} />
          </Feld>
          <Feld label="Typ" name="typ_id">
            <Select
              allowClear
              placeholder="Typ wählen"
              notFoundContent={nichtGefundenInhalt(typenQuery, {
                allgemein: 'Einheitentypen konnten nicht geladen werden',
              })}
              options={(typenQuery.data ?? []).map((t) => ({ value: t.id, label: t.label }))}
            />
          </Feld>
        </>
      )}
      {/* Mit und ohne Vorlage (LLH-2410): ein fehlender Abschnitt lässt sich hier anlegen. */}
      <Feld label="Abschnitt" name="abschnitt_id">
        <AbschnittWahl
          einsatzId={einsatzId}
          abschnitte={abschnitteQuery}
          darfAnlegen={
            darfSchreiben &&
            !sprungGesperrt('einsatzabschnitte') &&
            darfImEinsatzSchreiben(einsatz, 'einsatzabschnitte')
          }
          placeholder="ohne Abschnitt"
        />
      </Feld>
    </ErfassungsModal>
  );
}
