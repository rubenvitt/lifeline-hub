# shellcheck shell=bash
# Quellwurzeln der Bibliothek aus `quellwurzeln.txt` (LLH-2697, ADR-0204).
#
# Seit dem Schnitt in Crates liegt der Rust-Code nicht mehr nur unter `src/`. Skripte, die den
# Quelltext durchsuchen, nehmen diese Liste, damit ein umgezogenes Modul nicht still aus ihrem
# Blick fällt. Gegenstück für Rust-Tests: `lifeline_kern::quellwurzeln`.

# Gibt die Quellwurzeln aus, eine je Zeile, relativ zu <root> (Kommentare und Leerzeilen fallen weg).
# Ohne Liste (Testaufbau eines Selbsttests) gilt `src` allein.
quellwurzeln() { # <root>
  if [ ! -f "$1/quellwurzeln.txt" ]; then
    echo src
    return 0
  fi
  sed -e 's/#.*//' -e 's/[[:space:]]*$//' -e 's/^[[:space:]]*//' "$1/quellwurzeln.txt" | grep -v '^$'
}

# Gibt die Quellwurzeln als absolute Pfade unter <root> aus.
quellwurzeln_absolut() { # <root>
  local w
  while IFS= read -r w; do
    printf '%s/%s\n' "$1" "$w"
  done < <(quellwurzeln "$1")
}
