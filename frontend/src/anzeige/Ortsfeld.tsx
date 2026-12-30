import { useQuery, type QueryKey } from '@tanstack/react-query';
import { Button, Input, Popover, Space, type InputProps, type InputRef } from 'antd';
import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
} from 'react';
import type { OrtSucheAntwort, OrtTreffer } from '../api/karteOrtSuche';
import { useOrtWahlNebenan } from '../arbeitsplatz/ortWahl';
import { useAuthOptional } from '../auth/AuthContext';
import { Stapel, useRollen } from '../components/instrument';
import { useOnline } from '../offline/useOnline';
import { useAnzeigeKonventionen } from './AnzeigeKonventionenContext';
import { Kartenausschnitt } from './Kartenausschnitt';
import { KarteWaehlen } from './KarteWaehlen';
import type { LatLon } from './koordinaten';
import { erkenneKoordinate } from './koordinatenErkennung';
import { OrtZeile } from './OrtZeile';
import { adressAussage, adressBegriff, istFehlzustand, OFFLINE_KARTE_ZUSATZ } from './ortssuche';
import { useOrtVorschau } from './useOrtVorschau';
import {
  EIGENPOSITION_SPERRGRUND,
  eigenpositionVerfuegbarkeit,
} from '../pages/lagekarte/useEigenposition';

/**
 * Woher die Koordinate eines Ortsfelds kommt (LLH-1108). `adresse` (gewählter Treffer) und
 * `koordinate` (getippt) hängen am Text: ändert er sich, fällt die Koordinate weg bzw. wird neu
 * erkannt. `karte` (Nadel gesetzt oder gezogen, Ortsname übernommen) ist vom Text gelöst.
 */
export type OrtQuelle = 'adresse' | 'koordinate' | 'karte';

/**
 * Wert des Ortsfelds: der Text und eine Koordinate mit ihrer Herkunft (Spec `ortsfeld`, „Treffer
 * setzt Adresse und Koordinate“, „Koordinate im Feld“, „Nadel verschieben“). `quelle` steht nur
 * neben einer Koordinate; ein Wert ohne ist reiner Text.
 */
export interface OrtsfeldWert {
  text: string;
  koordinate: LatLon | null;
  quelle?: OrtQuelle;
}

/**
 * Wert nach einer Textänderung: eine getippte Koordinate wird ohne Server erkannt; ein auf der
 * Karte gesetzter Punkt bleibt; die Koordinate eines Treffers oder einer getippten Koordinate
 * fällt weg. Ein geleerter Text leert auch einen Kartenpunkt (LLH-1534): ohne Text geht keine
 * Koordinate hinaus (`ortFelder`), die Maske zeigte sonst einen Punkt, der nie gespeichert wird.
 * Neben einem Kartenpunkt steht als Koordinate im Text nur dieser Punkt (`nachKartenpunkt` schreibt
 * ihn im eingestellten Format hinein). Nennt der Text in diesem Format denselben Punkt (etwa nach
 * einem angehängten und wieder gelöschten Zeichen), bleibt der Kartenpunkt mit voller Genauigkeit;
 * jede andere getippte Koordinate ersetzt ihn. Verglichen wird in der Genauigkeit des Formats,
 * nicht mit einem festen Abstand: 52.50000 → 52.50009 ist eine Änderung, ein auf Sekunden
 * gerundetes DMS derselbe Punkt.
 */
export function nachTextaenderung(
  vorher: OrtsfeldWert,
  text: string,
  formatKoordinate: (lat: number, lon: number) => string,
): OrtsfeldWert {
  if (!text.trim()) return { text, koordinate: null };
  const getippt = erkenneKoordinate(text);
  const kartenpunkt = vorher.quelle === 'karte' ? vorher.koordinate : null;
  const alsText = kartenpunkt && formatKoordinate(kartenpunkt.lat, kartenpunkt.lon);
  // Der Text selbst zählt vor der Rückrechnung: an einer UTM-Zonengrenze formatiert die erkannte
  // Koordinate in die Nachbarzone und wäre sonst ein anderer Punkt.
  const derselbe =
    alsText != null &&
    (text.trim() === alsText ||
      (getippt != null && formatKoordinate(getippt.lat, getippt.lon) === alsText));
  if (getippt && !derselbe) return { text, koordinate: getippt, quelle: 'koordinate' };
  if (kartenpunkt) return { text, koordinate: kartenpunkt, quelle: 'karte' };
  return { text, koordinate: null };
}

/**
 * Wert nach einem Punkt aus der Karte (Nadel gezogen, „Auf Karte wählen“): `quelle: 'karte'`, ein
 * Text bleibt. Ist er leer, steht die Koordinate als Text da (LLH-1534), damit der Punkt mit
 * gespeichert wird (`ortFelder` schickt eine Koordinate nur neben einem Text). Ist er eine
 * Koordinate (eingetragen oder getippt), zieht er mit: sonst nennte der Text einen anderen Ort als
 * die Nadel. Den Ortsnamen bietet danach „Als Adresse übernehmen“ an.
 */
export function nachKartenpunkt(
  vorher: OrtsfeldWert,
  punkt: LatLon,
  formatKoordinate: (lat: number, lon: number) => string,
): OrtsfeldWert {
  const alt = vorher.text.trim();
  const mitziehen = !alt || erkenneKoordinate(alt) != null;
  return {
    text: mitziehen ? formatKoordinate(punkt.lat, punkt.lon) : vorher.text,
    koordinate: punkt,
    quelle: 'karte',
  };
}

/**
 * Kartenvorschau unter dem Feld (LLH-1108, Spec `ortsfeld`, „Kartenvorschau am Feld“).
 */
export interface OrtsfeldKarte {
  /** Wofür der Ort steht („Einsatzort“); Name der Nadel, der Karte und des Dialogs. */
  etikett: string;
  /**
   * Im Einsatz: Ort-Zeile (Ortsname, Peilung zum nächsten Marker) und „Als Adresse übernehmen“
   * über die Ort-Vorschau des Einsatzes. Ohne Einsatz (LLH-1376) fragt das Feld die Ort-Vorschau
   * der Organisation, und nur für einen Punkt, der nicht aus einem Treffer stammt: dann stehen
   * Ortsname und „Als Adresse übernehmen“ da, ohne Peilung. Diesen Einstieg darf nur, wer
   * Einsätze anlegen darf.
   */
  einsatzId?: number;
  /** `typ:id` der bearbeiteten Sache, damit die Peilung nicht auf sie selbst zeigt. */
  exclude?: string;
  /** Wo „Auf Karte wählen“ ohne Koordinate beginnt, meist der Einsatzort. */
  umgebung?: LatLon | null;
  /** Höhe der Vorschau in Pixeln. */
  hoehe?: number;
  /**
   * Knopf „Eigene Position“ (LLH-1567, design.md D7): ein einmaliger Standort des Geräts wirkt wie
   * ein Punkt aus der Karte. Ohne sicheren Kontext oder Standort gesperrt mit Grund. Der Standort
   * wird nicht verfolgt und nur als Fundort gespeichert; bis dahin gilt er wie jeder Kartenpunkt
   * (Adressvorschau, Kacheln).
   */
  eigenePosition?: boolean;
}

/** Nur für Vorlesende: der Grund der Sperre steht so auch ohne Antippen am Knopf. */
const NUR_VORLESEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
};

/** Gründe, wenn der einmalige Standort scheitert. */
export const EIGENE_POSITION_VERWEIGERT = 'Standortzugriff verweigert';
export const EIGENE_POSITION_FEHLT = 'Kein Standort ermittelbar';

/** Vorgabehöhe der Vorschau unter dem Feld: klein, sie bestätigt den Ort. */
const VORSCHAU_HOEHE = 160;

export interface OrtsfeldGemeinsam {
  /**
   * Das Eingabefeld (React 19: `ref` als Prop). `Form.Item` reicht ihn herein; antds
   * `scrollToFirstError={{ focus: true }}` fokussiert darüber (LLH-1121).
   */
  ref?: Ref<InputRef>;
  id?: string;
  'aria-label'?: string;
  /** Prüffehler am Feld, wie `InlineAngabe` sie hineinreicht. */
  'aria-invalid'?: true;
  'aria-describedby'?: string;
  autoFocus?: boolean;
  value?: OrtsfeldWert;
  onChange?: (wert: OrtsfeldWert) => void;
  /**
   * Meldet, ob die Trefferliste offen ist — wie das Popup einer Auswahl. `InlineAngabe` reicht es
   * über `popup` herein: dann schließt Escape zuerst die Liste und verwirft erst danach die Zeile.
   */
  onOpenChange?: (offen: boolean) => void;
  /**
   * Zeichengrenze des Textes (`zeichenGrenze(max)` aus `components/zeichenGrenze.tsx`); die
   * passende Regel (`ortZeichenRegel`) prüft der Aufrufer am Text des Werts.
   */
  count?: InputProps['count'];
  /**
   * Schreibgeschützt (LLH-1832, Spec `storno-sperre`): nur der Text, markier- und kopierbar, ohne
   * Suche, Karte und Knöpfe. So steht ein offener Entwurf, wenn sein Datensatz storniert wurde.
   */
  readOnly?: boolean;
}

interface MitSuche {
  /** Die Suche des Einstiegs (im Einsatz oder in der Organisation). */
  suchen: (begriff: string) => Promise<OrtSucheAntwort>;
  /** Query-Key der Suche zu einem Begriff, aus `api/queryKeys.ts`. */
  suchSchluessel: (begriff: string) => QueryKey;
  /** Kartenvorschau mit ziehbarer Nadel und „Auf Karte wählen“; ohne nur das Feld. */
  karte?: OrtsfeldKarte;
  ohneSuche?: never;
}

interface OhneSuche {
  /**
   * Grund, warum nichts an den Geocoder geht (LLH-1108, Spec `ortsfeld`, „Ortsfeld ohne Suche“):
   * eine personenbezogene Adresse verlässt den Browser nie Richtung Geocoder. Das Feld ist dann
   * reiner Text, ohne Suche, Koordinatenerkennung und Karte.
   */
  ohneSuche: 'personenbezogen';
  suchen?: never;
  suchSchluessel?: never;
  karte?: never;
}

export type OrtsfeldProps = OrtsfeldGemeinsam & (MitSuche | OhneSuche);

/** Eine Suche: der Begriff und ihre laufende Nummer (je Enter oder Knopf eine neue). */
interface Anfrage {
  begriff: string;
  nr: number;
}

/**
 * Frische der Treffer im Client wie auf der Lagekarte: eine zweite Suche nach demselben Begriff
 * fragt nicht. Nur für `ok`; „ausgelastet“ und „nicht erreichbar“ verlangen einen neuen Versuch.
 */
const TREFFER_FRISCH_MS = 10 * 60_000;

/**
 * Ortsangabe mit Adresssuche (LFH-1175, Spec `ortsfeld`; Kern von LFH-1248). Gesucht wird nur auf
 * Enter oder „Ort suchen“, nie beim Tippen: der öffentliche Nominatim verbietet
 * Autovervollständigung, und der Takt des Servers gilt für alle (`pages/lagekarte/AGENTS.md`,
 * Ortssuche). Enter im Feld sucht und sendet das umgebende Formular NICHT ab; gespeichert wird
 * über dessen Knopf.
 *
 * Freitext bleibt erlaubt. Eine getippte Koordinate (jede Form der Sprungpalette) wird ohne Server
 * erkannt (LLH-1108). Mit `karte` stehen darunter die Vorschau mit ziehbarer Nadel, die Ort-Zeile
 * (Peilung nur im Einsatz) und „Auf Karte wählen“; mit `ohneSuche` ist das Feld reiner Text.
 *
 * Am gekoppelten Gerät fragt das Feld nie den Geocoder (LLH-1483): seine
 * Routenliste (`crates/lifeline-fuehrung/src/geraet/mod.rs`) kennt weder Ortssuche noch Ort-Vorschau. Dort fehlen „Ort
 * suchen“ und die Ort-Zeile; Text, getippte Koordinate und Karte bleiben. So erzeugt keine Maske
 * am Gerät eine 403, auch eine, die das Gerät nicht selbst abfängt.
 */
export function Ortsfeld(props: OrtsfeldProps) {
  if (props.ohneSuche !== undefined || props.readOnly) {
    const {
      ref,
      id,
      'aria-label': ariaLabel,
      'aria-invalid': ariaInvalid,
      'aria-describedby': ariaDescribedby,
      autoFocus,
      value,
      onChange,
      count,
      readOnly,
    } = props;
    // Nur Text: kein Knopf, Enter wie in jedem Feld, keine Erkennung, keine Karte. Beim
    // Schreibschutz bleibt die Koordinate am Wert unberührt; es gibt keine Änderung.
    return (
      <Input
        readOnly={readOnly}
        ref={ref}
        id={id}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedby}
        autoFocus={autoFocus}
        value={value?.text ?? ''}
        count={count}
        onChange={(e) => {
          if (!readOnly) onChange?.({ text: e.target.value, koordinate: null });
        }}
      />
    );
  }
  return <OrtsfeldMitSuche {...props} />;
}

function OrtsfeldMitSuche({
  ref,
  id,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedby,
  autoFocus,
  value = { text: '', koordinate: null },
  onChange,
  suchen,
  suchSchluessel,
  karte,
  onOpenChange,
  count,
}: OrtsfeldGemeinsam & MitSuche) {
  const { token, rollen } = useRollen();
  const online = useOnline();
  const { formatKoordinate } = useAnzeigeKonventionen();
  // Am gekoppelten Gerät keine Suche (LLH-1483): die Route steht nicht in seiner Liste.
  const sucheMoeglich = (useAuthOptional()?.geraet ?? null) == null;
  const [anfrage, setAnfrage] = useState<Anfrage | null>(null);
  const nrRef = useRef(0);
  const feldRef = useRef<InputRef>(null);
  // Der eigene `ref` bleibt für die Fokusrückgabe; der hereingereichte zeigt auf dasselbe Feld.
  useImperativeHandle(ref, () => feldRef.current as InputRef, []);
  const begriff = adressBegriff(value.text);
  const listeOffen = sucheMoeglich && online && anfrage !== null;

  // Offen/zu nur beim Wechsel melden; der Anfangszustand „zu“ ist keine Meldung.
  const gemeldetRef = useRef(false);
  useEffect(() => {
    if (gemeldetRef.current === listeOffen) return;
    gemeldetRef.current = listeOffen;
    onOpenChange?.(listeOffen);
  }, [listeOffen, onOpenChange]);

  function sucheStarten() {
    if (!sucheMoeglich || !online || begriff === null) return;
    nrRef.current += 1;
    setAnfrage({ begriff, nr: nrRef.current });
  }

  function tasten(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    // Strg/⌘ + Enter gehört der Erfassungshülle („speichern und nächste“, LLH-1407), sucht nicht.
    if (e.metaKey || e.ctrlKey) return;
    // Kein implizites Absenden des umgebenden Formulars: Enter sucht.
    e.preventDefault();
    sucheStarten();
  }

  /**
   * Escape am ganzen Feld (Eingabe, „Ort suchen“, Treffer): eine offene Liste schließt zuerst
   * allein; erst das nächste Escape gehört dem Formular (Zeile verwerfen, Dialog schließen).
   */
  function escape(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Escape' || !listeOffen) return;
    e.preventDefault();
    setAnfrage(null);
    fokusInsFeld();
  }

  /** Der Fokus fällt nicht auf `<body>`, wenn die Liste mit dem fokussierten Knopf aushängt. */
  function fokusInsFeld() {
    feldRef.current?.focus();
  }

  function waehlen(t: OrtTreffer) {
    onChange?.({
      text: t.kurz ?? t.name,
      koordinate: { lat: t.lat, lon: t.lon },
      quelle: 'adresse',
    });
    setAnfrage(null);
    fokusInsFeld();
  }

  return (
    <div
      onKeyDown={escape}
      style={{ display: 'flex', flexDirection: 'column', gap: token.marginXS, minWidth: 0 }}
    >
      {/* `minWidth: 0` am Feld: antds Eingabe bringt eine Mindestbreite mit und weitete am Handy
          das Raster der Zeile über 390 px (e2e `einsatzort-ortssuche.spec.ts`). */}
      <Space.Compact style={{ width: '100%', display: 'flex' }}>
        <Input
          ref={feldRef}
          style={{ flex: '1 1 auto', minWidth: 0 }}
          id={id}
          aria-label={ariaLabel}
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedby}
          autoFocus={autoFocus}
          value={value.text}
          count={count}
          onChange={(e) => {
            onChange?.(nachTextaenderung(value, e.target.value, formatKoordinate));
            setAnfrage(null);
          }}
          onKeyDown={tasten}
        />
        {sucheMoeglich && (
          <Button disabled={!online || begriff === null} onClick={sucheStarten}>
            Ort suchen
          </Button>
        )}
      </Space.Compact>
      {!sucheMoeglich ? null : !online ? (
        <div role="status" style={{ color: rollen.text2 }}>
          Adresssuche ohne Netz nicht verfügbar
        </div>
      ) : (
        anfrage && (
          <OrtsfeldTreffer
            anfrage={anfrage}
            suchen={suchen}
            suchSchluessel={suchSchluessel}
            onWaehlen={waehlen}
            onNeuerVersuch={fokusInsFeld}
          />
        )
      )}
      {karte && <OrtsfeldVorschau karte={karte} value={value} onChange={onChange} />}
    </div>
  );
}

/**
 * Kartenvorschau, Ort-Zeile und „Auf Karte wählen“ unter dem Feld (LLH-1108). Jeder Punkt aus der
 * Karte kommt mit `quelle: 'karte'` und lässt einen getippten Text stehen (`nachKartenpunkt`);
 * einen Ortsnamen gibt es nur als Vorschlag zum Übernehmen.
 */
function OrtsfeldVorschau({
  karte,
  value,
  onChange,
}: {
  karte: OrtsfeldKarte;
  value: OrtsfeldWert;
  onChange?: (wert: OrtsfeldWert) => void;
}) {
  const { rollen } = useRollen();
  const [waehlen, setWaehlen] = useState(false);
  const { formatKoordinate } = useAnzeigeKonventionen();
  const punkt = value.koordinate;
  const ausKarte = (p: LatLon) => onChange?.(nachKartenpunkt(value, p, formatKoordinate));
  // Der Standort kommt später: er wirkt auf den Wert, der dann im Feld steht, nicht auf den beim Tippen.
  const aktuell = useRef({ value, onChange });
  useLayoutEffect(() => {
    aktuell.current = { value, onChange };
  });
  // Karte nebenan (LLH-2729): Zeigt ein anderes Fenster die Lagekarte dieses Einsatzes, wählt ein
  // Tipp dort den Punkt statt des Dialogs. Er kommt später, wie der Standort.
  const nebenan = useOrtWahlNebenan(karte.einsatzId, (p) => {
    const { value: jetzt, onChange: melden } = aktuell.current;
    melden?.(nachKartenpunkt(jetzt, p, formatKoordinate));
  });
  // Der zuletzt geholte Standort: solange der Punkt er ist, merkt die Ort-Vorschau sich nichts.
  const [eigenerPunkt, setEigenerPunkt] = useState<LatLon | null>(null);
  const istEigenerPunkt =
    punkt != null &&
    eigenerPunkt != null &&
    punkt.lat === eigenerPunkt.lat &&
    punkt.lon === eigenerPunkt.lon;
  const [ortet, setOrtet] = useState(false);
  const [ortungsFehler, setOrtungsFehler] = useState<string | null>(null);
  const verfuegbarkeit = karte.eigenePosition ? eigenpositionVerfuegbarkeit() : null;
  const sperrGrund =
    verfuegbarkeit == null || verfuegbarkeit === 'bereit'
      ? null
      : EIGENPOSITION_SPERRGRUND[verfuegbarkeit];
  const grundId = useId();
  const eingehaengt = useRef(true);
  useEffect(() => {
    eingehaengt.current = true;
    return () => {
      eingehaengt.current = false;
    };
  }, []);

  function eigenePositionHolen() {
    setOrtungsFehler(null);
    setOrtet(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (!eingehaengt.current) return;
        setOrtet(false);
        const { value: jetzt, onChange: melden } = aktuell.current;
        const standort = { lat: p.coords.latitude, lon: p.coords.longitude };
        setEigenerPunkt(standort);
        melden?.(nachKartenpunkt(jetzt, standort, formatKoordinate));
      },
      (e) => {
        if (!eingehaengt.current) return;
        setOrtet(false);
        setOrtungsFehler(
          e.code === e.PERMISSION_DENIED ? EIGENE_POSITION_VERWEIGERT : EIGENE_POSITION_FEHLT,
        );
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
    );
  }

  return (
    <>
      {punkt && (
        <Kartenausschnitt
          punkt={punkt}
          etikett={karte.etikett}
          hoehe={karte.hoehe ?? VORSCHAU_HOEHE}
          onVerschieben={ausKarte}
        />
      )}
      {punkt && (karte.einsatzId != null || value.quelle !== 'adresse') && (
        <OrtVorschlag
          einsatzId={karte.einsatzId ?? null}
          exclude={karte.exclude}
          wert={{ ...value, koordinate: punkt }}
          merken={!istEigenerPunkt}
          onUebernehmen={(ortsname) =>
            onChange?.({ text: ortsname, koordinate: punkt, quelle: 'karte' })
          }
        />
      )}
      <Stapel richtung="zeile" umbruch ausrichten="mitte" abstand="xs">
        {!punkt && <span style={{ color: rollen.text2 }}>Nicht verortet</span>}
        <Button
          aria-pressed={nebenan.laeuft || undefined}
          type={nebenan.laeuft ? 'primary' : 'default'}
          onClick={() => {
            if (!nebenan.starte()) setWaehlen(true);
          }}
        >
          Auf Karte wählen
        </Button>
        {nebenan.laeuft && <Button onClick={nebenan.abbrechen}>Abbrechen</Button>}
        {karte.eigenePosition &&
          (sperrGrund == null ? (
            <Button
              loading={ortet}
              aria-describedby={ortungsFehler ? grundId : undefined}
              onClick={eigenePositionHolen}
            >
              Eigene Position
            </Button>
          ) : (
            // `aria-disabled` statt `disabled`: der Tipp zeigt den Grund (auf Touch erscheint
            // kein `title`), wie der Knopf der Eigenposition an der Lagekarte.
            <>
              <Popover trigger={['click']} content={sperrGrund}>
                <Button
                  aria-disabled
                  aria-describedby={grundId}
                  style={{ color: rollen.gedaempft, cursor: 'not-allowed' }}
                >
                  Eigene Position
                </Button>
              </Popover>
              <span id={grundId} style={NUR_VORLESEN}>
                {sperrGrund}
              </span>
            </>
          ))}
        {ortungsFehler && sperrGrund == null && (
          <span id={grundId} role="status" style={{ color: rollen.text2 }}>
            {ortungsFehler}
          </span>
        )}
      </Stapel>
      <KarteWaehlen
        offen={waehlen}
        etikett={karte.etikett}
        punkt={punkt}
        umgebung={karte.umgebung}
        onUebernehmen={(p) => {
          ausKarte(p);
          setWaehlen(false);
        }}
        onAbbrechen={() => setWaehlen(false)}
      />
    </>
  );
}

/**
 * Ort-Zeile (Ortsname, im Einsatz mit Peilung) und, wenn der Punkt nicht aus einem Treffer stammt,
 * der Ortsname als Vorschlag für den Text. Übernommen wird nur auf Knopfdruck; der getippte Text bleibt sonst.
 */
function OrtVorschlag({
  einsatzId,
  exclude,
  wert,
  merken,
  onUebernehmen,
}: {
  /** `null`: ohne Einsatz, Ort-Vorschau der Organisation (nur der Ortsname). */
  einsatzId: number | null;
  exclude?: string;
  wert: OrtsfeldWert & { koordinate: LatLon };
  /** `false` bei der eigenen Position: der Ortsname bleibt nicht im Local-Store. */
  merken: boolean;
  onUebernehmen: (ortsname: string) => void;
}) {
  const { data } = useOrtVorschau(einsatzId, wert.koordinate, exclude, undefined, merken);
  const ortsname = data?.ortsname?.trim();
  const vorschlagen =
    (wert.quelle === 'karte' || wert.quelle === 'koordinate') &&
    !!ortsname &&
    ortsname !== wert.text.trim();
  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0 }}
    >
      <OrtZeile einsatzId={einsatzId} koord={wert.koordinate} exclude={exclude} merken={merken} />
      {vorschlagen && (
        <Button type="link" style={{ paddingInline: 0 }} onClick={() => onUebernehmen(ortsname)}>
          Als Adresse übernehmen
        </Button>
      )}
    </div>
  );
}

/**
 * Treffer einer Suche. Eigene Komponente, weil nur sie den Server fragt: der Query-Key hängt am
 * Begriff, ohne Anfrage gibt es keinen.
 */
function OrtsfeldTreffer({
  anfrage,
  suchen,
  suchSchluessel,
  onWaehlen,
  onNeuerVersuch,
}: {
  anfrage: Anfrage;
  suchen: (begriff: string) => Promise<OrtSucheAntwort>;
  suchSchluessel: (begriff: string) => QueryKey;
  onWaehlen: (t: OrtTreffer) => void;
  /** Vor „Erneut suchen“: der Knopf hängt mit der Antwort aus, der Fokus geht ins Feld. */
  onNeuerVersuch: () => void;
}) {
  const { token, rollen } = useRollen();
  const abfrage = useQuery({
    queryKey: suchSchluessel(anfrage.begriff),
    queryFn: () => suchen(anfrage.begriff),
    staleTime: (q) =>
      q.state.data != null && !istFehlzustand(q.state.data) ? TREFFER_FRISCH_MS : 0,
    retry: false,
  });
  const { refetch, isError, data } = abfrage;

  // Eine neue Suche nach demselben Begriff fragt nach einem Fehlzustand neu, wie „Erneut suchen“.
  const gefragtFuerRef = useRef(anfrage.nr);
  useEffect(() => {
    if (gefragtFuerRef.current === anfrage.nr) return;
    gefragtFuerRef.current = anfrage.nr;
    if (isError || (data != null && istFehlzustand(data))) void refetch();
  }, [anfrage.nr, isError, data, refetch]);

  if (abfrage.isPending) {
    return (
      <div role="status" style={{ color: rollen.text2 }}>
        Sucht …
      </div>
    );
  }

  const aussage = adressAussage(anfrage.begriff, data, isError);
  if (aussage) {
    const nochmal = isError || (data != null && istFehlzustand(data));
    return (
      <Stapel role="status" richtung="zeile" umbruch ausrichten="mitte" abstand="xs">
        {aussage}
        {nochmal && (
          <Button
            loading={abfrage.isFetching}
            onClick={() => {
              onNeuerVersuch();
              void refetch();
            }}
          >
            Erneut suchen
          </Button>
        )}
      </Stapel>
    );
  }

  return (
    <ul
      aria-label="Treffer"
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'flex',
        flexDirection: 'column',
        border: `1px solid ${rollen.linie}`,
      }}
    >
      {(data?.treffer ?? []).map((t, i) => (
        <li key={`${i}:${t.lat},${t.lon}`} style={{ minWidth: 0 }}>
          <Button
            type="text"
            block
            onClick={() => onWaehlen(t)}
            style={{
              height: 'auto',
              minWidth: 0,
              maxWidth: '100%',
              minHeight: token.controlHeight,
              paddingBlock: token.paddingXXS,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              justifyContent: 'center',
              textAlign: 'start',
              whiteSpace: 'normal',
            }}
          >
            <span style={{ overflowWrap: 'anywhere' }}>{t.kurz ?? t.name}</span>
            {t.quelle === 'offline_karte' && (
              <span style={{ color: rollen.text2, fontSize: token.fontSizeSM }}>
                {OFFLINE_KARTE_ZUSATZ}
              </span>
            )}
            {t.kurz && (
              <span
                // Umbrechen statt abschneiden: eine Zeile ohne Umbruch ginge mit voller Breite in die
                // Mindestbreite des Rasters ein und weitete die Seite am Handy.
                style={{
                  color: rollen.text2,
                  fontSize: token.fontSizeSM,
                  overflowWrap: 'anywhere',
                }}
              >
                {t.name}
              </span>
            )}
          </Button>
        </li>
      ))}
    </ul>
  );
}
