import { IconChevronHoch, IconChevronRunter } from '../icons';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Button, ConfigProvider, Layout, Menu, Spin, theme } from 'antd';
import { Augenbraue, monoStil, NUR_VORLESER, useRollen } from '../components/instrument';
import type { MenuProps } from 'antd';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { darfVerwaltung } from '../einsatz/schreibrecht';
import { useViewport } from '../components/useViewport';
import {
  adminAufbewahrung,
  adminBenutzer,
  adminDemoDaten,
  adminGruppen,
  adminUebersicht,
  adminZugangsprotokoll,
  type AdminSektion,
} from './adminNav';
import { useDemoDatenStatus } from './useDemoDaten';
import DatentraegerWarnung, { useDatentraeger } from './DatentraegerWarnung';
import { bringIntoView } from '../components/bringIntoView';
import { sprungzielInhalt } from '../components/SprungZumInhalt';
import { flaeche } from '../theme/tokens';

const { Sider } = Layout;

/**
 * Admin-Shell: eine linke Sidebar (gruppiertes `Menu`) als EINZIGE Nav-Ebene für `/admin`, plus
 * `<Outlet>`. Menü und Routen stammen aus der `adminNav`-Registry; die aktive Sektion folgt der
 * URL. Gate `darfVerwaltung` (sonst Redirect zu /einsaetze). „Benutzer", „Aufbewahrung" und
 * „Zugangsprotokoll" nur für System-Admins, „Demo-Daten“ zusätzlich nur bei 200 von
 * `GET /api/demo-data`. Über dem Inhalt steht für System-Admins die Warnleiste der
 * Datenträgerprüfung (LFH-1100); der Inhalt erscheint erst mit ihrem Befund (LLH-1229).
 */
/**
 * Menü-Key einer Sektion — EINE Quelle für Eintrag und Präfix-Match, sonst verlöre eine
 * Schreibweisen-Drift die Markierung still.
 */
function sektionsKey(gruppe: string, sektion: string): string {
  return `${gruppe}/${sektion}`;
}

/**
 * Der zu markierende Menü-Eintrag — PRÄFIX-Match statt Gleichheit, weil Detailrouten
 * (`stammdaten/fahrzeuge/7`) tiefer liegen als die Menü-Keys; sonst sähe die Sidebar auf einer
 * Detailseite verlassen aus.
 * Zwei Riegel gegen ein zu gieriges Präfix: der Trenner `/` (sonst träfe `stammdaten/personal`
 * auch `…personalstatus`) und der LÄNGSTE statt erste Treffer (für tiefer verschachtelte Keys).
 * Heute genügt jeder allein; beide bleiben für künftige Keys.
 */
function markierterKey(keys: string[], aktiv: string): string | undefined {
  return keys
    .filter((k) => aktiv === k || aktiv.startsWith(`${k}/`))
    .reduce<string | undefined>(
      (beste, k) => (beste && beste.length >= k.length ? beste : k),
      undefined,
    );
}

/**
 * Die Seitenleiste ab `lg` (LFH-980), rein und exportiert. Bei 21 Einträgen in Touch-Dichte ist das
 * Menü rund 1400 px hoch; im Fluss bestimmte es die Seitenhöhe, und die unteren Einträge lagen
 * unter dem Bildschirmrand. Deshalb:
 * · `rest` ist die Höhe vom oberen Rand der Verwaltung bis zum unteren Seitenpolster
 *   (`oben` gemessen, das Polster aus `--lfh-seiten-polsterung`);
 * · die Verwaltung ist mindestens so hoch, kurze Seiten scrollen also nicht;
 * · das Menü klebt oben, ist höchstens `rest` hoch und scrollt in sich, es trägt zur Seitenhöhe
 *   nie mehr bei als die Verwaltung selbst. Es klebt unter dem Kopf, nicht an der Fensterkante
 *   (LFH-952, `frontend/AGENTS.md`, Rahmen); `rest` ist dort nie größer als der Platz darunter,
 *   weil `oben` die Kopfhöhe schon enthält. Es hängt an der Kopfhöhe (`--lfh-kopf-oben`), nicht an
 *   der Rahmenhöhe, die den klebenden Seitenkopf mitzählt (zjt7c073 D2).
 */
export function seitenleistenStil(oben: number): {
  verwaltung: CSSProperties;
  menue: CSSProperties;
} {
  const rest = `calc(100dvh - ${Math.max(0, Math.round(oben))}px - var(--lfh-seiten-polsterung))`;
  return {
    verwaltung: { minHeight: rest },
    menue: {
      position: 'sticky',
      top: 'var(--lfh-kopf-oben, 0px)',
      maxHeight: rest,
      overflowY: 'auto',
    },
  };
}

/**
 * Zahl am Menüeintrag: kleine blaue Mono-Marke (Bedienfarbe, nicht Rot), nur bei einer Zahl über
 * null. Eine Komponente je Eintrag, damit der Hook der Sektion an einer festen Stelle läuft. Die
 * Ziffer ist `aria-hidden`; Vorleser hören „(2 beantragt)“ mit dem Wort der Sektion (`zahlWort`).
 */
function MenueZahl({
  useZahl,
  wort,
}: {
  useZahl: NonNullable<AdminSektion['useZahl']>;
  wort: string | undefined;
}) {
  const { rollen, token } = useRollen();
  const zahl = useZahl();
  if (zahl == null || zahl <= 0) return null;
  return (
    <>
      <span
        aria-hidden="true"
        data-lfh="menue-zahl"
        style={{
          ...monoStil('monoFein'),
          marginInlineStart: 'auto',
          minWidth: 18,
          height: 18,
          paddingInline: token.paddingXXS,
          boxSizing: 'border-box',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: rollen.bedien,
          color: rollen.aufBedien,
          borderRadius: 0,
        }}
      >
        {zahl}
      </span>
      <span style={NUR_VORLESER}>{` (${[zahl, wort].filter((t) => t != null).join(' ')})`}</span>
    </>
  );
}

/** Eintragsname im Menü: das Wort, bei einer Zahl die Marke rechts daneben. */
function sektionsLabel(s: AdminSektion, gap: number) {
  const { useZahl } = s;
  if (!useZahl) return s.label;
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap }}>
      <span>{s.label}</span>
      <MenueZahl useZahl={useZahl} wort={s.zahlWort} />
    </span>
  );
}

export default function AdminLayout() {
  const { benutzer, laedt } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  // ALLE Hooks vor den frühen Rückgaben. Die Breitenfrage stellt nur `useViewport`, nicht antds
  // `Sider breakpoint` (eine zweite Wahrheit, deren Nullbreiten-Griff bei 390 px über dem Inhalt lag).
  const { abBreite } = useViewport();
  const breit = abBreite('lg');
  const [navOffen, setNavOffen] = useState(false);
  const verwaltungRef = useRef<HTMLElement>(null);
  const menueRef = useRef<HTMLElement>(null);
  const [oben, setOben] = useState(0);
  // Demo-Daten: fragt nur für den System-Admin ab, 404 heißt aus.
  const { freigeschaltet: demoFreigeschaltet } = useDemoDatenStatus();
  // Der Inhalt wartet auf den ersten Befund der Datenträgerprüfung: käme die Warnleiste nach
  // dem Seitentitel, schöbe sie die ganze Seite nach unten (LLH-1229, CLS bis 0,2 bei 390 px).
  // Die Navigation steht sofort, ein Inhalt, der erscheint, verschiebt nichts. Einmal frei,
  // bleibt er frei: ein neuer Abruf nach einem Fehler meldet sich wieder als „wartet“, und der
  // Inhalt flackerte sonst bei jedem Versuch heraus und wieder herein.
  const { wartet: datentraegerWartet } = useDatentraeger();
  const [inhaltFrei, setInhaltFrei] = useState(false);
  if (!inhaltFrei && !laedt && !datentraegerWartet) setInhaltFrei(true);

  // Der obere Rand der Verwaltung im Dokument (Kopfleiste, Seitenpolster). Gemessen statt aus
  // Konstanten gerechnet: die Kopfleiste wächst mit der Dichte-Staffel, ohne dass sich die
  // Fensterbreite ändert. Deshalb beobachtet ein ResizeObserver die Vorfahren mit, gebündelt in
  // einem Frame wie in `components/FensterRahmen.tsx`.
  useLayoutEffect(() => {
    const el = verwaltungRef.current;
    if (!breit || !el) return;
    const messe = () => setOben(el.getBoundingClientRect().top + window.scrollY);
    messe();
    let frame: number | undefined;
    const messungPlanen = () => {
      if (frame != null) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        messe();
      });
    };
    const observer = new ResizeObserver(messungPlanen);
    for (let knoten = el.parentElement; knoten; knoten = knoten.parentElement) {
      observer.observe(knoten);
    }
    window.addEventListener('resize', messungPlanen);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', messungPlanen);
      if (frame != null) cancelAnimationFrame(frame);
    };
  }, [breit, laedt]);

  // Nach jedem Routenwechsel den markierten Eintrag in den Bildlauf des Menüs holen. `oben` steht
  // in den Abhängigkeiten: vor der ersten Messung ist das Menü zu hoch, und ein Eintrag, der dann
  // „im Bild“ war, läge nach der Messung unter dem Rand.
  useEffect(() => {
    if (!breit) return;
    const menue = menueRef.current;
    const eintrag = menue?.querySelector<HTMLElement>('.ant-menu-item-selected');
    if (menue && eintrag) bringIntoView(menue, eintrag);
  }, [breit, pathname, laedt, demoFreigeschaltet, oben]);

  if (laedt) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', paddingTop: flaeche.zustandOben }}>
        <Spin size="large" />
      </div>
    );
  }

  if (!darfVerwaltung(benutzer)) {
    return <Navigate to="/einsaetze" replace />;
  }

  const istSystemAdmin = benutzer?.system_rolle === 'admin';
  // Die Sonder-Einträge in EINER Liste, damit Menü, Markierung und schmale Bauform nicht
  // auseinanderlaufen.
  const sonderEintraege = [
    ...(istSystemAdmin ? [adminBenutzer] : []),
    ...(istSystemAdmin ? [adminAufbewahrung] : []),
    ...(istSystemAdmin ? [adminZugangsprotokoll] : []),
    ...(istSystemAdmin && demoFreigeschaltet ? [adminDemoDaten] : []),
  ];
  // '/admin/stammdaten/fahrzeuge' → 'stammdaten/fahrzeuge'; '/admin/benutzer' → 'benutzer'.
  const aktiv = pathname.replace(/^\/admin\/?/, '');

  // Die Übersicht steht vor den Gruppen (LLH-1820): Einstieg der Verwaltung für alle mit Zugang.
  const items: MenuProps['items'] = [
    { key: adminUebersicht.key, label: adminUebersicht.label },
    ...adminGruppen.map((g) => ({
      key: g.key,
      type: 'group' as const,
      // Gruppentitel als Augenbraue; der Wortlaut bleibt der der Registry.
      label: <Augenbraue>{g.label}</Augenbraue>,
      children: g.sektionen.map((s) => ({
        key: sektionsKey(g.key, s.key),
        label: sektionsLabel(s, token.marginXS),
      })),
    })),
    ...sonderEintraege.map((e) => ({ key: e.key, label: e.label })),
  ];
  const menuKeys = [
    adminUebersicht.key,
    ...adminGruppen.flatMap((g) => g.sektionen.map((s) => sektionsKey(g.key, s.key))),
    ...sonderEintraege.map((e) => e.key),
  ];
  const selektiert = markierterKey(menuKeys, aktiv);

  // Befund des Server-Rechners (LFH-1100), nur für den System-Admin und nur bei Warnung. Der
  // Inhalt hängt schon, solange er wartet, nur unsichtbar: so laden Seite und Leiste wie zuvor
  // gleichzeitig, und eine Abfrage, die beide teilen, geht nicht ein zweites Mal hinaus.
  // `visibility` statt `display: none`: die Seite legt sich schon aus (Tabellenköpfe messen
  // sich), und was unsichtbar wächst, zählt nicht als Sprung. `contents` lässt den Rahmen aus
  // dem Layout, die Seite steht wie direkt im Inhalt.
  const inhalt = (
    <div
      data-lfh="verwaltung-inhalt"
      style={{ display: 'contents', visibility: inhaltFrei ? undefined : 'hidden' }}
    >
      <DatentraegerWarnung />
      <Outlet />
    </div>
  );

  const menue = (
    <ConfigProvider
      theme={{
        components: {
          Menu: {
            itemBg: 'transparent',
            itemBorderRadius: 0,
            itemMarginInline: 0,
            itemColor: rollen.text2,
            itemHoverBg: rollen.flaeche,
            itemHoverColor: rollen.text,
            // `flaeche3`, nicht `flaeche2`: die läge am Tag bei 1,01 : 1 auf `paneel`.
            itemSelectedBg: rollen.flaeche3,
            itemSelectedColor: rollen.text,
            activeBarBorderWidth: 0,
          },
        },
      }}
    >
      <Menu
        mode="inline"
        items={items}
        selectedKeys={selektiert ? [selektiert] : []}
        onClick={({ key }) => {
          setNavOffen(false);
          navigate(`/admin/${key}`);
        }}
        style={{ background: 'transparent', borderInlineEnd: 'none' }}
      />
    </ConfigProvider>
  );

  if (!breit) {
    /*
     * UNTER `lg` STAPELT DIE SEITENLEISTE als Expander über dem Inhalt — kein zweiter
     * Navigations-Drawer (die Ausnahme gilt nur dem Einsatz-Rahmen). Zugeklappt nennt der Knopf den
     * aktuellen Bereich; nach der Wahl klappt die Liste zu, sonst schöbe sie jede Sektion nach unten.
     */
    const aktuell = [
      { key: adminUebersicht.key, label: adminUebersicht.label },
      ...adminGruppen.flatMap((g) =>
        g.sektionen.map((sek) => ({ key: sektionsKey(g.key, sek.key), label: sek.label })),
      ),
      ...sonderEintraege.map((e) => ({ key: e.key, label: e.label })),
    ].find((e) => e.key === selektiert)?.label;
    return (
      <div>
        <nav aria-label="Verwaltung" style={{ marginBlockEnd: token.marginSM }}>
          <Button
            block
            aria-expanded={navOffen}
            aria-controls="verwaltung-navigation"
            onClick={() => setNavOffen((o) => !o)}
            style={{ justifyContent: 'space-between' }}
          >
            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Verwaltung{aktuell ? `: ${aktuell}` : ''}
            </span>
            <span aria-hidden="true" style={{ display: 'inline-flex' }}>
              {navOffen ? <IconChevronHoch /> : <IconChevronRunter />}
            </span>
          </Button>
          {navOffen && (
            <div
              id="verwaltung-navigation"
              style={{
                marginBlockStart: token.marginXS,
                background: rollen.paneel,
                border: `1px solid ${rollen.linie}`,
              }}
            >
              {menue}
            </div>
          )}
        </nav>
        {/* Ziel des Sprunglinks zum Inhalt (nufmon70 D2): hinter dem Menü, nicht das Menü. */}
        <div {...sprungzielInhalt}>{inhalt}</div>
      </div>
    );
  }

  const stil = seitenleistenStil(oben);
  return (
    <Layout ref={verwaltungRef} style={{ background: 'transparent', ...stil.verwaltung }}>
      {/* Die Verwaltungs-Seitenleiste im Stil des Modulpanels: Grund `paneel`, Haarlinie, Radius 0,
         aktive Zeile auf `flaeche3`. Ab `lg` immer sichtbar; die schmale Bauform steht oben. Grund
         und Haarlinie reichen über die ganze Höhe, das Menü darin klebt (`seitenleistenStil`). */}
      <Sider
        theme="light"
        width={220}
        style={{ background: rollen.paneel, borderInlineEnd: `1px solid ${rollen.linie}` }}
      >
        <nav ref={menueRef} aria-label="Verwaltung" data-lfh="verwaltung-menue" style={stil.menue}>
          {menue}
        </nav>
      </Sider>
      {/* Der Inhalt neben dem Menü ist ein `div`, kein zweites antd-`Content`: das wäre ein
         `<main>` im `<main>` des Ebene-1-Rahmens (nufmon70 D3). Den Stil von `.ant-layout-content`
         in einem Layout mit Sider (wachsen, Breite 0 als Basis) trägt er selbst. Zugleich das Ziel
         des Sprunglinks zum Inhalt (D2). */}
      <div
        {...sprungzielInhalt}
        style={{ flex: 'auto', width: 0, minHeight: 0, paddingInlineStart: token.paddingLG }}
      >
        {inhalt}
      </div>
    </Layout>
  );
}
