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
    chemin_7zip, lister_dalles, paquets_pour, telecharger_paquet,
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


def reperes_sites(sites, site, altitudes, valides, pas, demi_taille):
    """Site choisi en premier, puis les autres sites situés sur la grille."""
    taille = 2 * demi_taille + 1
    reperes = []
    for autre in [site] + [s for s in sites if s["id"] != site["id"]]:
        colonne = round((autre["x"] - site["x"]) / pas) + demi_taille
        ligne = round((site["y"] - autre["y"]) / pas) + demi_taille
        if 0 <= colonne < taille and 0 <= ligne < taille and valides[ligne, colonne]:
            reperes.append({
                "id": autre["id"], "nom": autre["nom"], "ville": autre["ville"],
                "x": colonne * pas, "z": ligne * pas,
                "altitude": round(float(altitudes[ligne, colonne]), 2),
            })
    return reperes


def relief_site(site, dalles, rayon, sites=()):
    x, y = site["x"], site["y"]
    if not any(dalle.couvre(x, y) for dalle in dalles):
        return None

    voisines = [dalle for dalle in dalles if dalle.couvre(x, y, marge=rayon + 5)]
    # Dans les recouvrements, GDAL donne la priorité au dernier raster valide.
    voisines.sort(key=lambda dalle: (-dalle.pas, dalle.date, dalle.chemin))
    # Meilleure résolution disponible autour du site (1 m avec Litto3D PACA).
    pas = min(dalle.pas for dalle in voisines)
    demi_taille = math.ceil(rayon / pas)
    taille = 2 * demi_taille + 1
    bord = (demi_taille + 0.5) * pas
    grille = gdal.Warp(
        "", [str(dalle.chemin) for dalle in voisines], format="MEM",
        srcSRS="EPSG:2154", dstSRS="EPSG:2154",
        outputBounds=(x - bord, y - bord, x + bord, y + bord),
        width=taille, height=taille, dstNodata=NODATA,
        outputType=gdal.GDT_Float32, resampleAlg="near",
    )
    altitudes = grille.ReadAsArray()
    valides = np.isfinite(altitudes) & (altitudes != NODATA)
    if not valides[demi_taille, demi_taille]:
        return None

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
        "origine_l93": [round(x - demi_taille * pas, 2), round(y + demi_taille * pas, 2)],
        "altitudes": [round(float(z), 2) if valide else None
                      for z, valide in zip(altitudes.flat, valides.flat)],
        "sources": sorted({f"{dalle.source} ({dalle.pas:g} m)" for dalle in voisines}),
        "sites": reperes_sites(sites, site, altitudes, valides, pas, demi_taille),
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
    for site in sites:
        relief = relief_site(site, dalles, options.rayon, sites)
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
