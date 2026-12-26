import {
  IconGlocke,
  IconGlockeAus,
  IconHakenKreis,
  IconMonitor,
  IconPosteingang,
  IconVerbotsschild,
} from '../icons';
import { Button, Dropdown, Tooltip, theme } from 'antd';
import type { CSSProperties, ReactNode } from 'react';
import { eingaengeName, oeffneEingaenge, useKopfBuendelt } from '../alarm/eingaenge';
import EingaengeZahl from '../alarm/EingaengeZahl';
import HandyLeiste from '../alarm/HandyLeiste';
import { useAlarmBetrieb, type DesktopZustand } from '../alarm/useAlarmBetrieb';
import type { ModulFreigaben } from '../api/types';
import { useKopfFarbe } from '../components/kopfGrund';
import { useViewport } from '../components/useViewport';
import { farbenDunkel, rahmenFarben, schriftskala } from '../theme/tokens';
import './AlarmZentrale.css';

/**
 * Farbe eines Alarm-Knopfs in der Kommandoleiste. Die Leiste ist in beiden Modi dunkel, die
 * Werte kommen deshalb aus den NACHTrollen. Ein auffälliger Zustand
 * („stumm", „blockiert") steht in `achtung`: er verzögert eine Alarmierung, ist selbst keine.
 * Der zweite Kanal ist das Wort im Knopf (WCAG 1.4.1).
 */
function alarmKnopfFarbe(auffaellig: boolean): string {
  return auffaellig ? farbenDunkel.achtung : rahmenFarben.gedaempft;
}

/**
 * Wort der gebündelten Marke. Auf dem Handschirm ab 48 px Steuerhöhe steht jedes Wort auf eigener
 * Zeile und die Marke ist so breit wie ihr längstes Wort: „Benachrichtigung blockiert“ machte die
 * Kopfgruppe auf 390 px in Handschuh-Dichte so breit wie den Schirm, sie brach auf zwei Kopfzeilen
 * um, und der Wechsel auf „Ton blockiert“ ließ die Seite 72 px springen (LFH-1108). In `kompakt`
 * hätten zwei Zeilen in 30 px keinen Platz. Auf dem Tablet bleibt das Wort einzeilig: dort hält
 * die rechte Gruppe den Platz, den der Einsatzname für seine Trefffläche braucht.
 */
export function sammelWortStil(steuerHoehe: number, schmal: boolean): CSSProperties {
  if (!schmal || steuerHoehe < 48) return {};
  return { whiteSpace: 'normal', width: 'min-content', lineHeight: 1.25, textAlign: 'start' };
}

/**
 * Platz des Ton-Worts: die Breite von „Ton blockiert“ (Nachentscheid LLH-1726, `AlarmZentrale.css`).
 * Vor der ersten Bediengeste sperrt der Browser den Ton; nach der Frist erscheint das Wort ohne
 * Zutun, und ohne Platz sprang der Kopf an seiner Umbruchkante um eine Zeile. Auch im
 * Ruhezustand bleibt der Platz deshalb frei, leer. Ist das Wort breiter („Benachrichtigung
 * blockiert“ in der gebündelten Bauform), gilt das Wort; die gebündelte Marke hält es dann auch,
 * solange der Ton es ablöst (`platz`).
 */
const TON_WORT_PLATZ = 'Ton blockiert';

function WortPlatz({
  style,
  platz = TON_WORT_PLATZ,
  children,
}: {
  style?: CSSProperties;
  /** Das Wort, dessen Breite gehalten wird; ohne Angabe „Ton blockiert“. */
  platz?: string;
  children: ReactNode;
}) {
  return (
    <span aria-hidden="true" className="ton-wort-platz" data-platz={platz} style={style}>
      {children}
    </span>
  );
}

/** Zustandswort der Benachrichtigungen, ohne „Desktop": auf dem Telefon las es sich als Fehler. */
const DESKTOP_WORT: Record<DesktopZustand, string> = {
  aus: 'aus',
  erlaubt: 'erlaubt',
  blockiert: 'blockiert',
  'nicht-verfuegbar': 'nicht verfügbar',
};

/**
 * Einsatzweite Benachrichtigungszentrale (design.md D5): zeigt die Benachrichtigungen des
 * Servers (`alarm/useBenachrichtigungen.ts`), darunter seit LLH-1209 auch Sofortmeldung,
 * überfälliger Auftrag, fällige Erinnerung und Ablösung, sowie `lfh:unwetter-alarm` (vom Rahmen,
 * `wetter/useUnwetterHinweis.ts`; die Wetterwarnung erkennt der Browser selbst). Alle stehen in
 * der einen Alarmzone (`alarm/useAlarmToasts.tsx` → `alarm/alarmZoneSpeicher.ts`, gezeichnet von
 * `alarm/AlarmZone.tsx` im Rahmen, LLH-1735) mit Deeplink zur Quelle, optional eine OS-Meldung bei
 * Hintergrund-Tab. EIN globaler Mute (Per-User, localStorage) schaltet ALLE Alarmtöne. Im
 * Layout-Kopf montiert, wirkt also seitenunabhängig; die Einsatz-ID reicht der Rahmen schon
 * geprüft herein (LFH-438).
 *
 * Neben der Zone steht der Eingangshinweis (`alarm/useEingangshinweis.tsx`, LLH-1062): alle
 * Eingänge des Einsatzes gebündelt im Eingangsband unten (LLH-1143 D7), die Zone trägt nur
 * Alarme und Org-Hinweise. Am Handschirm tragen beide die Leiste `alarm/HandyLeiste.tsx`
 * (LLH-1738). `darfSichten` ist das Schreibrecht im Einsatz; ohne es fehlt dort „Sichten“.
 */
export default function AlarmZentrale({
  einsatzId,
  darfSichten = false,
  eingaengeUngelesen,
  modulFreigaben,
}: {
  einsatzId: number;
  darfSichten?: boolean;
  /**
   * Modulfreigaben des Einsatzes (Rahmen, derselbe Query-Key): sperren eine engere Sicht des
   * Sammel-Sprungs im Eingangsband (LLH-2462). Ohne Angabe gilt jedes Modul als offen.
   */
  modulFreigaben?: ModulFreigaben;
  /**
   * Ungelesene Eingänge (LLH-1143). Gesetzt, trägt die gebündelte Bauform auch die Eingänge:
   * Zahl am Ziel und ein Eintrag, der den Verlauf öffnet (der Rahmen hat dann keinen eigenen
   * Knopf, `alarm/EingaengeKnopf.tsx`). Ohne Angabe keine Eingänge (Tests, Org).
   */
  eingaengeUngelesen?: number;
}) {
  const {
    ton,
    desktop: benachrichtigung,
    eingang,
  } = useAlarmBetrieb(einsatzId, {
    darfSichten,
    modulFreigaben,
  });
  const { band, bandAnzahl, bandAusblenden } = eingang;
  const { isStumm: gemutet, status: tonStatus, umschalten: tonUmschalten } = ton;
  const { zustand: desktop, aktivieren: desktopAktivieren } = benachrichtigung;

  // WORT GENAU BEI STÖRUNG (LLH-1726, Spec `kopfleiste`): Unter `md` bündelt die Zentrale zu EINEM
  // Ziel (siehe unten), darüber bleiben es mit Maus zwei Knöpfe. In beiden Bauformen und jeder
  // Breite steht ein Zustand ohne Handlungsbedarf („Ton bereit“, „Ton wird geprüft“,
  // „Benachrichtigung erlaubt/aus/nicht verfügbar“) nur als Icon, Name und Tooltip nennen ihn. Eine
  // STÖRUNG („Ton stumm/blockiert", „Benachrichtigung blockiert") trägt ihr Wort; Wort und Warnfarbe
  // hängen an derselben Bedingung. Vorher trugen Ruhezustände ab `xl` ihr Wort und hielten beim
  // Start dessen Breite (LLH-1158, LLH-1232): der Einsatzname bekam dort nur noch 50 px. Frei bleibt
  // nur der Platz von „Ton blockiert“ am Glockenknopf ({@link TON_WORT_PLATZ}).
  //
  // Mit grobem Zeiger zwischen `md` und `xl` gilt die Bauform des Handschirms (LFH-950): ein
  // Tooltip erscheint auf Touch erst NACH dem Tipp, und der Tipp auf die Glocke schaltete den Ton
  // sofort und für jeden Einsatz stumm. Das Menü nennt Handlung und Zustand, bevor etwas schaltet.
  const { istSchmal } = useViewport();
  const { token } = theme.useToken();
  const farbe = useKopfFarbe();
  // Dieselbe Bedingung wie der Knopf „Eingänge“ (`alarm/eingaenge.ts`).
  const buendeln = useKopfBuendelt();
  // Am Handschirm tragen Alarme und Eingänge eine Leiste unten statt Zone und Band (LLH-1738, D5).
  const eingangsband = istSchmal ? (
    <HandyLeiste
      einsatzId={einsatzId}
      eingaenge={bandAnzahl}
      ungelesen={eingaengeUngelesen}
      eingaengeAusblenden={bandAusblenden}
    />
  ) : (
    band
  );

  const desktopText = `Benachrichtigung ${DESKTOP_WORT[desktop]}`;
  const desktopHinweis =
    desktop === 'aus'
      ? 'Benachrichtigungen sind aus – aktivieren'
      : desktop === 'erlaubt'
        ? 'Benachrichtigungen sind erlaubt'
        : desktop === 'blockiert'
          ? 'Benachrichtigungen sind im Browser blockiert'
          : 'Benachrichtigungen sind auf diesem Gerät nicht verfügbar';
  // Name des breiten Knopfs nach dem Muster des Ton-Knopfs: der sichtbare Zustand wortgleich vorn
  // (WCAG 2.5.3, LFH-1103), die Handlung nur, wo der Knopf eine hat — allein `aus` ist änderbar.
  const desktopName = desktop === 'aus' ? `${desktopText} – aktivieren` : desktopText;
  const tonText = gemutet
    ? 'Ton stumm'
    : tonStatus === 'bereit'
      ? 'Ton bereit'
      : tonStatus === 'prueft'
        ? 'Ton wird geprüft'
        : 'Ton blockiert';
  const tonHandlung = gemutet
    ? 'einschalten'
    : tonStatus === 'bereit'
      ? 'stummschalten'
      : 'freischalten';
  // Name und Tooltip des Knopfs: der sichtbare Zustand wortgleich vorn, dann die Handlung
  // (WCAG 2.5.3, LFH-1102): Spracheingabe mit „Ton blockiert“ trifft den Knopf. Keine Geste im
  // Text (LFH-1078): Maus und Tastatur tippen nicht.
  const tonHinweis = `${tonText} – ${tonHandlung}`;
  // Menüeintrag: Zustand UND Handlung als ein Satz — dort steht kein Tooltip daneben, und der
  // sichtbare Text ist der Name.
  const tonSatz = gemutet
    ? 'Alarmton ist stumm – einschalten'
    : tonStatus === 'bereit'
      ? 'Alarmton ist bereit – stummschalten'
      : tonStatus === 'prueft'
        ? 'Alarmton wird geprüft – freischalten'
        : 'Alarmton blockiert – freischalten';

  // Einmal abgeleitet, von BEIDEN Bauformen benutzt, damit dasselbe Zeichen an zwei Orten dasselbe
  // heißt. `aria-hidden` bleibt als zweite Sicherung, obwohl das Icon des Satzes selbst
  // `aria-hidden` ist (LFH-595): antds Menü hängt keins davor, und mit einem Namen hieße der
  // Eintrag „stop Benachrichtigung blockiert".
  const desktopIcon =
    desktop === 'erlaubt' ? (
      <IconHakenKreis />
    ) : desktop === 'blockiert' ? (
      <IconVerbotsschild />
    ) : (
      <IconMonitor />
    );
  // Die Glocke trägt KEINEN Marker (LFH-513): ein roter Punkt an „Ton bereit" verbrauchte die
  // Alarmfarbe für eine Nichtmeldung. Die Störung trägt Form (durchgestrichen) und Wort, die
  // Farbe erbt das Icon vom Knopf (`alarmKnopfFarbe`) bzw. vom Menüeintrag.
  const tonAuffaellig = gemutet || tonStatus === 'blockiert';
  const tonIcon = tonAuffaellig ? <IconGlockeAus /> : <IconGlocke />;
  const desktopAuffaellig = desktop === 'blockiert';

  if (buendeln) {
    // ── EIN Ziel statt zwei auf dem Handschirm und dem Tablet mit Finger ──────────────
    // Auf 390 px bekommt die Aktionsreihe 180 px, zwei beschriftete Knöpfe brauchen 286 und brächen
    // um. Nur-Icon ist gesperrt („blockiert"/„stumm" muss benannt bleiben), `nowrap` ebenso. Also
    // bündeln: die Marke NENNT den Zustand, beide Steuerungen liegen beschriftet im Menü.
    //
    // Der hörbare Kanal geht vor: ein stummer Alarm ist schwerer zu bemerken als eine fehlende
    // Benachrichtigung. Die Marke nennt die Benachrichtigung nur, wenn SIE gestört ist und der Ton
    // nicht; „aus" oder „nicht verfügbar" sind keine Störung und stehen im Menü (LFH-950). Eine
    // Zeile trägt EINEN Zustand: sind beide auffällig, steht der Benachrichtigungs-Zustand nur im
    // Menü (`desktopHinweis`).
    //
    // Der Ruhezustand steht wie in der breiten Bauform nur als Icon, eine Störung mit Wort
    // (LLH-1726; vorher stand am Handy auch „Ton bereit“, und die Zahl der Eingänge verdeckte sein „T“).
    // Den Platz des Worts hält die Marke nur ab `md` frei (Tablet mit Finger): am Handy kostete er
    // die eine Zeile des Kopfs; dort bricht der Kopf in `handschuh` nur bei Störung um (LLH-1728, D4).
    //
    // Zwei Einträge verstoßen nicht gegen „ab drei bündeln": hier bündelt die Breite bzw. der
    // Finger, nicht die Bequemlichkeit. Der Preis: Stummschalten kostet zwei Tipper.
    const zeigtTon = tonAuffaellig || !desktopAuffaellig;
    const sammelText = zeigtTon ? tonText : desktopText;
    const sammelAuffaellig = zeigtTon ? tonAuffaellig : desktopAuffaellig;

    return (
      <>
        <Dropdown
          trigger={['click']}
          menu={{
            autoFocus: true,
            // Die Einträge tragen Handlung UND Zustand in einem Satz: „Ton bereit" als Eintrag, der
            // stummschaltet, läse sich als Gegenteil — und ohne Zeiger gibt es keinen Tooltip.
            items: [
              {
                key: 'desktop',
                icon: desktopIcon,
                label: desktopHinweis,
                // Wie am breiten Knopf: nur `aus` ist vom Browser aus änderbar.
                disabled: desktop !== 'aus',
              },
              { key: 'ton', icon: tonIcon, label: tonSatz },
              // Die Eingänge zuletzt (LLH-1143): die beiden Steuerungen behalten ihren Platz.
              ...(eingaengeUngelesen == null
                ? []
                : [
                    {
                      key: 'eingaenge',
                      icon: <IconPosteingang />,
                      label: eingaengeName(eingaengeUngelesen),
                    },
                  ]),
            ],
            // Die Zuordnung hängt am MENÜ, nicht je Eintrag — ein Ort für einen etwaigen Riegel.
            onClick: ({ key }) => {
              if (key === 'eingaenge') oeffneEingaenge(einsatzId);
              else if (key === 'desktop') desktopAktivieren();
              else void tonUmschalten();
            },
          }}
        >
          <Button
            type="text"
            // Der zugängliche Name trägt Gruppe UND Zustand, dazu die ungelesenen Eingänge.
            aria-label={`Alarmzentrale: ${sammelText}${
              eingaengeUngelesen ? `, ${eingaengeUngelesen} Eingänge ungelesen` : ''
            }`}
            icon={
              <EingaengeZahl zahl={eingaengeUngelesen ?? 0}>
                {zeigtTon ? tonIcon : desktopIcon}
              </EingaengeZahl>
            }
            style={{
              color: farbe(alarmKnopfFarbe(sammelAuffaellig)),
              fontSize: schriftskala.textKlein.groesse,
              flexShrink: 0,
            }}
          >
            {/* Ist die Benachrichtigung blockiert, hält die Marke die Breite IHRES Worts, auch
                wenn der Ton es ablöst: Die Berechtigung steht vom ersten Bild an fest, die
                Tonprüfung meldet „blockiert“ erst nach der Frist (`ALARM_TON_FRIST_MS`). Ohne den
                Platz wurde die Marke beim Wechsel auf das kürzere „Ton blockiert“ schmaler, der
                Kopf fiel auf 390 px in `komfortabel` von zwei Zeilen auf eine, und alles darunter
                sprang 52 px (`e2e/gate1-ueberlauf.spec.ts`, stehendes Sammelbanner). */}
            {istSchmal ? (
              sammelAuffaellig ? (
                desktopAuffaellig ? (
                  <WortPlatz
                    platz={desktopText}
                    style={sammelWortStil(token.controlHeight, istSchmal)}
                  >
                    {sammelText}
                  </WortPlatz>
                ) : (
                  <span style={sammelWortStil(token.controlHeight, istSchmal)}>{sammelText}</span>
                )
              ) : null
            ) : (
              <WortPlatz
                platz={desktopAuffaellig ? desktopText : TON_WORT_PLATZ}
                style={sammelWortStil(token.controlHeight, istSchmal)}
              >
                {sammelAuffaellig ? sammelText : null}
              </WortPlatz>
            )}
          </Button>
        </Dropdown>
        {eingangsband}
      </>
    );
  }

  const desktopWort = desktopAuffaellig ? desktopText : null;
  const tonWort = tonAuffaellig ? tonText : null;

  return (
    <>
      <Tooltip title={desktopWort ? desktopHinweis : `${desktopText} — ${desktopHinweis}`}>
        <Button
          type="text"
          aria-label={desktopName}
          aria-disabled={desktop !== 'aus'}
          onClick={desktop === 'aus' ? desktopAktivieren : undefined}
          icon={desktopIcon}
          style={{
            color: farbe(alarmKnopfFarbe(desktopAuffaellig)),
            fontSize: schriftskala.textKlein.groesse,
          }}
        >
          {desktopWort}
        </Button>
      </Tooltip>
      <Tooltip title={tonHinweis}>
        <Button
          type="text"
          aria-label={tonHinweis}
          aria-pressed={gemutet}
          onClick={() => void tonUmschalten()}
          style={{
            color: farbe(alarmKnopfFarbe(tonAuffaellig)),
            fontSize: schriftskala.textKlein.groesse,
          }}
          icon={tonIcon}
        >
          <WortPlatz>{tonWort}</WortPlatz>
        </Button>
      </Tooltip>
      {eingangsband}
    </>
  );
}
