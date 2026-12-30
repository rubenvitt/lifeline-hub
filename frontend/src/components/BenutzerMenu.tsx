import {
  IconAbmelden,
  IconChevronRunter,
  IconDokumente,
  IconGlocke,
  IconHilfe,
  IconKarte,
  IconPerson,
  IconPosteingang,
} from '../icons';
import {
  Avatar,
  Button,
  Dropdown,
  Space,
  Typography,
  theme,
  type DropdownProps,
  type MenuProps,
} from 'antd';
import type { CSSProperties, KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { istUngelesen, useVersionsstand } from '../neuigkeiten/useVersionsstand';
import { NEUIGKEITEN_PFAD } from '../neuigkeiten/pfad';
import { BENACHRICHTIGUNGEN_PFAD, HILFE_PFAD, hilfePfad, kartePfad } from '../routing/deeplinks';
import { useAuth } from '../auth/AuthContext';
import { useKopfFarbe } from './kopfGrund';
import { RAHMEN_OBEN_VAR } from './rahmenOben';
import { useAbmeldenRueckfrage } from '../auth/AbmeldenRueckfrage';
import { useHilfeSeitenleiste } from '../hilfe/HilfeSeitenleisteProvider';
import { useDichte } from '../theme/ThemeModeProvider';
import { farbenDunkel, rahmenFarben, schriftskala } from '../theme/tokens';
import AnzeigeLeisten, { ANZEIGE_GRUPPE } from './AnzeigeLeisten';
import { useViewport } from './useViewport';
import { Marke } from './instrument/Marke';
import { KEINE_ROLLE, kontoRollenNamen } from '../einsatz/rollenVokabular';
import MetaZeile from './instrument/MetaZeile';
import { schriftStil } from './instrument/rollenwerte';
import Textstufe from './instrument/Textstufe';

/** Initialen aus dem Anzeigenamen (erstes + letztes Wort, sonst erste zwei Zeichen). */
function initialen(name: string): string {
  const teile = name.trim().split(/\s+/).filter(Boolean);
  if (teile.length === 0) return '?';
  if (teile.length === 1) return teile[0].slice(0, 2).toUpperCase();
  return (teile[0][0] + teile[teile.length - 1][0]).toUpperCase();
}

/** Breite des geöffneten Menüs ab `md` (LLH-1642): die drei Leisten tragen ihre Wörter ganz. */
const MENUE_BREITE = 320;
/**
 * Breite ab `md` im Handschuh-Betrieb (D12): fünf Helligkeitsstufen à 72 px plus Zielabstand
 * (2 × 8 px), Fugen und Rand brauchen 446 px. Die Gruppe „Anzeige“ rückt seit dem Steuerelement-
 * Polster aus dem Raster (`tfabqe09`, `controlPaddingHorizontal` = 24 px im Handschuh) beidseits
 * um 24 px ein; mit 480 px blieben jeder Stufe 69 px. 504 = 456 Leiste (vorher bei 12 px Polster)
 * + 2 × 24 px.
 */
const MENUE_BREITE_HANDSCHUH = 504;

/** Deckel des Etiketts am Trigger: längere Funktionen und Namen enden mit „…“. */
const ETIKETT_DECKEL = 180;

/**
 * Feste Breite des Etiketts mit `hasFixedWidth` (LLH-1272): „Einsatzleitung“ und gängige Namen
 * passen (75 px), Längeres endet mit „…“ und steht ganz im `title` und im Menükopf. Nicht der
 * Deckel: 180 px schoben die Umbruchkante des Kopfs in `komfortabel` über den Fükw (1366 px) und in
 * `kompakt` auf 1280 px; mit 120 px liegen sie bei ~1340 bzw. ~1220 px.
 */
const ETIKETT_PLATZ = 120;

/**
 * Tab im geöffneten Menü (LLH-1642 D2): `rc-menu` wandert mit den Pfeilen nur über `menuitem`s,
 * und `rc-dropdown` schließt beim zweiten Tab. Die Segmente der Gruppe „Anzeige“ wären so per
 * Tastatur unerreichbar. Deshalb führt Tab vom Menü in die Gruppe und darin von Leiste zu Leiste
 * (je das gewählte Segment, roving tabindex); Tab hinter der letzten Leiste und Umschalt+Tab vor der
 * ersten fallen an `rc-dropdown` durch und schließen das Menü wie bisher. Das Abfangen am `<ul>`
 * des Menüs reicht, weil React im Portal-Behälter lauscht und `stopPropagation` damit vor dem
 * `window`-Lauscher von `rc-dropdown` greift.
 */
function handleMenuKeyDown(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Tab') return;
  const gruppe = e.currentTarget.querySelector<HTMLElement>(`[data-lfh="${ANZEIGE_GRUPPE}"]`);
  if (!gruppe) return;
  const halte = [...gruppe.querySelectorAll<HTMLElement>('[role="radio"][tabindex="0"]')];
  if (halte.length === 0) return;
  const jetzt = halte.indexOf(document.activeElement as HTMLElement);
  const ziel = jetzt === -1 ? (e.shiftKey ? halte.length - 1 : 0) : jetzt + (e.shiftKey ? -1 : 1);
  if (ziel < 0 || ziel >= halte.length) return;
  e.preventDefault();
  e.stopPropagation();
  halte[ziel]!.focus();
}

/**
 * Identitäts-Menü in der Topbar: Avatar + Name als Trigger, Dropdown mit Rollen-Übersicht und
 * Funktion, darunter Profil, die Gruppe „Anzeige“ (LLH-1642), Benachrichtigungen, Neuigkeiten,
 * Hilfe und als letzter Eintrag Abmelden mit Rückfrage (LLH-1730, Spec `benutzermenue`; Rückmeldung
 * und Lizenzen stehen auf der Hilfe-Seite). Holt sich Benutzer und Rückfrage selbst, damit es in
 * beiden Layout-Ebenen gleich nutzbar ist.
 *
 * DIE INITIALEN STEHEN NEUTRAL: eine 24-px-Kachel auf `flaeche3`. Rot ist im Rahmen genau
 * zweimal vergeben (Quadrat der Bildmarke, aktive Rail-Marke). Neben der Kachel steht ab `xl` die
 * FUNKTION (`funktion`, z. B. „S2 Lage"), sonst der Anzeigename. Die Funktion leitet das Backend
 * ab (`EinsatzAnzeige.meine_funktion`, LFH-615), dieselbe Ableitung wie im ETB-Snapshot.
 *
 * DIE SCHWELLE `xl` GILT NUR DEM TRIGGER: darunter schrumpft er auf den Avatar, damit der Kopf
 * auf dem Führungs-Tablet einzeilig bleibt. Die Gruppe „Anzeige“ hängt an KEINER Breite: sie ist
 * der einzige sichtbare Bedienweg mit aktivem Wert für Darstellung, Bediendichte und Helligkeit
 * (die Kommandopalette zeigt keinen an), und A1 weist Tablet und Handschirm `komfortabel` und
 * `handschuh` zu. Angebunden in {@link AnzeigeLeisten}, NICHT über die Kommandopalette: deren Hook
 * wirft außerhalb seines Providers, und der Test-Wrapper rendert keinen.
 *
 * `hasFixedWidth` (im Einsatz-Kopf, LLH-1272): das Etikett hält die Breite {@link ETIKETT_PLATZ},
 * statt sich nach dem Text zu richten. Die Funktion kommt erst mit dem Einsatz, davor steht der
 * Name, und an der Umbruchkante des Kopfs reichten 4 px Unterschied für eine zweite Kopfzeile:
 * Rail, Panel und Inhalt sprangen 52 px (CLS 0,556). Der längste Wortlaut ist nicht bekannt,
 * deshalb eine feste Breite.
 *
 * `hilfeDaneben` (im Einsatz-Kopf, LLH-1731 D4/D5): ab `lg` mit Maus öffnet „Hilfe“ in einem neuen Tab, in
 * der Desktop-App in einem Nebenfenster, und der Einsatz bleibt im ersten Tab mit seinen Alarmen.
 * Die Herkunft reist dann als `von` in der Adresse, weil ein neuer Tab den History-State nicht
 * erbt. Am Handy und am Tablet verdeckte ein zweiter Tab den Einsatz nur; dort bleibt es beim selben
 * Tab.
 *
 * `inNavigation` (LLH-1728, D3): am Handy steht der Auslöser im Fuß des Drawers „Navigation“ statt
 * im Kopf. Dann ist er eine volle Zeile mit Kachel und Name (oder Funktion) in den Farben der
 * Fläche, nicht des dunklen Rahmens, und das Menü öffnet nach oben. Das Menü selbst bleibt gleich.
 *
 * `hilfeZurSeite` (LLH-1824): wo der Kopf für den Knopf „?“ keinen Platz hat (App-Rahmen unter
 * `md`, Einsatz-Kopf von `md` bis unter `xl`), steht „Hilfe zu dieser Seite“ als Eintrag vor „Hilfe“
 * und öffnet die Seitenleiste. Am Handy (unter `md`) ersetzt er „Hilfe“, die Seitenleiste verlinkt
 * die volle Hilfe (Entscheidung 20.11.2026). Ohne Leiste (Gerät, Hilfeseite) fehlt der Eintrag.
 *
 * `hasUmstaende={false}` (im neuen Rahmen, LLH-2688): ohne die Gruppe „Umstände“. Dort stehen Licht,
 * Hand und Helligkeit allein im Blatt „Umstände“ des Kopfs; zwei Stellen für dieselbe Wahl gäbe es
 * sonst nebeneinander.
 *
 * Unter `md` und im Handschuh-Betrieb fehlt im Kopf die Versionszeile; sie steht in der Hilfe.
 */
/**
 * Aus der Navigation darf das Menü seitlich ins Fenster rücken (`shiftX`, LLH-1728). antds Typ
 * `AdjustOverflow` kennt `shiftX` nicht, `getOverflowOptions` (`antd/es/_util/placements`)
 * übernimmt es aber aus jedem Objekt; e2e `rahmen-stehen-bleiben` belegt die Lage im Fenster.
 */
const INS_FENSTER = { adjustY: 1, shiftX: true } as unknown as DropdownProps['autoAdjustOverflow'];

export default function BenutzerMenu({
  funktion,
  hasFixedWidth = false,
  hilfeDaneben = false,
  hilfeZurSeite = false,
  inNavigation = false,
  hasUmstaende = true,
  onVorHilfe,
}: {
  funktion?: string | null;
  hasFixedWidth?: boolean;
  hilfeDaneben?: boolean;
  hilfeZurSeite?: boolean;
  inNavigation?: boolean;
  /** Mit der Gruppe „Umstände“ (Licht, Hand, Helligkeit); im neuen Rahmen ohne. */
  hasUmstaende?: boolean;
  /** Läuft, bevor „Hilfe zu dieser Seite“ die Seitenleiste öffnet, etwa um ein Blatt zu schließen. */
  onVorHilfe?: () => void;
} = {}) {
  const { benutzer } = useAuth();
  const abmelden = useAbmeldenRueckfrage();
  const navigate = useNavigate();
  const location = useLocation();
  const { oeffneHilfe } = useHilfeSeitenleiste();
  const { data: versionsstand } = useVersionsstand();
  const neuigkeitenUngelesen = istUngelesen(versionsstand);
  const { token } = theme.useToken();
  const farbe = useKopfFarbe();
  // ALLE Hooks vor dem frühen Rückgabewert unten — sonst wechselt die Hook-Reihenfolge, sobald
  // der Benutzer eintrifft.
  const { abBreite, istBeruehrung } = useViewport();
  // Handschuh (LLH-1642 D11): Kopf knapper — sonst läge am Handy unter dem zweizeiligen App-Kopf
  // die Leiste „Helligkeit“ unter dem Rand. Profil und Abmelden nebeneinander entfällt mit LLH-1730.
  const isKnapp = useDichte().dichte === 'handschuh';
  // Funktion und Pfeil erst ab `xl`: auf dem Führungs-Tablet brächen sie die Kopfzeile um.
  const breit = abBreite('xl');
  // Hilfe neben dem Einsatz nur am breiten Schirm mit Maus (LLH-1731 D4): unter `lg` Handy und
  // Tablet hochkant, mit grobem Zeiger das Führungs-Tablet quer (1024–1280 px). Dort verdeckte ein
  // zweiter Tab den Einsatz nur. Die Zeigerart, nicht die Breite, erkennt das Tablet (`useViewport`).
  const isHilfeImNeuenTab = hilfeDaneben && abBreite('lg') && !istBeruehrung;
  const isHandy = !abBreite('md');
  // Ohne Versionszeile im Kopf: im Handschuh-Betrieb (LLH-1818) und am Handy in jeder Dichte
  // (Entscheidung 20.11.2026) — mit den Rollenmarken ragte „Abmelden“ in `komfortabel` sonst
  // unter den Fensterrand. Die Version steht in der Hilfe.
  const isOhneVersion = isKnapp || isHandy;
  // Am Handy ersetzt „Hilfe zu dieser Seite“ den Eintrag „Hilfe“ (Entscheidung 20.11.2026): beide
  // zusammen kosteten „Abmelden“ den Platz im Fenster; die Seitenleiste verlinkt die volle Hilfe.
  const isHilfeZurSeite = hilfeZurSeite && Boolean(oeffneHilfe);
  // Unter `md` (Handschirm) nimmt das Menü die Fensterbreite abzüglich 2 × 8 px Rand.
  const menueBreite = isHandy
    ? 'calc(100vw - 16px)'
    : isKnapp && hasUmstaende
      ? MENUE_BREITE_HANDSCHUH
      : MENUE_BREITE;
  // HÖHE BIS ZUM FENSTERRAND (alpha-rot 13.12.): antd begrenzt senkrechte Dropdown-Menüs auf
  // `100vh − 2,5 × controlHeightLG` (Rand für einen Auslöser in der Fenstermitte), in `komfortabel`
  // 150 px. Das Menü hängt aber unter dem Kopf: am Handy schnitt die Grenze „Abmelden“ ab, seit
  // „Karte“ im Menü steht, obwohl darunter noch Platz war. Darum zählt der Platz unter dem
  // klebenden Rahmen (`--lfh-rahmen-oben`, gemessen; am Handy der Kopf allein) bis auf einen Rand
  // von 8 px. Aus der Navigation öffnet es nach oben, dort bleibt die Grenze von antd.
  const menueStil = inNavigation
    ? { width: menueBreite }
    : {
        width: menueBreite,
        maxHeight: `calc(100dvh - var(${RAHMEN_OBEN_VAR}, 0px) - ${token.marginXS * 2}px)`,
      };

  // Am Handy stehen „Profil“ und „Karte“ nebeneinander, je eine halbe Zeile (alpha-rot 13.12.).
  const halbeZeile: CSSProperties | undefined = isHandy
    ? {
        display: 'inline-flex',
        // Der Eintrag ist `content-box` mit 20 px Polster je Seite: ohne `border-box` passten zwei
        // halbe Zeilen nicht nebeneinander.
        boxSizing: 'border-box',
        width: '50%',
        verticalAlign: 'top',
      }
    : undefined;

  if (!benutzer) return null;

  // Rollen aus dem Rollen-Vokabular (LLH-1818); ohne Rolle keine Marke.
  const rollenTags = kontoRollenNamen(benutzer)
    .filter((name) => name !== KEINE_ROLLE)
    .map((name) => (
      <Marke key={name} style={{ marginInlineEnd: 0 }}>
        {name}
      </Marke>
    ));

  const items: MenuProps['items'] = [
    {
      key: 'kopf',
      type: 'group',
      label: (
        <div
          data-testid="benutzermenue-kopf"
          style={{
            display: 'flex',
            gap: token.margin,
            alignItems: 'flex-start',
            paddingBlock: token.paddingXS,
          }}
        >
          <Avatar
            shape="square"
            style={{
              backgroundColor: token.colorFillSecondary,
              color: token.colorText,
              fontFamily: token.fontFamilyCode,
              flexShrink: 0,
            }}
          >
            {initialen(benutzer.anzeigename)}
          </Avatar>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                columnGap: token.marginSM,
                rowGap: token.marginXS,
              }}
            >
              <Typography.Text
                strong
                style={{ fontSize: schriftskala.text.groesse, lineHeight: 1.3 }}
              >
                {benutzer.anzeigename}
              </Typography.Text>
              {isKnapp && rollenTags.length > 0 && (
                <Space size={token.marginXS} wrap>
                  {rollenTags}
                </Space>
              )}
            </div>
            {/* Knapp in einer Zeile und ohne Version (LLH-1818): neben der Marke „Führungskraft
                der Organisation“ bräche der Kopf sonst um, und „Helligkeit“ läge am Handy unter dem
                Rand. Die Version steht in der Hilfe, der volle Benutzername im Titel. */}
            {isKnapp ? (
              <div
                title={`@${benutzer.benutzername}`}
                style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
              >
                <Textstufe stufe="textKlein" ton="schwach">
                  @{benutzer.benutzername}
                </Textstufe>
              </div>
            ) : (
              <MetaZeile>
                <MetaZeile.Teil>@{benutzer.benutzername}</MetaZeile.Teil>
              </MetaZeile>
            )}
            {/* Die Funktion auf JEDER Breite (LFH-952, U89): am Auslöser steht sie erst ab `xl`, auf
                Tablet und Handy war sie sonst nirgends zu sehen. */}
            {funktion && (
              <Typography.Text
                data-lfh="benutzermenue-funktion"
                style={{
                  display: 'block',
                  fontSize: schriftskala.textKlein.groesse,
                  marginTop: token.marginXS,
                }}
              >
                {funktion}
              </Typography.Text>
            )}
            {!isKnapp && rollenTags.length > 0 && (
              <div style={{ marginTop: token.marginSM }}>
                <Space size={token.marginXS} wrap>
                  {rollenTags}
                </Space>
              </div>
            )}
            {!isOhneVersion && (
              <Typography.Text
                type="secondary"
                style={{
                  display: 'block',
                  fontSize: schriftskala.textKlein.groesse,
                  marginTop: token.marginSM,
                }}
              >
                Version {__APP_VERSION__}
              </Typography.Text>
            )}
          </div>
        </div>
      ),
    },
    // KEIN TRENNER ZWISCHEN KOPF UND PROFIL (LLH-1730, design.md D1): der Trenner vor „Abmelden“
    // kostete am Handy in `komfortabel` die letzten 5 px, „Abmelden“ ragte unter den Rand. Der Kopf
    // ist als Gruppe ohnehin abgesetzt.
    { key: 'profil', icon: <IconPerson />, label: 'Profil', style: halbeZeile },
    // Karte ohne Einsatz (LLH-2574) für jedes Konto. Aus der Kopfzeile hierher (Ruben, 13.12.):
    // dort brach der Eintrag den Kopf am Handy in zwei Zeilen. Am Handy teilt sie sich die Zeile
    // mit „Profil“: eine Zeile mehr schob „Abmelden“ in `komfortabel` halb unter den Rand.
    { key: 'karte', icon: <IconKarte />, label: 'Karte', style: halbeZeile },
    // AUF JEDER BREITE (LFH-392, LLH-1642): die Kopfzeile ist die Aktionsreihe, eine Einstellung
    // gehört dort nicht hinein. Wer das an eine Breite hängt, nimmt allen drei Achsen ihren
    // einzigen sichtbaren Bedienweg mit aktivem Wert — die Palette zeigt keinen
    // (`command-palette/typen.ts` kennt kein Zustandsfeld). Inhalt eines Gruppentitels, kein
    // `menuitem`: eine Wahl schließt das Menü nicht.
    ...(hasUmstaende
      ? [
          { type: 'divider' as const },
          { key: 'anzeige', type: 'group' as const, label: <AnzeigeLeisten /> },
        ]
      : []),
    { type: 'divider' },
    // Welche Hinweise kommen, stellt jede Person für sich ein (design.md D6).
    { key: 'benachrichtigungen', icon: <IconPosteingang />, label: 'Benachrichtigungen' },
    // Die Neuigkeiten mit einem Punkt, solange die laufende Version noch nicht gelesen ist (Spec
    // `neuigkeiten`). Der Punkt trägt den Zustand, nicht die Farbe allein: der Eintrag bleibt benannt.
    {
      key: 'neuigkeiten',
      icon: <IconGlocke />,
      label: (
        <span data-lfh="neuigkeiten-eintrag">
          Neuigkeiten
          {neuigkeitenUngelesen && (
            <span
              data-lfh="neuigkeiten-punkt"
              role="img"
              aria-label="ungelesen"
              style={{
                display: 'inline-block',
                width: 8,
                height: 8,
                marginLeft: token.marginSM,
                borderRadius: '50%',
                backgroundColor: token.colorPrimary,
                verticalAlign: 'middle',
              }}
            />
          )}
        </span>
      ),
    },
    // Hilfe (LFH-1096). Rückmeldung (LLH-1549) und Lizenzhinweis (LFH-1000) stehen seit LLH-1642
    // auf der Hilfe-Seite; die Hilfe bekommt den Pfad mit, aus dem sie geöffnet wurde, damit die
    // Rückmeldung dort den Bereich der App vorbefüllt (design.md D5).
    // Hilfe zur Seite, wo der Kopf für „?“ keinen Platz hat (LLH-1824, `hilfeZurSeite`); am Handy
    // statt „Hilfe“ (`isHilfeZurSeite`, oben).
    ...(isHilfeZurSeite
      ? [{ key: 'hilfe-seite', icon: <IconHilfe />, label: 'Hilfe zu dieser Seite' }]
      : []),
    ...(isHilfeZurSeite && isHandy
      ? []
      : [{ key: 'hilfe', icon: <IconDokumente />, label: 'Hilfe' }]),
    // ZULETZT, DURCH EINEN TRENNER ABGESETZT (LLH-1730, Spec `benutzermenue`): direkt unter
    // „Profil“ (LFH-952) lag es im Griff, und ein Klick beendete die Sitzung sofort. Jetzt steht es
    // am Ende, wo man es sucht, und fragt zurück. Seit LLH-1642 passt das Menü am Handy in
    // `komfortabel` ganz ins Fenster; im Handschuh-Betrieb rollt es bis hierher.
    { type: 'divider' },
    { key: 'abmelden', icon: <IconAbmelden />, label: 'Abmelden', danger: true },
  ];

  const onClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'profil') navigate('/profil');
    else if (key === 'karte') navigate(kartePfad());
    else if (key === 'abmelden') abmelden.open();
    else if (key === 'hilfe-seite') {
      onVorHilfe?.();
      oeffneHilfe?.('seite');
    } else if (key === 'hilfe' && isHilfeImNeuenTab) {
      window.open(hilfePfad({ von: location.pathname }), '_blank', 'noopener');
    } else if (key === 'hilfe') navigate(HILFE_PFAD, { state: { von: location.pathname } });
    else if (key === 'neuigkeiten') navigate(NEUIGKEITEN_PFAD);
    else if (key === 'benachrichtigungen') navigate(BENACHRICHTIGUNGEN_PFAD);
  };

  return (
    <>
      <Dropdown
        menu={{ items, onClick, onKeyDown: handleMenuKeyDown, style: menueStil }}
        trigger={['click']}
        placement={inNavigation ? 'topLeft' : 'bottomRight'}
        // Aus der Navigation ist das Menü breiter als der Platz rechts vom Auslöser: es rückt in
        // das Fenster, statt rechts abgeschnitten zu stehen (LLH-1728).
        {...(inNavigation ? { autoAdjustOverflow: INS_FENSTER } : {})}
      >
        <Button
          type="text"
          data-lfh="benutzermenue"
          aria-label="Benutzermenü"
          block={inNavigation}
          style={{
            // Im Kopf reichen 40 px als kompakter Boden (LFH-460); im Drawer am Handy hält die
            // Zeile den Boden der übrigen Drawer-Ziele, 48 px (Gate 3, `mitA1Boden`, LLH-1728).
            height: Math.max(inNavigation ? 48 : 40, token.controlHeight),
            minWidth: token.controlHeight,
            padding: `0 ${token.paddingXS}px`,
            color: inNavigation ? token.colorText : farbe(rahmenFarben.gedaempft),
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: inNavigation ? 'flex-start' : undefined,
            gap: token.marginSM,
          }}
        >
          {/* Initialen-Kachel 24 px, quadratisch. Kein antd-`Avatar`: der färbt über
            `colorTextLightSolid`, der Kopf ist aber in beiden Modi dunkel — die Kachel liest die
            Nachtrollen wie der übrige Rahmen. */}
          <span
            style={{
              width: 24,
              height: 24,
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: farbe(rahmenFarben.aktiv),
              color: farbe(farbenDunkel.text2),
              ...schriftStil('meta'),
            }}
          >
            {initialen(benutzer.anzeigename)}
          </span>
          {/* Unter `xl` bleibt die Kachel allein; der Name steht in der Kopfgruppe des Dropdowns, das
            `aria-label` benennt den Trigger. Höhe und Mindestbreite folgen der Dichte; der Höhenboden
            steht am `height` des Knopfs (LFH-460, im Drawer LLH-1728). */}
          {inNavigation && (
            <span
              style={{
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {funktion ?? benutzer.anzeigename}
            </span>
          )}
          {breit && !inNavigation && (
            <>
              <span
                title={hasFixedWidth ? (funktion ?? benutzer.anzeigename) : undefined}
                style={{
                  // `inline-block`: antd hüllt die Kinder des Knopfs in ein Inline-`span`, eine
                  // Breite griffe sonst nicht. Mit `overflow: hidden` läge seine Grundlinie an der
                  // Unterkante; `middle` hält den Text auf der Höhe des Pfeils.
                  display: 'inline-block',
                  verticalAlign: 'middle',
                  width: hasFixedWidth ? ETIKETT_PLATZ : undefined,
                  maxWidth: hasFixedWidth ? ETIKETT_PLATZ : ETIKETT_DECKEL,
                  textAlign: 'start',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  fontSize: schriftskala.textKlein.groesse,
                }}
              >
                {funktion ?? benutzer.anzeigename}
              </span>
              <IconChevronRunter size={10} style={{ opacity: 0.65 }} />
            </>
          )}
        </Button>
      </Dropdown>
      {abmelden.dialog}
    </>
  );
}
