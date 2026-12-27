//! Vorgänge der Module, die die Lagen seit LLH-2316 tragen: Nachforderung, Verpflegung, Tiere,
//! Schäden, Handstatus und Ablösung. Ein eigener Zweig neben `Ablauf::schritt`, damit dessen
//! Zustandsautomat nicht weiter wächst; die Regeln sind dieselben (`…_tx` wie die Route).

use sqlx::SqliteConnection;

use super::super::szenario::{Katalogeintrag, Vorgang};
use super::{frueher, schrittzeit, Ablauf};
use crate::error::AppError;

impl Ablauf<'_> {
    pub(super) async fn modul_vorgang(
        &mut self,
        conn: &mut SqliteConnection,
        vorgang: Vorgang,
        zeit: &str,
    ) -> Result<(), AppError> {
        match vorgang {
            Vorgang::Nachforderung(v) => {
                // Wie `routes/nachforderung.rs::anlegen`: ETB in derselben Transaktion; die
                // Benachrichtigung nach dem Commit entfällt wie jede Live-Meldung des Imports.
                let id = crate::nachforderung::repo::create_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    self.startwert,
                    &crate::nachforderung::repo::NachforderungDaten {
                        art: v.art,
                        bezeichnung: None,
                        anzahl: v.anzahl,
                        adressat_kategorie: v.adressat_kategorie,
                        adressat_bezeichnung: v.adressat_bezeichnung,
                        begruendung: v.begruendung,
                        prioritaet: v.prioritaet,
                        angefordert_at: zeit,
                        betreuungsstelle_id: None,
                        ziel_br_id: None,
                        ziel_abschnitt_id: None,
                        ziel_text: None,
                        benoetigt_bis: None,
                        client_id: None,
                        person_id: None,
                    },
                )
                .await?;
                self.nachforderungen.insert(v.schluessel, id);
                Ok(())
            }
            Vorgang::NachforderungZusage {
                nachforderung,
                rufnamen,
                eintreffen_in_min,
            } => {
                let id = frueher(&self.nachforderungen, "Nachforderung", nachforderung)?;
                let eta = schrittzeit(self.jetzt, -eintreffen_in_min);
                let rufnamen: Vec<String> = rufnamen.iter().map(|r| r.to_string()).collect();
                crate::nachforderung::repo::sage_zu_tx(
                    conn,
                    self.einsatz_id,
                    id,
                    self.admin_id,
                    &crate::nachforderung::repo::ZusageDaten {
                        anzahl: None,
                        rufnamen: &rufnamen,
                        eintreffen_erwartet_at: Some(&eta),
                        leitstelle_einsatznummer: None,
                    },
                    zeit,
                )
                .await?;
                Ok(())
            }
            Vorgang::NachforderungStufe {
                nachforderung,
                von,
                nach,
            } => {
                let id = frueher(&self.nachforderungen, "Nachforderung", nachforderung)?;
                crate::nachforderung::repo::update_status_tx(
                    conn,
                    id,
                    self.admin_id,
                    nach,
                    von,
                    zeit,
                )
                .await?
                .ok_or_else(|| {
                    AppError::Internal(format!(
                        "Demo-Drehbuch: Nachforderung {nachforderung:?} nicht {von} → {nach}"
                    ))
                })?;
                Ok(())
            }
            Vorgang::Verpflegungsstelle(v) => {
                // Wie `routes/verpflegung.rs::create_stelle`, dann „in Betrieb“ (`aktiv`).
                let abschnitt_id = frueher(&self.abschnitte, "Abschnitt", v.abschnitt)?;
                let (lon, lat) = v.punkt;
                let angelegt = crate::verpflegung::repo::create_stelle_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    &crate::verpflegung::repo::StelleEingabe {
                        bezeichnung: v.bezeichnung.to_string(),
                        art: crate::verpflegung::stelle::VerpflegungsstelleArt::Feldkueche,
                        standort: Some(v.standort.to_string()),
                        lat: Some(lat),
                        lon: Some(lon),
                        abschnitt_id: Some(abschnitt_id),
                    },
                )
                .await?;
                crate::verpflegung::repo::update_stelle_status_tx(
                    conn,
                    self.einsatz_id,
                    angelegt.id,
                    self.admin_id,
                    self.startwert,
                    crate::verpflegung::stelle::VerpflegungsstelleStatus::Aktiv,
                )
                .await?;
                self.verpflegungsstellen.insert(v.schluessel, angelegt.id);
                Ok(())
            }
            Vorgang::Zeitfenster(v) => {
                let stelle_ids = v
                    .stellen
                    .iter()
                    .map(|k| frueher(&self.verpflegungsstellen, "Verpflegungsstelle", k))
                    .collect::<Result<Vec<_>, _>>()?;
                let stil =
                    crate::zeitdarstellung::zeitstil_laden(&mut *conn, self.einsatz_id).await?;
                let g = crate::verpflegung::repo::create_zeitfenster_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    self.startwert,
                    stil,
                    &crate::verpflegung::repo::ZeitfensterEingabe {
                        bezeichnung: v.bezeichnung.to_string(),
                        von_at: schrittzeit(self.jetzt, v.von_vor_min),
                        bis_at: schrittzeit(self.jetzt, v.bis_vor_min),
                        bedarf_kraefte: v.bedarf_kraefte,
                        bedarf_betreute: v.bedarf_betreute,
                        bedarf_weitere: 0,
                        sonderkost: Default::default(),
                        verpflegungsart: None,
                        stelle_ids,
                    },
                )
                .await?;
                self.zeitfenster.insert(v.schluessel, g.id);
                Ok(())
            }
            Vorgang::Ausgabe {
                zeitfenster,
                stelle,
                menge,
            } => {
                let zeitfenster_id = frueher(&self.zeitfenster, "Zeitfenster", zeitfenster)?;
                let stelle_id = frueher(&self.verpflegungsstellen, "Verpflegungsstelle", stelle)?;
                crate::verpflegung::repo::ausgabe_erfassen_tx(
                    conn,
                    self.einsatz_id,
                    zeitfenster_id,
                    self.admin_id,
                    &crate::verpflegung::repo::AusgabeEingabe {
                        zeitpunkt_at: zeit.to_string(),
                        menge,
                        ort: None,
                        bemerkung: None,
                        sonderkost: Default::default(),
                        nachforderung_id: None,
                        verpflegungsstelle_id: Some(stelle_id),
                        einheit_id: None,
                        abschnitt_id: None,
                        betreuungsstelle_id: None,
                        client_id: None,
                    },
                )
                .await?;
                Ok(())
            }
            Vorgang::Tier(v) => {
                // Wie `routes/einsatz_tier.rs::anlegen`: Anlage und pseudonymer System-ETB.
                let spezies = crate::tier::Spezies::parse(v.spezies).ok_or_else(|| {
                    AppError::Internal(format!("Demo-Drehbuch: Spezies {:?}", v.spezies))
                })?;
                let halter_person_id = match v.halter {
                    Some(k) => Some(frueher(&self.personen, "Person", k)?.0),
                    None => None,
                };
                let (_, reg) = crate::tier::repo::anlegen_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    v.status,
                    crate::tier::repo::NeueDaten {
                        spezies: v.spezies,
                        rasse_beschreibung: None,
                        rufname: Some(v.rufname),
                        geschlecht: None,
                        alter_geschaetzt: None,
                        farbe_beschreibung: Some(v.beschreibung),
                        kennzeichnung: None,
                        groesse_gewicht: None,
                        halter_person_id,
                        halter_kontakt: v.halter_kontakt,
                        antreff_ort: Some(v.antreff_ort),
                        antreff_lat: None,
                        antreff_lon: None,
                        notiz: None,
                    },
                )
                .await?;
                let text = crate::tier::etb_text_erfasst(reg, spezies, v.status == "vermisst");
                self.system_etb(conn, &text).await
            }
            Vorgang::Schaden(v) => {
                // Wie `routes/einsatz_schaden.rs::anlegen`: Anlage und System-ETB ohne Ort.
                let intern = |was: &str| AppError::Internal(format!("Demo-Drehbuch: {was}"));
                let typ = crate::schaden::SchadenTyp::parse(v.typ).ok_or_else(|| intern(v.typ))?;
                let ausmass =
                    crate::schaden::Ausmass::parse(v.ausmass).ok_or_else(|| intern(v.ausmass))?;
                let gefahrenart = match v.gefahrenart {
                    Some(g) => Some(crate::gefahr::Gefahrentyp::parse(g).ok_or_else(|| intern(g))?),
                    None => None,
                };
                let (id, reg) = crate::schaden::repo::anlegen_tx(
                    conn,
                    self.einsatz_id,
                    self.admin_id,
                    crate::schaden::repo::NeueDaten {
                        typ: v.typ,
                        ausmass: v.ausmass,
                        gefahrenart: v.gefahrenart,
                        schadensgrad: None,
                        ort: v.ort,
                        beschreibung: Some(v.beschreibung),
                        lat: v.punkt.map(|(_, lat)| lat),
                        lon: v.punkt.map(|(lon, _)| lon),
                        geschaedigt_person_id: None,
                        geschaedigt_kontakt: None,
                        geschaedigt_personal_id: None,
                        geschaedigt_organisation_id: None,
                        client_id: None,
                        erfasst_at: None,
                    },
                )
                .await?;
                self.schaeden.insert(v.schluessel, (id, reg));
                let text = crate::schaden::etb_text_angelegt(reg, typ, ausmass, gefahrenart, None);
                self.system_etb(conn, &text).await
            }
            Vorgang::SchadenUebergabe { schaden, an } => {
                let (id, reg) = frueher(&self.schaeden, "Schaden", schaden)?;
                crate::schaden::repo::uebergebe_tx(conn, self.einsatz_id, id, an, self.admin_id)
                    .await?;
                self.system_etb(conn, &crate::schaden::etb_text_uebergeben(reg))
                    .await
            }
            Vorgang::Handstatus { einheit, fms } => {
                // Wie `routes/einsatz_einheit.rs::handstatus_setzen`, ohne Live-Meldungen.
                let (einheit_id, _) = frueher(&self.einheiten, "Einheit", einheit)?;
                let status_id = self.kataloge.id(Katalogeintrag::FahrzeugstatusFms(fms))?;
                crate::einheit::handstatus::setzen_tx(
                    conn,
                    self.einsatz_id,
                    einheit_id,
                    Some(status_id),
                    self.admin_id,
                    self.startwert,
                    zeit,
                )
                .await?;
                Ok(())
            }
            Vorgang::HandstatusLabel { einheit, status } => {
                // Wie `Handstatus`, der Status über sein Label (LLH-2533).
                let (einheit_id, _) = frueher(&self.einheiten, "Einheit", einheit)?;
                let status_id = self
                    .kataloge
                    .id(Katalogeintrag::FahrzeugstatusLabel(status))?;
                crate::einheit::handstatus::setzen_tx(
                    conn,
                    self.einsatz_id,
                    einheit_id,
                    Some(status_id),
                    self.admin_id,
                    self.startwert,
                    zeit,
                )
                .await?;
                Ok(())
            }
            Vorgang::Schicht {
                einheit,
                rhythmus_min,
            } => {
                // Wie `abloesung::repo::beginnen` mit eigenem Rhythmus (ADR-0164).
                let (einheit_id, _) = frueher(&self.einheiten, "Einheit", einheit)?;
                let (id, _) = crate::abloesung::repo::start_schicht_tx(
                    conn,
                    &crate::abloesung::repo::Start {
                        einsatz_id: self.einsatz_id,
                        benutzer_id: self.admin_id,
                        startwert: self.startwert,
                        einheit_id,
                        beginn_at: zeit,
                        rhythmus_minuten: Some(rhythmus_min),
                        wie: "begonnen",
                        beginn_quelle: crate::abloesung::BeginnQuelle::Hand,
                    },
                    zeit,
                )
                .await?
                .ok_or_else(|| {
                    AppError::Internal(format!("Demo-Drehbuch: Schicht {einheit:?} ohne Rhythmus"))
                })?;
                self.schichten.insert(einheit, id);
                Ok(())
            }
            Vorgang::SchichtAbloeser { einheit, abloeser } => {
                let id = frueher(&self.schichten, "Schicht", einheit)?;
                let ids = abloeser
                    .iter()
                    .map(|k| frueher(&self.einheiten, "Einheit", k).map(|(id, _)| id))
                    .collect::<Result<Vec<_>, _>>()?;
                crate::abloesung::repo::aendern_tx(
                    conn,
                    self.einsatz_id,
                    id,
                    self.admin_id,
                    self.startwert,
                    &crate::abloesung::repo::AenderungEingabe {
                        beginn_at: None,
                        rhythmus_minuten: None,
                        abloeser: Some(ids),
                        besatzung_plan: None,
                    },
                    zeit,
                )
                .await?;
                Ok(())
            }
            Vorgang::SchichtVollzug {
                einheit,
                abloeser,
                folge_rhythmus_min,
            } => {
                // Wie `abloesung::repo::vollziehen` (ganze Einheit, Abschnitt an den Ablöser); die
                // Folgeschicht bekommt einen eigenen Rhythmus, damit ihre Fälligkeit nicht aus den
                // Wechselzeiten des Schichtmodells kommt (ADR-0164).
                let id = frueher(&self.schichten, "Schicht", einheit)?;
                let (abloeser_id, _) = frueher(&self.einheiten, "Einheit", abloeser)?;
                let (folge_ids, _, _) = crate::abloesung::repo::vollziehen_tx(
                    conn,
                    self.einsatz_id,
                    id,
                    self.admin_id,
                    self.startwert,
                    &crate::abloesung::repo::VollzugEingabe {
                        vollzogen_at: zeit.to_string(),
                        abloeser: vec![abloeser_id],
                        abschnitt_uebergeben: true,
                        art: crate::abloesung::AbloesungArt::Einheit,
                        ..Default::default()
                    },
                    zeit,
                )
                .await?;
                let folge = *folge_ids.first().ok_or_else(|| {
                    AppError::Internal(format!("Demo-Drehbuch: Vollzug {einheit:?} ohne Folge"))
                })?;
                crate::abloesung::repo::aendern_tx(
                    conn,
                    self.einsatz_id,
                    folge,
                    self.admin_id,
                    self.startwert,
                    &crate::abloesung::repo::AenderungEingabe {
                        beginn_at: None,
                        rhythmus_minuten: Some(Some(folge_rhythmus_min)),
                        abloeser: None,
                        besatzung_plan: None,
                    },
                    zeit,
                )
                .await?;
                self.schichten.remove(einheit);
                self.schichten.insert(abloeser, folge);
                Ok(())
            }
            andere => Err(AppError::Internal(format!(
                "Demo-Import: {andere:?} gehört nicht in diesen Zweig"
            ))),
        }
    }
}
