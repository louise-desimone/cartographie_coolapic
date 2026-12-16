const vue = document.getElementById("vue");
const etat = document.getElementById("etat");
const boutonRecentrer = document.getElementById("reinitialiser");
const boutonIsobathes = document.getElementById("isobathes");

function creerTerrain(THREE, { colonnes, lignes, pas, altitudes, estimee }, profondeurMax) {
    const positions = new Float32Array(altitudes.length * 3);
    const couleurs = new Float32Array(positions.length);
    const triangles = [];
    const palette = [
        [0, "#8ce6dd"], [profondeurMax / 4, "#32b9c2"],
        [profondeurMax * 0.625, "#2175a4"], [profondeurMax, "#23396d"],
    ].map(([niveau, couleur]) => [niveau, new THREE.Color(couleur)]);
    const cote = new THREE.Color("#cbb891");
    const sommet = new THREE.Color("#687c52");
    const couleur = new THREE.Color();
    // Relief estimé (MNT de façade 100 m) : teinte pâle pour le distinguer des mesures.
    const teinteEstimee = new THREE.Color("#d9e2ef");

    altitudes.forEach((altitude, index) => {
        if (altitude === null) return;
        positions.set([
            (index % colonnes) * pas,
            altitude,
            Math.floor(index / colonnes) * pas,
        ], index * 3);
        if (altitude >= 0) {
            couleur.copy(cote).lerp(sommet, Math.min(altitude / 42, 1));
        } else {
            const profondeur = Math.min(-altitude, profondeurMax);
            const suivant = palette.findIndex(([niveau]) => niveau >= profondeur);
            const [minimum, couleurMin] = palette[suivant - 1];
            const [maximum, couleurMax] = palette[suivant];
            couleur.copy(couleurMin).lerp(couleurMax, (profondeur - minimum) / (maximum - minimum));
        }
        if (estimee && estimee[index] === "1") couleur.lerp(teinteEstimee, 0.55);
        couleurs.set([couleur.r, couleur.g, couleur.b], index * 3);
    });

    function ajouterTriangle(a, b, c) {
        if (altitudes[a] !== null && altitudes[b] !== null && altitudes[c] !== null) {
            triangles.push(a, b, c);
        }
    }

    for (let ligne = 0; ligne < lignes - 1; ligne++) {
        for (let colonne = 0; colonne < colonnes - 1; colonne++) {
            const a = ligne * colonnes + colonne;
            ajouterTriangle(a, a + colonnes, a + 1);
            ajouterTriangle(a + 1, a + colonnes, a + colonnes + 1);
        }
    }

    const geometrie = new THREE.BufferGeometry();
    geometrie.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometrie.setAttribute("color", new THREE.BufferAttribute(couleurs, 3));
    geometrie.setIndex(triangles);
    geometrie.computeVertexNormals();
    return new THREE.Mesh(geometrie, new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
    }));
}

// Étiquette de texte toujours tournée vers la caméra, de hauteur donnée en
// mètres dans la scène.
function creerEtiquette(THREE, texte, hauteur) {
    const toile = document.createElement("canvas");
    const contexte = toile.getContext("2d");
    const police = "700 40px system-ui, sans-serif";
    contexte.font = police;
    toile.width = Math.ceil(contexte.measureText(texte).width) + 28;
    toile.height = 56;
    contexte.font = police;
    contexte.fillStyle = "rgba(24, 92, 158, 0.85)";
    contexte.beginPath();
    contexte.roundRect(0, 0, toile.width, toile.height, 14);
    contexte.fill();
    contexte.fillStyle = "#f2faff";
    contexte.textAlign = "center";
    contexte.textBaseline = "middle";
    contexte.fillText(texte, toile.width / 2, toile.height / 2 + 2);

    const texture = new THREE.CanvasTexture(toile);
    texture.colorSpace = THREE.SRGBColorSpace;
    const etiquette = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texture,
        depthTest: false,
        transparent: true,
    }));
    etiquette.scale.set(hauteur * toile.width / toile.height, hauteur, 1);
    etiquette.renderOrder = 10;
    return etiquette;
}

function creerIsobathes(THREE, geometrieTerrain, profondeurMax, intervalle, largeur) {
    const positions = geometrieTerrain.attributes.position.array;
    const triangles = geometrieTerrain.index.array;
    const segments = [];
    // Quelques étiquettes par isobathe, espacées et loin des bords.
    const etiquettes = [];
    const espacement = largeur / 4;
    const marge = largeur * 0.08;
    const hauteurEtiquette = largeur * 0.014;

    for (let niveau = -intervalle; niveau >= -profondeurMax; niveau -= intervalle) {
        const debutNiveau = segments.length;
        for (let i = 0; i < triangles.length; i += 3) {
            for (let cote = 0; cote < 3; cote++) {
                const a = triangles[i + cote] * 3;
                const b = triangles[i + (cote + 1) % 3] * 3;
                const ya = positions[a + 1];
                const yb = positions[b + 1];
                if ((ya < niveau) !== (yb < niveau)) {
                    const t = (niveau - ya) / (yb - ya);
                    segments.push(
                        positions[a] + (positions[b] - positions[a]) * t,
                        niveau + 0.3,
                        positions[a + 2] + (positions[b + 2] - positions[a + 2]) * t
                    );
                }
            }
        }

        // Chaque triangle coupé donne un segment (deux points de 3 valeurs).
        let places = 0;
        for (let i = debutNiveau; i < segments.length && places < 3; i += 6) {
            const x = (segments[i] + segments[i + 3]) / 2;
            const z = (segments[i + 2] + segments[i + 5]) / 2;
            const dansLaVue = x > marge && z > marge && x < largeur - marge && z < largeur - marge;
            if (dansLaVue && etiquettes.every((e) => Math.hypot(e.position.x - x, e.position.z - z) > espacement)) {
                const etiquette = creerEtiquette(THREE, `${-niveau} m`, hauteurEtiquette);
                etiquette.position.set(x, niveau + hauteurEtiquette * 0.7, z);
                etiquettes.push(etiquette);
                places++;
            }
        }
    }

    const geometrie = new THREE.BufferGeometry();
    geometrie.setAttribute("position", new THREE.Float32BufferAttribute(segments, 3));
    const lignes = new THREE.LineSegments(geometrie, new THREE.LineBasicMaterial({
        color: "#d4f7ff",
        opacity: 0.55,
        transparent: true,
    }));
    // Enfants des lignes : le bouton « Isobathes » masque aussi les étiquettes.
    if (etiquettes.length) lignes.add(...etiquettes);
    return lignes;
}

// --- Habitats marins OFB ------------------------------------------------------

const URL_WFS_HABITATS = "https://wxs.ofb.fr/geoserver/habitat/ows";
// Mêmes couches que la carte : Calanques, puis rade d'Hyères (dessinée par-dessus).
const COUCHES_HABITATS = [
    "habitat:eco_med_n2000_dhff_mpnc_habitat_aamp_pol_3857",
    "habitat:eco_med_n2000_dhff_fr9301613_biocenose_aamp_pol_3857",
];

function couleurHabitat(libelle) {
    // Défini par js/couleurs-habitats.js (script classique chargé avant).
    const couleurs = typeof COULEURS_PAR_LIB_MNHN === "undefined" ? {} : COULEURS_PAR_LIB_MNHN;
    return Object.hasOwn(couleurs, libelle) ? couleurs[libelle] : "#6e6e6e";
}

async function lireHabitats(emprise) {
    const entites = [];
    for (const couche of COUCHES_HABITATS) {
        for (let depart = 0; depart < 5000; depart += 1000) {
            const url = new URL(URL_WFS_HABITATS);
            Object.entries({
                service: "WFS", version: "2.0.0", request: "GetFeature",
                typeNames: couche, outputFormat: "application/json",
                srsName: "EPSG:2154", count: "1000", startIndex: String(depart),
                bbox: emprise.join(",") + ",urn:ogc:def:crs:EPSG::2154",
            }).forEach(([cle, valeur]) => url.searchParams.set(cle, valeur));
            const reponse = await fetch(url);
            if (!reponse.ok) throw new Error(`WFS OFB : statut ${reponse.status}`);
            const { features } = await reponse.json();
            if (!Array.isArray(features)) throw new Error("WFS OFB : réponse inattendue");
            entites.push(...features);
            if (features.length < 1000) break;
        }
    }
    return entites;
}

// Dessine les polygones sur une image d'un pixel par point de la grille, puis
// renvoie la couleur des habitats de chaque point (null hors habitat).
function couleursHabitatsGrille(THREE, grille, entites) {
    const { colonnes, lignes, pas } = grille;
    const [x0, y0] = grille.origine_l93;
    const toile = document.createElement("canvas");
    toile.width = colonnes;
    toile.height = lignes;
    const contexte = toile.getContext("2d", { willReadFrequently: true });
    const libelles = new Set();

    entites.forEach((entite) => {
        const geometrie = entite.geometry;
        if (!geometrie) return;
        const polygones = geometrie.type === "Polygon" ? [geometrie.coordinates]
            : geometrie.type === "MultiPolygon" ? geometrie.coordinates : [];
        if (!polygones.length) return;
        const libelle = String((entite.properties || {}).lib_mnhn || "").trim() || "Non renseigné";
        const chemin = new Path2D();
        polygones.forEach((anneaux) => anneaux.forEach((anneau) => {
            anneau.forEach(([x, y], i) => {
                // Le centre du pixel (colonne + 0,5) correspond au point de la grille.
                const px = (x - x0) / pas + 0.5;
                const py = (y0 - y) / pas + 0.5;
                if (i === 0) chemin.moveTo(px, py); else chemin.lineTo(px, py);
            });
            chemin.closePath();
        }));
        contexte.fillStyle = couleurHabitat(libelle);
        contexte.fill(chemin, "evenodd");
        libelles.add(libelle);
    });

    const pixels = contexte.getImageData(0, 0, colonnes, lignes).data;
    const couleur = new THREE.Color();
    const couleurs = new Array(colonnes * lignes).fill(null);
    for (let i = 0; i < couleurs.length; i++) {
        if (pixels[i * 4 + 3] >= 128) {
            couleur.setRGB(pixels[i * 4] / 255, pixels[i * 4 + 1] / 255, pixels[i * 4 + 2] / 255, THREE.SRGBColorSpace);
            couleurs[i] = couleur.clone();
        }
    }
    return { couleurs, libelles: [...libelles].sort((a, b) => a.localeCompare(b, "fr")) };
}

function afficherRelief(THREE, OrbitControls, grille) {
    const rendu = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    rendu.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    rendu.domElement.setAttribute("aria-hidden", "true");
    vue.prepend(rendu.domElement);

    const scene = new THREE.Scene();
    const maximum = grille.altitudes.reduce((max, z) => z === null ? max : Math.max(max, -z), 0);
    const profondeurMax = Math.max(1, Math.ceil(maximum / 40)) * 40;
    const intervalle = Math.max(10, Math.ceil(profondeurMax / 100) * 10);
    const terrain = creerTerrain(THREE, grille, profondeurMax);
    const isobathes = creerIsobathes(
        THREE, terrain.geometry, profondeurMax, intervalle, (grille.colonnes - 1) * grille.pas
    );
    terrain.add(isobathes);
    scene.add(terrain, new THREE.HemisphereLight("#e6f9ff", "#54748c", 1.65));
    const soleil = new THREE.DirectionalLight("#fff2dd", 1.8);
    soleil.position.set(-300, 450, -350);
    scene.add(soleil);

    const camera = new THREE.PerspectiveCamera(39, 1, 1, 3500);
    const commandes = new OrbitControls(camera, rendu.domElement);
    commandes.minDistance = 45;
    commandes.maxDistance = 2100;
    commandes.maxPolarAngle = Math.PI * 0.49;

    const siteActif = grille.sites[0];
    document.title = siteActif.nom + " en 3D · Coolapic";
    document.getElementById("nom-site").textContent = siteActif.nom + " en 3D";
    if (siteActif.ville) {
        document.getElementById("ville-site").textContent =
            siteActif.ville + " · Relief terrestre et sous-marin";
    }
    document.getElementById("sources").textContent = grille.sources.join(" / ") + " · IGN / Shom"
        + (grille.estimee ? " · Zones pâles : relief estimé, peu précis" : "");
    document.getElementById("resolution").textContent = "Grille affichée au pas de " + grille.pas + " m";
    document.getElementById("intervalle").textContent = "Isobathes tous les " + intervalle + " m";
    const graduations = document.getElementById("graduations").children;
    graduations[1].textContent = profondeurMax / 4;
    graduations[2].textContent = profondeurMax * 0.625;
    graduations[3].textContent = profondeurMax + " m";
    document.getElementById("pied").hidden = false;
    const etiquettes = grille.sites.map((site) => {
        // Les autres sites visibles sur le relief mènent à leur propre vue 3D.
        const actif = site.id === siteActif.id;
        const element = document.createElement(actif ? "span" : "a");
        element.className = actif ? "repere actif" : "repere";
        element.textContent = site.nom;
        if (!actif) {
            element.href = "relief_3d.html?site=" + encodeURIComponent(site.id);
            element.title = "Voir " + site.nom + " en 3D";
        }
        vue.append(element);

        const point = new THREE.Mesh(
            new THREE.SphereGeometry(3.4, 12, 8),
            new THREE.MeshBasicMaterial({ color: "#aaf2de" })
        );
        scene.add(point);
        return { site, element, point };
    });
    const ecran = new THREE.Vector3();

    // Boussole : la flèche pointe vers le nord (−z, les lignes de la grille
    // allant du nord au sud). Un clic remet le nord en haut.
    const boussole = document.createElement("button");
    boussole.type = "button";
    boussole.className = "boussole";
    boussole.title = "Remettre le nord en haut";
    boussole.setAttribute("aria-label", "Remettre le nord en haut");
    boussole.innerHTML =
        '<svg viewBox="-20 -20 40 40" aria-hidden="true">' +
        '<path d="M0 -15 L6 3 L0 0 L-6 3 Z" fill="#ff7a6b"/>' +
        '<path d="M0 15 L6 3 L0 0 L-6 3 Z" fill="#adcad7"/>' +
        '<text x="0" y="-15.5" text-anchor="middle">N</text></svg>';
    vue.append(boussole);
    const centreEcran = new THREE.Vector3();
    const nordEcran = new THREE.Vector3();

    function orienterBoussole() {
        centreEcran.copy(commandes.target).project(camera);
        nordEcran.copy(commandes.target).add(new THREE.Vector3(0, 0, -50)).project(camera);
        const dx = (nordEcran.x - centreEcran.x) * camera.aspect;
        const dy = nordEcran.y - centreEcran.y;
        boussole.firstChild.style.transform = `rotate(${Math.atan2(dx, dy)}rad)`;
    }

    function dessiner() {
        rendu.render(scene, camera);
        orienterBoussole();
        const largeur = vue.clientWidth;
        const hauteur = vue.clientHeight;
        etiquettes.forEach(({ element, point }) => {
            ecran.copy(point.position).project(camera);
            const visible = Math.abs(ecran.x) < 1 && Math.abs(ecran.y) < 1 && Math.abs(ecran.z) < 1;
            element.hidden = !visible;
            if (visible) {
                const x = (ecran.x + 1) * largeur / 2;
                const y = (1 - ecran.y) * hauteur / 2;
                element.style.transform = `translate(${x}px, ${y - 8}px) translate(-50%, -100%)`;
            }
        });
    }

    etiquettes.forEach(({ site, point }) => {
        point.position.set(site.x, site.altitude + 4, site.z);
    });

    function dimensionner() {
        const largeur = vue.clientWidth;
        const hauteur = vue.clientHeight;
        camera.aspect = largeur / hauteur;
        camera.zoom = Math.min(camera.aspect / 1.35, 1);
        camera.updateProjectionMatrix();
        rendu.setSize(largeur, hauteur, false);
        dessiner();
    }

    function recentrer() {
        const x = (grille.colonnes - 1) * grille.pas / 2;
        const z = (grille.lignes - 1) * grille.pas / 2;
        const y = siteActif.altitude;
        const largeur = (grille.colonnes - 1) * grille.pas;
        commandes.target.set(x, y, z);
        // Caméra au sud du site, regard vers le nord : le nord est en haut.
        camera.position.set(x, y + largeur * 0.7, z + largeur * 1.08);
        commandes.update();
        dessiner();
    }

    etat.hidden = true;
    boutonRecentrer.disabled = false;
    boutonIsobathes.disabled = false;
    commandes.addEventListener("change", dessiner);
    boutonRecentrer.addEventListener("click", recentrer);
    boussole.addEventListener("click", recentrer);

    boutonIsobathes.addEventListener("click", () => {
        isobathes.visible = !isobathes.visible;
        boutonIsobathes.setAttribute("aria-pressed", String(isobathes.visible));
        dessiner();
    });

    recentrer();
    dimensionner();
    new ResizeObserver(dimensionner).observe(vue);
    afficherHabitats(THREE, grille, terrain, dessiner);
}

// Habitats OFB drapés sur le fond, activés par le bouton « Biodiversité ».
// Seules les Calanques et la rade d'Hyères sont cartographiées par l'OFB.
async function afficherHabitats(THREE, grille, terrain, dessiner) {
    const bouton = document.getElementById("biodiversite");
    const etatHabitats = document.getElementById("etat-habitats");
    const legende = document.getElementById("legende-habitats");
    if (!grille.origine_l93) {
        etatHabitats.textContent = "Habitats marins : modèle à régénérer avec outils/reliefs_sites.py.";
        return;
    }

    const { colonnes, lignes, pas, altitudes } = grille;
    const [x0, y0] = grille.origine_l93;
    let resultat;
    try {
        const entites = await lireHabitats([x0, y0 - (lignes - 1) * pas, x0 + (colonnes - 1) * pas, y0]);
        resultat = couleursHabitatsGrille(THREE, grille, entites);
    } catch (erreur) {
        console.error(erreur);
        etatHabitats.textContent = "Habitats marins OFB indisponibles (connexion ou service).";
        return;
    }

    const attribut = terrain.geometry.attributes.color;
    const couleursRelief = attribut.array.slice();
    const couleursHabitats = attribut.array.slice();
    let points = 0;
    resultat.couleurs.forEach((couleur, index) => {
        // Sous l'eau seulement (et la frange littorale).
        if (!couleur || altitudes[index] === null || altitudes[index] > 1) return;
        couleursHabitats.set([couleur.r, couleur.g, couleur.b], index * 3);
        points++;
    });
    if (!points) {
        etatHabitats.textContent = "Pas de cartographie des habitats OFB sur ce site.";
        return;
    }

    etatHabitats.textContent = "Habitats marins : OFB (Natura 2000), indicatifs.";
    legende.replaceChildren(...resultat.libelles.map((libelle) => {
        const element = document.createElement("li");
        const pastille = document.createElement("span");
        pastille.style.background = couleurHabitat(libelle);
        element.append(pastille, libelle);
        return element;
    }));
    bouton.hidden = false;
    bouton.addEventListener("click", () => {
        const actif = bouton.getAttribute("aria-pressed") !== "true";
        bouton.setAttribute("aria-pressed", String(actif));
        attribut.array.set(actif ? couleursHabitats : couleursRelief);
        attribut.needsUpdate = true;
        legende.hidden = !actif;
        document.querySelector(".legende").hidden = actif;
        dessiner();
    });
}

async function initialiser() {
    const id = new URLSearchParams(window.location.search).get("site");
    if (!id || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id)) {
        etat.textContent = "Choisis un site de plongée depuis la carte Coolapic.";
        return;
    }

    try {
        const catalogue = await fetch("relief/sites.json", { cache: "no-cache" });
        if (!catalogue.ok) throw new Error("Catalogue des reliefs indisponible.");
        if (!(await catalogue.json()).includes(id)) {
            etat.textContent = "Aucun relief 3D disponible pour ce site.";
            return;
        }

        const [THREE, { OrbitControls }, reponse] = await Promise.all([
            import("three"),
            import("three/addons/controls/OrbitControls.js"),
            fetch("relief/modeles/" + encodeURIComponent(id) + ".json", { cache: "no-cache" }),
        ]);
        if (!reponse.ok) throw new Error(`Grille indisponible (${reponse.status})`);
        afficherRelief(THREE, OrbitControls, await reponse.json());
    } catch (erreur) {
        etat.hidden = false;
        etat.textContent = "La vue 3D n’a pas pu se charger. Vérifie la connexion et la prise en charge de WebGL.";
        console.error(erreur);
    }
}

initialiser();
