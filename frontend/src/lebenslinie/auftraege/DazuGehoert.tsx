import { Verweis } from '../bausteine';
import { AkteTeil } from '../kraefte/AkteTeil';

/** Woraus ein Ding wurde und wo es sonst steht. Ein Weg ohne Freigabe seines Moduls ist `false`. */
export function DazuGehoert({
  wege: alle,
}: {
  wege: readonly (false | { ziel: string; text: string })[];
}) {
  const wege = alle.filter((w) => w !== false);
  if (wege.length === 0) return null;
  return (
    <AkteTeil titel="Dazu gehört">
      <ul className="ll-akte-liste">
        {wege.map(({ ziel, text }) => (
          <li key={text}>
            <Verweis ziel={ziel}>{text}</Verweis>
          </li>
        ))}
      </ul>
    </AkteTeil>
  );
}
