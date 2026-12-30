import { isNichtGeladen } from '../../api/abrufZustand';
import { App, AutoComplete, Form, Input, Switch } from 'antd';
import { Select } from '../../components/Select';
import { SeitenFehler, SeitenSkeleton } from '../../components/SeitenZustand';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ladeOrgEinstellungen,
  setzeFremdebenenLan,
  setzeGeocoder,
  speichereOrgEinstellungen,
} from '../../api/orgEinstellungen';
import AdminPage from '../../components/AdminPage';
import { SeitenHinweise } from '../../components/SpeicherHinweis';
import { useAuth } from '../../auth/AuthContext';
import { globalKeys } from '../../api/queryKeys';
import { loadPzcListen } from '../../api/pzcListen';
import {
  EINHEITEN_OPTIONEN,
  KOORDINATEN_OPTIONEN,
  pzcListenOptionen,
  pzcVorgabeName,
  ZEITDARSTELLUNG_OPTIONEN,
  ZEITDARSTELLUNG_VORGABE,
  ZEITZONEN_OPTIONEN,
} from './optionen';
import { NUR_ADMIN } from '../../components/nurAnsicht';
import { mitVorgabe } from '../../components/vorgabeText';
import {
  type FormWerteAnzeige,
  geocoderAusForm,
  initialAnzeige,
  normalisiereAnzeige,
  zuUpdate,
} from './orgEinstellungenForm';
import { useSpeicherLeiste } from '../../components/speicherLeiste';
import SpeicherKnopf from '../../components/SpeicherKnopf';
import {
  AenderungsstandProvider,
  useAenderungsstandMerken,
} from '../../components/aenderungsstand';
import VerlassenRueckfrage from '../../components/VerlassenRueckfrage';
import { useFormularVerlassenSchutz } from '../../components/useFormularVerlassenSchutz';
import { Feld, Formularpaneel } from '../../components/instrument';
import { useStammdatenHerkunft, VOM_HUB_TEXT } from '../../instanz/herkunft';
import { teilwortSuche } from '../../components/teilwortSuche';
import type { OrgEinstellungenUpdate } from '../../api/types';

/** Was ein Klick auf „Speichern“ schickt; ein fehlender Teil fällt weg. */
interface Speichern {
  allgemein?: OrgEinstellungenUpdate;
  lan?: boolean;
  /** Geocoder-URL, nur wenn geändert (`null` = Vorgabe); `undefined` = nicht schicken. */
  geocoder?: string | null;
}

/**
 * Admin-Sektion `/admin/einstellungen/anzeige` — org-weite Darstellungs-Defaults, Geocoder und
 * Fremdebenen. Bearbeiten nur `system_rolle=admin`. Der PUT ist Vollersatz: der Payload wird aus
 * geladenen Daten + eigenen Feldern gemerged.
 *
 * Eine Speichern-Leiste für die ganze Seite (`frontend/AGENTS.md` „Formularseiten“, LFH-979). Der
 * Schalter „Fremdebenen dürfen das eigene Netz abrufen“ (LLH-2131) und die Geocoder-URL (LLH-2183)
 * haben je einen eigenen Schreibweg: sie gelten je Instanz und bleiben bedienbar, wenn der Hub die
 * übrigen Einstellungen liefert. Dann sind nur die übrigen Felder gesperrt, und „Speichern“
 * schickt nur, was sich an diesen beiden geändert hat.
 */
export default function AnzeigeEinstellungen() {
  const { benutzer } = useAuth();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [form] = Form.useForm<FormWerteAnzeige>();
  const istAdmin = benutzer?.system_rolle === 'admin';
  // Org-Einstellungen vom Hub (LLH-1493): die verteilten Felder sind hier nur lesbar.
  const herkunft = useStammdatenHerkunft();
  const vomHub = herkunft.istVomHub('org_einstellungen', '');
  const darf = istAdmin && !vomHub;
  const speicherLeiste = useSpeicherLeiste();
  const stand = useAenderungsstandMerken();
  // Verlassen-Schutz (LFH-979, `frontend/AGENTS.md` „Formularseiten“).
  const schutz = useFormularVerlassenSchutz({ aktiv: istAdmin });

  const einstellungenQuery = useQuery({
    queryKey: globalKeys.orgEinstellungen(),
    queryFn: ladeOrgEinstellungen,
  });

  // PZC-Listen (LLH-2549): Fachdaten aus dem Binary; ohne sie bleibt die Auswahl leer, die Seite
  // lädt trotzdem.
  const pzcQuery = useQuery({
    queryKey: globalKeys.pzcListen(),
    queryFn: loadPzcListen,
    staleTime: Infinity,
  });

  const speichernMutation = useMutation({
    // Erst die übrigen Einstellungen, dann die lokalen Werte. Fehlt ein Teil (Hub-Einstellungen,
    // Wert unverändert), fällt sein Aufruf weg; danach wird ohnehin neu geladen.
    mutationFn: async ({ allgemein, lan, geocoder }: Speichern) => {
      if (allgemein) await speichereOrgEinstellungen(allgemein);
      if (geocoder !== undefined) await setzeGeocoder(geocoder);
      if (lan !== undefined) await setzeFremdebenenLan(lan);
    },
    // Kein `onError`-Toast: der Fehler steht als `<SeitenHinweise>` über dem Formular.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: globalKeys.orgEinstellungen() });
      message.success('Einstellungen gespeichert');
    },
  });

  if (einstellungenQuery.isLoading) {
    return <SeitenSkeleton />;
  }

  if (isNichtGeladen(einstellungenQuery) || !einstellungenQuery.data) {
    return (
      <SeitenFehler
        text="Einstellungen nicht ladbar oder kein Zugriff"
        onWiederholen={() => void einstellungenQuery.refetch()}
      />
    );
  }

  const einstellungen = einstellungenQuery.data;
  const pzcOptionen = pzcListenOptionen(pzcQuery.data?.lists);
  const pzcVorgabe = pzcVorgabeName(pzcQuery.data);

  function speichern(werte: FormWerteAnzeige) {
    const fassung = schutz.fassung();
    const lanGeaendert =
      werte.fremdebenen_lan_erlaubt !== (einstellungen.fremdebenen_lan_erlaubt === true);
    const geocoder = geocoderAusForm(werte);
    const geocoderGeaendert = geocoder !== (einstellungen.geocoder_url ?? null);
    speichernMutation.mutate(
      {
        // Vollersatz-PUT: Basis aus geladenen Daten, Anzeige-Felder überschreiben. Unter
        // Hub-Einstellungen entfällt er (409 am Server).
        allgemein: vomHub
          ? undefined
          : { ...zuUpdate(einstellungen), ...normalisiereAnzeige(werte) },
        lan: lanGeaendert ? werte.fremdebenen_lan_erlaubt : undefined,
        geocoder: geocoderGeaendert ? geocoder : undefined,
      },
      {
        onSuccess: () => {
          schutz.gespeichert(fassung);
          stand.merke(werte);
        },
      },
    );
  }

  return (
    <AdminPage
      titel="Anzeige-Konventionen"
      breite="schmal"
      hinweis={
        <SeitenHinweise
          fehler={speichernMutation.error}
          rechteFehlt={!darf}
          // Unter Hub-Einstellungen ist nicht die ganze Seite zu lesen: der Schalter für
          // Fremdebenen gilt je Instanz (LLH-2131).
          rechteMarke={istAdmin && vomHub ? VOM_HUB_TEXT : undefined}
          rechteText={!istAdmin ? NUR_ADMIN : vomHub ? 'außer Geocoder und Fremdebenen' : undefined}
        />
      }
    >
      <VerlassenRueckfrage ungespeichert={schutz.ungespeichert} />
      {/* Der Speichern-Knopf liegt im `<form>` (sticky Leiste unten, `htmlType="submit"`), nicht
          im Kopf-Slot: nur im `<form>` sendet Enter ab. Ohne Recht steht er gesperrt da, mit
          Grund. Die verteilten Felder sperrt `darf` je Feld, Schalter und Geocoder-URL (je Instanz)
          nur `istAdmin`. */}
      <Form<FormWerteAnzeige>
        form={form}
        aria-label="Anzeige-Konventionen"
        layout="vertical"
        initialValues={initialAnzeige(einstellungen)}
        onValuesChange={schutz.geaendert}
        onFinish={speichern}
        disabled={!istAdmin}
      >
        <AenderungsstandProvider
          ausgangswerte={initialAnzeige(einstellungen)}
          merkeRef={stand.merkeRef}
        >
          <Formularpaneel titel="Darstellung">
            <Feld label="Zeitzone" name="zeitzone">
              <AutoComplete
                allowClear
                disabled={!darf}
                options={ZEITZONEN_OPTIONEN}
                placeholder={mitVorgabe('Gerätezeit')}
                showSearch={teilwortSuche}
              />
            </Feld>
            <Feld label="Zeitdarstellung" name="zeitdarstellung">
              <Select
                allowClear
                disabled={!darf}
                placeholder={mitVorgabe(ZEITDARSTELLUNG_VORGABE)}
                options={ZEITDARSTELLUNG_OPTIONEN}
              />
            </Feld>
            <Feld label="Einheiten" name="einheiten">
              <Select
                allowClear
                disabled={!darf}
                placeholder={mitVorgabe('Metrisch')}
                options={EINHEITEN_OPTIONEN}
              />
            </Feld>
            <Feld label="Koordinatenformat" name="koordinatenformat">
              <Select
                allowClear
                disabled={!darf}
                placeholder={mitVorgabe('WGS84 dezimal')}
                options={KOORDINATEN_OPTIONEN}
              />
            </Feld>
          </Formularpaneel>
          <Formularpaneel titel="Patientenanmeldung">
            <Feld label="PZC-Liste" name="pzc_liste">
              <Select
                allowClear
                disabled={!darf}
                loading={pzcQuery.isLoading}
                placeholder={pzcVorgabe ? mitVorgabe(pzcVorgabe) : undefined}
                options={pzcOptionen}
              />
            </Feld>
          </Formularpaneel>
          <Formularpaneel titel="Ort-Vorschau">
            <Feld
              label="Geocoder-URL"
              name="geocoder_url"
              // Dieselbe Regel wie am Server (`ist_gueltige_geocoder_url`): sonst speicherte
              // „Speichern“ die übrigen Felder und scheiterte erst danach an der URL (LLH-2183).
              rules={[
                {
                  validator: (_, wert?: string) =>
                    !wert?.trim() || /^https?:\/\/.{3,}/.test(wert.trim())
                      ? Promise.resolve()
                      : Promise.reject(new Error('Nur http:// oder https://')),
                },
              ]}
              // Datenschutz-Hinweis sichtbar am Feld, nicht im Tooltip (Touch, LFH-1078). Was leer
              // gilt, nennt der Platzhalter.
              extra="Die Einsatz-Koordinate wird an diesen Dienst gesendet. Gilt nur für diese Instanz."
            >
              <Input
                // Gilt je Instanz (LLH-2183): auch unter Hub-Einstellungen bedienbar.
                disabled={!istAdmin}
                placeholder={mitVorgabe('https://nominatim.openstreetmap.org')}
                allowClear
              />
            </Feld>
          </Formularpaneel>
          <Formularpaneel titel="Fremdebenen">
            <Feld
              label="Fremdebenen dürfen das eigene Netz abrufen"
              name="fremdebenen_lan_erlaubt"
              valuePropName="checked"
              // Die Folge steht am Feld (Touch, LFH-1078): ohne Schalter ruft eine Ebene nur
              // öffentliche Ziele ab.
              extra="Eine Ebene aus einer URL darf dann einen Server im lokalen Netz abrufen, etwa der Wache. Loopback und Link-Local bleiben gesperrt. Steht im Zugangsprotokoll. Gilt nur für diese Instanz."
            >
              <Switch />
            </Feld>
          </Formularpaneel>
          <div {...speicherLeiste}>
            <SpeicherKnopf loading={speichernMutation.isPending} disabled={!istAdmin} />
          </div>
        </AenderungsstandProvider>
      </Form>
    </AdminPage>
  );
}
