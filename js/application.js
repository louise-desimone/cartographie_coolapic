"use strict";

// Démarrage : panneau des couches (qui restaure les choix enregistrés), puis
// chargement des sites de plongée et cadrage de la carte sur ces sites.

creerControleCouches().addTo(carte);

const listeReliefs = lireGeoJSON("relief/sites.json")
    .then((ids) => new Set(ids))
    .catch((erreur) => {
        console.warn("Catalogue des reliefs 3D indisponible :", erreur);
        return new Set();
    });

Promise.all([lireGeoJSON("geojson/sites_de_plongee.geojson"), listeReliefs])
    .then(function ([collection, sitesAvecRelief]) {
        chargerSitesPlongee(collection, sitesAvecRelief);
        cadrerSurSites();
        masquerMessage("Chargement de la carte");
    })
    .catch(afficherErreur);
