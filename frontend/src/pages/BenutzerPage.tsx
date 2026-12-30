import { isNichtGeladen } from '../api/abrufZustand';
import { Alert, App, Button, Collapse, Form, Input, Modal, Switch, Typography } from 'antd';
import KatalogTabelle, {
  KENNUNG_SCHMAL_BREITE,
  type KatalogSpalte,
} from '../components/KatalogTabelle';
import type { MenueEintrag } from '../components/MenueAusloeser';
import type { WeitereAktionen } from '../components/Datensicht';
import { ZeilenMenueAusloeser } from '../components/ZeilenMenueAusloeser';
import { ErfassungsModal } from '../components/Erfassung';
import { SeitenFehler } from '../components/SeitenZustand';
import { Select } from '../components/Select';
import AdminPage from '../components/AdminPage';
import { Status, monoStil, Feld, Stapel } from '../components/instrument';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate } from 'react-router';
import type { BenutzerAnzeige, OrgRolle, SystemRolle } from '../api/types';
import { PASSWORT_MIN_LAENGE } from '../api/auth';
import { ANZEIGENAME_MAX } from '../api/eingabegrenzen';
import { zeichenGrenze, zeichenRegel } from '../components/zeichenGrenze';
import {
  bearbeiteBenutzer,
  deaktiviereBenutzer,
  legeBenutzerAn,
  listeBenutzer,
  vergibEinmalpasswort,
  setzeZweitfaktorZurueck,
  type NeuerBenutzer,
  type PatchBenutzer,
} from '../api/benutzer';
import { useAuth } from '../auth/AuthContext';
import SitzungsListe from '../auth/SitzungsListe';
import EinmalpasswortVergeben from '../auth/EinmalpasswortVergeben';
import { beendeAlleSitzungenVon, beendeSitzungVon, ladeSitzungenVon } from '../api/sitzungen';
import PasskeyListe from '../auth/PasskeyListe';
import { entferneAllePasskeysVon, entfernePasskeyVon, ladePasskeysVon } from '../api/passkeys';
import { globalKeys } from '../api/queryKeys';
import { letzteEinsatzleitungVon, type BetroffenerEinsatz } from '../api/client';
import { loadLetzteSchluessel } from '../api/instanz';
import { SeitenHinweise, SpeicherFehler } from '../components/SpeicherHinweis';
import {
  HerkunftAbzeichen,
  PASSKEY_FUER_ELW_TEXT,
  useStammdatenHerkunft,
  VOM_HUB_TEXT,
} from '../instanz/herkunft';
import { EIGENES_KONTO, LETZTER_ADMIN } from '../stammdaten/rechteText';
import { rollenOptionen, rollenOptionRender } from '../einsatz/rollenOption';
import {
  EINSATZ_RECHT,
  EINSATZ_ROLLE,
  kontoRollenNamen,
  ORG_ROLLE,
  ROLLE_IN_ORG_FELD,
  ROLLE_IN_VERWALTUNG_FELD,
  SYSTEM_ROLLE,
} from '../einsatz/rollenVokabular';
import { pflicht } from '../components/pflichtRegel';
import DemoMarke from '../components/DemoMarke';

interface BearbeitenWerte {
  anzeigename: string;
  system_rolle: SystemRolle;
  org_rolle: OrgRolle;
}

/**
 * Grenze des Anzeigenamens wie am Server (LLH-1702): Überlänge bleibt stehen und sperrt das
 * Speichern, auch ein Bestandsname über der Grenze im Bearbeiten-Dialog.
 */
const anzeigenameRegel = zeichenRegel(ANZEIGENAME_MAX, 'Anzeigename');

/** Rollen in Verwaltung und Organisation samt Darf-Zeile (Rollen-Vokabular, LLH-1818). */
const SYSTEM_ROLLEN = rollenOptionen(SYSTEM_ROLLE);
/** Die Einträge des Aktionsmenüs einer Zeile. */
type ZeilenAktion = 'bearbeiten' | 'anmeldungen' | 'passkeys' | 'zweitfaktor' | 'aktiv';

/** Nur der Menüauslöser: Steuerhöhe plus Zellpolster. */
const AKTIONEN_BREITE = 80;

const ORG_ROLLEN = rollenOptionen(ORG_ROLLE);

const NEUE_OBERFLAECHE_FELD = 'Neue Oberfläche in Übungen';

/**
 * Warnung vor dem Deaktivieren oder Herabstufen des letzten Schlüsselhalters (LLH-1605): die
 * Kopplungen müssen danach neu aufgebaut werden, der Weg steht dabei.
 */
function kopplungNeuText(kopplungen: string[]): string {
  const mit =
    kopplungen.length === 1
      ? `Die Kopplung mit ${kopplungen[0]}`
      : `Die Kopplungen mit ${kopplungen.join(', ')}`;
  return (
    'Danach hat die Organisation keinen gültigen Unterschriftsschlüssel mehr. ' +
    `${mit} ${kopplungen.length === 1 ? 'muss' : 'müssen'} neu aufgebaut werden: Kopplung ` +
    'widerrufen, einen neuen Unterschriftsschlüssel registrieren und neu koppeln.'
  );
}

/** Warnung, wenn unbekannt ist, wer den letzten Unterschriftsschlüssel hält (LLH-1605). */
const HALTER_UNBEKANNT_TEXT =
  'Ob die Organisation danach noch einen gültigen Unterschriftsschlüssel hat, ließ sich nicht ' +
  'prüfen. Hält dieses Konto den letzten, müssen die Kopplungen danach neu aufgebaut werden: ' +
  'Kopplung widerrufen, einen neuen Unterschriftsschlüssel registrieren und neu koppeln.';

export default function BenutzerPage() {
  const { benutzer: angemeldeterBenutzer, laedt: authLaedt } = useAuth();
  const qc = useQueryClient();
  const [offen, setOffen] = useState(false);
  const [form] = Form.useForm<NeuerBenutzer>();
  const [zuBearbeiten, setZuBearbeiten] = useState<BenutzerAnzeige | null>(null);
  // Konten vom Hub (LLH-1493): Name, Rollen und Aktivität führt der Hub; ein Einmalpasswort für
  // die Anmeldung vor Ort und das Zurücksetzen des zweiten Faktors gehen weiter hier.
  const herkunft = useStammdatenHerkunft();
  const kontoVomHub = (b: BenutzerAnzeige | null) => b != null && herkunft.istVomHub('konto', b.id);
  const [editForm] = Form.useForm<BearbeitenWerte>();
  // Die Anmeldungen einer Person (LFH-1092), im Dialog außerhalb der Zeilen.
  const [anmeldungenVon, setAnmeldungenVon] = useState<BenutzerAnzeige | null>(null);
  // Die Passkeys einer Person (LLH-2174), ebenfalls im Dialog außerhalb der Zeilen.
  const [passkeysVon, setPasskeysVon] = useState<BenutzerAnzeige | null>(null);
  // Die offene Rückfrage vor dem Zurücksetzen des zweiten Faktors (LFH-1122).
  const [zweitfaktorVon, setZweitfaktorVon] = useState<BenutzerAnzeige | null>(null);
  // Die Rückfrage vor dem Deaktivieren des letzten Schlüsselhalters (LLH-1605).
  const [deaktivierenVon, setDeaktivierenVon] = useState<BenutzerAnzeige | null>(null);
  // Rückfrage, wenn das Konto als letzte aktive Person laufender Einsätze den Zugriff verwalten darf
  // (LLH-2198, seit LLH-2282 nach dem Recht):
  // der Server nennt die Einsätze im 409, bestätigt wird mit einem zweiten Aufruf.
  const [leitungRueckfrage, setLeitungRueckfrage] = useState<{
    id: number;
    einsaetze: BetroffenerEinsatz[];
  } | null>(null);
  const { message } = App.useApp();

  const benutzerQuery = useQuery({
    queryKey: globalKeys.benutzer(),
    queryFn: listeBenutzer,
  });
  const benutzerListe = benutzerQuery.data ?? [];
  const nameVon = (id: number) =>
    benutzerListe.find((b) => b.id === id)?.anzeigename ?? 'Das Konto';

  /*
   * Halter des letzten Unterschriftsschlüssels (LLH-1605, Change zkvt2l8z, D5): Deaktivieren und
   * Herabstufen gelingen auch dann, die Kopplungen der Org müssen danach aber neu aufgebaut
   * werden. Darum warnt die Seite vorher.
   */
  const letzteQuery = useQuery({
    queryKey: globalKeys.instanzkopplungLetzteSchluessel(),
    queryFn: loadLetzteSchluessel,
    enabled: angemeldeterBenutzer?.system_rolle === 'admin',
  });
  /*
   * Nur eine frische Antwort zählt. Lädt die Abfrage noch, ist sie gescheitert oder läuft ein
   * Neuabruf (etwa nach einer neuen Kopplung, `instanzkopplung` invalidiert), kann die alte Antwort
   * überholt sein: dann ist unbekannt, wer den letzten Schlüssel hält, und die Seite fragt bei jedem
   * Admin-Konto allgemein nach, statt still zu deaktivieren. Konten ohne Admin-Rolle halten keine
   * Schlüssel.
   */
  const halterBekannt = letzteQuery.isSuccess && !letzteQuery.isFetching;
  const letzteKopplungen = (id: number): string[] | undefined =>
    halterBekannt ? letzteQuery.data.find((h) => h.benutzer_id === id)?.kopplungen : undefined;
  const brauchtWarnung = (b: BenutzerAnzeige): boolean =>
    letzteKopplungen(b.id) !== undefined || (b.system_rolle === 'admin' && !halterBekannt);
  const warnText = (b: BenutzerAnzeige): string => {
    const kopplungen = letzteKopplungen(b.id);
    return kopplungen ? kopplungNeuText(kopplungen) : HALTER_UNBEKANNT_TEXT;
  };
  const bearbeitenRolle = Form.useWatch('system_rolle', editForm);

  /*
   * Kein `onError`-Toast (LFH-966, `frontend/AGENTS.md`, „Speicherfehler an die Seite, Erfolg an
   * den Toast“): die Dialoge zeigen ihren Fehler im Dialog, die Zeilenaktionen über der Tabelle.
   * Der Grund steht, bis zum nächsten Absenden — react-query räumt `error` beim nächsten `mutate`.
   */
  const anlegen = useMutation({
    mutationFn: (b: NeuerBenutzer) => legeBenutzerAn(b),
    // Nur invalidieren: das Schließen macht `onFertig`, das Leeren die Hülle.
    onSuccess: () => qc.invalidateQueries({ queryKey: globalKeys.benutzer() }),
  });

  const nachDeaktivieren = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: globalKeys.benutzer() }),
      qc.invalidateQueries({ queryKey: globalKeys.instanzkopplung() }),
    ]);
  const deaktivieren = useMutation({
    mutationFn: (id: number) => deaktiviereBenutzer(id),
    onSuccess: nachDeaktivieren,
    onError: (e, id) => {
      const einsaetze = letzteEinsatzleitungVon(e);
      if (einsaetze) {
        setDeaktivierenVon(null);
        setLeitungRueckfrage({ id, einsaetze });
      }
    },
  });
  const deaktivierenBestaetigt = useMutation({
    mutationFn: (id: number) => deaktiviereBenutzer(id, true),
    onSuccess: async () => {
      setLeitungRueckfrage(null);
      deaktivieren.reset();
      await nachDeaktivieren();
    },
  });

  // Der Bearbeiten-Dialog. Das Schließen macht `onFertig` an der Hülle, nicht dieser Erfolgszweig.
  const bearbeiten = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: PatchBenutzer }) =>
      bearbeiteBenutzer(id, patch),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: globalKeys.benutzer() }),
        qc.invalidateQueries({ queryKey: globalKeys.instanzkopplung() }),
      ]),
  });

  // „Einmalpasswort vergeben“ im Bearbeiten-Dialog (LFH-1121). Hier statt in der Komponente:
  // solange sie läuft, darf der Dialog nicht schließen, und beim Schließen räumt `reset()` das
  // angezeigte Passwort. Nur die Liste neu laden: die Antwort gehört in keinen Cache.
  const einmalpasswort = useMutation({
    mutationFn: (id: number) => vergibEinmalpasswort(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: globalKeys.benutzer() }),
  });

  // Der Schalter für die neue Oberfläche speichert sofort und steht neben dem Formular: er schreibt
  // nur dieses Feld und bleibt deshalb auch beim Konto vom Hub bedienbar.
  const neueOberflaeche = useMutation({
    mutationFn: ({ id, an }: { id: number; an: boolean }) =>
      bearbeiteBenutzer(id, { neue_oberflaeche: an }),
    onSuccess: () => qc.invalidateQueries({ queryKey: globalKeys.benutzer() }),
  });

  // „Reaktivieren" in der Zeile — eigene Mutation, damit sein Fehler an der Seite steht und
  // nicht im Bearbeiten-Dialog (und umgekehrt). Sie trägt das Konto, wie es beim Klick war: der
  // Fehlertitel nennt dasselbe Wort wie der Menüeintrag („Freischalten“, LLH-2237).
  const reaktivieren = useMutation({
    mutationFn: (b: BenutzerAnzeige) => bearbeiteBenutzer(b.id, { aktiv: true }),
    onSuccess: () => qc.invalidateQueries({ queryKey: globalKeys.benutzer() }),
  });

  /*
   * Unumkehrbar (LFH-363): Secret und Wiederherstellungscodes sind fort, die Person richtet im
   * Profil neu ein. Deshalb Rückfrage; ihr Fehler steht im Dialog, der Erfolg im Toast.
   */
  const zweitfaktor = useMutation({
    mutationFn: (b: BenutzerAnzeige) => setzeZweitfaktorZurueck(b.id),
    onSuccess: (_, b) => {
      setZweitfaktorVon(null);
      message.success(`Zweiter Faktor von ${b.anzeigename} zurückgesetzt`);
      return qc.invalidateQueries({ queryKey: globalKeys.benutzer() });
    },
  });

  /** Zeilenaktionen teilen EINEN Hinweis: die neue räumt den Fehler der anderen. */
  const zeilenAktion = (aktion: 'deaktivieren' | 'reaktivieren', b: BenutzerAnzeige) => {
    if (aktion === 'deaktivieren') {
      reaktivieren.reset();
      deaktivieren.mutate(b.id);
    } else {
      deaktivieren.reset();
      reaktivieren.mutate(b);
    }
  };

  /**
   * Gesperrtes „Deaktivieren" (LFH-966): beim letzten aktiven Admin lehnte der Server ab
   * (`routes/benutzer.rs`, `verweigere_admin_lockout`), beim eigenen Konto endete die eigene
   * Sitzung ohne Rückweg. Statt einer Aktion, die nie gelingt, steht der Grund im gesperrten
   * Menüeintrag.
   */
  const aktiveAdmins = benutzerListe.filter((b) => b.aktiv && b.system_rolle === 'admin').length;
  const sperrGrund = (b: BenutzerAnzeige): string | null => {
    if (b.aktiv && b.system_rolle === 'admin' && aktiveAdmins <= 1) return LETZTER_ADMIN;
    if (b.id === angemeldeterBenutzer?.id) return EIGENES_KONTO;
    return null;
  };

  /**
   * Vorbelegung, kein `key`: die Hülle setzt auf allen vier Auswegen zurück, der zweite Datensatz
   * erbt nicht die Werte des ersten. Dieselbe Bauform wie in `PersonalFormModal` und den
   * Stammdaten-Tabs.
   */
  useEffect(() => {
    if (!zuBearbeiten) return;
    editForm.setFieldsValue({
      anzeigename: zuBearbeiten.anzeigename,
      system_rolle: zuBearbeiten.system_rolle,
      org_rolle: zuBearbeiten.org_rolle,
    });
  }, [zuBearbeiten, editForm]);

  if (!authLaedt && angemeldeterBenutzer?.system_rolle !== 'admin') {
    return <Navigate to="/einsaetze" replace />;
  }

  // Die Passkey-Liste lädt sich selbst nach; die Anzahl in der Namensspalte kommt aus der
  // Benutzerliste (LLH-2174).
  const anzahlNeuLaden = () => void qc.invalidateQueries({ queryKey: globalKeys.benutzer() });

  /**
   * Aktionen einer Zeile, EINE Quelle für ⋮ und Kontextmenü (LLH-1599, `KatalogTabelle.zeilenMenue`).
   * Umkehrbares zuerst, Unumkehrbares und Entfernendes rot hinter dem Trenner (Spec
   * `datensatz-aktionsmenue`). Deaktivieren bleibt ohne Rückfrage (LFH-966, umkehrbar über
   * „Reaktivieren“), steht aber als entfernende Aktion rot.
   */
  const zeilenMenue: WeitereAktionen<BenutzerAnzeige> = {
    eintraege: (b) => {
      const grund = sperrGrund(b);
      const eintraege: MenueEintrag<ZeilenAktion>[] = [
        { key: 'bearbeiten', label: 'Bearbeiten' },
        // Öffnet nur die Liste; ein deaktiviertes Konto hat keine Anmeldungen.
        ...(b.aktiv ? [{ key: 'anmeldungen' as const, label: 'Anmeldungen' }] : []),
        // Auch bei einem deaktivierten Konto: ein verlorener Passkey gehört entfernt (LLH-2174).
        // Nicht auf der eigenen Zeile: die eigenen verwaltet das Profil, der Server lehnt hier ab.
        ...(b.passkey_anzahl > 0 && b.id !== angemeldeterBenutzer?.id
          ? [{ key: 'passkeys' as const, label: 'Passkeys …' }]
          : []),
        ...(b.aktiv
          ? []
          : kontoVomHub(b)
            ? [
                {
                  key: 'aktiv' as const,
                  label: `Reaktivieren gesperrt: ${VOM_HUB_TEXT}`,
                  gesperrt: true as const,
                },
              ]
            : // Ein reines SSO-Konto (kein lokales Passwort) entsteht inaktiv und wartet auf
              // Freischaltung (LLH-2177); die Wirkung ist dieselbe wie „Reaktivieren“.
              [
                {
                  key: 'aktiv' as const,
                  label: b.passwort_gesetzt ? 'Reaktivieren' : 'Freischalten',
                },
              ]),
        // Nur bei aktivem zweiten Faktor: sonst gibt es nichts zurückzusetzen (LFH-1122).
        ...(b.totp_aktiviert
          ? [
              {
                key: 'zweitfaktor' as const,
                label: 'Zweiten Faktor zurücksetzen …',
                gefahr: true as const,
              },
            ]
          : []),
        ...(b.aktiv
          ? [
              kontoVomHub(b)
                ? {
                    key: 'aktiv' as const,
                    label: `Deaktivieren gesperrt: ${VOM_HUB_TEXT}`,
                    gesperrt: true as const,
                  }
                : grund
                  ? // Der Grund steht im Eintrag selbst: im Menü gibt es keine Zeile darunter.
                    {
                      key: 'aktiv' as const,
                      label: `Deaktivieren gesperrt: ${grund}`,
                      gesperrt: true as const,
                    }
                  : { key: 'aktiv' as const, label: 'Deaktivieren', gefahr: true as const },
            ]
          : []),
      ];
      return eintraege;
    },
    // Mit Benutzername: Anzeigenamen sind nicht eindeutig, zwei „Kim Beispiel“ trügen sonst
    // zwei gleichnamige Auslöser (Spec `datensatz-aktionsmenue`).
    zugaenglicherName: (b) => `Aktionen zu Benutzer ${b.anzeigename} (@${b.benutzername})`,
    // Zeilengescopte Ladeanzeige: ohne Rückmeldung lädt der Klick zum zweiten ein.
    laeuft: (b) =>
      (deaktivieren.isPending && deaktivieren.variables === b.id) ||
      (reaktivieren.isPending && reaktivieren.variables?.id === b.id),
    onWahl: (key, b) => {
      const aktion = key as ZeilenAktion;
      if (aktion === 'bearbeiten') {
        bearbeiten.reset();
        einmalpasswort.reset();
        neueOberflaeche.reset();
        setZuBearbeiten(b);
      } else if (aktion === 'anmeldungen') setAnmeldungenVon(b);
      else if (aktion === 'passkeys') setPasskeysVon(b);
      else if (aktion === 'zweitfaktor') {
        zweitfaktor.reset();
        setZweitfaktorVon(b);
      } else if (b.aktiv && brauchtWarnung(b)) {
        deaktivieren.reset();
        reaktivieren.reset();
        setDeaktivierenVon(b);
      } else if (b.aktiv) zeilenAktion('deaktivieren', b);
      else zeilenAktion('reaktivieren', b);
    },
  };

  /**
   * Breiten nach der Regel „Fließende Spalte" (LFH-523, `frontend/AGENTS.md`): genau eine Spalte
   * fließt, alle übrigen tragen eine Zahl, sonst bleibt die Tabelle inhaltsgetrieben.
   *
   * Die fixierte Namensspalte ist gedeckelt (LFH-819). Ohne Zahl wuchs sie mit dem längsten
   * Anzeigenamen; auf 390 px blieb rechts daneben zu wenig Raum, und beim Tabben lag
   * „Bearbeiten" vollständig unter ihr (WCAG 2.4.11, `e2e/fokus-verdeckung.spec.ts`). Die Zahl ist
   * gegen die schmalste Fläche (mobil, 390 px) gewählt; der Name bricht um, statt gekürzt zu
   * werden — die menschenlesbare Kennung bleibt ganz lesbar.
   *
   * Unter `md` fallen Benutzername und Rollen weg (der Spaltenschalter zählt sie), Status und
   * Aktionen stehen rechts fixiert (LFH-980): Name, Status und Menü passen in 390 px. Die Aktionen
   * stehen auf jeder Breite im Menü (LFH-1122): mit „Zweiten Faktor zurücksetzen …“ sind es bis
   * zu vier, ab drei wird gebündelt (`frontend/AGENTS.md`, „Datensatz-Aktionen werden gebündelt“).
   */
  const spalten: KatalogSpalte<BenutzerAnzeige>[] = [
    {
      title: 'Name',
      dataIndex: 'anzeigename',
      key: 'anzeigename',
      width: KENNUNG_SCHMAL_BREITE,
      // Leitspalte: am Anzeigenamen sucht ein Mensch das Konto. Ein Angebot, keine Voreinstellung —
      // `routes/benutzer.rs` liefert ORDER BY id.
      sorter: (a, b) => a.anzeigename.localeCompare(b.anzeigename, 'de'),
      render: (t: string, b) => (
        <Stapel richtung="zeile" umbruch abstand="xxs" ausrichten="mitte">
          <span style={{ overflowWrap: 'anywhere' }}>{t}</span>
          <HerkunftAbzeichen herkunft={herkunft.herkunft('konto', b.id)} quelle={herkunft.quelle} />
          {b.ist_demo && <DemoMarke title="Übungskonto aus dem Demo-Import" />}
          {herkunft.ohnePasskey(b.id) && (
            <Typography.Text type="warning" data-lfh="benutzer-passkey-fuer-elw">
              {PASSKEY_FUER_ELW_TEXT}
            </Typography.Text>
          )}
          {b.passkey_anzahl > 0 && (
            <Typography.Text type="secondary" data-lfh="benutzer-passkey-anzahl">
              {b.passkey_anzahl} {b.passkey_anzahl === 1 ? 'Passkey' : 'Passkeys'}
            </Typography.Text>
          )}
        </Stapel>
      ),
    },
    // Die Suche liest den Rohwert der Spalte: das führende „@" ist Darstellung, gesucht wird „eva".
    {
      title: 'Benutzername',
      dataIndex: 'benutzername',
      key: 'benutzername',
      // Die Fließspalte: ein Benutzername ist ein Wort ohne Bruchstelle und bricht notfalls
      // mitten im Wort, statt die Summe zu sprengen.
      mindestBreite: 160,
      abBreite: 'md',
      // Kennung in Mono.
      render: (t) => <span style={{ ...monoStil('mono'), overflowWrap: 'anywhere' }}>@{t}</span>,
    },
    {
      title: 'Rollen',
      key: 'rollen',
      width: 140,
      abBreite: 'lg',
      render: (_, b) => (
        // Rollen sind Zuordnungen, keine Zustände: neutrale Chips, das Wort trägt die Aussage (Blau
        // hieße Bedienung).
        <Stapel richtung="zeile" umbruch abstand="xxs" ausrichten="mitte">
          {kontoRollenNamen(b).map((name) => (
            <Status key={name} groesse="klein" ton="neutral" wort={name} />
          ))}
        </Stapel>
      ),
    },
    {
      title: 'Status',
      key: 'status',
      width: 128,
      immerSichtbar: true,
      fixed: 'right',
      // Bewusst ohne `dataIndex`: `onFilter` bekommt den ganzen Datensatz, und ohne Datenbezug
      // fällt das Feld nicht in den Suchkorpus — sonst träfe die Suche nach „true"/„false" jede
      // aktive bzw. deaktivierte Zeile.
      filters: [
        { text: 'aktiv', value: true },
        { text: 'deaktiviert', value: false },
      ],
      onFilter: (wert, b) => b.aktiv === wert,
      render: (_, b) =>
        b.aktiv ? (
          <Status groesse="klein" ton="normal" wort="aktiv" />
        ) : (
          <Status groesse="klein" ton="neutral" wort="deaktiviert" />
        ),
    },
    {
      title: 'Aktionen',
      key: 'aktionen',
      width: AKTIONEN_BREITE,
      immerSichtbar: true,
      fixed: 'right',
      render: (_, b) => <ZeilenMenueAusloeser menue={zeilenMenue} zeile={b} />,
    },
  ];

  return (
    <AdminPage
      titel="Benutzer"
      aktionen={
        <Button
          type="primary"
          onClick={() => {
            anlegen.reset();
            setOffen(true);
          }}
        >
          Benutzer anlegen
        </Button>
      }
      hinweis={
        <SeitenHinweise
          // Während der Rückfrage steht ein Fehler des Deaktivierens im Dialog, nicht doppelt hier.
          fehler={
            deaktivierenVon || leitungRueckfrage ? null : (deaktivieren.error ?? reaktivieren.error)
          }
          fehlerTitel={
            deaktivieren.isError
              ? 'Nicht deaktiviert'
              : reaktivieren.variables?.passwort_gesetzt === false
                ? 'Nicht freigeschaltet'
                : 'Nicht reaktiviert'
          }
        />
      }
    >
      {/* Der Fehler tauscht die Tabelle aus, statt durch sie gereicht zu werden: `Datensicht`
          führt den Kartenzweig an `Liste`, und `ListeProps` kennt keinen Fehlerbegriff. Ohne
          diese Weiche behauptete „Noch keine Benutzer" einen leeren Katalog, wenn bloß die
          Verbindung abgerissen ist. */}
      {isNichtGeladen(benutzerQuery) ? (
        <SeitenFehler
          text="Benutzer konnten nicht geladen werden"
          ursache={benutzerQuery.error}
          onWiederholen={() => void benutzerQuery.refetch()}
        />
      ) : (
        <KatalogTabelle
          rowKey="id"
          loading={benutzerQuery.isLoading}
          dataSource={benutzerListe}
          columns={spalten}
          locale={{ emptyText: 'Noch keine Benutzer' }}
          suche={{ platzhalter: 'Name oder Benutzername' }}
          spaltenSchalter={{ bezeichnung: 'Benutzer' }}
          zeilenMenue={zeilenMenue}
        />
      )}

      {/* Auf der Hülle: der Absende-Knopf liegt im `<form>`, Enter sendet ab. Kein `serie` —
          ein Benutzerkonto legt man nicht im Minutentakt an. Den Fokus setzt die Hülle.

          Feldbudget: drei sichtbare Felder (die Pflichtwerte Anzeigename, Benutzername,
          Passwort), zwei eingeklappt. Die Rollen tragen mit `keiner`/`keine` einen brauchbaren
          Vorgabewert und dürfen deshalb eingeklappt sein — die schwächste Rolle ist beim
          Anlegen die richtige Vorgabe. */}
      <ErfassungsModal<NeuerBenutzer>
        offen={offen}
        titel="Neuen Benutzer anlegen"
        form={form}
        erfassenText="Anlegen"
        laeuft={anlegen.isPending}
        initialValues={{ system_rolle: 'keiner', org_rolle: 'keine' }}
        // `mutateAsync`, nicht `mutate`: bei Ablehnung muss die Zusage brechen, sonst leert die
        // Hülle die Felder, obwohl das Konto nie angelegt wurde.
        //
        // Der Formularspeicher statt der `onFinish`-Werte: ohne `forceRender` sind die
        // Rollen-Selects nicht montiert, und `onFinish` liefert nur montierte Felder.
        // `system_rolle` und `org_rolle` fehlten sonst im Rumpf, und der Server setzte seine
        // Vorgabe statt der hier zugesagten. `getFieldsValue(true)` liest den ganzen Speicher:
        // `initialValues` und, nach Aufklappen, die Wahl.
        //
        // Der Aufruf ist bei antd `any`-typisiert — die Feldnamen prüft der Parametertyp von
        // `mutationFn`.
        onErfassen={() => anlegen.mutateAsync(form.getFieldsValue(true))}
        onFertig={() => setOffen(false)}
        onAbbrechen={() => {
          anlegen.reset();
          setOffen(false);
        }}
      >
        <Feld
          label="Anzeigename"
          name="anzeigename"
          rules={[pflicht('Anzeigename'), anzeigenameRegel]}
        >
          <Input count={zeichenGrenze(ANZEIGENAME_MAX)} />
        </Feld>
        <Feld label="Benutzername" name="benutzername" rules={[pflicht('Benutzername')]}>
          <Input autoComplete="off" />
        </Feld>
        <Feld
          label="Passwort"
          name="passwort"
          rules={[
            pflicht('Passwort'),
            {
              min: PASSWORT_MIN_LAENGE,
              message: `Mindestens ${PASSWORT_MIN_LAENGE} Zeichen`,
            },
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Feld>
        {/* Bewusst ohne `forceRender` (wie `AuftragFormular`): nur wenn die eingeklappten
            Felder nicht im DOM stehen, ist „drei Felder" prüfbar. Gegenmittel am `onErfassen`
            oben. */}
        <Collapse
          ghost
          style={{ marginInline: 'calc(-1 * var(--lfh-luft-2))' }}
          items={[
            {
              key: 'rollen',
              label: 'Weitere Angaben',
              children: (
                <>
                  <Feld label={ROLLE_IN_VERWALTUNG_FELD} name="system_rolle">
                    <Select options={SYSTEM_ROLLEN} optionRender={rollenOptionRender} />
                  </Feld>
                  <Feld label={ROLLE_IN_ORG_FELD} name="org_rolle">
                    <Select options={ORG_ROLLEN} optionRender={rollenOptionRender} />
                  </Feld>
                </>
              ),
            },
          ]}
        />
        <SpeicherFehler
          fehler={anlegen.error}
          titel="Benutzer nicht angelegt"
          fallback="Anlegen fehlgeschlagen"
        />
      </ErfassungsModal>

      {/* Der Dialog steht unbedingt im Baum (`offen` statt `{zuBearbeiten && …}`):
          `destroyOnHidden` hängt die Felder beim Schließen ohnehin ab, und während der
          Schließanimation ist `zuBearbeiten` schon `null` — jeder Lesezugriff hier optional. */}
      <ErfassungsModal<BearbeitenWerte>
        offen={zuBearbeiten !== null}
        titel="Benutzer bearbeiten"
        form={editForm}
        erfassenText="Speichern"
        // Konto vom Hub (LLH-1493): Name und Rollen sind hier nicht änderbar, ein „Speichern“
        // bekäme nur 409. Einmalpasswort und Schalter sind eigene Aktionen und bleiben.
        // Solange eine der beiden läuft, auch: „Speichern“ schlösse den Dialog über die Ablehnung
        // des Schalters oder das eben vergebene Passwort.
        gesperrt={
          kontoVomHub(zuBearbeiten) || neueOberflaeche.isPending || einmalpasswort.isPending
        }
        laeuft={bearbeiten.isPending}
        // Sperrt jeden Ausweg, solange gespeichert oder ein Einmalpasswort vergeben wird (LFH-1121):
        // schlösse der Dialog vorher, ginge das schon gesetzte Passwort verloren. Die Fehler
        // stehen an ihren eigenen Stellen, deshalb hier keiner.
        speicherung={{
          isPending: bearbeiten.isPending || einmalpasswort.isPending || neueOberflaeche.isPending,
          error: null,
          reset: () => {},
        }}
        // Werfen statt stillem `return`: ein aufgelöstes Versprechen läse die Hülle als Erfolg und
        // schlösse den Dialog, ohne dass etwas gesendet wurde.
        onErfassen={async (w) => {
          if (!zuBearbeiten) throw new Error('Kein Benutzer zum Bearbeiten');
          await bearbeiten.mutateAsync({ id: zuBearbeiten.id, patch: w });
        }}
        onFertig={() => {
          einmalpasswort.reset();
          setZuBearbeiten(null);
        }}
        onAbbrechen={() => {
          bearbeiten.reset();
          einmalpasswort.reset();
          setZuBearbeiten(null);
        }}
      >
        {kontoVomHub(zuBearbeiten) && (
          <Alert
            type="info"
            showIcon
            title={`Name und Rollen: ${VOM_HUB_TEXT}. Hier gehen ein Einmalpasswort für die Anmeldung und die neue Oberfläche in Übungen.`}
            style={{ marginBlockEnd: 'var(--lfh-luft-4)' }}
          />
        )}
        <Feld
          label="Anzeigename"
          name="anzeigename"
          rules={[pflicht('Anzeigename'), anzeigenameRegel]}
        >
          <Input count={zeichenGrenze(ANZEIGENAME_MAX)} disabled={kontoVomHub(zuBearbeiten)} />
        </Feld>
        <Feld label={ROLLE_IN_VERWALTUNG_FELD} name="system_rolle">
          <Select
            options={SYSTEM_ROLLEN}
            optionRender={rollenOptionRender}
            disabled={kontoVomHub(zuBearbeiten)}
          />
        </Feld>
        <Feld label={ROLLE_IN_ORG_FELD} name="org_rolle">
          <Select
            options={ORG_ROLLEN}
            optionRender={rollenOptionRender}
            disabled={kontoVomHub(zuBearbeiten)}
          />
        </Feld>
        {zuBearbeiten &&
          bearbeitenRolle !== undefined &&
          bearbeitenRolle !== 'admin' &&
          brauchtWarnung(zuBearbeiten) && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBlockEnd: 'var(--lfh-luft-4)' }}
              message={warnText(zuBearbeiten)}
            />
          )}
        {/* Auch eine abgelehnte Herabstufung des letzten Admins steht hier (LFH-966). */}
        <SpeicherFehler fehler={bearbeiten.error} />
        {zuBearbeiten && (
          <Feld
            label={NEUE_OBERFLAECHE_FELD}
            extra="Neuer Rahmen in Übungen, echte Einsätze bleiben beim alten. Wird sofort gespeichert und gilt, sobald die Person die Seite neu lädt."
          >
            <Switch
              aria-label={NEUE_OBERFLAECHE_FELD}
              // Aus der Liste, nicht aus `zuBearbeiten`: das ist der Stand beim Öffnen.
              checked={
                benutzerListe.find((b) => b.id === zuBearbeiten.id)?.neue_oberflaeche ?? false
              }
              loading={neueOberflaeche.isPending}
              // „Speichern“ schließt den Dialog; eine späte Ablehnung stünde dann nirgends.
              disabled={bearbeiten.isPending}
              onChange={(an) => neueOberflaeche.mutate({ id: zuBearbeiten.id, an })}
            />
          </Feld>
        )}
        <SpeicherFehler fehler={neueOberflaeche.error} />
        {/* Passwort vergessen (LFH-1121): eine eigene Aktion neben dem Formular, kein Feld. */}
        {zuBearbeiten && (
          <Feld label="Passwort">
            <EinmalpasswortVergeben
              benutzer={zuBearbeiten}
              eigenesKonto={zuBearbeiten.id === angemeldeterBenutzer?.id}
              vergeben={einmalpasswort}
            />
          </Feld>
        )}
      </ErfassungsModal>

      <Modal
        open={anmeldungenVon !== null}
        title={anmeldungenVon ? `Anmeldungen · ${anmeldungenVon.anzeigename}` : 'Anmeldungen'}
        onCancel={() => setAnmeldungenVon(null)}
        footer={<Button onClick={() => setAnmeldungenVon(null)}>Schließen</Button>}
        destroyOnHidden
      >
        {anmeldungenVon && (
          <SitzungsListe
            titel={`Anmeldungen von ${anmeldungenVon.anzeigename}`}
            queryKey={globalKeys.sitzungenVon(anmeldungenVon.id)}
            laden={() => ladeSitzungenVon(anmeldungenVon.id)}
            beendeEine={(kennung) => beendeSitzungVon(anmeldungenVon.id, kennung)}
            beendeAlle={() => beendeAlleSitzungenVon(anmeldungenVon.id)}
            alleText={
              anmeldungenVon.id === angemeldeterBenutzer?.id
                ? 'Alle anderen beenden'
                : 'Alle beenden'
            }
          />
        )}
      </Modal>

      <Modal
        open={passkeysVon !== null}
        title={passkeysVon ? `Passkeys · ${passkeysVon.anzeigename}` : 'Passkeys'}
        onCancel={() => setPasskeysVon(null)}
        footer={<Button onClick={() => setPasskeysVon(null)}>Schließen</Button>}
        destroyOnHidden
      >
        {passkeysVon && (
          <PasskeyListe
            titel={`Passkeys von ${passkeysVon.anzeigename}`}
            queryKey={globalKeys.passkeysVon(passkeysVon.id)}
            laden={() => ladePasskeysVon(passkeysVon.id)}
            entferne={(id, endSessions) =>
              entfernePasskeyVon(passkeysVon.id, id, endSessions).finally(anzahlNeuLaden)
            }
            entferneAlle={(endSessions) =>
              entferneAllePasskeysVon(passkeysVon.id, endSessions).finally(anzahlNeuLaden)
            }
            // Der Server beendet hier jede Anmeldung der Person.
            beendenText="Auch alle Anmeldungen dieses Kontos beenden"
          />
        )}
      </Modal>

      {/* Rückfrage vor dem Deaktivieren des letzten Schlüsselhalters (LLH-1605). Wie beim zweiten
          Faktor: Abbrechen ist gesperrt, solange gesendet wird, der Fehler steht im Dialog. */}
      <Modal
        open={deaktivierenVon !== null}
        title={deaktivierenVon ? `${deaktivierenVon.anzeigename} deaktivieren?` : ''}
        okText="Deaktivieren"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: deaktivieren.isPending }}
        cancelButtonProps={{ disabled: deaktivieren.isPending }}
        closable={deaktivieren.isPending ? { disabled: true } : true}
        mask={{ closable: !deaktivieren.isPending }}
        keyboard={!deaktivieren.isPending}
        onOk={() =>
          deaktivierenVon &&
          deaktivieren.mutate(deaktivierenVon.id, { onSuccess: () => setDeaktivierenVon(null) })
        }
        // Abbrechen räumt den Fehler (`frontend/AGENTS.md`, Speicherfehler): er stünde sonst
        // danach noch über der Tabelle.
        onCancel={() => {
          if (deaktivieren.isPending) return;
          deaktivieren.reset();
          setDeaktivierenVon(null);
        }}
        destroyOnHidden
      >
        {deaktivierenVon && <p>{warnText(deaktivierenVon)}</p>}
        <SpeicherFehler fehler={deaktivieren.error} titel="Nicht deaktiviert" />
      </Modal>

      {/* Letzte aktive Person mit „Zugriff verwalten“ (LLH-2198, LLH-2282): der Server hat
          abgelehnt und die Einsätze genannt; „Trotzdem deaktivieren“ sendet mit Bestätigung.
          Danach kann ein Admin dort eine neue Einsatzleitung bestimmen (Einsatz → Einstellungen →
          Zugriff). */}
      <Modal
        open={leitungRueckfrage !== null}
        title={
          leitungRueckfrage
            ? `${nameVon(leitungRueckfrage.id)} ist die letzte Person mit „${EINSATZ_RECHT['incident:members']}“`
            : ''
        }
        okText="Trotzdem deaktivieren"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: deaktivierenBestaetigt.isPending }}
        cancelButtonProps={{ disabled: deaktivierenBestaetigt.isPending }}
        closable={deaktivierenBestaetigt.isPending ? { disabled: true } : true}
        mask={{ closable: !deaktivierenBestaetigt.isPending }}
        keyboard={!deaktivierenBestaetigt.isPending}
        onOk={() => leitungRueckfrage && deaktivierenBestaetigt.mutate(leitungRueckfrage.id)}
        onCancel={() => {
          if (deaktivierenBestaetigt.isPending) return;
          deaktivierenBestaetigt.reset();
          deaktivieren.reset();
          setLeitungRueckfrage(null);
        }}
        destroyOnHidden
      >
        {leitungRueckfrage && (
          <>
            <p>
              Laufende Einsätze ohne weitere aktive Person, die den Zugriff verwalten darf:{' '}
              {leitungRueckfrage.einsaetze.map((e) => e.name).join(', ')}.
            </p>
            <p>
              Danach verwaltet dort niemand den Zugriff. Ein Admin kann im Einsatz unter
              Einstellungen → Zugriff eine {EINSATZ_ROLLE.einsatzleitung.name} bestimmen.
            </p>
          </>
        )}
        <SpeicherFehler fehler={deaktivierenBestaetigt.error} titel="Nicht deaktiviert" />
      </Modal>

      {/* Rückfrage im Dialog, nicht am Menüeintrag (Spec `datensatz-aktionsmenue`). Abbrechen ist
          gesperrt, solange gesendet wird: sonst käme eine Ablehnung unsichtbar an (LFH-1077). */}
      <Modal
        open={zweitfaktorVon !== null}
        title={
          zweitfaktorVon
            ? `Zweiten Faktor von ${zweitfaktorVon.anzeigename} zurücksetzen?`
            : 'Zweiten Faktor zurücksetzen?'
        }
        okText="Zweiten Faktor zurücksetzen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: zweitfaktor.isPending }}
        cancelButtonProps={{ disabled: zweitfaktor.isPending }}
        closable={zweitfaktor.isPending ? { disabled: true } : true}
        mask={{ closable: !zweitfaktor.isPending }}
        onOk={() => zweitfaktorVon && zweitfaktor.mutate(zweitfaktorVon)}
        // Escape landet auch hier: der Riegel gilt für jeden Ausweg.
        onCancel={() => {
          if (!zweitfaktor.isPending) setZweitfaktorVon(null);
        }}
        destroyOnHidden
      >
        {zweitfaktorVon && (
          <p>
            {`Alle Anmeldungen von ${zweitfaktorVon.anzeigename} enden, ${
              zweitfaktorVon.id === angemeldeterBenutzer?.id
                ? 'auch die Anmeldung an diesem Gerät, '
                : ''
            }und die Wiederherstellungscodes verfallen. Danach genügt das Passwort; einen neuen zweiten Faktor richtet die Person im Profil ein.`}
          </p>
        )}
        <SpeicherFehler fehler={zweitfaktor.error} titel="Nicht zurückgesetzt" />
      </Modal>
    </AdminPage>
  );
}
