//! Übernehmen am Spiegel (design.md D4, D5, D7): eine Lieferung je Einsatz in einem Savepoint,
//! unter dem Merker `spiegel_uebernahme`. Zeilen werden über `spiegel_herkunft` abgebildet,
//! angelegt oder geändert; Löschungen zuerst. Eine Zeile, deren Pflichtverweis noch fehlt,
//! wartet auf die übrigen Zeilen der Lieferung; nullbare Verweise setzt ein zweiter Durchgang.
//! Der Stand rückt höchstens bis `bis` vor und bleibt vor einer Zeile stehen, die nicht
//! übernommen wurde; eine Lieferung ab 0 setzt ihn. Hängt die Zeile an einer ausgelassenen Zeile,
//! rückt er weiter, und sie kommt wieder, sobald jene gültig ankommt ([`ausgelassen`], LLH-2346).

use super::abbildung;
use super::art::{self, Schluessel};
use super::ausgelassen;
use super::katalog;
use super::kontingent::{self, Kontingent};
use super::liefern::{quali_ersetzen, quali_ids};
use super::paket::{BlobAngabe, EinsatzLieferung, KontoAngabe, Zeile};
use super::schema::{self, Tabelle, Ziel, SKIZZE_ELEMENTE};
use super::werte::{self, Umgang};
use super::{Freigabestufe, SpiegelKategorie};
use crate::einsatz::EinsatzRolle;
use crate::error::AppError;
use crate::fuehrung::Fuehrungsfunktion;
use crate::instanz::stammdaten::StammdatenArt;
use serde_json::{Map, Value};
use sqlx::SqliteConnection;
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// Wer übernimmt.
#[derive(Debug, Clone, Copy)]
pub struct Empfaenger {
    pub kopplung_id: i64,
    pub kopplung_org_id: i64,
    /// Lokale Org der Zuordnung.
    pub org_id: i64,
    /// Diese Instanz meldet sich über eine Standardkopplung; dann bildet sie Stammdaten fremd →
    /// lokal ab (D5).
    pub meldend: bool,
    /// Direktkopplung vor Ort (LLH-1497): Stammdaten kommen mit den Kennungen des Absenders und
    /// werden allein über die Ursprungskennung abgebildet.
    pub vor_ort: bool,
    /// Das Gegenüber kennt die Einsatzrolle `mitarbeit` (Kopplung `gegenueber_rolle_mitarbeit`,
    /// LLH-1817, design.md D7). Ohne sie überschreibt sein `beobachter` keine hiesige `mitarbeit`.
    pub gegenueber_mitarbeit: bool,
    /// Das Gegenüber kennt eigene Einsatzrollen (Kopplung `gegenueber_rollen_rechte`, LLH-2282,
    /// Entwurf §7). Ohne sie gelten `rolle_id`, `rolle_name` und `rechte` seiner Zeilen nicht.
    pub gegenueber_rollen_rechte: bool,
    /// Das Gegenüber kennt abwählbares Lesen je Modul (Kopplung `gegenueber_rollen_lesen`,
    /// LLH-2526, Entwurf §5). Ohne sie liest ein Rechte-Abzug von ihm alle Module: Sein Stand
    /// kennt kein Lesen als Recht, dort liest jedes Mitglied jedes Modul.
    pub gegenueber_rollen_lesen: bool,
    /// Grenzen der Kopplung (LLH-2184): über [`Kontingent::einsaetze`] entsteht kein neuer
    /// Spiegel.
    pub kontingent: Kontingent,
}

/// Ein Inhalt auf Abruf, den der Spiegel noch holen muss (D8).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OffenerInhalt {
    pub art: String,
    pub fremder_schluessel: String,
    pub lokaler_schluessel: String,
    pub angabe: BlobAngabe,
}

/// Ergebnis einer Übernahme.
#[derive(Debug, Default)]
pub struct Ergebnis {
    /// Lokaler Einsatz, wenn es ihn gibt.
    pub einsatz_id: Option<i64>,
    /// Stand, den der Spiegel jetzt nennt.
    pub stand: i64,
    /// Kategorien, die sich geändert haben (Live-Ereignis, D7).
    pub kategorien: BTreeSet<SpiegelKategorie>,
    pub hinweise: Vec<String>,
    pub inhalte: Vec<OffenerInhalt>,
    /// Zeilen (Art, fremder Schlüssel), die geschrieben, bewusst ausgelassen oder gelöscht
    /// wurden; ihr Hinweis „zu groß“ ist damit erledigt (LLH-1630). Eine zurückgerollte
    /// Übernahme liefert ein neues, leeres Ergebnis.
    pub erledigt: Vec<(String, String)>,
    /// Empfängerzeilen eines Auftrags, die diese Übernahme neu eingefügt hat, als
    /// `(einsatz_id, auftrag_id, auftrag_empfaenger.id)` (LLH-2392, Entscheidung 9). Nach dem
    /// Commit stellt der Hub die Aufträge an sie den vermittelten Helfer-Apps zu
    /// (`helfer::pager::deliver_vermittelt`); eine Zeile ist nur einmal neu.
    pub neue_empfaenger: Vec<(i64, i64, i64)>,
    /// Empfängerzeilen, die diese Übernahme an einer bestehenden Zeile geändert hat, wie
    /// [`Self::neue_empfaenger`] (Quittung, Annahme am ELW). Nach dem Commit meldet der Hub sie den
    /// vermittelten Helfer-Apps, deren Ziel sie trifft, nur live
    /// (`helfer::pager::notify_vermittelt_changed`).
    pub geaenderte_empfaenger: Vec<(i64, i64, i64)>,
    /// Aufträge, deren bestehende Zeile diese Übernahme geändert hat (Aufhebung, Berichtigung), als
    /// `(einsatz_id, auftrag_id)`; nur live an alle vermittelten Helfer-Apps des Auftrags.
    pub geaenderte_auftraege: Vec<(i64, i64)>,
    /// Mitgliedschaften, die diese Übernahme geschrieben oder gelöscht hat, als
    /// `(einsatz_id, benutzer_id)` (LLH-2526): Nach dem Commit endet der Live-Strom der Person,
    /// damit sein Modulfilter die neuen Rechte bekommt (`LiveHub::melde_rechte_geaendert`).
    pub geaenderte_mitglieder: Vec<(i64, i64)>,
}

/// Ein nullbarer Verweis, der erst nach allen Zeilen gesetzt wird.
struct Offen {
    /// Stand der Zeile mit dem Verweis.
    stand: i64,
    tabelle: &'static str,
    lokal: String,
    spalte: String,
    ziel: &'static str,
    fremd: String,
}

/// Wie eine Zeile abgebildet wurde.
enum Abgebildet {
    /// Werte je Spalte (lokal), dazu Verweise für den zweiten Durchgang.
    Fertig(Vec<(String, Value)>, Vec<(String, &'static str, String)>),
    /// Ein Pflichtverweis fehlt noch; mit seinem Ziel (Tabelle, Schlüssel beim Führer), wenn es
    /// eine Zeile des Einsatzes ist.
    Wartet(Option<(&'static str, String)>),
}

/// Übernimmt eine Lieferung. Fehler einzelner Zeilen landen als Hinweis; der Rest der Lieferung
/// gilt (eine Zeile allein hält den Spiegel nicht an).
pub async fn uebernehmen(
    conn: &mut SqliteConnection,
    e: &Empfaenger,
    l: &EinsatzLieferung,
) -> Result<Ergebnis, AppError> {
    let mut ergebnis = Ergebnis::default();
    #[allow(clippy::type_complexity)]
    let gefunden: Option<(i64, i64, Option<i64>, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT s.einsatz_id, s.stand, s.kopplung_org_id, o.kopplung_id, s.beendet_at \
         FROM einsatz_spiegel s LEFT JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
         WHERE s.fremde_kennung = ?",
    )
    .bind(&l.kennung)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some((_, _, _, Some(k), _)) = gefunden {
        if k != e.kopplung_id {
            // Der Spiegel gehört zu einer anderen Kopplung: nur sein Führer liefert ihn.
            ergebnis.hinweise.push(format!(
                "Einsatz {} wird über eine andere Kopplung gespiegelt; Lieferung verworfen.",
                l.kennung
            ));
            return Ok(ergebnis);
        }
    }
    if let Some((id, ..)) = &gefunden {
        // Ein Spiegel nimmt nur Lieferungen über eine Zuordnung seiner eigenen Org an (LLH-1851,
        // Spec `einsatz-spiegel`): Nach Widerruf und Neuzuordnung derselben Gegen-Org an eine
        // andere Org hier zöge er sonst samt Mitgliedschaften zu ihr um. Stand 0, weil über diese
        // Zuordnung nichts übernommen ist: Ein höherer Stand ließe die Führung den Einsatz für
        // abgeglichen halten. Der Grund steht nur im Log, nicht am Spiegel, den die bisherige Org
        // liest (D1–D3 in
        // `openspec/changes/archive/2026-11-13-d86po4bc-spiegel-nur-gleiche-org/design.md`).
        let org: i64 = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
            .bind(id)
            .fetch_one(&mut *conn)
            .await?;
        if org != e.org_id {
            ergebnis.hinweise.push(format!(
                "Einsatz {} gehört hier zu einer anderen Organisation; Lieferung verworfen.",
                l.kennung
            ));
            ergebnis.stand = 0;
            return Ok(ergebnis);
        }
    }
    if let Some((id, _, ko, _, beendet)) = &gefunden {
        if *ko != Some(e.kopplung_org_id) || beendet.is_some() {
            // Neu zugeordnet oder neu gekoppelt (der Absender ist derselbe Führer, das prüft der
            // Aufrufer an der Kennung): der Spiegel hängt sich wieder an.
            sqlx::query(
                "UPDATE einsatz_spiegel SET kopplung_org_id = ?, beendet_at = NULL WHERE einsatz_id = ?",
            )
            .bind(e.kopplung_org_id)
            .bind(id)
            .execute(&mut *conn)
            .await?;
        }
    }
    let vorhanden = gefunden.map(|(id, stand, ..)| (id, stand));
    if let Some((id, stand)) = vorhanden {
        ergebnis.einsatz_id = Some(id);
        ergebnis.stand = stand;
        if stand < l.seit {
            // Lücke (etwa nach einer Wiederherstellung): nichts übernehmen, den eigenen Stand
            // nennen; die Gegenseite liefert ab dort neu (Spec `einsatz-spiegel`).
            return Ok(ergebnis);
        }
    }
    if Freigabestufe::parse(&l.freigabestufe).is_none() {
        ergebnis
            .hinweise
            .push("Freigabestufe unbekannt, Update nötig.".into());
        return Ok(ergebnis);
    }
    if vorhanden.is_none() {
        let gefuehrt: Option<i64> =
            sqlx::query_scalar("SELECT id FROM einsatz WHERE kennung = ? AND spiegel = 0")
                .bind(&l.kennung)
                .fetch_optional(&mut *conn)
                .await?;
        if gefuehrt.is_some() {
            ergebnis.hinweise.push(format!(
                "Einsatz {} wird hier geführt; Lieferung verworfen.",
                l.kennung
            ));
            // Den Stand des Absenders nicht zurücksetzen: Die Führung wechselt gerade, und die
            // Akten klären gleich, wer liefert (LLH-1641).
            ergebnis.stand = l.seit;
            return Ok(ergebnis);
        }
        if !l.zeilen.iter().any(|z| z.art == "einsatz" && !z.geloescht) {
            // Ohne Kopf lässt sich kein Spiegel anlegen: die Gegenseite liefert ab 0 neu.
            ergebnis.stand = 0;
            return Ok(ergebnis);
        }
        // Kontingent der Kopplung (LLH-2184): kein neuer Spiegel über der Grenze. Stand 0, damit
        // die Gegenseite ihn wieder liefert und er ankommt, sobald Platz ist; der Hinweis steht zur
        // Lesezeit an der Kopplung (`repo::load_spiegel_stand`), nicht je Lieferung im Log.
        if kontingent::count_einsaetze(conn, e.kopplung_id).await? >= e.kontingent.einsaetze {
            tracing::debug!(kennung = %l.kennung, "Spiegel: Kontingent der Kopplung erreicht");
            ergebnis.stand = 0;
            return Ok(ergebnis);
        }
    }
    let schema = schema::schema().await?;
    sqlx::query("SAVEPOINT spiegel_lieferung")
        .execute(&mut *conn)
        .await?;
    sqlx::query("INSERT OR IGNORE INTO spiegel_uebernahme (id) VALUES (1)")
        .execute(&mut *conn)
        .await?;
    let lauf = uebernehme_zeilen(conn, schema, e, l, vorhanden.map(|v| v.0), &mut ergebnis).await;
    let schluss = sqlx::query("DELETE FROM spiegel_uebernahme")
        .execute(&mut *conn)
        .await;
    match (lauf, schluss) {
        (Ok(()), Ok(_)) => {
            sqlx::query("RELEASE spiegel_lieferung")
                .execute(&mut *conn)
                .await?;
            Ok(ergebnis)
        }
        (lauf, schluss) => {
            let f = match (lauf, schluss) {
                (Err(f), _) => f,
                (_, Err(f)) => AppError::from(f),
                _ => unreachable!(),
            };
            sqlx::query("ROLLBACK TO spiegel_lieferung")
                .execute(&mut *conn)
                .await?;
            sqlx::query("RELEASE spiegel_lieferung")
                .execute(&mut *conn)
                .await?;
            Err(f)
        }
    }
}

async fn uebernehme_zeilen(
    conn: &mut SqliteConnection,
    schema: &'static schema::Schema,
    e: &Empfaenger,
    l: &EinsatzLieferung,
    vorhanden: Option<i64>,
    ergebnis: &mut Ergebnis,
) -> Result<(), AppError> {
    let konten: HashMap<i64, &KontoAngabe> = l.konten.iter().map(|k| (k.id, k)).collect();
    // Nach einem Führungswechsel nennt der neue Führer zu jeder Zeile, die er von hier bekam, den
    // Schlüssel hier (LLH-1641, E3): Sie ersetzt dann die eigene Zeile, statt eine zweite
    // anzulegen. Katalogzeilen haben ihr eigenes Gegenstück (LLH-1629).
    if let Some(id) = vorhanden {
        for z in &l.zeilen {
            let Some(gegen) = &z.gegen else { continue };
            if matches!(&z.daten, Some(Value::Object(d)) if katalog::ist_katalog_daten(&z.art, d)) {
                continue;
            }
            let Some(t) = schema.tabelle(&z.art) else {
                continue;
            };
            super::fuehrung::uebernimm_gegen(conn, id, t, &z.schluessel, gegen).await?;
        }
    }
    let mut abweichungen = Abweichungen::default();
    let mut einsatz_id = vorhanden;
    // Der Kopf zuerst: an ihm hängen alle anderen Zeilen.
    if let Some(kopf) = l
        .zeilen
        .iter()
        .find(|z| z.art == "einsatz" && !z.geloescht && !z.zu_gross)
    {
        let t = schema.tabelle("einsatz").expect("einsatz ist gespiegelt");
        let id = kopf_uebernehmen(
            conn,
            t,
            e,
            l,
            kopf,
            einsatz_id,
            &konten,
            &mut ergebnis.hinweise,
            &mut abweichungen,
        )
        .await?;
        einsatz_id = Some(id);
        ergebnis.kategorien.insert(t.kategorie);
        ergebnis
            .erledigt
            .push((kopf.art.clone(), kopf.schluessel.clone()));
    }
    let Some(einsatz_id) = einsatz_id else {
        return Ok(());
    };
    ergebnis.einsatz_id = Some(einsatz_id);
    // Ausgelassene Zeilen (LLH-2346): früherer Lieferungen und dieser.
    let mut ausgelassene = ausgelassen::laden(conn, einsatz_id).await?;
    let mut jetzt_ausgelassen: BTreeSet<(String, String)> = BTreeSet::new();
    // Zu groß für den Abgleich (LLH-1630): die Zeile kommt ohne Daten, die bisherige Fassung
    // bleibt stehen. Kein Nachholen, sonst käme dieselbe Zeile in jedem Takt wieder. Eine neue
    // Zeile gilt als ausgelassen.
    for z in l.zeilen.iter().filter(|z| z.zu_gross) {
        ergebnis
            .hinweise
            .push(zu_gross_hinweis(&z.art, &z.schluessel));
        if z.art != "einsatz"
            && schema.tabelle(&z.art).is_some()
            && abbildung::einsatz_lokal(conn, einsatz_id, &z.art, &z.schluessel)
                .await?
                .is_none()
        {
            auslassen(
                conn,
                einsatz_id,
                z,
                &mut ausgelassene,
                &mut jetzt_ausgelassen,
            )
            .await?;
        }
    }
    // Löschungen zuerst: eine neue Zeile kann den Platz einer gelöschten einnehmen (Reihenfolge,
    // eindeutige Paare). Hängt an der Zeile noch ein Verweis, den erst eine geänderte Zeile dieser
    // Lieferung löst (Abschnitt auflösen: Einheiten verlieren ihn vorher), folgt sie danach.
    let mut spaeter_loeschen: Vec<&Zeile> = Vec::new();
    for z in l
        .zeilen
        .iter()
        .filter(|z| z.geloescht && z.art != "einsatz")
    {
        match loeschen(conn, schema, einsatz_id, z, ergebnis).await {
            Ok(()) => {}
            Err(AppError::Database(_)) => spaeter_loeschen.push(z),
            Err(f) => return Err(f),
        }
    }
    // Vor dem Anlegen (LLH-2227): Eine neue Zeile kann die ID einer Zeile einnehmen, die eben per
    // CASCADE ging; deren Eintrag gälte sonst für sie.
    super::anhang::vergiss_verwaiste(conn, einsatz_id).await?;
    // Anlegen und Ändern, in Runden, bis keine wartende Zeile mehr vorankommt.
    let mut wartend: Vec<&Zeile> = l
        .zeilen
        .iter()
        .filter(|z| !z.geloescht && z.art != "einsatz")
        .collect();
    let mut offen: Vec<Offen> = Vec::new();
    let mut fehler: HashMap<(&str, &str), String> = HashMap::new();
    // Zeilen mit verworfenen Werten der Gegenstelle und deren Spalten (LLH-2339).
    let mut geprueft_verworfen: HashMap<(&str, &str), Vec<String>> = HashMap::new();
    // Worauf eine wartende Zeile zuletzt wartete (LLH-2346).
    let mut wartet_auf: HashMap<(&str, &str), (&'static str, String)> = HashMap::new();
    loop {
        let vorher = wartend.len();
        let mut naechste = Vec::new();
        for z in wartend {
            let Some(t) = schema.tabelle(&z.art) else {
                continue;
            };
            let Some(Value::Object(daten)) = &z.daten else {
                continue;
            };
            // Eine Katalogzeile des Führers: Gegenstück oder Kopie (LLH-1629).
            let kopie;
            let daten = if katalog::ist_katalog_daten(t.name, daten) {
                match katalog::uebernehmen(conn, e, einsatz_id, z, daten).await? {
                    katalog::Katalog::Gegenstueck => {
                        ergebnis
                            .erledigt
                            .push((z.art.clone(), z.schluessel.clone()));
                        continue;
                    }
                    katalog::Katalog::Kopie(d) => {
                        kopie = d;
                        &kopie
                    }
                }
            } else {
                daten
            };
            match abbilden(conn, t, e, l, einsatz_id, daten, &konten, &z.ursprung).await? {
                Abgebildet::Wartet(ziel) => {
                    let schluessel = (z.art.as_str(), z.schluessel.as_str());
                    match ziel {
                        Some(ziel) => wartet_auf.insert(schluessel, ziel),
                        None => wartet_auf.remove(&schluessel),
                    };
                    naechste.push(z);
                }
                Abgebildet::Fertig(werte, _)
                    if ist_mitgliedschaft_eines_stellvertreters(conn, t, &werte).await? =>
                {
                    wartet_auf.remove(&(z.art.as_str(), z.schluessel.as_str()));
                    // Ein Stellvertreter wird nie Mitglied (D5): die Zeile entfällt still.
                    let _ = werte;
                    ergebnis
                        .erledigt
                        .push((z.art.clone(), z.schluessel.clone()));
                }
                Abgebildet::Fertig(mut werte, spaeter) => {
                    wartet_auf.remove(&(z.art.as_str(), z.schluessel.as_str()));
                    // Werte der Gegenstelle prüfen (LLH-2339). Eine neue Zeile ohne gültigen
                    // Pflicht-Zeitpunkt ohne Vorgabe lässt sich nicht anlegen: Sie fehlt wie eine
                    // Zeile „zu groß“ mit haftendem Hinweis, ohne den Stand festzuhalten.
                    let (pflicht, verworfen) =
                        abweichungen.pruefe(t, &l.kennung, &z.schluessel, &mut werte);
                    if !verworfen.is_empty() {
                        geprueft_verworfen
                            .insert((z.art.as_str(), z.schluessel.as_str()), verworfen);
                    }
                    if let Some(spalte) = pflicht {
                        if abbildung::einsatz_lokal(conn, einsatz_id, &z.art, &z.schluessel)
                            .await?
                            .is_none()
                        {
                            ergebnis.hinweise.push(ungueltig_hinweis(
                                &z.art,
                                &z.schluessel,
                                &spalte,
                            ));
                            auslassen(
                                conn,
                                einsatz_id,
                                z,
                                &mut ausgelassene,
                                &mut jetzt_ausgelassen,
                            )
                            .await?;
                            continue;
                        }
                    }
                    rollen_rechte_annehmen(t, e, &mut werte);
                    keep_mitarbeit(conn, t, e, &mut werte).await?;
                    strip_funktion(conn, t, einsatz_id, &mut werte).await?;
                    match zeile_schreiben(conn, t, einsatz_id, &z.schluessel, &werte).await {
                        Ok((lokal, eingefuegt)) => {
                            merke_auftragszeile(conn, t, einsatz_id, &lokal, eingefuegt, ergebnis)
                                .await?;
                            merke_mitglied(t, einsatz_id, &werte, ergebnis);
                            ergebnis.kategorien.insert(t.kategorie);
                            ergebnis
                                .erledigt
                                .push((z.art.clone(), z.schluessel.clone()));
                            for (spalte, ziel, fremd) in spaeter {
                                offen.push(Offen {
                                    stand: z.stand,
                                    tabelle: t.name,
                                    lokal: lokal.clone(),
                                    spalte,
                                    ziel,
                                    fremd,
                                });
                            }
                            if let Some(angabe) = &z.blob {
                                ergebnis.inhalte.push(OffenerInhalt {
                                    art: z.art.clone(),
                                    fremder_schluessel: z.schluessel.clone(),
                                    lokaler_schluessel: lokal,
                                    angabe: angabe.clone(),
                                });
                            }
                        }
                        Err(AppError::Database(f)) => {
                            // Etwa ein eindeutiger Index, den eine spätere Zeile der Lieferung
                            // erst freigibt: in der nächsten Runde noch einmal.
                            fehler.insert((z.art.as_str(), z.schluessel.as_str()), f.to_string());
                            naechste.push(z);
                        }
                        Err(f) => return Err(f),
                    }
                }
            }
        }
        wartend = naechste;
        if wartend.is_empty() || wartend.len() == vorher {
            break;
        }
    }
    // Ein Stand vor der ersten Zeile, die nicht übernommen wurde: der Führer liefert sie mit
    // dem nächsten Abgleich wieder, statt dass sie still fehlt (D7).
    let mut nachholen_ab: Option<i64> = None;
    let mut katalog_ab: Option<i64> = None;
    let mut uebrig: Vec<&Zeile> = Vec::new();
    for z in &wartend {
        let schluessel = (z.art.as_str(), z.schluessel.as_str());
        // Lehnt die Datenbank eine Zeile ab, deren Werte die Prüfung verändert hat (eine
        // Bedingung über eine geleerte Spalte, ein Upsert ohne Pflichtspalte), käme sie sonst in
        // jedem Takt wieder: Sie bleibt in der bisherigen Fassung, mit haftendem Hinweis, ohne
        // den Stand festzuhalten (LLH-2339, Review). Eine neue gilt als ausgelassen.
        if let (Some(_), Some(spalten)) =
            (fehler.get(&schluessel), geprueft_verworfen.get(&schluessel))
        {
            ergebnis.hinweise.push(ungueltig_hinweis(
                &z.art,
                &z.schluessel,
                &spalten.join(", "),
            ));
            if abbildung::einsatz_lokal(conn, einsatz_id, &z.art, &z.schluessel)
                .await?
                .is_none()
            {
                auslassen(
                    conn,
                    einsatz_id,
                    z,
                    &mut ausgelassene,
                    &mut jetzt_ausgelassen,
                )
                .await?;
            }
            continue;
        }
        uebrig.push(z);
    }
    // Wartet eine Zeile auf eine ausgelassene (auch über eine Kette), hält sie den Stand nicht
    // fest: Sie kommt wieder, sobald jene gültig ankommt (LLH-2346), und gilt bis dahin selbst
    // als ausgelassen.
    loop {
        let mut haengend = Vec::new();
        uebrig.retain(|z| {
            let Some(ziel) = wartet_auf.get(&(z.art.as_str(), z.schluessel.as_str())) else {
                return true;
            };
            if !ausgelassene.contains(&(ziel.0.to_owned(), ziel.1.clone())) {
                return true;
            }
            haengend.push((*z, ziel.clone()));
            false
        });
        if haengend.is_empty() {
            break;
        }
        for (z, (ziel_art, ziel_schluessel)) in haengend {
            ausgelassen::nachholen_merken(conn, einsatz_id, ziel_art, &ziel_schluessel, z.stand)
                .await?;
            auslassen(
                conn,
                einsatz_id,
                z,
                &mut ausgelassene,
                &mut jetzt_ausgelassen,
            )
            .await?;
            ergebnis.hinweise.push(format!(
                "Zeile {} {} nicht übernommen: Zeile {ziel_art} {ziel_schluessel} fehlt am Spiegel.",
                z.art, z.schluessel
            ));
        }
    }
    for z in uebrig {
        let grund = fehler
            .get(&(z.art.as_str(), z.schluessel.as_str()))
            .cloned()
            .unwrap_or_else(|| "Bezug fehlt.".into());
        ergebnis.hinweise.push(format!(
            "Zeile {} {} nicht übernommen: {grund}",
            z.art, z.schluessel
        ));
        // Ein Absender vor LLH-1629 liefert die Katalogzeile nie nach: dort nicht darauf warten,
        // sondern den Stand merken und nach seinem Update ab dort neu holen.
        if l.katalog || !katalog::OHNE_KATALOG.contains(&z.art.as_str()) {
            nachholen_ab = Some(nachholen_ab.map_or(z.stand, |n| n.min(z.stand)));
        } else {
            katalog_ab = Some(katalog_ab.map_or(z.stand, |n| n.min(z.stand)));
        }
    }
    for z in spaeter_loeschen {
        if let Err(f) = loeschen(conn, schema, einsatz_id, z, ergebnis).await {
            let AppError::Database(f) = f else {
                return Err(f);
            };
            ergebnis.hinweise.push(format!(
                "Zeile {} {} nicht gelöscht: {f}",
                z.art, z.schluessel
            ));
            nachholen_ab = Some(nachholen_ab.map_or(z.stand, |n| n.min(z.stand)));
        }
    }
    // Zweiter Durchgang: nullbare Verweise auf Zeilen, die erst später kamen. Bleibt einer leer,
    // weil sein Ziel ausgelassen ist, kommt die Zeile wieder, sobald es gültig ankommt (LLH-2346).
    for o in offen {
        let Some(lokal_ziel) = ziel_lokal(conn, einsatz_id, o.ziel, &o.fremd).await? else {
            if ausgelassene.contains(&(o.ziel.to_owned(), o.fremd.clone())) {
                ausgelassen::nachholen_merken(conn, einsatz_id, o.ziel, &o.fremd, o.stand).await?;
            }
            continue;
        };
        let t = schema.tabelle(o.tabelle).expect("Tabelle aus dem Schema");
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE {} SET {} = ? WHERE {}",
            t.name,
            art::angefuehrt(&o.spalte),
            t.schluessel.gleich(t.name)
        )))
        .bind(lokal_ziel)
        .bind(&o.lokal)
        .execute(&mut *conn)
        .await?;
    }
    ergebnis.hinweise.extend(abweichungen.hinweise());
    super::anhang::merke_inhalte(conn, einsatz_id, &ergebnis.inhalte).await?;
    // Was per CASCADE mit einer Elternzeile ging, hat `loeschen` nicht erreicht (LLH-2227).
    super::anhang::vergiss_verwaiste(conn, einsatz_id).await?;
    // Ab 0 geliefert (neu, wieder angebunden oder der Führer nach einer Wiederherstellung):
    // der Stand gilt, wie er kommt. Ebenso, wenn eine Zeile nicht übernommen wurde, auch wenn er
    // schon höher stand (Wiederholung nach verlorener Antwort): Er bleibt vor dieser Zeile, damit
    // sie wiederkommt. Sonst rückt er nur vor.
    let bis = stand_bis(nachholen_ab, l.seit, l.bis);
    // Stand vor dieser Lieferung: Eine Wiederholung nach verlorener Antwort beginnt darunter
    // (LLH-2346, Rücksprung unten).
    let stand_vorher: i64 =
        sqlx::query_scalar("SELECT stand FROM einsatz_spiegel WHERE einsatz_id = ?")
            .bind(einsatz_id)
            .fetch_one(&mut *conn)
            .await?;
    sqlx::query(
        "UPDATE einsatz_spiegel SET stand = CASE WHEN ? = 0 OR ? THEN ? ELSE MAX(stand, ?) END, \
         letzter_abgleich_at = ?, freigabestufe = ? WHERE einsatz_id = ?",
    )
    .bind(l.seit)
    .bind(nachholen_ab.is_some())
    .bind(bis)
    .bind(bis)
    .bind(crate::zeit::jetzt())
    .bind(&l.freigabestufe)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    // Kam eine ausgelassene Zeile gültig an, holt der Spiegel die Zeilen nach, die an ihr hängen
    // (LLH-2346). Eine Zeile, die in dieser Lieferung wieder ausgelassen wurde, bleibt gemerkt.
    // Maßstab ist der höhere Stand vor der Lieferung: Hing eine Zeile über `seit` an ihr, lag sie
    // bei einer Wiederholung nicht unbedingt in dieser Lieferung.
    let geloescht: Vec<(String, String)> = l
        .zeilen
        .iter()
        .filter(|z| z.geloescht)
        .map(|z| (z.art.clone(), z.schluessel.clone()))
        .collect();
    let geschrieben: Vec<(String, String)> = ergebnis
        .erledigt
        .iter()
        .filter(|k| !geloescht.contains(k) && !jetzt_ausgelassen.contains(*k))
        .cloned()
        .collect();
    if let Some(ab) = ausgelassen::erledigen(
        conn,
        einsatz_id,
        &geschrieben,
        &geloescht,
        l.seit.max(stand_vorher),
    )
    .await?
    {
        ausgelassen::stand_zuruecksetzen(conn, einsatz_id, ab).await?;
    }
    katalog::nach_update_neu_holen(conn, einsatz_id, l, katalog_ab).await?;
    ergebnis.stand = sqlx::query_scalar("SELECT stand FROM einsatz_spiegel WHERE einsatz_id = ?")
        .bind(einsatz_id)
        .fetch_one(&mut *conn)
        .await?;
    Ok(())
}

/// Merkt eine Zeile dieser Lieferung als ausgelassen (LLH-2346).
async fn auslassen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    z: &Zeile,
    menge: &mut std::collections::HashSet<(String, String)>,
    jetzt: &mut BTreeSet<(String, String)>,
) -> Result<(), AppError> {
    ausgelassen::merken(conn, einsatz_id, &z.art, &z.schluessel).await?;
    let k = (z.art.clone(), z.schluessel.clone());
    menge.insert(k.clone());
    jetzt.insert(k);
    Ok(())
}

/// Löscht die lokale Zeile einer gelieferten Löschung samt Herkunft.
async fn loeschen(
    conn: &mut SqliteConnection,
    schema: &schema::Schema,
    einsatz_id: i64,
    z: &Zeile,
    ergebnis: &mut Ergebnis,
) -> Result<(), AppError> {
    let Some(t) = schema.tabelle(&z.art) else {
        return Ok(());
    };
    let Some(lokal) = abbildung::einsatz_lokal(conn, einsatz_id, &z.art, &z.schluessel).await?
    else {
        // Ein Gegenstück aus dem eigenen Katalog bleibt; nur die Abbildung fällt weg (LLH-1629).
        sqlx::query(
            "DELETE FROM spiegel_katalog WHERE einsatz_id = ? AND art = ? AND fremder_schluessel = ?",
        )
        .bind(einsatz_id)
        .bind(&z.art)
        .bind(&z.schluessel)
        .execute(&mut *conn)
        .await?;
        ergebnis
            .erledigt
            .push((z.art.clone(), z.schluessel.clone()));
        return Ok(());
    };
    // Eine gelöschte Mitgliedschaft beendet den Live-Strom der Person (LLH-2526).
    if t.name == "einsatz_mitgliedschaft" {
        let benutzer: Option<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT benutzer_id FROM einsatz_mitgliedschaft WHERE {} AND {} = ?",
            t.schluessel.gleich(t.name),
            art::einsatz_ausdruck(t.scoping, t.name)
        )))
        .bind(&lokal)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?;
        if let Some(benutzer) = benutzer {
            ergebnis.geaenderte_mitglieder.push((einsatz_id, benutzer));
        }
    }
    // Nur die Zeile dieses Einsatzes: Eine veraltete Herkunft kann auf eine ID zeigen, die SQLite
    // in einem anderen Einsatz neu vergeben hat (LLH-2029).
    let geloescht = sqlx::query(sqlx::AssertSqlSafe(format!(
        "DELETE FROM {} WHERE {} AND {} = ?",
        t.name,
        t.schluessel.gleich(t.name),
        art::einsatz_ausdruck(t.scoping, t.name)
    )))
    .bind(&lokal)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    if t.blob.is_some() && geloescht.rows_affected() > 0 {
        super::anhang::vergiss(conn, einsatz_id, t.name, &lokal).await?;
    }
    sqlx::query(
        "DELETE FROM spiegel_herkunft WHERE einsatz_id = ? AND art = ? AND fremder_schluessel = ?",
    )
    .bind(einsatz_id)
    .bind(&z.art)
    .bind(&z.schluessel)
    .execute(&mut *conn)
    .await?;
    ergebnis.kategorien.insert(t.kategorie);
    ergebnis
        .erledigt
        .push((z.art.clone(), z.schluessel.clone()));
    Ok(())
}

/// Legt den Kopf eines neuen Spiegels an oder ändert ihn.
#[allow(clippy::too_many_arguments)]
async fn kopf_uebernehmen(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    e: &Empfaenger,
    l: &EinsatzLieferung,
    kopf: &Zeile,
    vorhanden: Option<i64>,
    konten: &HashMap<i64, &KontoAngabe>,
    hinweise: &mut Vec<String>,
    abweichungen: &mut Abweichungen,
) -> Result<i64, AppError> {
    let Some(Value::Object(daten)) = &kopf.daten else {
        return Err(AppError::Internal("Kopf ohne Daten".into()));
    };
    let Abgebildet::Fertig(mut werte, _) = abbilden(
        conn,
        t,
        e,
        l,
        vorhanden.unwrap_or(0),
        daten,
        konten,
        &kopf.ursprung,
    )
    .await?
    else {
        return Err(AppError::Internal("Kopf nicht abbildbar".into()));
    };
    // `einsatz` hat keine Zeitspalte, die Pflicht ist und keine Vorgabe hat: Der Kopf kommt immer
    // an (LLH-2339; Wächter `werte::tests::einsatz_hat_keine_zeitspalte_ohne_vorgabe`).
    let _ = abweichungen.pruefe(t, &l.kennung, &kopf.schluessel, &mut werte);
    werte.retain(|(s, _)| s != "id" && s != "kennung");
    werte.push(("kennung".into(), Value::from(l.kennung.clone())));
    if let Some(hinweis) = limit_gelieferte_nummer(&mut werte) {
        hinweise.push(hinweis);
    }
    limit_gelieferten_zaehler(&mut werte);
    if let Some(id) = vorhanden {
        // Ein Führer, der nie geschwärzt hat, überschreibt die eigene Marke nicht: Hat diese Seite
        // während einer Trennung selbst geschwärzt, ist ihre Bruchstelle schon geschwärzt
        // gesichert, und ein Wechsel auf NULL räumte sie grundlos (Review #1284).
        werte.retain(|(s, v)| !(s == "schwaerzung_marke" && v.is_null()));
        let wechsel = status_wechsel(conn, id, &werte).await?;
        // LLH-2229: Abschluss und Wiederöffnen ohne Abgleich dazwischen sieht der Status nicht
        // (`aktiv` → `aktiv`), wohl aber der Abschlusszähler des Führers.
        let verpasst = wechsel.is_none() && abschluss_verpasst(conn, id, &werte).await?;
        if wechsel == Some(StatusWechsel::Wiedereroeffnet) || verpasst {
            beende_zugaenge(conn, id).await?;
        }
        update(conn, t.name, &werte, "id", &id.to_string(), None).await?;
        if wechsel == Some(StatusWechsel::Abgeschlossen) {
            beende_zugaenge(conn, id).await?;
        }
        // Hat der Führer seither geschwärzt, räumt der Spiegel seine Bruchstelle (LLH-1649). Neu
        // ist nur eine Marke, die dieser Einsatz hier nie hatte: Bringt ein neuer Führer nach
        // einer Trennung die Marke von davor, zählt eine eigene Schwärzung dieser Seite nicht.
        // Ein Führer ohne Marke (älterer Stand) schickt keine; dann bleibt alles, wie es ist.
        if merke_schwaerzung_marke(conn, id).await? {
            super::fuehrung::raeume_bruchstelle(conn, id).await?;
        }
        return Ok(id);
    }
    werte.push(("spiegel".into(), Value::from(1)));
    // Die ID nach derselben Regel wie jede Anlage (LFH-690, LLH-1630): nie die eines entfernten
    // Demo- oder endgültig gelöschten Einsatzes, sonst schrieben offene Tabs und
    // Offline-Warteschlangen still in den Spiegel.
    let neue_id = crate::einsatz::repo::naechste_id(conn).await?;
    werte.push(("id".into(), Value::from(neue_id)));
    let id = insert(conn, t.name, &werte).await?;
    sqlx::query(
        "INSERT INTO einsatz_spiegel (einsatz_id, kopplung_org_id, fremde_kennung, freigabestufe) \
         VALUES (?, ?, ?, ?)",
    )
    .bind(id)
    .bind(e.kopplung_org_id)
    .bind(&l.kennung)
    .bind(&l.freigabestufe)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "INSERT INTO spiegel_herkunft (einsatz_id, art, fremder_schluessel, lokaler_schluessel) \
         VALUES (?, 'einsatz', ?, ?)",
    )
    .bind(id)
    .bind(&kopf.schluessel)
    .bind(id.to_string())
    .execute(&mut *conn)
    .await?;
    // Kam die Akte des Gegenübers vor dem Spiegel an, hängt sie sich jetzt an ihn (E2).
    super::fuehrung::verknuepfe_akte(conn, id, &l.kennung).await?;
    merke_schwaerzung_marke(conn, id).await?;
    Ok(id)
}

/// Stand nach einer Übernahme: `bis`, oder knapp vor der ersten nicht übernommenen Zeile
/// `nachholen_ab`, nie außerhalb `seit..=bis`. Der Stand der Zeile kommt von der Gegenstelle
/// (`seit <= bis` prüft `SpiegelPaket::check`); `i64::MIN` darf nicht überlaufen (LLH-2184).
fn stand_bis(nachholen_ab: Option<i64>, seit: i64, bis: i64) -> i64 {
    nachholen_ab.map_or(bis, |n| n.saturating_sub(1).clamp(seit, bis))
}

/// Wie sich der Status eines vorhandenen Spiegels mit dem gelieferten Kopf ändert.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StatusWechsel {
    Abgeschlossen,
    Wiedereroeffnet,
}

/// Vergleicht den Status hier mit dem gelieferten; `None`, wenn er gleich bleibt oder fehlt.
async fn status_wechsel(
    conn: &mut SqliteConnection,
    id: i64,
    werte: &[(String, Value)],
) -> Result<Option<StatusWechsel>, AppError> {
    use crate::einsatz::STATUS_ABGESCHLOSSEN;
    let Some(neu) = werte
        .iter()
        .find(|(s, _)| s == "status")
        .and_then(|(_, v)| v.as_str())
    else {
        return Ok(None);
    };
    let alt: String = sqlx::query_scalar("SELECT status FROM einsatz WHERE id = ?")
        .bind(id)
        .fetch_one(&mut *conn)
        .await?;
    Ok(if alt == neu {
        None
    } else if neu == STATUS_ABGESCHLOSSEN {
        Some(StatusWechsel::Abgeschlossen)
    } else if alt == STATUS_ABGESCHLOSSEN {
        Some(StatusWechsel::Wiedereroeffnet)
    } else {
        None
    })
}

/// `true`, wenn der gelieferte Abschlusszähler über dem hiesigen liegt: Der Führer hat seit dem
/// letzten Abgleich mindestens einmal abgeschlossen (LLH-2229). Ein Führer ohne die Spalte
/// (älterer Stand) liefert keinen Zähler; dann bleibt es beim Vergleich des Status. Kennt der
/// Spiegel den Zähler noch nicht (`einsatz_spiegel.abschluss_zaehler_bekannt`, ein Spiegel von vor
/// Migration 0409), übernimmt er den gelieferten nur: Ob dazwischen ein Abschluss lag, weiß er
/// nicht, und ein Zugang soll nicht ohne Abschluss enden.
///
/// Bekannte Grenze (Entscheidung 01.12.2026): Der Zähler gilt über Führungswechsel hinweg. Schließt
/// nach einer Notübernahme der neue Führer ab, dessen Zähler unter dem des alten lag, erkennt der
/// alte als Spiegel diesen Abschluss erst, wenn der gelieferte Zähler seinen übersteigt.
async fn abschluss_verpasst(
    conn: &mut SqliteConnection,
    id: i64,
    werte: &[(String, Value)],
) -> Result<bool, AppError> {
    let Some(geliefert) = werte
        .iter()
        .find(|(s, _)| s == "abschluss_zaehler")
        .and_then(|(_, v)| v.as_i64())
    else {
        return Ok(false);
    };
    let (hier, bekannt): (i64, bool) = sqlx::query_as(
        "SELECT e.abschluss_zaehler, s.abschluss_zaehler_bekannt FROM einsatz e \
         JOIN einsatz_spiegel s ON s.einsatz_id = e.id WHERE e.id = ?",
    )
    .bind(id)
    .fetch_one(&mut *conn)
    .await?;
    if !bekannt {
        sqlx::query(
            "UPDATE einsatz_spiegel SET abschluss_zaehler_bekannt = 1 WHERE einsatz_id = ?",
        )
        .bind(id)
        .execute(&mut *conn)
        .await?;
        return Ok(false);
    }
    Ok(geliefert > hier)
}

/// Beendet am Spiegel Gerätekopplungen, Freigaben für Maschinenzugänge, Zuschaltungen von
/// Drohnenquellen, Lagebild-Links und Helfer-Einladungen (LLH-1814, LLH-2105, LLH-2197, Spec
/// `einsatz-abschluss`: beide MUST nach dem Abschluss beendet bleiben). Beide Tabellen werden
/// nicht gespiegelt ([`super::art`]); was eine Führungsübergabe am abgebenden Ende stehen ließ,
/// galt bisher nur über den Status als beendet und lebte mit dem Wiederöffnen beim Führer wieder
/// auf. Der Aufrufer ruft dies beim Abschluss und beim Rückweg nach `aktiv`, solange der Einsatz
/// hier `abgeschlossen` steht: dann schreibt der Trigger der Freigabe kein Ereignis (Migration
/// 0345, das Ende ist schon gemeldet). Beim Rückweg endet noch einmal, was ein älterer Stand am
/// abgeschlossenen Spiegel stehen ließ. Hat der Spiegel den Abschluss verpasst (LLH-2229), steht
/// er hier die ganze Zeit `aktiv`; dann meldet der Trigger das Ende (`einsatz.closed`), das an
/// diesem Spiegel nie gemeldet wurde.
async fn beende_zugaenge(conn: &mut SqliteConnection, id: i64) -> Result<(), AppError> {
    crate::geraet::repo::widerrufe_am_spiegel(conn, id).await?;
    crate::public_api::freigabe::delete_fuer_einsatz_tx(conn, id).await?;
    // LLH-2105: auch die Zuschaltung einer Drohnenquelle endet; den Merker im Store gleicht der
    // nächste Lauf der Art ab (`drohne::art`, `uebernehmen`).
    crate::drohne::repo::delete_for_einsatz(conn, id).await?;
    // LLH-2197: Lagebild-Links und Helfer-Einladungen gelten nur an dieser Instanz und nur über den
    // Status als beendet; ohne Widerruf lebten sie mit dem Wiederöffnen beim Führer auf. Am Spiegel
    // widerruft der Abgleich, nicht eine Person, und das ETB des Führers bleibt unberührt.
    crate::lagebild_extern::widerrufe_offene_tx(conn, id, None).await?;
    crate::helfer::einladung::widerrufe_offene(conn, id).await?;
    // LLH-2292 (ADR-0173): QR-Anzeigen des Dokumenten-Eingangs gelten nur an dieser Instanz.
    crate::dokument::eingang::anzeige::sperre_offene_tx(conn, id, None).await?;
    Ok(())
}

/// Jahr und laufende Nummer des Kopfs gehen in die Nummernvergabe dieser Instanz ein; eine
/// gekoppelte Instanz gilt für sie nicht als vertrauenswürdig (LLH-1859, Spec `einsatznummer`,
/// „Die Zahlen eines Spiegels liegen in festen Grenzen“). Außerhalb der Grenzen werden beide leer,
/// der Nummerntext bleibt; geliefert wird dann der Hinweis für den Spiegel.
fn limit_gelieferte_nummer(werte: &mut Vec<(String, Value)>) -> Option<String> {
    use crate::einsatz::nummer::{check_gelieferte_zahlen, GelieferteZahlen};
    let wert = |werte: &[(String, Value)], spalte: &str| {
        werte
            .iter()
            .find(|(s, _)| s == spalte)
            .map_or(Value::Null, |(_, v)| v.clone())
    };
    let jahr = wert(werte, "nummer_jahr");
    let lfd = wert(werte, "nummer_lfd");
    if check_gelieferte_zahlen(&jahr, &lfd) != GelieferteZahlen::Ungueltig {
        return None;
    }
    werte.retain(|(s, _)| s != "nummer_jahr" && s != "nummer_lfd");
    werte.push(("nummer_jahr".into(), Value::Null));
    werte.push(("nummer_lfd".into(), Value::Null));
    Some(format!(
        "{NUMMER_HINWEIS} (Jahr {jahr}, laufende Nummer {lfd}); Jahr und laufende Nummer nicht \
         übernommen."
    ))
}

/// Den Abschlusszähler der Gegenstelle nimmt der Spiegel nur als Ganzzahl von 0 bis unter
/// `i64::MAX` (LLH-2229, `src/AGENTS.md`, Instanzkopplung: Daten der Gegenstelle erst prüfen).
/// Jeder andere Wert fällt weg, der hiesige bleibt: Als Text oder Kommazahl gespeichert, läse ihn
/// [`abschluss_verpasst`] beim nächsten Kopf nicht, und jede Übernahme des Kopfs scheiterte; an
/// der Grenze machte das Hochzählen nach einer Führungsübergabe eine Kommazahl daraus.
fn limit_gelieferten_zaehler(werte: &mut Vec<(String, Value)>) {
    werte.retain(|(s, v)| {
        s != "abschluss_zaehler" || v.as_i64().is_some_and(|n| (0..i64::MAX).contains(&n))
    });
}

/// Anfang des Hinweises zu einer Einsatznummer außerhalb der Grenzen; an ihm erkennt
/// `abgleich::hinweise_fortschreiben`, dass er bis zur nächsten Übernahme des Kopfs haftet.
pub(super) const NUMMER_HINWEIS: &str = "Einsatznummer der Gegenstelle außerhalb der Grenzen";

/// Merkt die Schwärzungsmarke am Kopf des Einsatzes (LLH-1649); `true`, wenn sie hier neu ist.
async fn merke_schwaerzung_marke(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<bool, AppError> {
    let neu = sqlx::query(
        "INSERT OR IGNORE INTO einsatz_schwaerzung_marke (einsatz_id, marke) \
         SELECT id, schwaerzung_marke FROM einsatz WHERE id = ? AND schwaerzung_marke IS NOT NULL",
    )
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    Ok(neu.rows_affected() > 0)
}

async fn ist_mitgliedschaft_eines_stellvertreters(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    werte: &[(String, Value)],
) -> Result<bool, AppError> {
    if t.name != "einsatz_mitgliedschaft" {
        return Ok(false);
    }
    let Some(id) = werte
        .iter()
        .find(|(s, _)| s == "benutzer_id")
        .and_then(|(_, w)| w.as_i64())
    else {
        return Ok(false);
    };
    Ok(
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM spiegel_konto WHERE benutzer_id = ?)")
            .bind(id)
            .fetch_one(&mut *conn)
            .await?,
    )
}

/// Die Rechtespalten einer gelieferten Mitgliedschaft (LLH-2282, Entwurf §7), fail-closed:
///
/// - Kennt das Gegenüber eigene Einsatzrollen nicht, oder fehlt `rechte` in der Zeile (der Führer
///   hält uns für älter, `liefern::ohne_rollen_rechte_fuer`), werden `rolle_id`, `rolle_name` und
///   `rechte` leer. Sie wegzulassen genügte nicht: `upsert` ließe einen früheren Abzug stehen.
///   Dann gilt die Grundstufe in `einsatz_rolle`.
/// - Sonst bleiben von `rechte` nur die Schlüssel, die der Katalog hier kennt, jedes `write` um
///   sein `record` ergänzt (`einsatzrolle::rechte_aus_spalte`); ein Wert, der kein Text ist, wird
///   zur leeren Menge. NULL bleibt NULL (mitgelieferte Rolle).
/// - Kennt das Gegenüber abwählbares Lesen nicht (LLH-2526), liest der Abzug alle Module: Dort
///   liest jedes Mitglied jedes Modul, der Abzug nennt Lesen nur nicht.
///
/// Läuft vor [`keep_mitarbeit`] und [`strip_funktion`]: Beide entscheiden über die Menge, die
/// hier gilt.
fn rollen_rechte_annehmen(t: &Tabelle, e: &Empfaenger, werte: &mut Vec<(String, Value)>) {
    if t.name != "einsatz_mitgliedschaft" {
        return;
    }
    let geliefert = werte.iter().any(|(s, _)| s == "rechte");
    if !e.gegenueber_rollen_rechte || !geliefert {
        for spalte in super::liefern::ROLLEN_RECHTE_SPALTEN {
            match werte.iter_mut().find(|(s, _)| s == spalte) {
                Some((_, w)) => *w = Value::Null,
                None => werte.push((spalte.to_string(), Value::Null)),
            }
        }
        return;
    }
    for (s, w) in werte.iter_mut() {
        if s != "rechte" || w.is_null() {
            continue;
        }
        let mut rechte = w
            .as_str()
            .map(crate::einsatzrolle::rechte_aus_spalte)
            .unwrap_or_default();
        if !e.gegenueber_rollen_lesen {
            rechte = rechte.mit_lesen_aller_module();
        }
        *w = Value::from(crate::einsatzrolle::rechte_als_spalte(&rechte));
    }
}

/// Ein Gegenüber ohne die Einsatzrolle `mitarbeit` liefert sie als `beobachter` zurück (es hat
/// sie so bekommen, etwa nach Notübernahme oder Rückgabe). Ist die Mitgliedschaft hier
/// `mitarbeit`, bleibt die Rolle stehen: Die Spalte behält den hiesigen Wert, die übrigen gelten
/// (LLH-1817, design.md D7). Ein Gegenüber mit der Fähigkeit stuft wirklich herab. Kein Echo:
/// Der Spiegel liefert diesen Einsatz nicht zurück, und am Führer bleibt der Stand unberührt.
async fn keep_mitarbeit(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    e: &Empfaenger,
    werte: &mut Vec<(String, Value)>,
) -> Result<(), AppError> {
    if t.name != "einsatz_mitgliedschaft" || e.gegenueber_mitarbeit {
        return Ok(());
    }
    let wert = |name: &str| {
        werte
            .iter()
            .find(|(s, _)| s == name)
            .map(|(_, w)| w.clone())
    };
    if wert("einsatz_rolle").as_ref().and_then(Value::as_str)
        != Some(EinsatzRolle::Beobachter.as_str())
    {
        return Ok(());
    }
    let (Some(einsatz), Some(benutzer)) = (
        wert("einsatz_id").as_ref().and_then(Value::as_i64),
        wert("benutzer_id").as_ref().and_then(Value::as_i64),
    ) else {
        return Ok(());
    };
    let hier: Option<String> = sqlx::query_scalar(
        "SELECT einsatz_rolle FROM einsatz_mitgliedschaft WHERE einsatz_id = ? AND benutzer_id = ?",
    )
    .bind(einsatz)
    .bind(benutzer)
    .fetch_optional(&mut *conn)
    .await?;
    if hier.as_deref() == Some(EinsatzRolle::Mitarbeit.as_str()) {
        // Den hiesigen Wert setzen statt die Spalte wegzulassen: `upsert` legt per `INSERT … ON
        // CONFLICT` an, und SQLite prüft NOT NULL vor dem Konflikt.
        for (s, w) in werte.iter_mut() {
            if s == "einsatz_rolle" {
                *w = Value::from(EinsatzRolle::Mitarbeit.as_str());
            }
        }
    }
    Ok(())
}

/// Eine Mitgliedschaft außerhalb der Führung trägt keine Führungsfunktion (LLH-2064, Entwurf
/// `docs/superpowers/specs/2026-11-22-u195f4et-funktion-nur-mit-schreibrecht-design.md` D4; CHECK
/// aus 0363). Ein älteres Gegenüber kennt die Regel nicht und liefert etwa Beobachter + `s4`; die
/// Zeile wird vor dem Schreiben nach `Funktionsangabe::as_freitext` zur Bezeichnung, sonst bliebe
/// der Abgleich an ihr hängen. Der Spiegel weicht damit bewusst vom Gegenüber ab, wie bei
/// [`keep_mitarbeit`]. Ob der Einsatz geschwärzt ist, gilt am lokalen Einsatz.
pub(super) async fn strip_funktion(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    einsatz_id: i64,
    werte: &mut [(String, Value)],
) -> Result<(), AppError> {
    if t.name != "einsatz_mitgliedschaft" || !hat_funktion_ausserhalb_der_fuehrung(werte) {
        return Ok(());
    }
    let geschwaerzt: bool = sqlx::query_scalar(
        "SELECT COALESCE((SELECT geschwaerzt_at IS NOT NULL FROM einsatz WHERE id = ?), 0)",
    )
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    normalize_funktion(werte, geschwaerzt);
    Ok(())
}

fn wert_str<'a>(werte: &'a [(String, Value)], name: &str) -> Option<&'a str> {
    werte
        .iter()
        .find(|(s, _)| s == name)
        .and_then(|(_, w)| w.as_str())
}

/// Zur Führung gehört, wessen Rechte `incident:leadership` tragen (LLH-2282): die mitgelieferten
/// der Rolle oder, wenn die Zeile sie mitbringt, die der Spalte `rechte`, so wie die Gates hier
/// sie lesen. Unlesbare Rechte gelten als keine (fail-closed).
fn hat_funktion_ausserhalb_der_fuehrung(werte: &[(String, Value)]) -> bool {
    let Some(rolle) = wert_str(werte, "einsatz_rolle").and_then(EinsatzRolle::parse) else {
        return false;
    };
    let fuehrung = crate::einsatzrolle::rechte_der_mitgliedschaft(rolle, wert_str(werte, "rechte"))
        .hat_einsatzrecht(crate::einsatz::recht::EinsatzRecht::Leadership);
    !fuehrung && wert_str(werte, "fuehrungsfunktion").is_some()
}

/// Der reine Teil von [`strip_funktion`]: Code weg, Angabe als Freitext. Ohne Rollenspalte oder
/// mit einer Rolle der Führung bleibt `werte` unverändert.
pub(super) fn normalize_funktion(werte: &mut [(String, Value)], geschwaerzt: bool) {
    if !hat_funktion_ausserhalb_der_fuehrung(werte) {
        return;
    }
    let angabe = crate::fuehrung::Funktionsangabe {
        funktion: wert_str(werte, "fuehrungsfunktion").and_then(Fuehrungsfunktion::parse),
        text: wert_str(werte, "fuehrungsstelle").map(str::to_string),
    }
    .as_freitext(geschwaerzt);
    for (s, w) in werte.iter_mut() {
        match s.as_str() {
            "fuehrungsfunktion" => *w = Value::Null,
            "fuehrungsstelle" => *w = angabe.text.clone().map_or(Value::Null, Value::from),
            _ => {}
        }
    }
}

/// Lokaler Schlüssel der Zeile `fremd` in `ziel` (der Einsatz selbst ist immer bekannt). Nur eine
/// Zeile dieses Einsatzes: Eine Herkunft kann auf eine ID zeigen, die diese Instanz in einem
/// anderen Einsatz neu vergeben hat (LLH-2228); dann fehlt das Ziel noch.
async fn ziel_lokal(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ziel: &str,
    fremd: &str,
) -> Result<Option<i64>, AppError> {
    if ziel == "einsatz" {
        return Ok(Some(einsatz_id));
    }
    let lokal = match abbildung::einsatz_lokal_hier(conn, einsatz_id, ziel, fremd).await? {
        Some(l) => Some(l),
        // Eine mitbenutzte Katalogzeile (LLH-1629).
        None => katalog::lokal(conn, einsatz_id, ziel, fremd).await?,
    };
    Ok(lokal.and_then(|l| l.parse().ok()))
}

/// Bildet die Werte einer Zeile ab (D5).
#[allow(clippy::too_many_arguments)]
async fn abbilden(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    e: &Empfaenger,
    l: &EinsatzLieferung,
    einsatz_id: i64,
    daten: &Map<String, Value>,
    konten: &HashMap<i64, &KontoAngabe>,
    ursprung: &std::collections::BTreeMap<String, Value>,
) -> Result<Abgebildet, AppError> {
    let mut werte = Vec::new();
    let mut spaeter = Vec::new();
    for s in &t.spalten {
        // Unbekannte Spalten einer neueren Gegenseite fallen weg, fehlende behalten ihren Wert
        // oder die Vorgabe (D7).
        let Some(wert) = daten.get(&s.name) else {
            continue;
        };
        let wert = match (&s.verweis, wert) {
            (_, Value::Null) | (None, _) => wert.clone(),
            (Some(ziel), _) => {
                let u = ursprung.get(&s.name);
                match ziel_abbilden(conn, ziel, e, l, einsatz_id, daten, wert, konten, u).await? {
                    Ziel1::Wert(w) => w,
                    Ziel1::Fehlt(ziel_t, fremd) => {
                        if s.pflicht {
                            return Ok(Abgebildet::Wartet(Some((ziel_t, fremd))));
                        }
                        spaeter.push((s.name.clone(), ziel_t, fremd));
                        Value::Null
                    }
                    Ziel1::Leer if s.pflicht => {
                        return Ok(Abgebildet::Wartet(None));
                    }
                    Ziel1::Leer => Value::Null,
                }
            }
        };
        werte.push((s.name.clone(), wert));
    }
    Ok(Abgebildet::Fertig(werte, spaeter))
}

/// Eigene Zeile der Org zur Ursprungskennung, falls eine genannt ist (LLH-1497, D5).
async fn ueber_ursprung(
    conn: &mut SqliteConnection,
    org_id: i64,
    art: StammdatenArt,
    ursprung: Option<&str>,
) -> Result<Option<i64>, AppError> {
    match ursprung {
        Some(u) => abbildung::nach_ursprung(conn, org_id, art, u).await,
        None => Ok(None),
    }
}

/// Ergebnis der Abbildung eines Verweises.
enum Ziel1 {
    Wert(Value),
    /// Eine Einsatzzeile, die (noch) nicht da ist.
    Fehlt(&'static str, String),
    /// Kein Gegenstück.
    Leer,
}

#[allow(clippy::too_many_arguments)]
async fn ziel_abbilden(
    conn: &mut SqliteConnection,
    ziel: &Ziel,
    e: &Empfaenger,
    l: &EinsatzLieferung,
    einsatz_id: i64,
    daten: &Map<String, Value>,
    wert: &Value,
    konten: &HashMap<i64, &KontoAngabe>,
    ursprung: Option<&Value>,
) -> Result<Ziel1, AppError> {
    let einsatzzeile = |t: &'static str| (t, wert.as_i64().map(|i| i.to_string()));
    let (ziel_t, fremd) = match ziel {
        Ziel::Einsatz(t) => einsatzzeile(t),
        Ziel::Polymorph { typ_spalte, ziele } => {
            let typ = daten.get(*typ_spalte).and_then(Value::as_str);
            match ziele.iter().find(|(w, _)| Some(*w) == typ) {
                Some((_, t)) => einsatzzeile(t),
                // Kein Zeilenverweis (etwa ein Zeitpunkt): bleibt, wie er ist.
                None => return Ok(Ziel1::Wert(wert.clone())),
            }
        }
        Ziel::Konto => {
            let Some(id) = wert.as_i64() else {
                return Ok(Ziel1::Leer);
            };
            let ersatz;
            let angabe = match konten.get(&id) {
                Some(a) => *a,
                None => {
                    ersatz = KontoAngabe {
                        id,
                        anzeigename: format!("Konto {id}"),
                        gegen_id: None,
                        ursprung: None,
                    };
                    &ersatz
                }
            };
            let lokal = abbildung::konto_lokal(
                conn,
                e.kopplung_id,
                e.kopplung_org_id,
                e.org_id,
                e.meldend,
                angabe,
            )
            .await?;
            return Ok(Ziel1::Wert(Value::from(lokal)));
        }
        Ziel::Stammdaten(art) => {
            let u = ursprung.and_then(Value::as_str);
            if e.vor_ort {
                // Kennungen des Absenders: allein die Ursprungskennung zählt (LLH-1497, D5).
                return Ok(match ueber_ursprung(conn, e.org_id, *art, u).await? {
                    Some(l) => Ziel1::Wert(Value::from(l)),
                    None => Ziel1::Leer,
                });
            }
            if !e.meldend {
                // Die meldende Seite hat schon übersetzt (D5).
                return Ok(Ziel1::Wert(wert.clone()));
            }
            let Some(id) = wert.as_i64() else {
                return Ok(Ziel1::Leer);
            };
            let lokal = match abbildung::stammdaten_lokal(conn, e.kopplung_org_id, *art, id).await?
            {
                Some(l) => Some(l),
                None => ueber_ursprung(conn, e.org_id, *art, u).await?,
            };
            return Ok(match lokal {
                Some(l) => Ziel1::Wert(Value::from(l)),
                None => Ziel1::Leer,
            });
        }
        Ziel::Org => {
            return Ok(if wert.as_i64() == Some(l.org_id) {
                Ziel1::Wert(Value::from(e.org_id))
            } else {
                Ziel1::Leer
            });
        }
        Ziel::QualiSoll | Ziel::QualiListe => {
            if e.vor_ort {
                let je = ursprung.and_then(Value::as_object);
                let mut abb = HashMap::new();
                for q in quali_ids(wert) {
                    let lokal = match je
                        .and_then(|j| j.get(&q.to_string()))
                        .and_then(Value::as_str)
                    {
                        Some(u) => {
                            abbildung::nach_ursprung(
                                conn,
                                e.org_id,
                                StammdatenArt::Qualifikation,
                                u,
                            )
                            .await?
                        }
                        None => None,
                    };
                    abb.insert(q, lokal);
                }
                return Ok(Ziel1::Wert(quali_ersetzen(wert, &abb)));
            }
            if !e.meldend {
                return Ok(Ziel1::Wert(wert.clone()));
            }
            let mut abb = HashMap::new();
            for q in quali_ids(wert) {
                let lokal = abbildung::stammdaten_lokal(
                    conn,
                    e.kopplung_org_id,
                    StammdatenArt::Qualifikation,
                    q,
                )
                .await?;
                abb.insert(q, lokal);
            }
            return Ok(Ziel1::Wert(quali_ersetzen(wert, &abb)));
        }
        Ziel::SkizzenElement => {
            let Some(text) = wert.as_str() else {
                return Ok(Ziel1::Wert(wert.clone()));
            };
            let Some((praefix, t)) = SKIZZE_ELEMENTE.iter().find(|(p, _)| text.starts_with(p))
            else {
                return Ok(Ziel1::Wert(wert.clone()));
            };
            let fremd = &text[praefix.len()..];
            return Ok(match ziel_lokal(conn, einsatz_id, t, fremd).await? {
                Some(lokal) => Ziel1::Wert(Value::from(format!("{praefix}{lokal}"))),
                None => Ziel1::Leer,
            });
        }
        Ziel::SnapshotBilder => {
            return Ok(Ziel1::Wert(snapshot_bilder(conn, einsatz_id, wert).await?));
        }
    };
    let Some(fremd) = fremd else {
        return Ok(Ziel1::Wert(wert.clone()));
    };
    Ok(match ziel_lokal(conn, einsatz_id, ziel_t, &fremd).await? {
        Some(lokal) => Ziel1::Wert(Value::from(lokal)),
        None => Ziel1::Fehlt(ziel_t, fremd),
    })
}

/// Bildet im eingefrorenen Lagestand nur `bilder[].id` ab (Nachtrag D3); der Client lädt das
/// Kartenbild live über diese Kennung. Ebenso `fremdebenen[].id` (LLH-2130): sie dient nur der
/// Sichtbarkeit je Arbeitsplatz, gelesen wird der Inhalt über den Hash; eine Ebene, die es hier
/// nicht (mehr) gibt, wird `null`.
async fn snapshot_bilder(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    wert: &Value,
) -> Result<Value, AppError> {
    let Some(text) = wert.as_str() else {
        return Ok(wert.clone());
    };
    let Ok(mut doc) = serde_json::from_str::<Value>(text) else {
        return Ok(wert.clone());
    };
    if let Some(Value::Array(bilder)) = doc.get_mut("bilder") {
        for b in bilder.iter_mut() {
            let Some(id) = b.get("id").and_then(Value::as_i64) else {
                continue;
            };
            let lokal =
                ziel_lokal(conn, einsatz_id, "karte_hintergrundbild", &id.to_string()).await?;
            b["id"] = lokal.map_or(Value::Null, Value::from);
        }
    }
    if let Some(Value::Array(ebenen)) = doc.get_mut("fremdebenen") {
        for f in ebenen.iter_mut() {
            let Some(id) = f.get("id").and_then(Value::as_i64) else {
                continue;
            };
            let lokal = ziel_lokal(conn, einsatz_id, "karte_fremdebene", &id.to_string()).await?;
            f["id"] = lokal.map_or(Value::Null, Value::from);
        }
    }
    Ok(Value::from(doc.to_string()))
}

/// Merkt eine eben geschriebene Mitgliedschaft in [`Ergebnis::geaenderte_mitglieder`] (LLH-2526).
fn merke_mitglied(
    t: &Tabelle,
    einsatz_id: i64,
    werte: &[(String, Value)],
    ergebnis: &mut Ergebnis,
) {
    if t.name != "einsatz_mitgliedschaft" {
        return;
    }
    if let Some(benutzer) = werte
        .iter()
        .find(|(spalte, _)| spalte == "benutzer_id")
        .and_then(|(_, w)| w.as_i64())
    {
        ergebnis.geaenderte_mitglieder.push((einsatz_id, benutzer));
    }
}

/// Merkt eine eben geschriebene Zeile eines Auftrags für die vermittelte Zustellung (LLH-2392):
/// eine eingefügte Empfängerzeile in [`Ergebnis::neue_empfaenger`], eine geänderte in
/// [`Ergebnis::geaenderte_empfaenger`], einen geänderten Auftrag in
/// [`Ergebnis::geaenderte_auftraege`]. Ein eingefügter Auftrag zählt nicht: Neu ist er erst mit
/// seinen Empfängerzeilen.
async fn merke_auftragszeile(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    einsatz_id: i64,
    lokal: &str,
    eingefuegt: bool,
    ergebnis: &mut Ergebnis,
) -> Result<(), AppError> {
    let Ok(id) = lokal.parse::<i64>() else {
        return Ok(());
    };
    match (t.name, eingefuegt) {
        ("auftrag", false) => ergebnis.geaenderte_auftraege.push((einsatz_id, id)),
        ("auftrag_empfaenger", _) => {
            let auftrag_id: i64 =
                sqlx::query_scalar("SELECT auftrag_id FROM auftrag_empfaenger WHERE id = ?")
                    .bind(id)
                    .fetch_one(&mut *conn)
                    .await?;
            let ziel = if eingefuegt {
                &mut ergebnis.neue_empfaenger
            } else {
                &mut ergebnis.geaenderte_empfaenger
            };
            ziel.push((einsatz_id, auftrag_id, id));
        }
        _ => {}
    }
    Ok(())
}

/// Schreibt eine abgebildete Zeile und hält ihre Herkunft fest; liefert ihren lokalen Schlüssel und
/// ob sie neu eingefügt wurde (bei einem zusammengesetzten Schlüssel nie).
async fn zeile_schreiben(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    einsatz_id: i64,
    fremd: &str,
    werte: &[(String, Value)],
) -> Result<(String, bool), AppError> {
    sqlx::query("SAVEPOINT spiegel_zeile")
        .execute(&mut *conn)
        .await?;
    let lauf = zeile_schreiben_innen(conn, t, einsatz_id, fremd, werte).await;
    if lauf.is_err() {
        sqlx::query("ROLLBACK TO spiegel_zeile")
            .execute(&mut *conn)
            .await?;
    }
    sqlx::query("RELEASE spiegel_zeile")
        .execute(&mut *conn)
        .await?;
    lauf
}

async fn zeile_schreiben_innen(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    einsatz_id: i64,
    fremd: &str,
    werte: &[(String, Value)],
) -> Result<(String, bool), AppError> {
    let bekannt = abbildung::einsatz_lokal(conn, einsatz_id, t.name, fremd).await?;
    // Nur eine Zeile dieses Einsatzes: Eine veraltete Herkunft kann auf eine ID zeigen, die SQLite
    // in einem anderen Einsatz neu vergeben hat (LLH-2029).
    let einsatz = Some((art::einsatz_ausdruck(t.scoping, t.name), einsatz_id));
    let (lokal, eingefuegt) = match &t.schluessel {
        Schluessel::Spalte(pk) if pk == "id" => {
            let ohne_id: Vec<(String, Value)> =
                werte.iter().filter(|(s, _)| s != "id").cloned().collect();
            match bekannt {
                Some(l) if update(conn, t.name, &ohne_id, "id", &l, einsatz).await? > 0 => {
                    (l, false)
                }
                _ => (insert_mit_blob(conn, t, &ohne_id).await?.to_string(), true),
            }
        }
        Schluessel::Rowid => match bekannt {
            Some(l) if update(conn, t.name, werte, "rowid", &l, einsatz).await? > 0 => (l, false),
            _ => (insert_mit_blob(conn, t, werte).await?.to_string(), true),
        },
        Schluessel::Spalte(pk) => (
            upsert(conn, t, werte, std::slice::from_ref(pk)).await?,
            false,
        ),
        Schluessel::Spalten(pk) => (upsert(conn, t, werte, pk).await?, false),
    };
    sqlx::query(
        "INSERT OR REPLACE INTO spiegel_herkunft (einsatz_id, art, fremder_schluessel, lokaler_schluessel) \
         VALUES (?, ?, ?, ?)",
    )
    .bind(einsatz_id)
    .bind(t.name)
    .bind(fremd)
    .bind(&lokal)
    .execute(&mut *conn)
    .await?;
    Ok((lokal, eingefuegt))
}

fn binde<'q>(
    mut q: sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments>,
    w: &Value,
) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments> {
    q = match w {
        Value::Null => q.bind(None::<String>),
        Value::Bool(b) => q.bind(i64::from(*b)),
        Value::Number(n) => match n.as_i64() {
            Some(i) => q.bind(i),
            None => q.bind(n.as_f64()),
        },
        Value::String(s) => q.bind(s.clone()),
        w => q.bind(w.to_string()),
    };
    q
}

async fn insert(
    conn: &mut SqliteConnection,
    tabelle: &str,
    werte: &[(String, Value)],
) -> Result<i64, AppError> {
    let spalten: Vec<String> = werte.iter().map(|(s, _)| art::angefuehrt(s)).collect();
    let platz = vec!["?"; werte.len()].join(", ");
    let sql = if werte.is_empty() {
        format!("INSERT INTO {tabelle} DEFAULT VALUES")
    } else {
        format!(
            "INSERT INTO {tabelle} ({}) VALUES ({platz})",
            spalten.join(", ")
        )
    };
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql));
    for (_, w) in werte {
        q = binde(q, w);
    }
    Ok(q.execute(&mut *conn).await?.last_insert_rowid())
}

/// Neue Zeile; eine Spalte mit Inhalt auf Abruf bekommt bis dahin einen leeren Inhalt (D8).
async fn insert_mit_blob(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    werte: &[(String, Value)],
) -> Result<i64, AppError> {
    match &t.blob {
        None => insert(conn, t.name, werte).await,
        Some(blob) => {
            let id = insert_leer_blob(conn, t.name, werte, blob).await?;
            Ok(id)
        }
    }
}

async fn insert_leer_blob(
    conn: &mut SqliteConnection,
    tabelle: &str,
    werte: &[(String, Value)],
    blob: &str,
) -> Result<i64, AppError> {
    let mut spalten: Vec<String> = werte.iter().map(|(s, _)| art::angefuehrt(s)).collect();
    spalten.push(art::angefuehrt(blob));
    let mut platz = vec!["?"; werte.len()];
    platz.push("X''");
    let sql = format!(
        "INSERT INTO {tabelle} ({}) VALUES ({})",
        spalten.join(", "),
        platz.join(", ")
    );
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql));
    for (_, w) in werte {
        q = binde(q, w);
    }
    Ok(q.execute(&mut *conn).await?.last_insert_rowid())
}

async fn update(
    conn: &mut SqliteConnection,
    tabelle: &str,
    werte: &[(String, Value)],
    schluessel_spalte: &str,
    lokal: &str,
    einsatz: Option<(String, i64)>,
) -> Result<u64, AppError> {
    let mut wo = format!("{schluessel_spalte} = ?");
    if let Some((ausdruck, _)) = &einsatz {
        wo.push_str(&format!(" AND {ausdruck} = ?"));
    }
    if werte.is_empty() {
        // Nichts zu ändern; ob die Zeile hier besteht, entscheidet trotzdem über die Zuordnung.
        let sql = format!("SELECT COUNT(*) FROM {tabelle} WHERE {wo}");
        let mut q = sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql)).bind(lokal.to_string());
        if let Some((_, id)) = einsatz {
            q = q.bind(id);
        }
        return Ok(q.fetch_one(&mut *conn).await? as u64);
    }
    let setzen: Vec<String> = werte
        .iter()
        .map(|(s, _)| format!("{} = ?", art::angefuehrt(s)))
        .collect();
    let sql = format!("UPDATE {tabelle} SET {} WHERE {wo}", setzen.join(", "));
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql));
    for (_, w) in werte {
        q = binde(q, w);
    }
    q = q.bind(lokal.to_string());
    if let Some((_, id)) = einsatz {
        q = q.bind(id);
    }
    Ok(q.execute(&mut *conn).await?.rows_affected())
}

/// Zeile mit Primärschlüssel aus abgebildeten Spalten: anlegen oder ändern.
async fn upsert(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    werte: &[(String, Value)],
    pk: &[String],
) -> Result<String, AppError> {
    let spalten: Vec<String> = werte.iter().map(|(s, _)| art::angefuehrt(s)).collect();
    let mut platz: Vec<&str> = vec!["?"; werte.len()];
    let mut alle = spalten.clone();
    if let Some(blob) = &t.blob {
        alle.push(art::angefuehrt(blob));
        platz.push("X''");
    }
    let andere: Vec<String> = werte
        .iter()
        .filter(|(s, _)| !pk.contains(s))
        .map(|(s, _)| format!("{0} = excluded.{0}", art::angefuehrt(s)))
        .collect();
    let konflikt = pk
        .iter()
        .map(|s| art::angefuehrt(s))
        .collect::<Vec<_>>()
        .join(", ");
    let tun = if andere.is_empty() {
        "DO NOTHING".to_string()
    } else {
        format!("DO UPDATE SET {}", andere.join(", "))
    };
    let sql = format!(
        "INSERT INTO {} ({}) VALUES ({}) ON CONFLICT ({konflikt}) {tun}",
        t.name,
        alle.join(", "),
        platz.join(", ")
    );
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql));
    for (_, w) in werte {
        q = binde(q, w);
    }
    q.execute(&mut *conn).await?;
    // Lokaler Schlüssel im Format des Änderungslogs.
    let schluessel_sql = format!(
        "SELECT {} FROM (SELECT {}) AS z",
        t.schluessel.ausdruck("z"),
        pk.iter()
            .map(|s| format!("? AS {}", art::angefuehrt(s)))
            .collect::<Vec<_>>()
            .join(", ")
    );
    let mut q = sqlx::query_scalar::<_, String>(sqlx::AssertSqlSafe(schluessel_sql));
    for s in pk {
        let w = werte
            .iter()
            .find(|(n, _)| n == s)
            .map(|(_, w)| w.clone())
            .unwrap_or(Value::Null);
        q = match w {
            Value::Number(n) if n.as_i64().is_some() => q.bind(n.as_i64()),
            Value::String(s) => q.bind(s),
            Value::Null => q.bind(None::<String>),
            w => q.bind(w.to_string()),
        };
    }
    Ok(q.fetch_one(&mut *conn).await?)
}

/// Anfang des Hinweises zu einer Zeile über der Paketgrenze; er bleibt am Spiegel stehen, bis
/// dieselbe Zeile mit Daten ankommt (LLH-1630, `abgleich::hinweise_fortschreiben`).
pub(super) fn zu_gross_anfang(art: &str, schluessel: &str) -> String {
    format!("Zeile {art} {schluessel} ist zu groß")
}

/// Verworfene Werte einer Lieferung je Tabelle, Spalte und Umgang, mit den Schlüsseln der
/// betroffenen Zeilen (LLH-2339). Eine Zeile, die in mehreren Runden geschrieben wird, zählt einmal.
#[derive(Default)]
struct Abweichungen(BTreeMap<(String, String, Umgang), BTreeSet<String>>);

impl Abweichungen {
    /// Prüft die Werte einer Zeile ([`werte::pruefe`]), merkt und protokolliert die Abweichungen;
    /// liefert eine entfernte Pflichtspalte ohne Vorgabe und die Spalten aller verworfenen Werte.
    fn pruefe(
        &mut self,
        t: &Tabelle,
        kennung: &str,
        schluessel: &str,
        werte: &mut Vec<(String, Value)>,
    ) -> (Option<String>, Vec<String>) {
        let g = werte::pruefe(t, werte);
        let spalten = g.abweichungen.iter().map(|a| a.spalte.clone()).collect();
        for a in g.abweichungen {
            tracing::warn!(
                kennung,
                art = t.name,
                spalte = %a.spalte,
                wert = %a.wert,
                "Spiegel: Wert der Gegenstelle verworfen"
            );
            self.0
                .entry((t.name.to_owned(), a.spalte, a.umgang))
                .or_default()
                .insert(schluessel.to_owned());
        }
        (g.pflicht_ohne_vorgabe, spalten)
    }

    /// Ein Hinweis je Tabelle, Spalte und Umgang.
    fn hinweise(&self) -> impl Iterator<Item = String> + '_ {
        self.0.iter().map(|((art, spalte, umgang), zeilen)| {
            let wie = match umgang {
                Umgang::Leer => "leer übernommen",
                Umgang::NichtGeliefert => "nicht übernommen",
            };
            format!(
                "Wert der Gegenstelle ungültig: {art}.{spalte} in {} Zeile(n), {wie}.",
                zeilen.len()
            )
        })
    }
}

/// Anfang des Hinweises zu einer neuen Zeile, die wegen eines ungültigen Zeitpunkts in einer
/// Pflichtspalte ohne Vorgabe nicht angelegt wurde (LLH-2339); er haftet wie „zu groß“.
pub(super) fn ungueltig_anfang(art: &str, schluessel: &str) -> String {
    format!("Zeile {art} {schluessel} hat einen ungültigen Zeitpunkt")
}

/// Schluss jedes haftenden Hinweises zu einer Zeile („zu groß“, „ungültiger Zeitpunkt“); nur mit
/// ihm gilt ein Hinweis als haftend (`abgleich::hinweise_fortschreiben`, LLH-2346).
pub(super) const HAFTEND_SCHLUSS: &str = " und liegt nur an der führenden Instanz.";

/// Hinweis zu einer neuen Zeile, die wegen eines ungültigen Zeitpunkts in `spalte` fehlt.
fn ungueltig_hinweis(art: &str, schluessel: &str, spalte: &str) -> String {
    format!(
        "{} ({spalte}){HAFTEND_SCHLUSS}",
        ungueltig_anfang(art, schluessel)
    )
}

/// Hinweis zu einer Zeile, die ohne Daten kam (`Zeile::zu_gross`).
pub(super) fn zu_gross_hinweis(art: &str, schluessel: &str) -> String {
    format!(
        "{} für den Abgleich{HAFTEND_SCHLUSS}",
        zu_gross_anfang(art, schluessel)
    )
}

#[cfg(test)]
mod tests {
    /// LLH-2184 (Audit): ein Zeilenstand `i64::MIN` der Gegenstelle läuft nicht über.
    #[test]
    fn stand_bis_bleibt_im_bereich_auch_bei_extremem_zeilenstand() {
        assert_eq!(super::stand_bis(None, 3, 9), 9);
        assert_eq!(super::stand_bis(Some(6), 3, 9), 5);
        assert_eq!(super::stand_bis(Some(i64::MIN), 3, 9), 3);
        assert_eq!(super::stand_bis(Some(i64::MAX), 3, 9), 9);
    }

    use super::*;

    /// LLH-2229: Ein Abschlusszähler der Gegenstelle, der keine Ganzzahl von 0 bis unter
    /// `i64::MAX` ist, fällt weg; sonst läse der nächste Kopf ihn hier nicht als Zahl, und jede
    /// Übernahme des Kopfs scheiterte.
    #[test]
    fn ein_ungueltiger_abschlusszaehler_faellt_weg() {
        use serde_json::json;
        let mit = |v: Value| vec![("abschluss_zaehler".to_string(), v)];
        for gueltig in [json!(0), json!(7), json!(i64::MAX - 1)] {
            let mut werte = mit(gueltig.clone());
            limit_gelieferten_zaehler(&mut werte);
            assert_eq!(werte, mit(gueltig));
        }
        for ungueltig in [
            json!(-1),
            json!(i64::MAX),
            json!(u64::MAX),
            json!(1.5),
            json!("1"),
            json!(null),
            json!({ "n": 1 }),
        ] {
            let mut werte = mit(ungueltig.clone());
            limit_gelieferten_zaehler(&mut werte);
            assert!(werte.is_empty(), "{ungueltig} fällt weg");
        }
    }

    #[tokio::test]
    async fn stand_bildet_fremdebenen_ids_ab() {
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(&mut *conn)
            .await
            .unwrap();
        let e: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung, status) VALUES (1, 'Lage', 'aktiv') \
             RETURNING id",
        )
        .fetch_one(&mut *conn)
        .await
        .unwrap();
        let b: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'B', 'b-ebene', 'h') RETURNING id",
        )
        .fetch_one(&mut *conn)
        .await
        .unwrap();
        // Die Ebene liegt im Einsatz; nur dann bildet die Herkunft ab (LLH-2228).
        sqlx::query(
            "INSERT INTO karte_fremdebene (id, einsatz_id, name, quelle, farbe, angelegt_von, \
             erstellt_at, geaendert_at) VALUES (42, ?, 'A', 'datei', 'fremd-1', ?, \
             '2026-11-25 10:00:00', '2026-11-25 10:00:00')",
        )
        .bind(e)
        .bind(b)
        .execute(&mut *conn)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO spiegel_herkunft (einsatz_id, art, fremder_schluessel, lokaler_schluessel) \
             VALUES (?, 'karte_fremdebene', '7', '42')",
        )
        .bind(e)
        .execute(&mut *conn)
        .await
        .unwrap();
        let doc = serde_json::json!({"fremdebenen": [
            {"id": 7, "name": "A", "sha256": "aa"},
            {"id": 8, "name": "B", "sha256": "bb"},
        ]});

        let neu = snapshot_bilder(&mut conn, e, &Value::from(doc.to_string()))
            .await
            .unwrap();
        let neu: Value = serde_json::from_str(neu.as_str().unwrap()).unwrap();
        assert_eq!(neu["fremdebenen"][0]["id"], 42);
        assert_eq!(neu["fremdebenen"][0]["sha256"], "aa");
        assert_eq!(neu["fremdebenen"][1]["id"], Value::Null, "Ebene fehlt hier");
        assert_eq!(neu["fremdebenen"][1]["sha256"], "bb");
    }
}
