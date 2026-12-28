import './Nummern.css';

/** Text mit Nummern darin: „19-1“ bleibt beieinander, ein langes Wort daneben darf umbrechen. */
export function Nummern({ children }: { children: string }) {
  return children.split(/(\d+-\d+)/).map((teil, i) =>
    i % 2 === 1 ? (
      <span key={i} className="ll-nummer">
        {teil}
      </span>
    ) : (
      teil
    ),
  );
}
