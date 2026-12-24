import './Kennung.css';

/** Eine Kennung zum Vorlesen am Funk: „R-012“, „83-1“. Steht immer ganz da (Regel 24). */
export function Kennung({ children }: { children: string }) {
  // `data-schrift` nimmt sie von `e2e/mono-ohne-worte.spec.ts` aus: Ein Funkrufname enthält Wörter.
  return (
    <span className="ll-kennung" data-schrift="kennung">
      {children}
    </span>
  );
}
