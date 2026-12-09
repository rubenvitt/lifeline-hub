import { useEffect, useState, type RefObject } from 'react';
import { useRollen } from '../../components/instrument';

/**
 * Seitenmarke der Kräfte-Tafel am Tablet (LLH-2544, Entwurf E3, Skizze `f-tablet.png`): je Spalte
 * ein Strich unter der Tafel, die sichtbaren in Blau. Jeder Strich ist ein Knopf in Steuerhöhe und
 * rollt seine Spalte an den linken Rand; die Spalten rasten dort ein (`scroll-snap`). Die Zahl der
 * Striche folgt den Spalten, die Höhe der Leiste steht vom ersten Bild an (kein Sprung).
 *
 * Die Marke klebt nicht (sie verdeckte sonst eine fokussierte Karte, Prüfliste 13); dafür ist die
 * Tafel am Tablet um ihre Höhe niedriger, so stehen Tafel und Marke zusammen im Fenster.
 *
 * Sichtbar heißt: mindestens drei Viertel der Spaltenbreite stehen im Bild. Die angeschnittene halbe
 * Spalte bleibt grau, sie zeigt nur, dass es weitergeht.
 */

/** Anteil einer Spalte im Bild, ab dem ihr Strich blau ist. */
export const SICHTBAR_AB = 0.75;

interface SpalteInfo {
  key: string;
  name: string;
}

function spaltenIn(tafel: HTMLElement): HTMLElement[] {
  return Array.from(tafel.querySelectorAll<HTMLElement>(':scope > [data-lfh="tafel-spalte"]'));
}

export default function Seitenmarke({
  tafel,
  schluessel,
}: {
  tafel: RefObject<HTMLDivElement | null>;
  /** Schlüssel der Spalten in ihrer Folge; ändert er sich, misst die Marke neu. */
  schluessel: string;
}) {
  const { token, rollen } = useRollen();
  const [spalten, setSpalten] = useState<readonly SpalteInfo[]>([]);
  const [sichtbar, setSichtbar] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const wurzel = tafel.current;
    if (!wurzel) return;
    const elemente = spaltenIn(wurzel);
    setSpalten(elemente.map((e) => ({ key: e.dataset.key ?? '', name: e.dataset.name ?? '' })));
    // Gemessen wird nur waagerecht: die Spalten sind so hoch wie die längste (Raster der Tafel),
    // ein Anteil über beide Achsen hinge an der Länge der Spalten statt am Bildlauf.
    let zuletzt = '';
    let bild = 0;
    const miss = () => {
      bild = 0;
      const t = wurzel.getBoundingClientRect();
      const links = t.left + wurzel.clientLeft;
      const rechts = links + wurzel.clientWidth;
      const an = elemente
        .filter((e) => {
          const r = e.getBoundingClientRect();
          if (r.width <= 0) return false;
          const deckung = Math.min(r.right, rechts) - Math.max(r.left, links);
          return deckung / r.width >= SICHTBAR_AB;
        })
        .map((e) => e.dataset.key ?? '');
      const kennung = an.join('|');
      if (kennung === zuletzt) return;
      zuletzt = kennung;
      setSichtbar(new Set(an));
    };
    const vormerken = () => {
      if (bild === 0) bild = requestAnimationFrame(miss);
    };
    miss();
    wurzel.addEventListener('scroll', vormerken, { passive: true });
    const groesse = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(vormerken);
    groesse?.observe(wurzel);
    return () => {
      wurzel.removeEventListener('scroll', vormerken);
      groesse?.disconnect();
      if (bild !== 0) cancelAnimationFrame(bild);
    };
  }, [tafel, schluessel]);

  const zeige = (key: string) => {
    const wurzel = tafel.current;
    const ziel = wurzel ? spaltenIn(wurzel).find((e) => e.dataset.key === key) : undefined;
    if (!wurzel || !ziel) return;
    // Weich gleitet es nur über `scroll-behavior` in `tafel.css`, das „Bewegung reduzieren“ achtet.
    wurzel.scrollTo({ left: ziel.offsetLeft - wurzel.offsetLeft });
  };

  return (
    <nav
      aria-label="Spalten der Tafel"
      data-lfh="tafel-seitenmarke"
      style={{
        display: 'flex',
        justifyContent: 'center',
        flexWrap: 'wrap',
        minHeight: token.controlHeight,
        background: rollen.grund,
        borderInline: `1px solid ${rollen.linie}`,
        borderBlockEnd: `1px solid ${rollen.linie}`,
      }}
    >
      {spalten.map((s, i) => {
        const an = sichtbar.has(s.key);
        return (
          <button
            key={s.key}
            type="button"
            data-lfh="tafel-seitenmarke-strich"
            data-key={s.key}
            data-sichtbar={an || undefined}
            aria-label={`Spalte ${s.name}, ${i + 1} von ${spalten.length}`}
            aria-current={an || undefined}
            onClick={() => zeige(s.key)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: Math.max(48, token.controlHeight),
              minHeight: token.controlHeight,
              padding: 0,
              border: 0,
              borderRadius: 0,
              background: 'transparent',
              cursor: 'pointer',
            }}
          >
            <span
              aria-hidden
              className="tafel-seitenmarke-strich"
              style={{ background: an ? rollen.bedien : rollen.gedaempft }}
            />
          </button>
        );
      })}
    </nav>
  );
}
