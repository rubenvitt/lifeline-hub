import { useEffect, useId, useState } from 'react';
import { Alert, App, Button, Form, Modal, Switch } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { QRCodeSVG } from 'qrcode.react';
import { IconKreuz, IconPersonPlus, IconStift, IconTelefon, IconUhr } from '../../icons';
import {
  Augenbraue,
  Feld,
  Formularpaneel,
  Knopfreihe,
  Marke,
  MetaZeile,
  monoStil,
  Paneel,
  Stapel,
  Textstufe,
  useRollen,
} from '../../components/instrument';
import { Liste, ListenEintrag, ListenEintragMeta } from '../../components/Liste';
import type { WeitereAktionen } from '../../components/Datensicht';
import { ZeilenMenueAusloeser } from '../../components/ZeilenMenueAusloeser';
import { useZeilenMenueKontext } from '../../components/useDatensatzKontextMenue';
import { Select } from '../../components/Select';
import KopierbarerText from '../../components/KopierbarerText';
import { ErfassungsModal } from '../../components/Erfassung';
import { SeitenFehler, SeitenSkeleton } from '../../components/SeitenZustand';
import { SeitenHinweise, SpeicherFehler } from '../../components/SpeicherHinweis';
import Druckkopf from '../../components/druck/Druckkopf';
import DruckKnopf from '../../components/druck/DruckKnopf';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { ZeitpunktEingabe } from '../../anzeige/ZeitpunktEingabe';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { relativ } from '../../anzeige/dauer';
import { pflicht } from '../../components/pflichtRegel';
import {
  confirmHelfer,
  createHelferEinladung,
  extendHelfer,
  loadHelfer,
  rejectHelfer,
  removeAllHelfer,
  removeHelfer,
  revokeHelferEinladung,
  setSelbstanmeldung,
} from '../../api/helfer';
import { listeEinsatzPersonal } from '../../api/einsatzPersonal';
import { einsatzKeys } from '../../api/queryKeys';
import type {
  EinsatzAnzeige,
  HelferAnzeige,
  HelferEinladungAnzeige,
  HelferUebersicht,
} from '../../api/types';
import { helferAdresse } from '../../routing/deeplinks';
import { verbindungsVerweis } from '../../components/verbindungen';
import { darfZielmodulSchreiben, istSpiegel } from '../../einsatz/schreibrecht';
import { useModulFreigaben } from '../../einsatz/useSprungSperre';
import { positionsAlter } from '../lagekarte/positionsAlter';
import { codeGruppiert, endeFehler, verlaengernVorbelegung } from './geraeteKern';
import {
  alleBestaetigenKoerper,
  EINLADUNG_DAUER_OPTIONEN,
  EINLADUNG_VORGABE_MINUTEN,
  GRUPPEN_TITEL,
  HELFER_GRUPPEN,
  helferGruppe,
  sortHelfer,
  teileAlleBestaetigen,
  zielModul,
  zielText,
  type HelferGruppe,
} from './helferKern';
import HelferBestaetigenDialog from './HelferBestaetigenDialog';
import './helferEinladungPrint.css';
import { serverJetzt } from '../../offline/serveruhr';
import { EINSATZ_ROLLE } from '../../einsatz/rollenVokabular';

/** Anker des Bereichs; der Hinweis im Einsatzkopf springt hierher (`einsatzHelferPfad`). */
export const HELFER_ANKER = 'helfer';

interface EinladenWerte {
  dauer: number;
}

interface VerlaengernWerte {
  ende: Dayjs | null;
}

/** Rückfrage vor einer neuen Einladung, solange eine gültige besteht. */
const NEUE_EINLADUNG_FRAGE =
  'Neue Einladung anlegen? Gedruckte QR-Codes der bisherigen Einladung werden ungültig.';

interface Props {
  einsatzId: number;
  einsatz: EinsatzAnzeige;
  /** Einladen, Bestätigen und Abmelden: Einsatzleitung am aktiven, selbst geführten Einsatz. */
  darf: boolean;
}

/**
 * Ergebnis von „Alle bestätigen“: wie viele bestätigt sind und wer nicht (abgelehnt oder wegen
 * gleichnamiger Kraft übersprungen). Die Meldung zählt davon, wer noch wartet.
 */
interface AlleBestaetigt {
  bestaetigt: number;
  nicht: readonly number[];
}

/**
 * Bereich „Helfer“ der Geräte-Sektion (Helfer-App, Spec
 * `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`, „Oberfläche“).
 *
 * „Helfer einladen“ gibt einen Code aus, der als QR (`https://<server>/helfer#<CODE>`) und Text
 * einmal im Dialog steht und dort als Blatt „Helfer anmelden“ gedruckt werden kann; danach zeigt
 * die Liste nur noch die Gültigkeit (der Server speichert den Code nicht im Klartext). Wer den
 * Code einlöst, wartet, bis die Leitung ihn bestätigt (Kraft, Ziel, Ortungsgerät;
 * `HelferBestaetigenDialog`) oder ablehnt.
 *
 * Live über das Ereignis `helfer` (nur an die Einsatzleitung). Die Freigabe der Personenortung
 * (`person_tracking_allowed`) steht in der Helfer-Übersicht selbst, nicht in den Org-Einstellungen.
 *
 * Selbstanmeldung aus der App (Helfergerät, ADR-0153, LLH-2393) als Schalter; „Alle bestätigen“
 * nimmt jede wartende Person mit den Vorgaben des Servers als Kraft auf, außer bei gleichnamiger
 * Kraft im Einsatz (`teileAlleBestaetigen`): die wartet weiter. Am Spiegel entscheidet
 * die führende Gegenstelle (`led_by`): keine Handlung, wartende Zeilen „wartet am ELW“; kann die
 * Heimat nicht vermitteln (`relay_supported`), steht nur „nur vor Ort per QR“ da.
 */
export default function EinsatzHelfer({ einsatzId, einsatz, darf: darfRecht }: Props) {
  // Am Spiegel entscheidet die führende Gegenstelle; `darf` ist dort ohnehin falsch
  // (`darfLeitungsaktion`), die Prüfung hier hält es für die Zeilen fest.
  const spiegel = istSpiegel(einsatz);
  const darf = darfRecht && !spiegel;
  /*
   * „Alle bestätigen“ nimmt jede Person als Kraft auf: der Server fordert dazu das Schreibrecht
   * in Personal und für den Platz am Ziel das in Einheiten bzw. Fahrzeugen (LLH-2525, `helfer.rs`
   * `bestaetigen`). Ohne Personal fehlt der Knopf; wessen Ziel das Recht fehlt, wartet weiter
   * und geht durch den Dialog. Ein Fahrzeug kann zu einer Einheit gehören, dann fordert der
   * Server auch Einheiten; die Liste kennt die Einheit nicht, also verlangt sie hier beides, und
   * nur der Dialog (der das Fahrzeug lädt) lässt es ohne Einheiten zu.
   */
  const freigaben = useModulFreigaben(einsatzId);
  const darfAlleBestaetigen = darf && darfZielmodulSchreiben(einsatz, 'personal', freigaben);
  const zielErlaubt = (h: HelferAnzeige) => {
    const platz = zielModul(h.target);
    if (platz == null) return true;
    if (!darfZielmodulSchreiben(einsatz, platz, freigaben)) return false;
    return platz !== 'fahrzeuge' || darfZielmodulSchreiben(einsatz, 'einheiten', freigaben);
  };
  const qc = useQueryClient();
  const { message, modal } = App.useApp();
  const { token, rollen } = useRollen();
  const { konventionen: konv } = useAnzeigeKonventionen();

  const [einladenOffen, setEinladenOffen] = useState(false);
  const [neueEinladung, setNeueEinladung] = useState<HelferEinladungAnzeige | null>(null);
  const [bestaetigenFuer, setBestaetigenFuer] = useState<HelferAnzeige | null>(null);
  const [entfernenFuer, setEntfernenFuer] = useState<HelferAnzeige | null>(null);
  const [verlaengernFuer, setVerlaengernFuer] = useState<HelferAnzeige | null>(null);
  const [alleAbmelden, setAlleAbmelden] = useState(false);
  const schalterId = useId();

  const helferQ = useQuery({
    queryKey: einsatzKeys.helfer(einsatzId),
    queryFn: () => loadHelfer(einsatzId),
  });
  const [einladenForm] = Form.useForm<EinladenWerte>();
  const [verlaengernForm] = Form.useForm<VerlaengernWerte>();

  // Sprung aus dem Hinweis im Einsatzkopf: der Bereich steht unter Gerätekopplung und Anbindungen.
  const geladen = helferQ.data != null;
  useEffect(() => {
    if (!geladen || window.location.hash !== `#${HELFER_ANKER}`) return;
    document.getElementById(HELFER_ANKER)?.scrollIntoView?.({ block: 'start' });
  }, [geladen]);

  /** Übernimmt einen geänderten Helfer in die geladene Übersicht. */
  const uebernimm = (h: HelferAnzeige) =>
    qc.setQueryData<HelferUebersicht>(einsatzKeys.helfer(einsatzId), (alt) =>
      alt
        ? {
            ...alt,
            helpers: alt.helpers.some((x) => x.id === h.id)
              ? alt.helpers.map((x) => (x.id === h.id ? h : x))
              : [...alt.helpers, h],
          }
        : alt,
    );
  const neuLaden = () => qc.invalidateQueries({ queryKey: einsatzKeys.helfer(einsatzId) });

  const einladen = useMutation({
    mutationFn: (minuten: number) => createHelferEinladung(einsatzId, minuten),
    onSuccess: (e) => {
      setNeueEinladung(e);
      void neuLaden();
    },
  });
  const einladungWiderrufen = useMutation({
    mutationFn: (id: number) => revokeHelferEinladung(einsatzId, id),
    onSuccess: () => {
      message.success('Einladung widerrufen');
      void neuLaden();
    },
  });
  const ablehnen = useMutation({
    mutationFn: (h: HelferAnzeige) => rejectHelfer(einsatzId, h.id),
    onSuccess: (h) => {
      uebernimm(h);
      message.success(`${h.display_name} abgelehnt`);
    },
  });
  const entfernen = useMutation({
    mutationFn: (h: HelferAnzeige) => removeHelfer(einsatzId, h.id),
    onSuccess: (h) => {
      uebernimm(h);
      setEntfernenFuer(null);
      message.success(`${h.display_name} abgemeldet`);
    },
  });
  const alleEntfernen = useMutation({
    mutationFn: () => removeAllHelfer(einsatzId),
    onSuccess: (u) => {
      qc.setQueryData(einsatzKeys.helfer(einsatzId), u);
      setAlleAbmelden(false);
      message.success('Alle Helfer abgemeldet');
    },
  });
  const selbstanmeldung = useMutation({
    mutationFn: (open: boolean) => setSelbstanmeldung(einsatzId, open),
    onSuccess: (_, open) =>
      qc.setQueryData<HelferUebersicht>(einsatzKeys.helfer(einsatzId), (alt) =>
        alt ? { ...alt, enrollment_open: open } : alt,
      ),
  });
  // Nacheinander, damit „Ein Ortungsgerät je Ziel“ der Reihe nach entscheidet; eine Ablehnung
  // (409 belegt oder Ziel geändert, 422) lässt genau diese Person warten. Wer so heißt wie eine
  // Kraft des Einsatzes, wartet ebenfalls (Dialog, sonst stünde sie doppelt im Einsatz).
  const alleBestaetigen = useMutation({
    mutationFn: async (v: {
      wartende: readonly HelferAnzeige[];
      uebersicht: HelferUebersicht;
    }): Promise<AlleBestaetigt> => {
      const kraefte = await qc.fetchQuery({
        queryKey: einsatzKeys.personal(einsatzId),
        queryFn: () => listeEinsatzPersonal(einsatzId),
        staleTime: 0,
      });
      const ohneZielrecht = v.wartende.filter((h) => !zielErlaubt(h));
      const { senden, namensgleich } = teileAlleBestaetigen(
        v.wartende.filter(zielErlaubt),
        kraefte,
      );
      return senden.reduce<Promise<AlleBestaetigt>>(
        (bisher, h) =>
          bisher.then((stand) =>
            confirmHelfer(einsatzId, h.id, alleBestaetigenKoerper(h, v.uebersicht)).then(
              () => ({ ...stand, bestaetigt: stand.bestaetigt + 1 }),
              () => ({ ...stand, nicht: [...stand.nicht, h.id] }),
            ),
          ),
        Promise.resolve({
          bestaetigt: 0,
          nicht: [...ohneZielrecht, ...namensgleich].map((h) => h.id),
        }),
      );
    },
    onSuccess: (e) => {
      if (e.nicht.length === 0) message.success(`${e.bestaetigt} bestätigt`);
    },
    onSettled: () => {
      void neuLaden();
      // Aufgenommene Kräfte stehen jetzt im Einsatz.
      void qc.invalidateQueries({ queryKey: einsatzKeys.personal(einsatzId) });
    },
  });
  const verlaengern = useMutation({
    mutationFn: (v: { h: HelferAnzeige; ende: Dayjs }) =>
      extendHelfer(einsatzId, v.h.id, alsBackendZeit(v.ende)),
    onSuccess: (h) => {
      uebernimm(h);
      message.success(`${h.display_name} verlängert`);
    },
  });

  const liste = sortHelfer(helferQ.data?.helpers ?? []);

  const oeffneBestaetigen = (h: HelferAnzeige) => setBestaetigenFuer(h);

  const menueLaeuft = verlaengern.isPending || entfernen.isPending;
  const helferMenue: WeitereAktionen<HelferAnzeige> | undefined = darf
    ? {
        eintraege: (h) =>
          h.state === 'aktiv'
            ? [
                { key: 'aendern', icon: <IconStift />, label: 'Ändern …' },
                { key: 'verlaengern', icon: <IconUhr />, label: 'Verlängern …' },
                { key: 'entfernen', icon: <IconKreuz />, label: 'Entfernen …', gefahr: true },
              ]
            : [],
        zugaenglicherName: (h) => `Aktionen zu Helfer ${h.display_name}`,
        laeuft: () => menueLaeuft,
        onWahl: (key, h) => {
          if (key === 'aendern') oeffneBestaetigen(h);
          else if (key === 'verlaengern') {
            verlaengern.reset();
            setVerlaengernFuer(h);
          } else if (key === 'entfernen') {
            entfernen.reset();
            setEntfernenFuer(h);
          }
        },
      }
    : undefined;
  const kontext = useZeilenMenueKontext(helferMenue, {
    finde: (id) => helferQ.data?.helpers.find((h) => h.id === id),
    schluessel: (h) => h.id,
  });

  if (helferQ.isLoading) return <SeitenSkeleton />;
  // Ohne Daten ist der Fehler die Seite; mit Daten bleibt der letzte Stand stehen und ein
  // Hinweis nennt den gescheiterten Neuabruf (Live-Abgleich, jeder Netzaussetzer löste sonst aus).
  if (!helferQ.data) {
    return (
      <SeitenFehler
        text="Helfer nicht ladbar"
        ursache={helferQ.error}
        onWiederholen={() => void helferQ.refetch()}
      />
    );
  }

  const { invitation, led_by: fuehrendeStelle, relay_supported: vermittelbar } = helferQ.data;
  // Review-Zugang (ADR-0158): die Einladung hält der Server; die Routen dafür sind 409.
  const reviewZugang = invitation?.review_access === true;

  // Am Spiegel ohne Vermittlung kommt kein Helfer über die Heimat herein: nur der Hinweis.
  if (spiegel && !vermittelbar) {
    return (
      <section id={HELFER_ANKER} aria-label="Helfer">
        <Paneel
          titel="Helfer"
          aktion={<Marke>nur vor Ort per QR</Marke>}
          style={{ marginBlockEnd: token.margin }}
        />
      </section>
    );
  }

  const laufende = liste.filter((h) => helferGruppe(h.state) !== 'beendet');
  // Von „Alle bestätigen“ nicht Bestätigte, die noch warten; ein neu Wartender zählt nicht.
  const nichtBestaetigt = new Set(alleBestaetigen.data?.nicht ?? []);
  const nochNichtBestaetigt = liste.filter(
    (h) => h.state === 'unbestaetigt' && nichtBestaetigt.has(h.id),
  ).length;
  // Serveruhr (LLH-2417): `last_position_at` ist ein Serverzeitpunkt.
  const jetzt = serverJetzt().toDate();

  const zustandZeile = (h: HelferAnzeige) => {
    const gruppe = helferGruppe(h.state);
    const alter = positionsAlter(h.last_position_at, jetzt);
    return (
      <MetaZeile>
        <MetaZeile.Teil>
          {gruppe !== 'wartet'
            ? zielText(h.target)
            : h.target
              ? `Wunschziel ${h.target.name}`
              : 'ohne Wunschziel'}
        </MetaZeile.Teil>
        <MetaZeile.Teil>
          {gruppe === 'wartet' && h.wants_tracking ? 'möchte geortet werden' : null}
        </MetaZeile.Teil>
        <MetaZeile.Teil>
          {gruppe === 'wartet' && h.person_requested ? 'möchte als Person geortet werden' : null}
          {gruppe !== 'wartet' && h.is_tracker ? 'Ortungsgerät' : null}
        </MetaZeile.Teil>
        <MetaZeile.Teil>{h.person ? `Person ${h.person.name}` : null}</MetaZeile.Teil>
        <MetaZeile.Teil>
          {gruppe === 'angemeldet'
            ? h.paused
              ? 'pausiert'
              : alter
                ? `Position ${relativ(alter.minuten, 'vor')}`
                : 'noch keine Position'
            : null}
        </MetaZeile.Teil>
        <MetaZeile.Teil>
          {gruppe === 'wartet' ? (
            <>
              {'seit '}
              <MetaZeile.Zahl>{zeitKurz(h.created_at, konv)}</MetaZeile.Zahl>
            </>
          ) : gruppe === 'angemeldet' ? (
            <>
              {'bis '}
              <MetaZeile.Zahl>{zeitKurz(h.expires_at, konv)}</MetaZeile.Zahl>
            </>
          ) : h.state === 'abgelehnt' ? (
            'abgelehnt'
          ) : (
            'beendet'
          )}
        </MetaZeile.Teil>
      </MetaZeile>
    );
  };

  const aktionen = (h: HelferAnzeige) => {
    if (spiegel && h.state === 'unbestaetigt') {
      return [
        <Textstufe key="elw" stufe="textKlein" ton="gedaempft">
          wartet am ELW
        </Textstufe>,
      ];
    }
    if (!darf) return undefined;
    if (h.state === 'unbestaetigt') {
      return [
        <Button
          key="bestaetigen"
          type="primary"
          disabled={alleBestaetigen.isPending}
          onClick={() => oeffneBestaetigen(h)}
        >
          Bestätigen …
        </Button>,
        <Button
          key="ablehnen"
          danger
          disabled={alleBestaetigen.isPending}
          loading={ablehnen.isPending && ablehnen.variables?.id === h.id}
          onClick={() => ablehnen.mutate(h)}
        >
          Ablehnen
        </Button>,
      ];
    }
    if (h.state === 'aktiv' && helferMenue) {
      return [<ZeilenMenueAusloeser key="aktionen" menue={helferMenue} zeile={h} />];
    }
    return undefined;
  };

  /** Name, beim Wartenden das Telefon; Marken für Vermittlung und aufgenommene Kraft. */
  const titel = (h: HelferAnzeige) => {
    const wartet = h.state === 'unbestaetigt';
    const telefon = wartet && h.phone ? verbindungsVerweis('mobil', h.phone) : null;
    return (
      <Stapel als="span" richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
        <span data-lfh="helfer-name">{h.display_name}</span>
        {telefon && (
          <a
            href={telefon}
            aria-label={`${h.display_name} anrufen`}
            style={{ display: 'inline-flex' }}
          >
            <IconTelefon />
          </a>
        )}
        {h.relayed_by && <Marke>{`über ${h.relayed_by} (Hub)`}</Marke>}
        {h.state === 'aktiv' && h.person && <Marke>Kraft</Marke>}
      </Stapel>
    );
  };

  const gruppe = (g: HelferGruppe) => {
    const eintraege = liste.filter((h) => helferGruppe(h.state) === g);
    if (eintraege.length === 0) return null;
    const uebersicht = helferQ.data;
    return (
      <div key={g} data-lfh={`helfer-gruppe-${g}`}>
        <Stapel richtung="zeile" abstand="sm" ausrichten="mitte">
          <Augenbraue als="h3">{GRUPPEN_TITEL[g]}</Augenbraue>
          <Textstufe stufe="monoFein" ton="schwach">
            {eintraege.length}
          </Textstufe>
          {g === 'wartet' && darfAlleBestaetigen && eintraege.length >= 2 && uebersicht && (
            <Button
              style={{ marginInlineStart: 'auto' }}
              loading={alleBestaetigen.isPending}
              disabled={ablehnen.isPending}
              onClick={() => alleBestaetigen.mutate({ wartende: eintraege, uebersicht })}
            >
              Alle bestätigen
            </Button>
          )}
        </Stapel>
        <Liste<HelferAnzeige>
          // Ohne `unterEbene`: eine Einstellungsliste, keine eigenständigen Gegenstände (LFH-826).
          bordered
          dataSource={eintraege}
          rowKey={(h) => h.id}
          renderItem={(h) => (
            <div
              data-lfh="helfer-eintrag"
              {...(helferMenue && h.state === 'aktiv' ? kontext.ausloeser(h) : {})}
            >
              <ListenEintrag actions={aktionen(h)}>
                <ListenEintragMeta
                  title={titel(h)}
                  description={
                    <Stapel abstand="xxs">
                      {g === 'wartet' && h.qualifications.length > 0 && (
                        <MetaZeile aria-label="Qualifikationen">
                          {h.qualifications.map((q, i) => (
                            <MetaZeile.Teil key={i}>{q}</MetaZeile.Teil>
                          ))}
                        </MetaZeile>
                      )}
                      <div data-lfh="helfer-zustand">{zustandZeile(h)}</div>
                    </Stapel>
                  }
                />
              </ListenEintrag>
            </div>
          )}
        />
      </div>
    );
  };

  const einladungsAdresse = neueEinladung?.code
    ? (neueEinladung.url ?? helferAdresse(window.location.origin, neueEinladung.code))
    : null;

  return (
    <section id={HELFER_ANKER} aria-label="Helfer">
      <Formularpaneel
        titel="Helfer"
        dataUpdatedAt={helferQ.dataUpdatedAt}
        aktion={
          spiegel
            ? fuehrendeStelle && <Marke>{`entscheidet ${fuehrendeStelle}`}</Marke>
            : darf &&
              !reviewZugang && (
                <Button
                  type="primary"
                  icon={<IconPersonPlus />}
                  onClick={() => {
                    einladen.reset();
                    if (!invitation) {
                      setEinladenOffen(true);
                      return;
                    }
                    modal.confirm({
                      title: NEUE_EINLADUNG_FRAGE,
                      okText: 'Neue Einladung',
                      cancelText: 'Abbrechen',
                      onOk: () => setEinladenOffen(true),
                    });
                  }}
                >
                  Helfer einladen
                </Button>
              )
        }
      >
        <Stapel abstand="md">
          <SeitenHinweise
            fehler={helferQ.isError ? helferQ.error : null}
            fehlerTitel="Helfer nicht aktualisiert — letzter Stand"
            fehlerFallback="Aktualisieren fehlgeschlagen"
          />
          {!spiegel && (
            <Stapel richtung="zeile" abstand="xl" ausrichten="mitte" umbruch>
              <Stapel richtung="zeile" abstand="sm" ausrichten="mitte">
                <Switch
                  id={schalterId}
                  checked={helferQ.data.enrollment_open}
                  disabled={!darf}
                  loading={selbstanmeldung.isPending}
                  onChange={(an) => selbstanmeldung.mutate(an)}
                />
                <Textstufe als="label" htmlFor={schalterId}>
                  Selbstanmeldung aus der App
                </Textstufe>
              </Stapel>
              {!reviewZugang && (
                <div data-lfh="helfer-einladung">
                  {invitation ? (
                    <Stapel richtung="zeile" abstand="md" ausrichten="mitte" umbruch>
                      <Textstufe>
                        {'Einladung gültig bis '}
                        <span style={monoStil('mono')}>
                          {zeitKurz(invitation.expires_at, konv)}
                        </span>
                      </Textstufe>
                      {darf && (
                        <Button
                          loading={einladungWiderrufen.isPending}
                          onClick={() => einladungWiderrufen.mutate(invitation.id)}
                        >
                          Einladung widerrufen
                        </Button>
                      )}
                    </Stapel>
                  ) : (
                    <Textstufe ton="gedaempft">Keine gültige Einladung</Textstufe>
                  )}
                </div>
              )}
            </Stapel>
          )}
          {reviewZugang && (
            <div data-lfh="helfer-review-zugang" data-testid="helfer-review-zugang">
              <Alert
                type="info"
                showIcon
                title="Review-Zugang"
                description={
                  <>
                    {'Diese Einladung verwaltet der Server; sie läuft nicht ab, und wer sich darüber anmeldet, wird ohne ' +
                      EINSATZ_ROLLE.einsatzleitung.name +
                      ' bestätigt. Abschalten: den Schalter '}
                    <span style={monoStil('mono')}>LIFELINE_REVIEW_ZUGANG_CODE</span>
                    {' entfernen und neu starten.'}
                  </>
                }
              />
            </div>
          )}
          <SpeicherFehler fehler={selbstanmeldung.error} titel="Nicht umgeschaltet" />
          <SpeicherFehler fehler={einladungWiderrufen.error} titel="Nicht widerrufen" />
          <SpeicherFehler fehler={alleBestaetigen.error} titel="Nicht bestätigt" />
          {/* Bis zum nächsten „Alle bestätigen“, solange einer der Nicht-Bestätigten wartet. */}
          {nochNichtBestaetigt > 0 && (
            <Alert
              type="warning"
              showIcon
              title={
                <span data-testid="helfer-nicht-bestaetigt">
                  <span style={monoStil('mono')}>{nochNichtBestaetigt}</span>
                  {' nicht bestätigt'}
                </span>
              }
            />
          )}
          {liste.length === 0 ? (
            <Textstufe ton="gedaempft">Noch kein Helfer angemeldet</Textstufe>
          ) : (
            HELFER_GRUPPEN.map(gruppe)
          )}
          <SpeicherFehler fehler={ablehnen.error} titel="Nicht abgelehnt" />
          {darf && laufende.length > 0 && (
            <Knopfreihe>
              <Button
                danger
                onClick={() => {
                  alleEntfernen.reset();
                  setAlleAbmelden(true);
                }}
              >
                Alle Helfer abmelden …
              </Button>
            </Knopfreihe>
          )}
        </Stapel>
        {kontext.menue}
      </Formularpaneel>

      <ErfassungsModal<EinladenWerte>
        offen={einladenOffen}
        titel="Helfer einladen"
        form={einladenForm}
        initialValues={{ dauer: EINLADUNG_VORGABE_MINUTEN }}
        erfassenText="Einladen"
        laeuft={einladen.isPending}
        onErfassen={(w) => einladen.mutateAsync(w.dauer)}
        onFertig={() => setEinladenOffen(false)}
        onAbbrechen={() => {
          einladen.reset();
          setEinladenOffen(false);
        }}
      >
        <Feld
          label="Gültigkeit"
          name="dauer"
          abstand="ohne"
          rules={[pflicht('Gültigkeit')]}
          extra="Eine neue Einladung ersetzt die alte; angemeldete Helfer bleiben."
        >
          <Select<number> options={[...EINLADUNG_DAUER_OPTIONEN]} />
        </Feld>
        <SpeicherFehler fehler={einladen.error} titel="Nicht eingeladen" />
      </ErfassungsModal>

      <Modal
        open={neueEinladung != null}
        title="Helfer anmelden"
        footer={
          <Knopfreihe fuss>
            <DruckKnopf />
            <Button type="primary" onClick={() => setNeueEinladung(null)}>
              Fertig
            </Button>
          </Knopfreihe>
        }
        // Der Code steht nur jetzt da: weder Escape noch ein Klick daneben schließt den Dialog.
        keyboard={false}
        mask={{ closable: false }}
        onCancel={() => setNeueEinladung(null)}
        destroyOnHidden
      >
        {neueEinladung?.code && einladungsAdresse && (
          // Druckwurzel (Druck-Regeln, `frontend/src/druck/AGENTS.md`): nur solange der Code
          // bekannt ist, also nur in diesem Dialog. Das Blatt „Helfer anmelden“ ist sein Inhalt.
          <div
            data-lfh="druckwurzel"
            className="helfer-einladung-print-root"
            data-testid="helfer-einladung"
          >
            <Druckkopf
              dokumentart="Helfer anmelden"
              einsatz={einsatz}
              sichtbarkeit="druck"
              zeilen={[{ etikett: 'Gültig bis', wert: zeitKurz(neueEinladung.expires_at, konv) }]}
            />
            <Stapel abstand="sm">
              <Textstufe als="p">
                {`Gültig bis ${zeitKurz(neueEinladung.expires_at, konv)}, für beliebig viele Helfer. Der Code steht nur jetzt da.`}
              </Textstufe>
              <div
                style={{
                  // Wie bei der Gerätekopplung: Grund und Ruhezone trägt das SVG selbst.
                  background: rollen.flaeche,
                  width: 'fit-content',
                }}
              >
                <QRCodeSVG value={einladungsAdresse} size={200} marginSize={4} />
              </div>
              <KopierbarerText text={neueEinladung.code} bezeichnung="Helfer-Code">
                <span
                  data-lfh="helfer-code"
                  style={{ ...monoStil('datenwertKlein'), letterSpacing: '0.1em' }}
                >
                  {codeGruppiert(neueEinladung.code)}
                </span>
              </KopierbarerText>
              <Textstufe ton="gedaempft">
                <span data-schrift="kennung">{einladungsAdresse}</span>
              </Textstufe>
              <ol
                data-lfh="helfer-schritte"
                style={{ margin: 0, paddingInlineStart: token.paddingLG }}
              >
                <li>
                  App „Lifeline Helfer“ installieren. Ohne App führt der QR-Code zu den Links für
                  iPhone (TestFlight) und Android.
                </li>
                <li>QR-Code mit der Kamera scannen oder den Code in der App eingeben.</li>
                <li>
                  Namen eingeben, Einheit oder Fahrzeug wählen und warten, bis die{' '}
                  {EINSATZ_ROLLE.einsatzleitung.name} bestätigt.
                </li>
              </ol>
            </Stapel>
          </div>
        )}
      </Modal>

      <HelferBestaetigenDialog
        einsatzId={einsatzId}
        einsatz={einsatz}
        helfer={bestaetigenFuer}
        onSchliessen={() => setBestaetigenFuer(null)}
      />

      <ErfassungsModal<VerlaengernWerte>
        offen={verlaengernFuer != null}
        titel={verlaengernFuer ? `Verlängern — ${verlaengernFuer.display_name}` : 'Verlängern'}
        form={verlaengernForm}
        initialValues={{ ende: verlaengernVorbelegung() }}
        erfassenText="Verlängern"
        laeuft={verlaengern.isPending}
        onErfassen={(w) => {
          const h = verlaengernFuer;
          if (!h || !w.ende) return Promise.reject(new Error('Ende angeben'));
          return verlaengern.mutateAsync({ h, ende: w.ende });
        }}
        onFertig={() => setVerlaengernFuer(null)}
        onAbbrechen={() => setVerlaengernFuer(null)}
      >
        <Feld
          label="Neues Ende"
          name="ende"
          abstand="ohne"
          rules={[
            {
              validator: (_, wert: Dayjs | null) => {
                const fehler = endeFehler(wert);
                return fehler ? Promise.reject(new Error(fehler)) : Promise.resolve();
              },
            },
          ]}
        >
          <ZeitpunktEingabe art="frist" style={{ width: '100%' }} />
        </Feld>
        <SpeicherFehler fehler={verlaengern.error} titel="Nicht verlängert" />
      </ErfassungsModal>

      <Modal
        open={entfernenFuer != null}
        title={entfernenFuer ? `${entfernenFuer.display_name} entfernen?` : 'Entfernen?'}
        okText="Entfernen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: entfernen.isPending }}
        onOk={() => entfernenFuer && entfernen.mutate(entfernenFuer)}
        onCancel={() => setEntfernenFuer(null)}
        destroyOnHidden
      >
        <p>Das Gerät meldet sich sofort ab; eine geortete Person verliert ihre Position.</p>
        <SpeicherFehler fehler={entfernen.error} titel="Nicht entfernt" />
      </Modal>

      <Modal
        open={alleAbmelden}
        title="Alle Helfer abmelden?"
        okText="Alle abmelden"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: alleEntfernen.isPending }}
        onOk={() => alleEntfernen.mutate()}
        onCancel={() => setAlleAbmelden(false)}
        destroyOnHidden
      >
        <p>
          {`${laufende.length} Helfer verlieren sofort den Zugang; geortete Personen ihre Position. Die Einladung bleibt.`}
        </p>
        <SpeicherFehler fehler={alleEntfernen.error} titel="Nicht abgemeldet" />
      </Modal>
    </section>
  );
}
