# Startfläche einer leeren Liste (Wege mit Zahl, Erwartetes)

Startfläche einer leeren Liste (Variante A): statt „Noch nichts“ über leeren
Spaltenköpfen und Nullzählern die zwei, drei Wege, die die Liste im Einsatz wirklich füllen,
jeder mit der Zahl dessen, was dafür bereitsteht. Darunter, was schon unterwegs ist.

Die Zahlen kommen aus Quellen, die die Seite ohnehin lädt; eine unbekannte steht als „—“, nie
als 0. Die Knöpfe des Seitenkopfs bleiben, die Fläche verdoppelt sie bewusst: der Kopf ist der
Weg für die gefüllte Liste, die Fläche der für den Anfang.

Steht nur, solange die GESAMTMENGE leer ist (`Datensicht`, Prop `anfang`); leert erst ein
Filter die Liste, bleibt es beim Filter-Leerzustand. **Kein `role`** wie `SeitenLeer`: die
Region gehört der `Datensicht`. Breite über eine Container-Abfrage: unter 560 px stehen die
Kacheln als Zeilen (Handschirm, schmale Spalte).

Quelle: `frontend/src/components/SeitenAnfang.tsx` im Repo `rubenvitt/lifeline-hub`. Die Vorschau ist aus
dem echten Baustein gerendert, mit dem antd-Theme der App, Nacht und Tag, Dichte `kompakt`.
