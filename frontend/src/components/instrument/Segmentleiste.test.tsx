import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { beendeHuelle, type IosNachricht, starteIosHuelle } from '../../test/huelle';
import { renderMitProviders } from '../../test/utils';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dichten, farbenDunkel, farbenHell } from '../../theme/tokens';
import { kontrast } from '../../test/farbmass';
import { zielEinzug } from './zielEinzug';
import { Button, Form, type FormInstance } from 'antd';
import Segmentleiste, {
  SegmentFeld,
  SegmentUmschalter,
  naechsterIndex,
  segmentStil,
  segmentZelleStil,
  type SegmentOption,
} from './Segmentleiste';

const OPTIONEN: SegmentOption<string>[] = [
  { wert: 'alle', label: 'Alle' },
  { wert: 'meldung', label: 'Meldung', punkt: 'rgb(22, 119, 255)' },
  { wert: 'lage', label: 'Lage' },
];

function Gesteuert({ rolle }: { rolle?: 'radiogroup' | 'tablist' }) {
  const [wert, setWert] = useState('alle');
  return (
    <Segmentleiste
      optionen={OPTIONEN}
      wert={wert}
      onWechsel={setWert}
      beschriftung="Einträge nach Typ"
      rolle={rolle}
    />
  );
}

const sprache = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../theme/sprache.css'),
  'utf-8',
);
describe('Segmentleiste', () => {
  it('ist eine benannte Radiogruppe mit genau einem gewählten Segment', () => {
    renderMitProviders(<Gesteuert />);
    expect(screen.getByRole('radiogroup', { name: 'Einträge nach Typ' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Alle' })).toBeChecked();
    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1);
  });

  it('wählt per Klick', async () => {
    const onWechsel = vi.fn();
    renderMitProviders(
      <Segmentleiste optionen={OPTIONEN} wert="alle" onWechsel={onWechsel} beschriftung="x" />,
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Lage' }));
    expect(onWechsel).toHaveBeenCalledWith('lage');
  });

  it('Pfeiltasten wandern und wählen, Fokus folgt; nur das gewählte Segment liegt im Tab-Weg', async () => {
    renderMitProviders(<Gesteuert />);
    const alle = screen.getByRole('radio', { name: 'Alle' });
    expect(alle).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('radio', { name: 'Lage' })).toHaveAttribute('tabindex', '-1');
    alle.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Meldung' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Meldung' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('radio', { name: 'Lage' })).toBeChecked();
  });

  it('als Tabliste trägt es Tabs mit aria-selected', () => {
    renderMitProviders(<Gesteuert rolle="tablist" />);
    expect(screen.getByRole('tablist')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alle' })).toHaveAttribute('aria-selected', 'true');
  });

  it('der Farbpunkt ist Dekoration — der Name bleibt der Wortlaut', () => {
    renderMitProviders(<Gesteuert />);
    const meldung = screen.getByRole('radio', { name: 'Meldung' });
    const punkt = meldung.querySelector('[data-lfh="segment-punkt"]');
    expect(punkt).toHaveAttribute('aria-hidden', 'true');
  });

  it('eine Zahl am Segment (ETB, kwc2yszv D7) steht sichtbar, der Name bleibt der Wortlaut', () => {
    renderMitProviders(
      <Segmentleiste
        optionen={[
          { wert: 'alle', label: 'Alle', zahl: 57 },
          { wert: 'lage', label: 'Lage', zahl: 8, titel: 'Lagefeststellungen: 8' },
          { wert: 'anordnung', label: 'Anordnung' },
        ]}
        wert="alle"
        onWechsel={() => {}}
        beschriftung="x"
      />,
    );
    const lage = screen.getByRole('radio', { name: 'Lage' });
    expect(lage).toHaveTextContent(/^Lage\s*8$/);
    expect(lage.querySelector('[data-lfh="segment-zahl"]')).toHaveTextContent('8');
    expect(lage).toHaveAttribute('title', 'Lagefeststellungen: 8');
    expect(lage).toHaveAccessibleDescription('Lagefeststellungen: 8');
    // Ohne Titel beschreibt die Zahl allein.
    expect(screen.getByRole('radio', { name: 'Alle' })).toHaveAccessibleDescription('57');
    // Ohne Zahl kein Zusatz.
    const anordnung = screen.getByRole('radio', { name: 'Anordnung' });
    expect(anordnung.querySelector('[data-lfh="segment-zahl"]')).toBeNull();
    expect(anordnung).not.toHaveAttribute('title');
  });

  it('der Platzhalter der Zahl hält die Breite, unsichtbar und ohne Ansage (LLH-2640)', () => {
    renderMitProviders(
      <Segmentleiste
        optionen={[
          { wert: 'alle', label: 'Alle', zahlPlatzhalter: '0' },
          { wert: 'lage', label: 'Lage', zahl: 8, zahlPlatzhalter: '0' },
        ]}
        wert="alle"
        onWechsel={() => {}}
        beschriftung="x"
      />,
    );
    const alle = screen.getByRole('radio', { name: 'Alle' });
    const platz = alle.querySelector('[data-lfh="segment-zahl-platzhalter"]');
    expect(platz).toHaveTextContent('0');
    expect(platz).toHaveAttribute('aria-hidden', 'true');
    expect(platz).toHaveStyle({ visibility: 'hidden' });
    expect(alle).not.toHaveAccessibleDescription();
    // Mit Zahl steht nur sie.
    const lage = screen.getByRole('radio', { name: 'Lage' });
    expect(lage.querySelector('[data-lfh="segment-zahl-platzhalter"]')).toBeNull();
    expect(lage.querySelector('[data-lfh="segment-zahl"]')).toHaveTextContent('8');
  });

  it('naechsterIndex läuft im Kreis und kennt Pos1/Ende', () => {
    expect(naechsterIndex('ArrowRight', 2, 3)).toBe(0);
    expect(naechsterIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(naechsterIndex('Home', 2, 3)).toBe(0);
    expect(naechsterIndex('End', 0, 3)).toBe(2);
    expect(naechsterIndex('a', 0, 3)).toBeNull();
  });

  it('naechsterIndex überspringt gesperrte Segmente, auch an den Rändern', () => {
    const gesperrt = (i: number) => i === 1;
    expect(naechsterIndex('ArrowRight', 0, 3, gesperrt)).toBe(2);
    expect(naechsterIndex('ArrowLeft', 2, 3, gesperrt)).toBe(0);
    expect(naechsterIndex('Home', 2, 3, (i) => i === 0)).toBe(1);
    expect(naechsterIndex('End', 0, 3, (i) => i === 2)).toBe(1);
    // Alles gesperrt: nichts wandert.
    expect(naechsterIndex('ArrowRight', 0, 3, () => true)).toBeNull();
  });

  it('ein gesperrtes Segment bleibt sichtbar, nennt seinen Grund und wählt nicht', async () => {
    const onWechsel = vi.fn();
    const optionen: SegmentOption<string>[] = [
      { wert: 'online', label: 'Online' },
      { wert: 'offline', label: 'Offline', gesperrt: 'Keine Offline-Karte hinterlegt' },
      { wert: 'luft', label: 'Luftbild' },
    ];
    renderMitProviders(
      <Segmentleiste
        optionen={optionen}
        wert="online"
        onWechsel={onWechsel}
        beschriftung="Karte"
      />,
    );
    const offline = screen.getByRole('radio', { name: 'Offline' });
    // `aria-disabled`, nicht `disabled`: das Segment bleibt erreichbar, sonst wäre der Grund es
    // nicht. Der Grund ist die Beschreibung — ein zweiter Kanal neben dem Grau.
    expect(offline).toHaveAttribute('aria-disabled', 'true');
    expect(offline).not.toBeDisabled();
    expect(offline).toHaveAccessibleDescription('Keine Offline-Karte hinterlegt');
    await userEvent.click(offline);
    expect(onWechsel).not.toHaveBeenCalled();
    // Pfeil rechts springt über das gesperrte Segment hinweg.
    screen.getByRole('radio', { name: 'Online' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onWechsel).toHaveBeenCalledWith('luft');
    // Gegenprobe: ein freies Segment trägt weder Sperre noch Beschreibung.
    const online = screen.getByRole('radio', { name: 'Online' });
    expect(online).not.toHaveAttribute('aria-disabled');
    expect(online).not.toHaveAttribute('aria-describedby');
  });

  it('das gewählte Segment trägt die Kante seiner Option, die übrigen keine (kwc2yszv)', () => {
    const optionen: SegmentOption<string>[] = [
      { wert: 'meldung', label: 'Meldung', punkt: 'rgb(22, 119, 255)', kante: 'rgb(22, 119, 255)' },
      { wert: 'lage', label: 'Lage', punkt: 'rgb(19, 194, 194)', kante: 'rgb(19, 194, 194)' },
    ];
    renderMitProviders(
      <Segmentleiste optionen={optionen} wert="lage" onWechsel={() => {}} beschriftung="Typ" />,
    );
    expect(screen.getByRole('radio', { name: 'Lage' }).style.boxShadow).toContain(
      'rgb(19, 194, 194)',
    );
    expect(screen.getByRole('radio', { name: 'Meldung' }).style.boxShadow).toBe('');
  });

  it('gewählt trägt eine 1-px-Bedienkante ringsum, die nachts und am Tag ≥ 3 : 1 hält (LLH-2401)', () => {
    // Spec `farbrollen-kontrast`, „Das gewählte Segment trägt eine Bedienkante“: nachts hob sich
    // das gewählte Segment nur mit 1,07 : 1 über die Fläche ab (eon26eat D6). Seit der Spur
    // (LLH-2401) trägt es die Auswahlfläche und die Kante ringsum; eine Option mit eigener
    // `kante` (ETB-Typ) überschreibt sie inline (Test oben).
    const regel = sprache.match(/\.lfh-segment--aktiv,\s*\.lfh-segment--aktiv:hover\s*\{([^}]*)\}/);
    expect(regel, 'Regel `.lfh-segment--aktiv` fehlt in sprache.css').not.toBeNull();
    expect(regel![1]).toMatch(/box-shadow:\s*inset 0 0 0 1px var\(--lfh-bedien\);/);
    expect(regel![1]).toMatch(/background:\s*var\(--lfh-auswahl-flaeche\);/);
    expect(regel![1]).toMatch(/color:\s*var\(--lfh-bedien-text\);/);
    for (const farben of [farbenHell, farbenDunkel]) {
      expect(kontrast(farben.bedien, farben.auswahlFlaeche)).toBeGreaterThanOrEqual(3);
      expect(kontrast(farben.bedienText, farben.auswahlFlaeche)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('volle Breite (LLH-1642): Leiste als Block, jede Zelle wächst gleich; ohne bleibt sie inline', () => {
    const { rerender } = renderMitProviders(
      <Segmentleiste
        optionen={OPTIONEN}
        wert="alle"
        onWechsel={() => {}}
        beschriftung="voll"
        hasFullWidth
      />,
    );
    const leiste = screen.getByRole('radiogroup', { name: 'voll' });
    expect(leiste).toHaveStyle({ display: 'flex' });
    for (const zelle of leiste.querySelectorAll<HTMLElement>('[data-lfh="segment-zelle"]')) {
      expect(zelle).toHaveStyle({ flexGrow: '1', flexBasis: '0px', minWidth: '0px' });
      // Volle Breite teilt gleich: die Mindestbreite der Staffel entfällt (LLH-1642 D12), die
      // Höhe bleibt.
      expect(zelle.querySelector('button')).toHaveStyle({ flexGrow: '1', minWidth: '0px' });
      expect(zelle.querySelector('button')!.style.minHeight).not.toBe('');
    }
    rerender(
      <Segmentleiste optionen={OPTIONEN} wert="alle" onWechsel={() => {}} beschriftung="voll" />,
    );
    const ohne = screen.getByRole('radiogroup', { name: 'voll' });
    expect(ohne.style.display).toBe('');
    expect(ohne.querySelector<HTMLElement>('[data-lfh="segment-zelle"]')!.style.flexGrow).toBe('');
  });

  it('ein gewählter, zugleich gesperrter Wert bleibt gewählt und im Tab-Weg (Helligkeit unter dem Boden, LLH-1642)', async () => {
    const onWechsel = vi.fn();
    const optionen: SegmentOption<number>[] = [
      { wert: 100, label: '100' },
      { wert: 80, label: '80' },
      { wert: 40, label: '40', gesperrt: 'Warnung aktiv: mindestens 80 %' },
    ];
    renderMitProviders(
      <Segmentleiste
        optionen={optionen}
        wert={40}
        onWechsel={onWechsel}
        beschriftung="Helligkeit"
      />,
    );
    const vierzig = screen.getByRole('radio', { name: '40' });
    expect(vierzig).toBeChecked();
    expect(vierzig).toHaveAttribute('tabindex', '0');
    expect(vierzig).toHaveAccessibleDescription('Warnung aktiv: mindestens 80 %');
    vierzig.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onWechsel).toHaveBeenCalledWith(100);
  });

  /** Gate 3: ZWEI Angaben an einem handgebauten Bedienziel, Böden als Literale. */
  it('Bedienziel: Boden 30 / 48 / 72 aus controlHeight, plus Polsterung, die mitwächst', () => {
    // Die Polsterung kommt aus dem Token der Stufe (`paddingSM` abzüglich des Zieleinzugs, im
    // Raster 8 px in jeder Stufe); was mitwächst, ist der Platz je Segment samt Einzug.
    const t = (s: keyof typeof dichten) => ({
      controlHeight: dichten[s].zeilenhoehe,
      paddingSM: dichten[s].abstand.sm,
      marginXS: dichten[s].abstand.xs,
    });
    expect(segmentStil(t('kompakt')).minHeight).toBe(30);
    expect(segmentStil(t('komfortabel')).minHeight).toBe(48);
    expect(segmentStil(t('handschuh')).minHeight).toBe(72);
    for (const s of ['kompakt', 'komfortabel', 'handschuh'] as const) {
      expect(segmentStil(t(s)).paddingInline, s).toBe(t(s).paddingSM - zielEinzug(t(s)));
    }
    const platz = (s: keyof typeof dichten) =>
      Number(segmentStil(t(s)).paddingInline) + zielEinzug(t(s));
    expect(platz('kompakt')).toBeLessThan(platz('handschuh'));
  });

  /**
   * Die Staffel gilt auch in der Breite (LLH-1224, Prüfliste Kriterium 1): ein kurzes Wort wie
   * „Gerät“ ergab sonst 44–46 px und blieb unter 48 bzw. 72 px.
   */
  it('Bedienziel: Mindestbreite 30 / 48 / 72 je Segment, das Wort steht mittig', () => {
    const t = (s: keyof typeof dichten) => ({
      controlHeight: dichten[s].zeilenhoehe,
      paddingSM: dichten[s].abstand.sm,
      marginXS: dichten[s].abstand.xs,
    });
    expect(segmentStil(t('kompakt')).minWidth).toBe(30);
    expect(segmentStil(t('komfortabel')).minWidth).toBe(48);
    expect(segmentStil(t('handschuh')).minWidth).toBe(72);
    expect(segmentStil(t('handschuh')).justifyContent).toBe('center');
  });

  /**
   * Zielabstand (LFH-865, Muster LFH-630): das Segment rückt in seiner Zelle ein; seit der Spur
   * (LLH-2401) stehen die Zellen ohne Fuge nebeneinander. Soll als Literale aus der
   * Bedien-Leitlinie (Kriterium 2).
   */
  describe('Zielabstand in der Spur', () => {
    const FUGE = 0;
    const t = (s: keyof typeof dichten) => ({
      controlHeight: dichten[s].zeilenhoehe,
      paddingSM: dichten[s].abstand.sm,
      marginXS: dichten[s].abstand.xs,
    });

    it('der Einzug je Stufe: kompakt 0, komfortabel 4, handschuh 8', () => {
      expect(segmentZelleStil(t('kompakt')).padding).toBe(0);
      expect(segmentZelleStil(t('komfortabel')).padding).toBe(4);
      expect(segmentZelleStil(t('handschuh')).padding).toBe(8);
    });

    it('zwei Einzüge plus Fuge halten ≥ 8 (komfortabel) und ≥ 16 (handschuh)', () => {
      expect(2 * Number(segmentZelleStil(t('komfortabel')).padding) + FUGE).toBeGreaterThanOrEqual(
        8,
      );
      expect(2 * Number(segmentZelleStil(t('handschuh')).padding) + FUGE).toBeGreaterThanOrEqual(
        16,
      );
    });

    it('Einzug und Restpolsterung ergeben die Polsterung von bisher — die Breite bleibt', () => {
      for (const stufe of ['kompakt', 'komfortabel', 'handschuh'] as const) {
        const e = Number(segmentZelleStil(t(stufe)).padding);
        expect(Number(segmentStil(t(stufe)).paddingInline) + e, stufe).toBe(
          dichten[stufe].abstand.sm,
        );
      }
    });

    it('jedes Segment steht in einer eigenen Zelle ohne Rolle, die Gruppe besitzt die Segmente', () => {
      renderMitProviders(<Gesteuert rolle="tablist" />);
      const tabs = screen.getAllByRole('tab');
      expect(tabs).toHaveLength(3);
      for (const tab of tabs) {
        const zelle = tab.parentElement!;
        expect(zelle).toHaveAttribute('data-lfh', 'segment-zelle');
        expect(zelle).toHaveAttribute('role', 'none');
        expect(zelle).toHaveClass('lfh-segment-zelle');
        expect(zelle.parentElement).toHaveAttribute('role', 'tablist');
      }
    });

    it('auch ein gesperrtes Segment steht in seiner Zelle (der Tooltip liegt darin)', () => {
      renderMitProviders(
        <Segmentleiste
          optionen={[
            { wert: 'a', label: 'A' },
            { wert: 'b', label: 'B', gesperrt: 'Grund' },
          ]}
          wert="a"
          onWechsel={() => {}}
          beschriftung="x"
        />,
      );
      const b = screen.getByRole('radio', { name: 'B' });
      expect(b.parentElement).toHaveAttribute('data-lfh', 'segment-zelle');
    });
  });
});

describe('SegmentUmschalter (LLH-1065)', () => {
  function Umschalter() {
    const [an, setAn] = useState(true);
    return (
      <>
        <SegmentUmschalter
          an={an}
          onWechsel={setAn}
          zugaenglicherName="Systemeinträge zeigen"
          label="System"
          zahl={an ? '101' : '101 ausgeblendet'}
          beschreibungId="zahl"
          punkt="rgb(140, 140, 140)"
        />
        <span id="zahl">101</span>
      </>
    );
  }

  it('meldet seinen Zustand über aria-pressed, der Name bleibt fest', async () => {
    renderMitProviders(<Umschalter />);
    const knopf = screen.getByRole('button', { name: 'Systemeinträge zeigen' });
    expect(knopf).toHaveAttribute('aria-pressed', 'true');
    expect(knopf).toHaveAccessibleDescription('101');
    expect(knopf).toHaveTextContent('System101');
    expect(knopf).toHaveClass('lfh-segment--aktiv');
    await userEvent.click(knopf);
    expect(knopf).toHaveAttribute('aria-pressed', 'false');
    expect(knopf).toHaveTextContent('System101 ausgeblendet');
    expect(knopf).not.toHaveClass('lfh-segment--aktiv');
  });

  it('streicht den Punkt aus, wenn aus — zweites Zeichen neben der Fläche', async () => {
    renderMitProviders(<Umschalter />);
    const knopf = screen.getByRole('button', { name: 'Systemeinträge zeigen' });
    expect(knopf.querySelector('[data-lfh="segment-punkt"]')).not.toHaveAttribute(
      'data-gestrichen',
    );
    await userEvent.click(knopf);
    expect(knopf.querySelector('[data-lfh="segment-punkt"]')).toHaveAttribute(
      'data-gestrichen',
      'true',
    );
  });

  it('ohne passenden Wert ist kein Segment gewählt, das erste bleibt per Tabulator erreichbar (LLH-1612)', () => {
    renderMitProviders(
      <Segmentleiste<string>
        beschriftung="Geschlecht"
        wert=""
        onWechsel={() => {}}
        optionen={[
          { wert: 'maennlich', label: 'm', name: 'männlich' },
          { wert: 'weiblich', label: 'w', name: 'weiblich' },
        ]}
      />,
    );
    const radios = screen.getAllByRole('radio');
    for (const r of radios) expect(r).toHaveAttribute('aria-checked', 'false');
    expect(radios[0]).toHaveAttribute('tabindex', '0');
    expect(radios[1]).toHaveAttribute('tabindex', '-1');
    expect(radios[0]).not.toHaveClass('lfh-segment--aktiv');
  });
});

/**
 * `SegmentFeld` (Spec `bedien-umschalten`, „Kurze Wahl im Formular über die Segmentleiste als
 * Feld“): die Segmentleiste in antds Formularschnittstelle (`value`/`onChange`), statt einer
 * Knopfgruppe aus `Radio.Group optionType="button"`.
 */
describe('SegmentFeld', () => {
  const ARTEN: SegmentOption<string>[] = [
    { wert: 'telefon', label: 'Telefon' },
    { wert: 'funk', label: 'Funk' },
  ];

  function Formular({ onFinish }: { onFinish: (werte: { art?: string }) => void }) {
    return (
      <Form onFinish={onFinish}>
        <Form.Item name="art" label="Art" rules={[{ required: true, message: 'Art wählen' }]}>
          <SegmentFeld optionen={ARTEN} beschriftung="Art" />
        </Form.Item>
        <Button htmlType="submit">Speichern</Button>
      </Form>
    );
  }

  it('übermittelt den gewählten Wert mit dem Formular', async () => {
    const onFinish = vi.fn();
    renderMitProviders(<Formular onFinish={onFinish} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Funk' }));
    expect(screen.getByRole('radio', { name: 'Funk' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await vi.waitFor(() => expect(onFinish).toHaveBeenCalledWith({ art: 'funk' }));
  });

  it('ohne Wert ist nichts gewählt, die Gruppe bleibt erreichbar', () => {
    renderMitProviders(<Formular onFinish={vi.fn()} />);
    const knoepfe = screen.getAllByRole('radio');
    expect(knoepfe.every((k) => k.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(knoepfe[0]).toHaveAttribute('tabindex', '0');
  });

  it('ein Klick auf das gewählte Segment meldet keine Änderung, das Feld bleibt unberührt', async () => {
    const onValuesChange = vi.fn();
    const formular = { current: null as FormInstance | null };
    function Mit() {
      const [form] = Form.useForm();
      formular.current = form;
      return (
        <Form form={form} initialValues={{ art: 'funk' }} onValuesChange={onValuesChange}>
          <Form.Item name="art" label="Art">
            <SegmentFeld optionen={ARTEN} beschriftung="Art" />
          </Form.Item>
        </Form>
      );
    }
    renderMitProviders(<Mit />);
    await userEvent.click(screen.getByRole('radio', { name: 'Funk' }));
    expect(onValuesChange).not.toHaveBeenCalled();
    expect(formular.current?.isFieldTouched('art')).toBe(false);
  });

  it('trägt Id und Prüfzustand aus Form.Item an der Gruppe', async () => {
    renderMitProviders(<Formular onFinish={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByText('Art wählen');
    const gruppe = screen.getByRole('radiogroup', { name: 'Art' });
    expect(gruppe).toHaveAttribute('aria-invalid', 'true');
    expect(gruppe).toHaveAttribute('aria-required', 'true');
    expect(gruppe.id).not.toBe('');
  });

  it('zeigt die Fehlerzeile einer Pflichtwahl wie jedes andere Feld', async () => {
    const onFinish = vi.fn();
    renderMitProviders(<Formular onFinish={onFinish} />);
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Art wählen')).toBeInTheDocument();
    expect(onFinish).not.toHaveBeenCalled();
  });
});

describe('Segmentleiste mit manueller Aktivierung', () => {
  it('bewegt mit der Pfeiltaste nur den Fokus, gewählt wird mit Enter', async () => {
    const onWechsel = vi.fn();
    renderMitProviders(
      <Segmentleiste
        rolle="tablist"
        aktivierung="manuell"
        optionen={OPTIONEN}
        wert="alle"
        onWechsel={onWechsel}
        beschriftung="Reiter"
      />,
    );
    screen.getByRole('tab', { name: 'Alle' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Meldung' })).toHaveFocus();
    expect(onWechsel).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onWechsel).toHaveBeenCalledWith('meldung');
  });
});

/**
 * Haptik beim Segmentwechsel (Change t39ltxxi, Spec `huellen-vertrag`): zentral in der Leiste,
 * nicht im Aufrufer, je Wechsel genau einmal `selection`.
 */
describe('Segmentleiste — Haptik in der Hülle', () => {
  afterEach(beendeHuelle);

  function mitIosHuelle() {
    const nachrichten: IosNachricht[] = [];
    starteIosHuelle({ bruecke: { postMessage: (n) => nachrichten.push(n) } });
    return () => nachrichten.filter((n) => n.cmd === 'haptics').map((n) => n.kind);
  }

  it('meldet je Wechsel per Klick genau einmal `selection`', async () => {
    const haptik = mitIosHuelle();
    renderMitProviders(<Gesteuert />);
    await userEvent.click(screen.getByRole('radio', { name: 'Lage' }));
    expect(haptik()).toEqual(['selection']);
    await userEvent.click(screen.getByRole('radio', { name: /Meldung/ }));
    expect(haptik()).toEqual(['selection', 'selection']);
  });

  it('meldet beim Wechsel per Pfeiltaste, nicht beim Klick auf das gewählte Segment', async () => {
    const haptik = mitIosHuelle();
    renderMitProviders(<Gesteuert />);
    await userEvent.click(screen.getByRole('radio', { name: 'Alle' }));
    expect(haptik()).toEqual([]);
    await userEvent.keyboard('{ArrowRight}');
    expect(haptik()).toEqual(['selection']);
  });

  it('meldet nichts bei einem gesperrten Segment', async () => {
    const haptik = mitIosHuelle();
    renderMitProviders(
      <Segmentleiste
        optionen={[
          { wert: 'a', label: 'A' },
          { wert: 'b', label: 'B', gesperrt: 'Nicht jetzt' },
        ]}
        wert="a"
        onWechsel={vi.fn()}
        beschriftung="Wahl"
      />,
    );
    await userEvent.click(screen.getByRole('radio', { name: 'B' }));
    expect(haptik()).toEqual([]);
  });

  it('meldet auch im Formularfeld genau einmal je Wechsel', async () => {
    const haptik = mitIosHuelle();
    function Feld() {
      const [wert, setWert] = useState<string>('alle');
      return <SegmentFeld value={wert} onChange={setWert} optionen={OPTIONEN} beschriftung="Typ" />;
    }
    renderMitProviders(<Feld />);
    await userEvent.click(screen.getByRole('radio', { name: 'Lage' }));
    expect(haptik()).toEqual(['selection']);
  });
});
