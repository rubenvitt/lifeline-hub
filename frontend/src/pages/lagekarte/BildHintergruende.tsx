import { Button, Slider, Switch, Tooltip, Typography, Upload } from 'antd';
import { IconFadenkreuz, IconHochladen, IconMuelleimer, IconVollbildEcken } from '../../icons';
import { Stapel, Textstufe, useRollen } from '../../components/instrument';
import type { WeitereAktionen } from '../../components/Datensicht';
import { ZeilenMenueAusloeser } from '../../components/ZeilenMenueAusloeser';
import { useZeilenMenueKontext } from '../../components/useDatensatzKontextMenue';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import UploadFortschrittAnzeige from '../../components/UploadFortschritt';
import { ablageFehlerKopf } from '../../components/useUploadFortschritt';
import type { Hintergrundbild } from '../../api/kartenbilder';
import AnsichtZuordnung from './AnsichtZuordnung';
import { FehlerSlot, leistenZeileStil, namensteilStil } from './leistenTeile';
import type { SidebarProps } from './Sidebar';
import { KARTE_BILD_NAME_MAX } from '../../api/eingabegrenzen';

/**
 * Das Bild, dessen Entfernen bestätigt werden soll — oder `null`, wenn es keins (mehr) gibt. Nicht
 * bloß `loeschBildId != null`: die Bildliste kommt live, und entfernt ein zweiter Bediener das Bild
 * während der Rückfrage, stünde der Dialog mit leerem Titel und einem DELETE ins Leere da.
 *
 * Rein und exportiert, weil die Aussage am DOM nicht prüfbar ist: antd schließt ein `<Modal>` über
 * `transitionend`, das in jsdom nie feuert.
 */
export function loeschDialogBild<T extends { id: number; name: string }>(
  bilder: readonly T[],
  id: number | null,
): T | null {
  if (id == null) return null;
  return bilder.find((b) => b.id === id) ?? null;
}

/**
 * Untergruppe „Bild-Hintergründe“ im Ebenenbaum: je Bild Schalter, Name (umbenennbar), Aktionen,
 * Deckkraft und Ansichtszuordnung, darunter der Upload. Eigene Zeilenform (D4): ein Bild braucht
 * Deckkraft und Menü, die Ebenenzeile trägt das nicht.
 *
 * Beim Einpassen zeigt die Zeile nur den Zustand; Griffwahl, Mittelpunkt und „Fertig“ stehen im
 * Modus-Band (ab `lg`) bzw. im Fuß-Band (unter `lg`) — je Breite genau ein Knopf je Handlung.
 */
export default function BildHintergruende(
  props: SidebarProps & {
    /** Die Bilder, die die Suche stehen lässt (ohne Suche alle). */
    angezeigt: readonly Hintergrundbild[];
    /** Rückfrage zum Entfernen öffnen — der Dialog steht außerhalb der Gruppen. */
    onLoeschenFragen: (id: number) => void;
  },
) {
  const { token, rollen } = useRollen();
  const { darfSchreiben } = props;
  /**
   * Aktionen eines Bildes, EINE Quelle für ⋮ und Kontextmenü (LLH-1599, design.md D6). Ohne
   * Schreibrecht bleibt ein einzelner Zentrieren-Knopf, keine gebündelten Aktionen und kein Menü.
   */
  const bildMenue: WeitereAktionen<Hintergrundbild> | undefined = darfSchreiben
    ? {
        eintraege: (b) => [
          { key: 'zentrieren', icon: <IconVollbildEcken />, label: 'Auf Bild zentrieren' },
          {
            key: 'platzieren',
            icon: <IconFadenkreuz />,
            label:
              props.bildPlatzierenId === b.id ? 'Platzieren beenden' : 'Auf der Karte platzieren',
          },
          { key: 'loeschen', icon: <IconMuelleimer />, label: 'Bild entfernen …', gefahr: true },
        ],
        // Der Name trägt die Bild-Kennung.
        zugaenglicherName: (b) => `Aktionen zu ${b.name}`,
        onWahl: (key, b) => {
          if (key === 'zentrieren') props.onBildZentrieren(b.id);
          else if (key === 'platzieren') {
            if (props.bildPlatzierenId === b.id) props.onBildPlatzierenFertig();
            else props.onBildPlatzieren(b.id);
          } else if (key === 'loeschen') props.onLoeschenFragen(b.id);
        },
      }
    : undefined;
  const kontext = useZeilenMenueKontext(bildMenue, {
    finde: (id) => props.angezeigt.find((b) => b.id === id),
    schluessel: (b) => b.id,
  });
  return (
    <Stapel abstand="xs">
      {/* Der Slot ist ein Banner über der Liste, kein Ersatz: die Overlays liegen weiter auf der
          Karte, ohne Bedienelemente ließe sich keins mehr abschalten. Der Upload hängt an einer
          eigenen Route und bleibt bedienbar. */}
      <FehlerSlot fehler={props.sektionFehler?.bilder} />
      {props.angezeigt.map((b) => {
        const imPlatzieren = props.bildPlatzierenId === b.id;
        return (
          <div
            key={b.id}
            style={{
              borderBottom: `1px solid ${rollen.flaeche3}`,
              paddingBottom: token.paddingSM,
            }}
          >
            <div style={{ ...leistenZeileStil(token), alignItems: 'center' }}>
              <Switch
                checked={b.sichtbar}
                aria-label={b.name}
                onChange={(v) => props.onBildToggle(b.id, v)}
                style={{ flexShrink: 0 }}
              />
              {/* Nur der Namensteil trägt das Kontextmenü, nicht Schalter, Regler und Auswahl
                  (Spec `datensatz-aktionsmenue`, LLH-1599 D6). */}
              <span
                data-lfh="bild-namensteil"
                style={{ ...namensteilStil(token), alignItems: 'center' }}
                {...(bildMenue ? kontext.ausloeser(b) : {})}
              >
                <Typography.Text
                  ellipsis={{ tooltip: b.name }}
                  editable={
                    darfSchreiben
                      ? {
                          tooltip: 'Umbenennen',
                          // Grenze des Servers (LLH-2188), `frontend/AGENTS.md`, „Freitext nie
                          // länger als der Server erlaubt“.
                          maxLength: KARTE_BILD_NAME_MAX,
                          onChange: (val) => {
                            const t = val.trim();
                            if (t && t !== b.name) props.onBildUmbenennen(b.id, t);
                          },
                        }
                      : false
                  }
                  style={{ flex: 1, minWidth: 0 }}
                >
                  {b.name}
                </Typography.Text>
                {/* Drei Aktionen an einer Zeile werden gebündelt; ohne Schreibrecht bleibt eine,
                    dann steht der Zentrieren-Knopf direkt da. */}
                <div style={{ flexShrink: 0 }}>
                  {bildMenue ? (
                    <ZeilenMenueAusloeser menue={bildMenue} zeile={b} />
                  ) : (
                    <Tooltip title="Auf Bild zentrieren">
                      <Button
                        icon={<IconVollbildEcken />}
                        onClick={() => props.onBildZentrieren(b.id)}
                        aria-label={`${b.name} zentrieren`}
                      />
                    </Tooltip>
                  )}
                </div>
              </span>
            </div>
            {imPlatzieren && darfSchreiben && (
              <Textstufe als="div" stufe="textKlein" ton="gedaempft">
                wird eingepasst
              </Textstufe>
            )}
            <Slider
              min={0}
              max={100}
              value={b.opazitaet}
              disabled={!darfSchreiben}
              onChange={(v) => props.onBildOpazitaet(b.id, v as number)}
              tooltip={{ formatter: (v) => `${v}%` }}
            />
            <AnsichtZuordnung
              ansichten={props.ansichten}
              wert={b.ansicht_id}
              disabled={!darfSchreiben}
              onChange={(ansichtId) => props.onBildVerschieben(b.id, ansichtId)}
            />
          </div>
        );
      })}
      {darfSchreiben && (
        <>
          <SpeicherFehler
            fehler={props.bildUpload?.fehler}
            {...ablageFehlerKopf(props.bildUpload?.fehler)}
          />
          <UploadFortschrittAnzeige stand={props.bildUpload?.stand ?? null} />
          <Upload
            accept="image/png,image/jpeg"
            showUploadList={false}
            disabled={props.bildUpload?.laeuft}
            beforeUpload={(datei) => {
              props.onBildUpload(datei as File);
              return false;
            }}
          >
            <Button icon={<IconHochladen />} loading={props.bildUpload?.laeuft}>
              Bild hochladen
            </Button>
          </Upload>
        </>
      )}
      {kontext.menue}
    </Stapel>
  );
}
