"use strict";

// Couleurs des habitats marins OFB, partagées par la carte et la vue 3D
// (relief_3d.html).

// Couleurs reprises de l'Atlas de la biodiversité marine de la métropole
// Aix-Marseille-Provence (couche ArcGIS « Biocénoses sous-marines »).
// Chaque libellé OFB est rattaché à la classe la plus proche de cet atlas.
const COULEURS_ATLAS_AMP = {
    herbierPosidonie: "#38a800",
    matteMorte: "#e69800",
    herbierCymodocee: "#bee8ff",
    alguesInfralittorales: "#a80000",
    galetsInfralittoraux: "#ffbee8",
    fondsMeublesInfralittoraux: "#ffffbe",
    fondsMeublesCircalittoraux: "#ffebaf",
    coralligene: "#c500ff",
    rocheDuLarge: "#fcc1b8",
    vasesBathyales: "#cdcd66",
    rochesBathyales: "#894444",
    // Pas d'équivalent dans l'atlas.
    rocheMediolittorale: "#b4b4b4",
    nonClasse: "#6e6e6e",
};

const COULEURS_PAR_LIB_MNHN = {
    // Herbiers et matte morte
    "Biocénose de l'herbier à Posidonia oceanica":
        COULEURS_ATLAS_AMP.herbierPosidonie,
    "Association de la matte morte de Posidonia oceanica":
        COULEURS_ATLAS_AMP.matteMorte,
    "Association à Cymodocea nodosa sur SFBC":
        COULEURS_ATLAS_AMP.herbierCymodocee,
    // Substrats durs infralittoraux
    "Biocénose des algues infralittorales":
        COULEURS_ATLAS_AMP.alguesInfralittorales,
    "Biocénose des galets infralittoraux (GI)":
        COULEURS_ATLAS_AMP.galetsInfralittoraux,
    // Fonds meubles infralittoraux (et médiolittoraux)
    "Biocénose des sables fins bien calibrés (SFBC)":
        COULEURS_ATLAS_AMP.fondsMeublesInfralittoraux,
    "Biocénose des sables et graviers sous influence des courants de fond (SGCF)":
        COULEURS_ATLAS_AMP.fondsMeublesInfralittoraux,
    "Biocénose des sables fins de haut niveau (SFHN)":
        COULEURS_ATLAS_AMP.fondsMeublesInfralittoraux,
    "Biocénose des sables vaseux superficiels de mode calme (SVMC)":
        COULEURS_ATLAS_AMP.fondsMeublesInfralittoraux,
    "Biocénose des sables médiolittoraux (SM)":
        COULEURS_ATLAS_AMP.fondsMeublesInfralittoraux,
    "Biocénose du détritique médiolittoral (DM)":
        COULEURS_ATLAS_AMP.fondsMeublesInfralittoraux,
    // Fonds meubles circalittoraux
    "Biocénose du détritique côtier (DC)":
        COULEURS_ATLAS_AMP.fondsMeublesCircalittoraux,
    "Association à rhodolithes sur DC (Lithothamnion spp., Neogoniolithon mamillosum, Spongites fruticulosa )":
        COULEURS_ATLAS_AMP.fondsMeublesCircalittoraux,
    "Biocénose des fonds détritiques du large (DL)":
        COULEURS_ATLAS_AMP.fondsMeublesCircalittoraux,
    "Biocénose des fonds détritiques envasés (DE)":
        COULEURS_ATLAS_AMP.fondsMeublesCircalittoraux,
    VASES: COULEURS_ATLAS_AMP.fondsMeublesCircalittoraux,
    // Substrats durs circalittoraux et du large
    "Biocénose coralligène (C)": COULEURS_ATLAS_AMP.coralligene,
    "Biocénose de la roche du large (RL)": COULEURS_ATLAS_AMP.rocheDuLarge,
    // Étage bathyal
    "Biocénose des roches bathyales": COULEURS_ATLAS_AMP.rochesBathyales,
    "Biocénose des vases bathyales": COULEURS_ATLAS_AMP.vasesBathyales,
    // Sans équivalent dans l'atlas
    "Biocénose de la roche médiolittorale supérieure (RMS)":
        COULEURS_ATLAS_AMP.rocheMediolittorale,
    "Pas de correspondance": COULEURS_ATLAS_AMP.nonClasse,
    "Non renseigné": COULEURS_ATLAS_AMP.nonClasse,
    // Observations du golfe du Lion (catégories construites par l'application)
    "Herbiers et posidonies (observations)": COULEURS_ATLAS_AMP.herbierPosidonie,
    "Algues infralittorales (observations)":
        COULEURS_ATLAS_AMP.alguesInfralittorales,
    "Sables fins bien calibrés (observations)":
        COULEURS_ATLAS_AMP.fondsMeublesInfralittoraux,
    "Sables grossiers, graviers et galets (observations)":
        COULEURS_ATLAS_AMP.galetsInfralittoraux,
    "Vases (observations)": COULEURS_ATLAS_AMP.fondsMeublesCircalittoraux,
    "Coralligène (observations)": COULEURS_ATLAS_AMP.coralligene,
    "Autres substrats (observations)": COULEURS_ATLAS_AMP.nonClasse,
};
