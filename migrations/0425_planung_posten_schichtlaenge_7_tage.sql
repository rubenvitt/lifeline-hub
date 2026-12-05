-- LLH-2424: Eine Schicht über 24 h ist ungewöhnlich, aber nicht verboten. Die Schichtlänge eines
-- Postens der Planung (0296: 10 bis 1440 min) geht darum wie der Rhythmus des Schichtmodells
-- (0212) bis 7 Tage (10080 min); mindestens 10 min und volle 5 min bleiben.
--
-- SQLite kann ein CHECK nicht ändern. Die Regel hängt als Spalten-CHECK nur an dieser Spalte,
-- die weder Index noch Fremdschlüssel, Trigger oder View trägt: eine neue Spalte mit der neuen
-- Regel übernimmt die Werte, die alte fällt weg (DROP COLUMN nimmt ihr CHECK mit), und die neue
-- bekommt den alten Namen. Ein Tabellenumbau ist nicht nötig; die Spalte steht danach am Ende
-- der Tabelle, gelesen und geschrieben wird sie überall mit Namen.
-- Getestet in `db::tests::migration_0425_planung_posten_schichtlaenge_bis_7_tage`.
ALTER TABLE planung_posten ADD COLUMN schichtlaenge_neu INTEGER
    CHECK (schichtlaenge_neu IS NULL
        OR (schichtlaenge_neu BETWEEN 10 AND 10080 AND schichtlaenge_neu % 5 = 0));
UPDATE planung_posten SET schichtlaenge_neu = schichtlaenge_min;
ALTER TABLE planung_posten DROP COLUMN schichtlaenge_min;
ALTER TABLE planung_posten RENAME COLUMN schichtlaenge_neu TO schichtlaenge_min;
