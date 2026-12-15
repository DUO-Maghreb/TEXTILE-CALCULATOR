# DUO TEXTILE CALCULATOR — Prototype corrigé

Application web statique (GitHub Pages) + Google Sheets (Apps Script).

## Fichiers
- `index.html` : structure de l'application.
- `style.css` : interface responsive.
- `script.js` : calculs, validation, navigation et appels API.
- `config.js` : URL de l'application Web Apps Script.
- `Code.gs` : API Google Apps Script à installer dans le Google Sheet.

## Mise en place

### 1. Créer la base Google Sheets
1. Créer un nouveau Google Sheet nommé `DUO TEXTILE CALCULATOR`.
2. Ouvrir `Extensions > Apps Script`.
3. Remplacer le contenu de `Code.gs` par le fichier `Code.gs` fourni.
4. Enregistrer.
5. Exécuter la fonction `setupSheets`.
6. Autoriser les accès demandés.
7. Vérifier la création des onglets `TESTS` et `CALCULS`.

### 2. Déployer Apps Script
1. Dans Apps Script, cliquer `Déployer > Nouveau déploiement`.
2. Choisir le type `Application Web`.
3. Exécuter en tant que : votre compte.
4. Choisir l'accès correspondant à la politique informatique de DUO.
5. Déployer et copier l'URL terminant par `/exec`.

Important : ne pas publier une API d'écriture ouverte à tout le monde pour un usage de production. Prévoir un contrôle d'accès adapté aux comptes DUO. Les réglages d'accès Google Workspace peuvent dépendre de l'organisation.

### 3. Configurer l'application
Dans `config.js`, remplacer :
`APPS_SCRIPT_URL` par l'URL `/exec` du déploiement.

### 4. Publier sur GitHub Pages
1. Créer un dépôt GitHub, par exemple `duo-textile-calculator`.
2. Envoyer les fichiers `index.html`, `style.css`, `script.js`, `config.js`.
3. Ouvrir `Settings > Pages`.
4. Choisir `Deploy from a branch`, branche `main`, dossier `/root`.
5. Enregistrer et ouvrir l'URL GitHub Pages.

## Logique de calcul

### Axes physiques
- MD : sens de déroulement / longueur de bobine.
- CD : sens transversal / laize.

Orientation verticale :
- largeur visuel = CD
- hauteur visuel = MD

Orientation horizontale :
- largeur visuel = MD
- hauteur visuel = CD

### Test thermique
K = dimension tissu après calandre / dimension correspondante du visuel papier.
Variation (%) = (K - 1) × 100.

### Élasticité manuelle
Allongement (%) = (dimension sous traction - dimension au repos) / dimension au repos × 100.
Déformation résiduelle (%) = (dimension après relâchement - dimension au repos) / dimension au repos × 100.

L'élasticité manuelle est utilisée par le calculateur : le tissu est imprimé plus petit que la cible, puis tendu au montage.

### Calcul Illustrator
Cible finale par axe = dimension entre gorges + 2 × fond perdu final par côté (tissu tendu, après tous les traitements).

K élasticité (par axe) = 1 + allongement mesuré au test manuel / 100

Dimension Illustrator = cible finale / (K thermique × K élasticité)

Le calculateur n'utilise plus de réglage d'agrandissement imprimeur, de coefficient de couture ni de tension de montage : seul le fond perdu (5 mm par défaut) est modifiable. Les coefficients thermiques et l'élasticité viennent uniquement du test sélectionné et ne sont pas modifiables.

## Historique : modifier / supprimer
Chaque ligne de l'historique propose « Modifier » (recharge le test dans le formulaire, puis « Mettre à jour le test ») et « Supprimer » (supprime la ligne dans l'onglet TESTS). Ces actions nécessitent le redéploiement de `Code.gs` (nouvelle version).

## Limites à valider avant production
1. Le prototype utilise une marge finale cible de 5 mm par côté. La définition géométrique exacte de cette marge (bord textile / ligne de couture / limite utile du silicone) doit être confirmée avec l'atelier.
2. Le calculateur ne corrige ni la couture ni l'agrandissement de l'imprimeur : le test thermique doit être mesuré dans les mêmes conditions que la production (voir la note du livrable).
3. Le test d'élasticité manuelle dépend de l'opérateur et ne remplace pas un essai sous force contrôlée.
4. L'enregistrement navigateur utilise une requête sans lecture de réponse (contrainte CORS des Web Apps Apps Script). L'application relit ensuite l'historique pour confirmer l'enregistrement du test.
5. Le code est un prototype de démarrage, pas une application sécurisée pour données sensibles. Ajouter une authentification et des contrôles d'accès avant déploiement interne à grande échelle.

## Essais recommandés
- Vérifier les deux orientations avec le même tissu.
- Tester plusieurs dimensions d'échantillons.
- Comparer plusieurs bobines d'une même référence commerciale.
- Effectuer un montage réel avant d'autoriser les coefficients pour la production.

## Mise à jour d'un Google Sheet existant
Recoller `Code.gs`, redéployer (nouvelle version), puis exécuter `setupSheets` : les colonnes `elasticMD_pct`, `elasticCD_pct`, `tension_pct` sont ajoutées à CALCULS sans effacer les données.
