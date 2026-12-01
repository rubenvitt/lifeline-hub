#!/usr/bin/env python3
"""Baut den Einarbeitungs-Leitfaden aus den Digests der Agenten (nur Standardbibliothek).

Aufrufe (Pfade absolut oder relativ zum Aufrufort):
  bauen.py --arbeit <ordner> [--repo <wurzel>] [--erneuert <a,b|alle>]   bauen
  bauen.py --arbeit <ordner> [--repo <wurzel>] --drift [--seit <commit>]  Drift zeigen, liest nur
  bauen.py --arbeit <ordner> [--repo <wurzel>] --briefe                   Briefe mit Repo-Pfad ablegen

Arbeitsordner:
  digest/<key>.json    die 13 Digests (Eingabe)
  quelle/stand.json    je Digest der Commit, an dem er erzeugt wurde
  funde.json           optional: geprüfte Doku-Funde (Liste von {wo, was, geprueft})
  seite/               Ausgabe: index.html, daten.json, bilder/, quelle/ (zum Veröffentlichen)

Fehler (Exit 1; daten.json und quelle/ werden nicht geschrieben, seite/bilder/ ist dann schon neu befüllt): Kapitel ohne Digest, Kapitel in keiner Etappe,
fehlende Pflichtschlüssel, Digest ohne Basis-Commit. Alles andere ist eine Warnung.
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

SKILL = Path(__file__).resolve().parent
AUFTRAEGE = json.loads((SKILL / 'auftraege.json').read_text(encoding='utf-8'))
REDAKTION = json.loads((SKILL / 'etappen.json').read_text(encoding='utf-8'))
KAPITEL_DATEIEN = list(AUFTRAEGE['kapitel'])
ARCH_DATEIEN = list(AUFTRAEGE['architektur'])
ETAPPEN = REDAKTION['etappen']
KERNPFAD = set(REDAKTION['kernpfad'])

KAPITEL_SCHLUESSEL = ['bereich', 'roter_faden', 'reihenfolge', 'reihenfolge_grund', 'kapitel', 'auffaelligkeiten']
# index.html liest alle 20; Schema: briefe/architektur-schemas.md
ARCH_SCHLUESSEL = {
    'arch-bausteine': ['gesamtbild', 'schichtung', 'teile', 'backend_gruppen', 'frontend', 'ablaeufe'],
    'arch-betrieb': ['randbedingungen', 'verteilung', 'konzepte', 'betrieb', 'erstbetrieb', 'glossar'],
    'arch-entscheidungen': ['entscheidungsweg', 'adr_zahl', 'adr_themen', 'qualitaet', 'risiken',
                            'risiken_behoben_zahl', 'risiken_fazit', 'konzeptpapiere'],
}

warnungen = []
fehler = []


def warn(text):
    warnungen.append(text)


def git(repo, *args):
    # Argumentliste, keine Shell: Globs aus auftraege.json wertet git selbst als Pathspec aus
    return subprocess.run(['git', '-C', str(repo), *args], check=True, capture_output=True, text=True).stdout.rstrip()


def lade(digest_ordner, name):
    p = digest_ordner / f'{name}.json'
    if not p.exists():
        warn(f'FEHLT: {p.name}')
        return None
    return json.loads(p.read_text(encoding='utf-8'))


def bereiche_aus_readme(repo):
    """Bereich je Kapitel aus der Tabelle in docs/anwender/README.md."""
    text = (repo / 'docs/anwender/README.md').read_text(encoding='utf-8')
    bereiche = []
    for zeile in text.splitlines():
        m = re.match(r'^\| ([^|]+) \| \[[^\]]+\]\(kapitel/([a-z0-9-]+)\.md\) \|', zeile)
        if not m:
            continue
        name, slug = m.group(1).strip(), m.group(2)
        if not bereiche or bereiche[-1]['name'] != name:
            bereiche.append({'name': name, 'slugs': []})
        bereiche[-1]['slugs'].append(slug)
    return bereiche


def repo_stand(repo):
    version = tomllib.loads((repo / 'Cargo.toml').read_text(encoding='utf-8'))['workspace']['package']['version']
    return {'version': version, 'commit': git(repo, 'rev-parse', '--short', 'HEAD'),
            'datum': git(repo, 'log', '-1', '--format=%cs')}


def quellpfade(name):
    if name in AUFTRAEGE['kapitel']:
        return [p for s in AUFTRAEGE['kapitel'][name]
                for p in (f'docs/anwender/kapitel/{s}.md', f'docs/anwender/bilder/{s}/')]
    return AUFTRAEGE['architektur'][name]['quellen']


def stand_lesen(arbeit):
    p = arbeit / 'quelle/stand.json'
    return json.loads(p.read_text(encoding='utf-8')) if p.exists() else {}


# ---------- --drift ----------

def drift(repo, arbeit, seit):
    stand = stand_lesen(arbeit)
    kopf = git(repo, 'rev-parse', '--short', 'HEAD')
    print(f'Repo-Stand {kopf}. Je Digest: geänderte Quelldateien seit seinem Basis-Commit.\n')
    betroffen = []
    for name in KAPITEL_DATEIEN + ARCH_DATEIEN:
        basis = seit or stand.get(name)
        if not basis:
            print(f'== {name}: kein Basis-Commit in quelle/stand.json (mit --seit <commit> angeben)\n')
            betroffen.append(name)
            continue
        diff = git(repo, 'diff', '--stat=200', basis, 'HEAD', '--', *quellpfade(name))
        if diff:
            betroffen.append(name)
            print(f'== {name} (seit {basis[:9]}): GEÄNDERT\n{diff}\n')
        else:
            print(f'== {name} (seit {basis[:9]}): unverändert\n')
    im_repo = {p.stem for p in (repo / 'docs/anwender/kapitel').glob('*.md')}
    zugeteilt = {s for slugs in AUFTRAEGE['kapitel'].values() for s in slugs}
    neu, weg = sorted(im_repo - zugeteilt), sorted(zugeteilt - im_repo)
    if neu:
        print(f'NEUE Kapitel ohne Digest-Zuordnung (auftraege.json und etappen.json ergänzen): {", ".join(neu)}')
    if weg:
        print(f'ENTFERNTE Kapitel (aus auftraege.json und etappen.json streichen): {", ".join(weg)}')
    basen = {seit} if seit else set(stand.values())
    for basis in sorted(basen):
        readme = git(repo, 'diff', '--stat=200', basis, 'HEAD', '--', 'docs/anwender/README.md')
        if readme:
            print(f'Bereichstabelle docs/anwender/README.md seit {basis[:9]} geändert (Anlass für einen Vollauf prüfen):\n{readme}')
    print(f'\nNeu zu erzeugen ({len(betroffen)}): {", ".join(betroffen) or "keiner"}')
    return 0


# ---------- --briefe ----------

def briefe(repo, arbeit):
    ziel = arbeit / 'briefe'
    ziel.mkdir(parents=True, exist_ok=True)
    for p in sorted((SKILL / 'briefe').glob('*.md')):
        (ziel / p.name).write_text(p.read_text(encoding='utf-8').replace('{REPO}', str(repo)), encoding='utf-8')
        print(ziel / p.name)
    return 0


# ---------- Bauen ----------

def bauen(repo, arbeit, erneuert):
    digest_ordner = arbeit / 'digest'
    ziel = arbeit / 'seite'
    bilder = ziel / 'bilder'
    alle_slugs = sorted(p.stem for p in (repo / 'docs/anwender/kapitel').glob('*.md'))
    kapitel = {}
    digests = {}
    auff = []
    for name in KAPITEL_DATEIEN:
        d = lade(digest_ordner, name)
        if d is None:
            continue
        fehlt = [s for s in KAPITEL_SCHLUESSEL if s not in d]
        if fehlt:
            fehler.append(f'{name}.json: Pflichtschlüssel fehlen: {", ".join(fehlt)}')
        digests[name] = d
        for k in d.get('kapitel', []):
            slug = k.get('slug')
            if slug not in alle_slugs:
                warn(f'{name}: unbekannter Slug {slug!r}')
                continue
            if slug in kapitel:
                warn(f'{name}: {slug} doppelt')
            k['digest'] = name
            kapitel[slug] = k
        for a in d.get('auffaelligkeiten', []) or []:
            if a.get('was'):
                auff.append({'slug': a.get('slug', ''), 'was': a['was']})

    fehlend = [s for s in alle_slugs if s not in kapitel]
    if fehlend:
        fehler.append(f'Kapitel ohne Digest ({len(fehlend)}): {", ".join(fehlend)} (in auftraege.json zuordnen und den Digest neu erzeugen)')

    # Felder säubern, Bilder kopieren
    bilder.mkdir(parents=True, exist_ok=True)
    for alt in bilder.glob('*.png'):
        alt.unlink()
    bild_bytes = 0
    for slug, k in kapitel.items():
        k['kernpfad'] = slug in KERNPFAD
        k.setdefault('gruppen', [])
        k.setdefault('wissen', [])
        k.setdefault('uebungen', [])
        k.setdefault('fragen', [])
        k.setdefault('rechte', '')
        k.setdefault('schulung', {})
        try:
            k['minuten'] = int(k.get('minuten') or 15)
        except (TypeError, ValueError):
            k['minuten'] = 15
        gut = []
        for v in k.get('verbindungen', []) or []:
            if v.get('zu') in alle_slugs and v.get('zu') != slug:
                gut.append(v)
            else:
                warn(f'{slug}: Verbindung zu unbekanntem Kapitel {v.get("zu")!r} entfernt')
        k['verbindungen'] = gut
        for u in k['uebungen']:
            if u.get('lage') not in ('starkregen', 'stadtfest', 'eigene', 'ohne'):
                warn(f'{slug}: Übung „{u.get("titel")}“ mit Lage {u.get("lage")!r}, auf „eigene“ gesetzt')
                u['lage'] = 'eigene'
        bild = k.get('bild')
        if bild and bild.get('datei'):
            ordner = repo / 'docs/anwender/bilder' / slug
            hell = ordner / bild['datei']
            dunkel = ordner / bild['datei'].replace('.png', '.dunkel.png')
            if hell.exists() and dunkel.exists():
                shutil.copyfile(hell, bilder / f'{slug}.png')
                shutil.copyfile(dunkel, bilder / f'{slug}.dunkel.png')
                bild_bytes += hell.stat().st_size + dunkel.stat().st_size
                k['bild'] = {'alt': bild.get('alt', '')}
            else:
                warn(f'{slug}: Bild {bild["datei"]} fehlt, weggelassen')
                k['bild'] = None
        else:
            k['bild'] = None

    # Rückverweise
    rueck = {}
    for slug, k in kapitel.items():
        for v in k['verbindungen']:
            rueck.setdefault(v['zu'], [])
            if slug not in rueck[v['zu']]:
                rueck[v['zu']].append(slug)

    # Etappen
    etappen = []
    verteilt = set()
    for e in ETAPPEN:
        e = dict(e)
        faden2 = e.pop('faden2', None)
        if 'slugs' in e:
            e['ziel'] = f'etappe-{e["nr"]}'
            d = digests.get(e.pop('digest'), {})
            slugs = [s for s in e['slugs'] if s in kapitel]
            folge = d.get('reihenfolge') or []
            if set(folge) == set(slugs):
                slugs = [s for s in folge]
                e['reihenfolge_grund'] = d.get('reihenfolge_grund', '')
            e['slugs'] = slugs
            e['faden'] = d.get('roter_faden', '')
            verteilt.update(slugs)
        if faden2:
            e['faden2'] = faden2
        etappen.append(e)
    nicht_verteilt = [s for s in kapitel if s not in verteilt]
    if nicht_verteilt:
        fehler.append(f'Kapitel in keiner Etappe: {", ".join(nicht_verteilt)} (in etappen.json einordnen)')

    # Architektur
    arch = {}
    for name in ARCH_DATEIEN:
        d = lade(digest_ordner, name)
        if d:
            fehlt = [s for s in ARCH_SCHLUESSEL[name] if s not in d]
            if fehlt:
                fehler.append(f'{name}.json: Pflichtschlüssel fehlen: {", ".join(fehlt)}')
            arch.update(d)
    fehlt = [s for liste in ARCH_SCHLUESSEL.values() for s in liste if s not in arch]
    if fehlt:
        fehler.append(f'Architektur: {len(fehlt)} von 20 Pflichtschlüsseln fehlen: {", ".join(fehlt)}')
    for liste, feld in (('ablaeufe', 'anwenderkapitel'), ('konzepte', 'anwenderkapitel'), ('backend_gruppen', 'anwenderkapitel')):
        for x in arch.get(liste, []) or []:
            x[feld] = [s for s in (x.get(feld) or []) if s in kapitel]
    ab_nrn = {a.get('nr') for a in arch.get('ablaeufe', []) or []}
    ko_nrn = {c.get('nr') for c in arch.get('konzepte', []) or []}
    for e in etappen:
        for n in e.get('ablaeufe', []):
            if arch and n not in ab_nrn:
                warn(f'Etappe {e["nr"]}: Ablauf {n} gibt es nicht')
        for n in e.get('konzepte', []):
            if arch and n not in ko_nrn:
                warn(f'Etappe {e["nr"]}: Konzept {n} gibt es nicht')

    technik_min = 0
    technik_min += 8 * len([a for a in arch.get('ablaeufe', []) or [] if a.get('prioritaet') in ('muss', 'sollte')])
    technik_min += 4 * len([c for c in arch.get('konzepte', []) or [] if c.get('prioritaet') == 'muss'])
    technik_min += 10 * len([d for d in arch.get('betrieb', []) or [] if d.get('prioritaet') == 'muss'])
    technik_min += 90  # Erstbetrieb einmal selbst durchspielen

    # Basis-Commit je Digest
    kopf = git(repo, 'rev-parse', 'HEAD')
    stand_json = stand_lesen(arbeit)
    alle_digests = KAPITEL_DATEIEN + ARCH_DATEIEN
    unbekannt = [n for n in erneuert if n not in alle_digests]
    if unbekannt:
        fehler.append(f'--erneuert: unbekannte Digests {", ".join(unbekannt)}')
    for n in erneuert:
        if n in alle_digests:
            stand_json[n] = kopf
    ohne = [n for n in alle_digests if n not in stand_json]
    if ohne:
        fehler.append(f'Kein Basis-Commit in quelle/stand.json für: {", ".join(ohne)} (frisch erzeugt: --erneuert; sonst den Commit eintragen, an dem der Digest entstand)')
    stand_json = {n: stand_json[n] for n in alle_digests if n in stand_json}

    funde_datei = arbeit / 'funde.json'
    funde = json.loads(funde_datei.read_text(encoding='utf-8')) if funde_datei.exists() else []

    if fehler:
        for w in warnungen:
            print('WARNUNG:', w)
        for f in fehler:
            print('FEHLER:', f)
        print('Abgebrochen, daten.json nicht geschrieben.')
        return 1

    daten = {
        'stand': {**repo_stand(repo), 'technik_minuten': technik_min},
        'etappen': etappen,
        'bereiche': bereiche_aus_readme(repo),
        'kapitel': kapitel,
        'rueck': rueck,
        'arch': arch,
        'auffaelligkeiten': auff,
        'doku_funde': funde,
    }

    # Ein Datensatz je Zeile, damit die Datei lesbar und diffbar bleibt
    def zeile(o):
        return json.dumps(o, ensure_ascii=False, separators=(',', ':'))
    teile = ['{', f'"stand":{zeile(daten["stand"])},', '"etappen":[']
    teile.append(',\n'.join(zeile(e) for e in daten['etappen']))
    teile.append('],\n"bereiche":[')
    teile.append(',\n'.join(zeile(b) for b in daten['bereiche']))
    teile.append('],\n"kapitel":{')
    teile.append(',\n'.join(f'{json.dumps(s)}:{zeile(k)}' for s, k in kapitel.items()))
    teile.append('},\n"rueck":' + zeile(rueck) + ',\n"arch":{')
    teile.append(',\n'.join(f'{json.dumps(s)}:{zeile(v)}' for s, v in arch.items()))
    teile.append('},\n"auffaelligkeiten":[')
    teile.append(',\n'.join(zeile(a) for a in auff))
    teile.append('],\n"doku_funde":[')
    teile.append(',\n'.join(zeile(a) for a in funde))
    teile.append(']}')
    aus = '\n'.join(teile)
    json.loads(aus)  # Selbstprüfung
    (ziel / 'daten.json').write_text(aus, encoding='utf-8')
    shutil.copyfile(SKILL / 'seite/index.html', ziel / 'index.html')

    # Quelle für den nächsten Lauf: die Digest-DATEIEN (die Dicts oben sind verändert, bild.datei fehlt)
    (arbeit / 'quelle').mkdir(parents=True, exist_ok=True)
    (arbeit / 'quelle/stand.json').write_text(json.dumps(stand_json, indent=2) + '\n', encoding='utf-8')
    quelle = ziel / 'quelle'
    shutil.rmtree(quelle, ignore_errors=True)
    (quelle / 'digest').mkdir(parents=True)
    for n in alle_digests:
        shutil.copyfile(digest_ordner / f'{n}.json', quelle / 'digest' / f'{n}.json')
    shutil.copyfile(arbeit / 'quelle/stand.json', quelle / 'stand.json')
    if funde_datei.exists():
        shutil.copyfile(funde_datei, quelle / 'funde.json')

    ueb = sum(len(k['uebungen']) for k in kapitel.values())
    minuten = sum(k['minuten'] for k in kapitel.values())
    s = daten['stand']
    print(f'Stand: {s["version"]} · {s["commit"]} · {s["datum"]}')
    print(f'Kapitel: {len(kapitel)}/{len(alle_slugs)} · Übungen: {ueb} · Minuten: {minuten} (+{technik_min} Technik)')
    print(f'Kernpfad: {len([k for k in kapitel.values() if k["kernpfad"]])} Kapitel, {sum(k["minuten"] for k in kapitel.values() if k["kernpfad"])} min')
    print(f'Arch-Schlüssel: {len(arch)} · Auffälligkeiten: {len(auff)} · Doku-Funde: {len(funde)}')
    print(f'Bilder: {len(list(bilder.glob("*.png")))} Dateien, {bild_bytes / 1e6:.1f} MB · daten.json: {len(aus.encode()) / 1e3:.0f} KB')
    print(f'Ausgabe: {ziel}')
    for w in warnungen:
        print('WARNUNG:', w)
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--arbeit', required=True, type=Path, help='Arbeitsordner (digest/, quelle/stand.json, funde.json, seite/)')
    ap.add_argument('--repo', type=Path, help='Repo-Wurzel; Vorgabe: git rev-parse --show-toplevel des Aufrufords')
    ap.add_argument('--erneuert', default='', help='Kommaliste frisch erzeugter Digests oder „alle“: erhalten den aktuellen Commit')
    ap.add_argument('--drift', action='store_true', help='geänderte Quellen je Digest zeigen, nichts schreiben')
    ap.add_argument('--seit', help='mit --drift: dieser Commit als Basis für alle Digests')
    ap.add_argument('--briefe', action='store_true', help='briefe/*.md mit eingesetztem Repo-Pfad nach <arbeit>/briefe/ schreiben')
    a = ap.parse_args()
    repo = (a.repo or Path(git(Path.cwd(), 'rev-parse', '--show-toplevel'))).resolve()
    arbeit = a.arbeit.resolve()
    if a.drift:
        return drift(repo, arbeit, a.seit)
    if a.briefe:
        return briefe(repo, arbeit)
    if a.erneuert.strip() == 'alle':
        erneuert = KAPITEL_DATEIEN + ARCH_DATEIEN
    else:
        erneuert = [n.strip() for n in a.erneuert.split(',') if n.strip()]
    return bauen(repo, arbeit, erneuert)


if __name__ == '__main__':
    sys.exit(main())
