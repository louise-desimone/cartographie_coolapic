"""Génère les vues 3D des sites de plongée couverts par un MNT Litto3D."""
import argparse
import json
import math
import re
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np
from osgeo import gdal

from profondeur_sites import (
    DEPOT, DOSSIER_LITTO3D, FICHIER_SITES, VERS_LAMBERT93,
    MNT_HOMONIM, chemin_7zip, lister_dalles, paquets_pour, telecharger_paquet,
)


NODATA = -99999


def lire_sites(chemin):
    donnees = json.loads(chemin.read_text(encoding="utf-8"))
    sites = []
    ids = set()
    for entite in donnees["features"]:
        identifiant = entite.get("id")
        if not isinstance(identifiant, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]*", identifiant):
            raise ValueError(f"Identifiant de site invalide : {identifiant!r}.")
        if identifiant in ids:
            raise ValueError(f"Identifiant de site en double : {identifiant}.")
        ids.add(identifiant)
        lon, lat = entite["geometry"]["coordinates"][:2]
        x, y, _ = VERS_LAMBERT93.TransformPoint(lon, lat)
        sites.append({
            "id": identifiant, "nom": entite["properties"]["nom"],
            "ville": entite["properties"].get("ville", ""),
            "lon": lon, "lat": lat, "x": x, "y": y,
        })
    return sites


def reperes_sites(sites, site, altitudes, valides, pas, demi_taille, cx=None, cy=None):
    """Site choisi en premier, puis les autres sites situés sur la grille."""
    taille = 2 * demi_taille + 1
    reperes = []
    cx = site["x"] if cx is None else cx
    cy = site["y"] if cy is None else cy
    for autre in [site] + [s for s in sites if s["id"] != site["id"]]:
        colonne = round((autre["x"] - cx) / pas) + demi_taille
        ligne = round((cy - autre["y"]) / pas) + demi_taille
        if 0 <= colonne < taille and 0 <= ligne < taille and valides[ligne, colonne]:
            reperes.append({
                "id": autre["id"], "nom": autre["nom"], "ville": autre["ville"],
                "x": colonne * pas, "z": ligne * pas,
                "altitude": round(float(altitudes[ligne, colonne]), 2),
            })
    return reperes


def relief_site(site, dalles, rayon, sites=(), recentrer=False, homonim=False, carre=True, inclure=()):
    x, y = site["x"], site["y"]
    if not any(dalle.couvre(x, y) for dalle in dalles):
        return None

    decalage_max = 300 if recentrer else 0
    voisines = [dalle for dalle in dalles if dalle.couvre(x, y, marge=rayon + decalage_max + 5)]
    # Dans les recouvrements, GDAL donne la priorité au dernier raster valide.
    voisines.sort(key=lambda dalle: (-dalle.pas, dalle.date, dalle.chemin))
    # Meilleure résolution disponible autour du site (1 m avec Litto3D PACA).
    pas = min(dalle.pas for dalle in voisines)
    demi_taille = math.ceil(rayon / pas)
    taille = 2 * demi_taille + 1
    bord = (demi_taille + 0.5) * pas
    cx, cy = x, y
    if recentrer:
        # Fenêtre décalée vers les mesures : on garde le site à au moins 60 m
        # du bord et on maximise la part de grille couverte par Litto3D.
        marge = demi_taille * pas + decalage_max
        grand = gdal.Warp(
            "", [str(dalle.chemin) for dalle in voisines], format="MEM",
            srcSRS="EPSG:2154", dstSRS="EPSG:2154",
            outputBounds=(x - marge - pas / 2, y - marge - pas / 2, x + marge + pas / 2, y + marge + pas / 2),
            width=int(2 * marge / pas) + 1, height=int(2 * marge / pas) + 1,
            dstNodata=NODATA, outputType=gdal.GDT_Float32, resampleAlg="near",
        ).ReadAsArray()
        presence = np.isfinite(grand) & (grand != NODATA)
        cumul = np.pad(presence.cumsum(0).cumsum(1), ((1, 0), (1, 0))).astype(np.int64)
        centre = grand.shape[0] // 2
        meilleur = None
        limite = int((rayon - 60) / pas)
        for dl in range(-int(decalage_max / pas), int(decalage_max / pas) + 1, max(1, int(25 / pas))):
            for dc in range(-int(decalage_max / pas), int(decalage_max / pas) + 1, max(1, int(25 / pas))):
                if abs(dl) > limite or abs(dc) > limite:
                    continue
                l0, c0 = centre + dl - demi_taille, centre + dc - demi_taille
                somme = (cumul[l0 + taille, c0 + taille] - cumul[l0, c0 + taille]
                         - cumul[l0 + taille, c0] + cumul[l0, c0])
                cle = (somme, -(dl * dl + dc * dc))
                if meilleur is None or cle > meilleur[0]:
                    meilleur = (cle, dl, dc)
        _, dl, dc = meilleur
        cx, cy = x + dc * pas, y - dl * pas
    grille = gdal.Warp(
        "", [str(dalle.chemin) for dalle in voisines], format="MEM",
        srcSRS="EPSG:2154", dstSRS="EPSG:2154",
        outputBounds=(cx - bord, cy - bord, cx + bord, cy + bord),
        width=taille, height=taille, dstNodata=NODATA,
        outputType=gdal.GDT_Float32, resampleAlg="near",
    )
    altitudes = grille.ReadAsArray()
    valides = np.isfinite(altitudes) & (altitudes != NODATA)
    ls, cs = demi_taille + round((cy - y) / pas), demi_taille + round((x - cx) / pas)
    if not valides[ls, cs]:
        return None

    # Au large, Litto3D s'arrête : on comble les trous en mer avec le MNT de
    # façade HOMONIM (100 m, lissé) pour que le relief ne soit pas coupé net.
    source_homonim = False
    estimee = np.zeros(altitudes.shape, dtype=bool)
    if homonim and MNT_HOMONIM.exists():
        fond = gdal.Warp(
            "", str(MNT_HOMONIM), format="MEM", dstSRS="EPSG:2154",
            outputBounds=(cx - bord, cy - bord, cx + bord, cy + bord),
            width=taille, height=taille, dstNodata=NODATA,
            outputType=gdal.GDT_Float32, resampleAlg="cubicspline",
        ).ReadAsArray()
        trous = ~valides & np.isfinite(fond) & (fond != NODATA) & (fond < 0)
        if trous.any():
            altitudes = np.where(trous, fond, altitudes)
            valides = valides | trous
            estimee = trous
            source_homonim = True

    # Bords propres : on rogne au plus grand carré entièrement mesuré qui
    # contient le site (on garde au moins 40 % de la largeur demandée).
    if carre:
        pleines = np.pad(valides.cumsum(0).cumsum(1), ((1, 0), (1, 0))).astype(np.int64)
        tentative = None
        pas_cote = max(2, int(10 / pas) // 2 * 2)
        # Cases à garder dans le carré : le site et les sites à inclure.
        cases = [(ls, cs)] + [(demi_taille + round((cy - a["y"]) / pas),
                               demi_taille + round((a["x"] - cx) / pas)) for a in inclure]
        lmin, lmax = min(c[0] for c in cases), max(c[0] for c in cases)
        cmin, cmax = min(c[1] for c in cases), max(c[1] for c in cases)
        lc, cc = (lmin + lmax) // 2, (cmin + cmax) // 2
        for cote in range(taille if taille % 2 else taille - 1, int(0.15 * taille), -pas_cote):
            candidats = []
            for l0 in range(max(0, lmax - cote + 1), min(lmin, taille - cote) + 1, max(1, int(5 / pas))):
                for c0 in range(max(0, cmax - cote + 1), min(cmin, taille - cote) + 1, max(1, int(5 / pas))):
                    if (pleines[l0 + cote, c0 + cote] - pleines[l0, c0 + cote]
                            - pleines[l0 + cote, c0] + pleines[l0, c0]) == cote * cote:
                        candidats.append((abs(l0 + cote // 2 - lc) + abs(c0 + cote // 2 - cc), l0, c0))
            if candidats:
                _, l0, c0 = min(candidats)
                tentative = (cote, l0, c0)
                break
        if tentative:
            cote, l0, c0 = tentative
            m = cote // 2
            altitudes = altitudes[l0:l0 + cote, c0:c0 + cote]
            valides = valides[l0:l0 + cote, c0:c0 + cote]
            estimee = estimee[l0:l0 + cote, c0:c0 + cote]
            cx, cy = cx + (c0 + m - demi_taille) * pas, cy - (l0 + m - demi_taille) * pas
            demi_taille, taille = m, cote

    # Une cellule isolée ne suffit pas à construire une surface sous-marine.
    eau = valides & (altitudes < 0)
    haut_gauche, bas_gauche = valides[:-1, :-1], valides[1:, :-1]
    haut_droite, bas_droite = valides[:-1, 1:], valides[1:, 1:]
    diagonale = bas_gauche & haut_droite
    eau_diagonale = eau[1:, :-1] | eau[:-1, 1:]
    triangle_haut = haut_gauche & (eau_diagonale | eau[:-1, :-1])
    triangle_bas = bas_droite & (eau_diagonale | eau[1:, 1:])
    if not (diagonale & (triangle_haut | triangle_bas)).any():
        return None

    return {
        "colonnes": taille, "lignes": taille, "pas": pas,
        # Lambert-93 du premier point (nord-ouest) : X = x0 + colonne × pas,
        # Y = y0 − ligne × pas. Sert à placer les habitats OFB sur le relief.
        "origine_l93": [round(cx - demi_taille * pas, 2), round(cy + demi_taille * pas, 2)],
        "altitudes": [round(float(z), 2) if valide else None
                      for z, valide in zip(altitudes.flat, valides.flat)],
        "sources": sorted({f"{dalle.source} ({dalle.pas:g} m)" for dalle in voisines}
                         | ({"MNT de façade HOMONIM, Shom (100 m, comblement au large)"}
                            if source_homonim else set())),
        "sites": reperes_sites(sites, site, altitudes, valides, pas, demi_taille, cx, cy),
        # 1 = relief estimé (HOMONIM 100 m), 0 = mesuré (Litto3D) ; ligne par ligne.
        **({"estimee": "".join("1" if e else "0" for e in estimee.flat)} if source_homonim else {}),
    }


def ecrire_json(chemin, valeur):
    temporaire = None
    try:
        with NamedTemporaryFile(
            mode="w", encoding="utf-8", newline="\n", dir=chemin.parent, delete=False
        ) as fichier:
            temporaire = Path(fichier.name)
            json.dump(valeur, fichier, ensure_ascii=False, separators=(",", ":"))
            fichier.write("\n")
        temporaire.chmod(0o644)
        temporaire.replace(chemin)
    finally:
        if temporaire is not None:
            temporaire.unlink(missing_ok=True)


def main():
    analyse = argparse.ArgumentParser(description=__doc__)
    analyse.add_argument("--mnt", type=Path, default=DOSSIER_LITTO3D,
                         help="dossier des dalles Litto3D en Lambert-93, sous-dossiers MNT1m ou MNT5m")
    analyse.add_argument("--sites", type=Path, default=FICHIER_SITES, help="GeoJSON des sites")
    analyse.add_argument("--sortie", type=Path, default=DEPOT / "relief", help="dossier de sortie")
    analyse.add_argument("--rayon", type=int, default=300,
                         help="demi-largeur en mètres autour de chaque site (300 par défaut)")
    analyse.add_argument("--rayon-site", action="append", default=["site-cap-de-labeille=600", "site-seynerolles=450"],
                         metavar="ID=M", help="rayon particulier pour un site (répétable)")
    analyse.add_argument("--recentrer", action="append", metavar="ID",
                         default=["site-les-moyades", "site-le-dalton", "site-le-lion-de-mer"],
                         help="sites dont la fenêtre est décalée vers les mesures (répétable)")
    analyse.add_argument("--homonim", action="store_true",
                         help="combler les trous en mer avec HOMONIM 100 m pour tous les sites")
    analyse.add_argument("--homonim-site", action="append", metavar="ID", default=["site-les-pharillons"],
                         help="sites dont les trous en mer sont comblés avec HOMONIM (répétable)")
    analyse.add_argument("--inclure", action="append", default=[
                             "site-boulegeade=site-les-moyades", "site-les-moyades=site-boulegeade",
                             "site-la-balise-cannonier-sud=site-petite-calanque",
                             "site-petite-calanque=site-la-balise-cannonier-sud",
                             "site-seynerolles=site-petite-calanque",
                         ],
                         metavar="ID=AUTRE", help="garde AUTRE visible dans la vue de ID (répétable)")
    analyse.add_argument("--telecharger", action="store_true",
                         help="cherche et télécharge les paquets Shom manquants (7-Zip requis)")
    options = analyse.parse_args()
    if not 20 <= options.rayon <= 600:
        analyse.error("--rayon doit être compris entre 20 et 600 m.")
    sys.stdout.reconfigure(encoding="utf-8")

    sites = lire_sites(options.sites)
    dalles = lister_dalles(options.mnt, resolutions=(1, 5))
    if options.telecharger:
        manquants = [site for site in sites
                     if not any(dalle.couvre(site["x"], site["y"]) for dalle in dalles)]
        if manquants:
            choix = paquets_pour([dict(site, nom=site["id"]) for site in manquants], options.mnt)
            if choix:
                sept_zip = chemin_7zip()
                for paquet in {(p["collection"], p["nom"]): p for p in choix.values()}.values():
                    telecharger_paquet(paquet, sept_zip, options.mnt)
                dalles = lister_dalles(options.mnt, resolutions=(1, 5))
    if not dalles:
        analyse.error("Aucune dalle Litto3D trouvée. Vérifie --mnt ou utilise --telecharger.")

    options.sortie.mkdir(parents=True, exist_ok=True)
    modeles = options.sortie / "modeles"
    modeles.mkdir(exist_ok=True)
    disponibles = []
    visibles = {}
    for a in options.inclure:
        k, v = a.split('=')
        visibles.setdefault(k, []).append(v)
    par_id = {s['id']: s for s in sites}
    rayons = {k: int(v) for k, v in (a.split('=') for a in options.rayon_site)}
    for site in sites:
        relief = relief_site(site, dalles, rayons.get(site['id'], options.rayon), sites,
                             site['id'] in options.recentrer,
                             options.homonim or site['id'] in options.homonim_site,
                             inclure=[par_id[i] for i in visibles.get(site['id'], [])])
        if relief is None:
            print(f"  {site['nom']} : couverture Litto3D exploitable absente des dalles locales.")
            continue
        ecrire_json(modeles / f"{site['id']}.json", relief)
        disponibles.append(site["id"])
        print(f"  {site['nom']} : relief généré (pas de {relief['pas']:g} m).")

    ecrire_json(options.sortie / "sites.json", disponibles)
    print(f"{len(disponibles)} relief(s) sur {len(sites)} sites, dans {options.sortie}.")


if __name__ == "__main__":
    main()
