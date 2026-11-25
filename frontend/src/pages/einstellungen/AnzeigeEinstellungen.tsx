import { App, AutoComplete, Form, Input, Switch } from 'antd';
import { Select } from '../../components/Select';
import { SeitenFehler, SeitenSkeleton } from '../../components/SeitenZustand';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ladeOrgEinstellungen,
  setzeFremdebenenLan,
  speichereOrgEinstellungen,
} from '../../api/orgEinstellungen';
import AdminPage from '../../components/AdminPage';
import { SeitenHinweise } from '../../components/SpeicherHinweis';
import { useAuth } from '../../auth/AuthContext';
import { globalKeys } from '../../api/queryKeys';
import {
  EINHEITEN_OPTIONEN,
  KOORDINATEN_OPTIONEN,
  ZEITDARSTELLUNG_OPTIONEN,
  ZEITDARSTELLUNG_VORGABE,
  ZEITZONEN_OPTIONEN,
} from './optionen';
import { NUR_ADMIN } from '../../components/nurAnsicht';
import { mitVorgabe } from '../../components/vorgabeText';
import {
  type FormWerteAnzeige,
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
import { Feld, Formularpaneel, Stapel } from '../../components/instrument';
import { useStammdatenHerkunft, VOM_HUB_TEXT } from '../../instanz/herkunft';
import { teilwortSuche } from '../../components/teilwortSuche';

/** Werte des eigenen Formulars „Fremdebenen“ (LLH-2131). */
interface FormWerteFremdebenen {
  fremdebenen_lan_erlaubt: boolean;
}

/**
 * Admin-Sektion `/admin/einstellungen/anzeige` — org-weite Darstellungs-Defaults + Geocoder.
 * Bearbeiten nur `system_rolle=admin`. Der PUT ist Vollersatz: der Payload wird aus geladenen Daten
 * + eigenen Feldern gemerged.
 *
 * Der Schalter „Fremdebenen dürfen das eigene Netz abrufen“ hat ein eigenes Formular mit eigenem
 * Schreibweg (LLH-2131): er gilt je Instanz und bleibt bedienbar, wenn der Hub die übrigen
 * Einstellungen liefert.
 */
export default function AnzeigeEinstellungen() {
  const { benutzer } = useAuth();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [form] = Form.useForm<FormWerteAnzeige>();
  const [lanForm] = Form.useForm<FormWerteFremdebenen>();
  const istAdmin = benutzer?.system_rolle === 'admin';
  // Org-Einstellungen vom Hub (LLH-1493): hier nur lesbar, der Hinweis nennt den Grund.
  const herkunft = useStammdatenHerkunft();
  const vomHub = herkunft.istVomHub('org_einstellungen', '');
  const darf = istAdmin && !vomHub;
  const speicherLeiste = useSpeicherLeiste();
  const stand = useAenderungsstandMerken();
  // Verlassen-Schutz (LFH-979, `frontend/AGENTS.md` „Formularseiten“).
  const schutz = useFormularVerlassenSchutz({ aktiv: darf });
  const lanStand = useAenderungsstandMerken();
  const lanSchutz = useFormularVerlassenSchutz({ aktiv: istAdmin });

  const einstellungenQuery = useQuery({
    queryKey: globalKeys.orgEinstellungen(),
    queryFn: ladeOrgEinstellungen,
  });

  const speichernMutation = useMutation({
    // Arrow-Wrapper: react-query ruft mutationFn mit (variables, context) — der Kontext darf nicht
    // als
    // 2. Argument im PUT-Wrapper landen.
    mutationFn: (felder: Parameters<typeof speichereOrgEinstellungen>[0]) =>
      speichereOrgEinstellungen(felder),
    // Kein `onError`-Toast: der Fehler steht als `<SeitenHinweise>` über dem Formular.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: globalKeys.orgEinstellungen() });
      message.success('Einstellungen gespeichert');
    },
  });

  const lanMutation = useMutation({
    mutationFn: (erlaubt: boolean) => setzeFremdebenenLan(erlaubt),
    onSuccess: (antwort) => {
      qc.setQueryData(globalKeys.orgEinstellungen(), antwort);
      message.success('Einstellung gespeichert');
    },
  });

  if (einstellungenQuery.isLoading) {
    return <SeitenSkeleton />;
  }

  if (einstellungenQuery.isError || !einstellungenQuery.data) {
    return (
      <SeitenFehler
        text="Einstellungen nicht ladbar oder kein Zugriff"
        onWiederholen={() => void einstellungenQuery.refetch()}
      />
    );
  }

  const einstellungen = einstellungenQuery.data;

  function speichern(werte: FormWerteAnzeige) {
    // Vollersatz-PUT: Basis aus geladenen Daten, Anzeige-Felder überschreiben.
    const fassung = schutz.fassung();
    speichernMutation.mutate(
      { ...zuUpdate(einstellungen), ...normalisiereAnzeige(werte) },
      {
        onSuccess: () => {
          schutz.gespeichert(fassung);
          stand.merke(werte);
        },
      },
    );
  }

  function speichernLan(werte: FormWerteFremdebenen) {
    const fassung = lanSchutz.fassung();
    lanMutation.mutate(werte.fremdebenen_lan_erlaubt, {
      onSuccess: () => {
        lanSchutz.gespeichert(fassung);
        lanStand.merke(werte);
      },
    });
  }

  const lanAusgang: FormWerteFremdebenen = {
    fremdebenen_lan_erlaubt: einstellungen.fremdebenen_lan_erlaubt === true,
  };

  return (
    <AdminPage
      titel="Anzeige-Konventionen"
      breite="schmal"
      hinweis={
        <SeitenHinweise
          fehler={speichernMutation.error ?? lanMutation.error}
          rechteFehlt={!darf}
          rechteText={vomHub ? `${VOM_HUB_TEXT}.` : NUR_ADMIN}
        />
      }
    >
      <VerlassenRueckfrage ungespeichert={schutz.ungespeichert || lanSchutz.ungespeichert} />
      {/* Der Speichern-Knopf liegt im `<form>` (sticky Leiste unten, `htmlType="submit"`), nicht
          im Kopf-Slot: nur im `<form>` sendet Enter ab. Ohne Recht steht er gesperrt da, mit
          Grund. */}
      <Form<FormWerteAnzeige>
        form={form}
        aria-label="Anzeige-Konventionen"
        layout="vertical"
        initialValues={initialAnzeige(einstellungen)}
        onValuesChange={schutz.geaendert}
        onFinish={speichern}
        disabled={!darf}
      >
        <AenderungsstandProvider
          ausgangswerte={initialAnzeige(einstellungen)}
          merkeRef={stand.merkeRef}
        >
          <Formularpaneel titel="Darstellung">
            <Feld label="Zeitzone" name="zeitzone">
              <AutoComplete
                allowClear
                options={ZEITZONEN_OPTIONEN}
                placeholder={mitVorgabe('Gerätezeit')}
                showSearch={teilwortSuche}
              />
            </Feld>
            <Feld label="Zeitdarstellung" name="zeitdarstellung">
              <Select
                allowClear
                placeholder={mitVorgabe(ZEITDARSTELLUNG_VORGABE)}
                options={ZEITDARSTELLUNG_OPTIONEN}
              />
            </Feld>
            <Feld label="Einheiten" name="einheiten">
              <Select
                allowClear
                placeholder={mitVorgabe('Metrisch')}
                options={EINHEITEN_OPTIONEN}
              />
            </Feld>
            <Feld label="Koordinatenformat" name="koordinatenformat">
              <Select
                allowClear
                placeholder={mitVorgabe('WGS84 dezimal')}
                options={KOORDINATEN_OPTIONEN}
              />
            </Feld>
          </Formularpaneel>
          <Formularpaneel titel="Ort-Vorschau">
            <Feld
              label="Geocoder-URL"
              name="geocoder_url"
              // Datenschutz-Hinweis sichtbar am Feld, nicht im Tooltip (Touch, LFH-1078). Was leer
              // gilt, nennt der Platzhalter.
              extra="Die Einsatz-Koordinate wird an diesen Dienst gesendet."
            >
              <Input placeholder={mitVorgabe('https://nominatim.openstreetmap.org')} allowClear />
            </Feld>
          </Formularpaneel>
          <div {...speicherLeiste}>
            <SpeicherKnopf loading={speichernMutation.isPending} disabled={!darf} />
          </div>
        </AenderungsstandProvider>
      </Form>
      {/* Eigenes Formular (LLH-2131): gilt je Instanz, deshalb auch unter Hub-Einstellungen
          bedienbar; nur Admins. */}
      <Form<FormWerteFremdebenen>
        form={lanForm}
        aria-label="Fremdebenen"
        layout="vertical"
        initialValues={lanAusgang}
        onValuesChange={lanSchutz.geaendert}
        onFinish={speichernLan}
        disabled={!istAdmin}
      >
        <AenderungsstandProvider ausgangswerte={lanAusgang} merkeRef={lanStand.merkeRef}>
          <Formularpaneel titel="Fremdebenen">
            <Stapel abstand="md">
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
              <div>
                <SpeicherKnopf loading={lanMutation.isPending} disabled={!istAdmin} />
              </div>
            </Stapel>
          </Formularpaneel>
        </AenderungsstandProvider>
      </Form>
    </AdminPage>
  );
}
