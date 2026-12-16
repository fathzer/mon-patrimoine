# mon-patrimoine

[![Deploy to GitHub Pages](https://github.com/fathzer/mon-patrimoine/actions/workflows/deploy.yml/badge.svg)](https://github.com/fathzer/mon-patrimoine/actions/workflows/deploy.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPLv3-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Bun](https://img.shields.io/badge/Bun-%23000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Live app](https://img.shields.io/badge/Live%20app-GitHub%20Pages-success?logo=github)](https://fathzer.github.io/mon-patrimoine/)
[![Ask DeepWiki](https://img.shields.io/badge/Ask%20DeepWiki-blue.svg?logo=data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACwAAAAyCAYAAAAnWDnqAAAAAXNSR0IArs4c6QAAA05JREFUaEPtmUtyEzEQhtWTQyQLHNak2AB7ZnyXZMEjXMGeK/AIi+QuHrMnbChYY7MIh8g01fJoopFb0uhhEqqcbWTp06/uv1saEDv4O3n3dV60RfP947Mm9/SQc0ICFQgzfc4CYZoTPAswgSJCCUJUnAAoRHOAUOcATwbmVLWdGoH//PB8mnKqScAhsD0kYP3j/Yt5LPQe2KvcXmGvRHcDnpxfL2zOYJ1mFwrryWTz0advv1Ut4CJgf5uhDuDj5eUcAUoahrdY/56ebRWeraTjMt/00Sh3UDtjgHtQNHwcRGOC98BJEAEymycmYcWwOprTgcB6VZ5JK5TAJ+fXGLBm3FDAmn6oPPjR4rKCAoJCal2eAiQp2x0vxTPB3ALO2CRkwmDy5WohzBDwSEFKRwPbknEggCPB/imwrycgxX2NzoMCHhPkDwqYMr9tRcP5qNrMZHkVnOjRMWwLCcr8ohBVb1OMjxLwGCvjTikrsBOiA6fNyCrm8V1rP93iVPpwaE+gO0SsWmPiXB+jikdf6SizrT5qKasx5j8ABbHpFTx+vFXp9EnYQmLx02h1QTTrl6eDqxLnGjporxl3NL3agEvXdT0WmEost648sQOYAeJS9Q7bfUVoMGnjo4AZdUMQku50McDcMWcBPvr0SzbTAFDfvJqwLzgxwATnCgnp4wDl6Aa+Ax283gghmj+vj7feE2KBBRMW3FzOpLOADl0Isb5587h/U4gGvkt5v60Z1VLG8BhYjbzRwyQZemwAd6cCR5/XFWLYZRIMpX39AR0tjaGGiGzLVyhse5C9RKC6ai42ppWPKiBagOvaYk8lO7DajerabOZP46Lby5wKjw1HCRx7p9sVMOWGzb/vA1hwiWc6jm3MvQDTogQkiqIhJV0nBQBTU+3okKCFDy9WwferkHjtxib7t3xIUQtHxnIwtx4mpg26/HfwVNVDb4oI9RHmx5WGelRVlrtiw43zboCLaxv46AZeB3IlTkwouebTr1y2NjSpHz68WNFjHvupy3q8TFn3Hos2IAk4Ju5dCo8B3wP7VPr/FGaKiG+T+v+TQqIrOqMTL1VdWV1DdmcbO8KXBz6esmYWYKPwDL5b5FA1a0hwapHiom0r/cKaoqr+27/XcrS5UwSMbQAAAABJRU5ErkJggg==)](https://deepwiki.com/fathzer/mon-patrimoine)

Une application web (Desktop et mobile) pour suivre son patrimoine financier et sa valeur nette (après CSG, impôts) en tenant compte de l'impact de l'inflation.

Cette application web en TypeScript permet de gérer (recenser) votre patrimoine. Son objectif est de pouvoir calculer les valeurs brutes, mais aussi la valeur nette (après prélèvements sociaux et impôts sur le revenu) généralement absente des applications de suivi de patrimoine, et de suivre l'évolution de votre patrimoine dans le temps, en prenant également en compte l'inflation.

Elle est disponible en ligne à l'adresse suivante : [https://fathzer.github.io/mon-patrimoine](https://fathzer.github.io/mon-patrimoine)

Voici la structure globale :
- L'application est modulaire, avec des fichiers css, des libellés, et des composants bien séparés.
- Chaque type de placement (Compte courant, PEA, PER, PEE, Assurance vie, etc ...) fait l'objet d'un composant différent. Le système de modules de placement (plugins) est documenté dans [PLACEMENTS.md](PLACEMENTS.md).
- Certaines données sont partagées par certains placements (prélèvement forfaitaire, CSG, par exemple). Elles font l'objet d'un module séparé éventuellement utilisé par les autres modules.
- Il n'y a pas de connexion directe aux banques (ce serait trop ambitieux), tous les montants doivent pouvoir être saisis.
- L'application garde l'historique daté de chaque placement afin de produire des graphes d'évolution brut/net (périodes 3M/6M/Année/1A/5A/10A/Max), un tableau de variations annuelles. Elle permet également d'ajouter des annotations pour mentionner des événements importants affectant le patrimoine (ex: Dons), d'effectuer des corrections rétroactives (une valeur saisie dans le passé peut être corrigée), et d'afficher en euros constants via les indices INSEE.
- Les données sont stockées sous forme d'un simple fichier json dans le Cloud (Dropbox, Microsoft OneDrive et Google Drive sont disponibles). Des composants génériques (qui implémentent une même API) permettent l'authentification et la sauvegarde/relecture du fichier — voir [STORAGE_PROVIDERS.md](STORAGE_PROVIDERS.md).

## Notes développeurs

### Lancer l'application en local

L'application est écrite en TypeScript et doit être compilée avant d'être servie.
Le projet utilise [Bun](https://bun.sh/) comme gestionnaire de paquets et pour les tests.

```bash
cd web
bun install
bun run dev
```

Puis ouvrir http://localhost:5500 dans votre navigateur.

`bun run dev` lance `tsc --watch` (recompilation automatique) et un serveur HTTP statique sur le port 5500.

### Tests

```bash
cd web
bun test
```

### Données de démonstration

`bun scripts/make_demo_data.ts` génère deux fichiers dans `demo/` :

- `placements-demo.json` — un patrimoine fictif réaliste (PEA, PER, Livret A, comptes courants, attributions d'actions Safran 2021-2024, immobilier, placement personnalisé « Crédit d'impôts », profil fiscal et annotations) ;
- `placements-stress.json` — un placement de chaque type rempli à la densité maximale de la politique d'élagage (`thin()`), destiné aux tests de performance.

Le premier est publié sur un Gist public et alimente le **mode démo** : le bouton « ou tester Mon Patrimoine en mode démo » de l'écran de connexion charge ces données via le `DemoProvider` (lecture seule — les modifications ne sont pas sauvegardées et sont perdues au rechargement, signalé par un bandeau en haut d'écran).

### Indice des prix à la consommation (INSEE)

Le script `scripts/fetch_insee_cpi.py` interroge l'API BDM de l'INSEE et publie les indices mensuels des prix à la consommation au format JSON sur un Gist GitHub public — un fichier par série, nommé `insee-<idbank>.json` :

- https://gist.githubusercontent.com/fathzer/5646b5558f759655717914400cc50a03/raw/insee-011814056.json (ensemble hors tabac)
- https://gist.githubusercontent.com/fathzer/5646b5558f759655717914400cc50a03/raw/insee-011814630.json (ensemble y compris tabac, France)
- https://gist.githubusercontent.com/fathzer/5646b5558f759655717914400cc50a03/raw/insee-011814080.json (ensemble hors tabac et alcool)

Les séries extraites sont listées dans `IDBANKS` en tête du script.

Le workflow GitHub `fetch-insee-cpi.yml` est déclenché chaque jour à 05:40 UTC (l'INSEE publie l'indice vers le 15 du mois) par le Cloudflare Worker `mon-patrimoine-dispatcher` (code dans `worker/`, voir son `wrangler.toml`) via `workflow_dispatch` — le `schedule:` natif de GitHub a été retiré car il est best-effort et se désactive après 60 jours sans activité du dépôt. Le script met à jour le Gist uniquement si les données ont changé. Il nécessite un secret de dépôt `GIST_TOKEN` contenant un Personal Access Token (classique) avec le scope `gist`.

Exécution locale — affiche le JSON sans mettre à jour le Gist si `GIST_TOKEN` n'est pas défini :

```bash
python3 scripts/fetch_insee_cpi.py
```

### Dropbox

L'intégration Dropbox utilise un flow OAuth2 par redirection avec PKCE (client public, sans secret applicatif). Pour déclarer l'application dans la [console Dropbox](https://www.dropbox.com/developers/console/apps) :

1. Créez une application avec l'API **Dropbox API**, le type d'accès **App folder** (ce choix est définitif) et le nom de votre choix.
2. Dans l'onglet **Settings** :
   - Activez l'option **Allow public clients (PKCE)** — l'application est un client public JavaScript.
   - Ajoutez chaque URL de retour dans **Redirect URIs**, en correspondance exacte avec `<origine>/app/?connect=dropbox`, par exemple :
     - `http://localhost:5500/app/?connect=dropbox` pour le serveur de développement
     - `https://mon-domaine.com/app/?connect=dropbox` pour un hébergement en ligne
   - Attention : Dropbox refuse les query strings non « form-urlencoded » dans ces URIs — une URI se terminant par `?connect` (sans `=`) est refusée, d'où le `?connect=dropbox` qui identifie en prime le provider au retour.
3. Dans l'onglet **Permissions**, cochez `account_info.read`, `files.content.read` et `files.content.write`.
4. Reportez l'**App key** (pas le secret) dans `web/src/main.ts` (`DROPBOX_APP_KEY`).

En statut *Development*, seul le compte du développeur peut lier l'application par défaut ; le bouton **Enable additional users** porte la limite à 500 comptes (une demande de statut *Production* n'est nécessaire qu'au-delà de 50 utilisateurs actifs).

### Microsoft OneDrive

L'intégration OneDrive utilise un flow OAuth2 par redirection avec PKCE (client public, sans secret applicatif), via l'endpoint `consumers` — l'application ne cible que les comptes Microsoft personnels (OneDrive Personal). Pour déclarer l'application dans le [portail Microsoft Entra](https://entra.microsoft.com/) (*App registrations*) :

1. Créez une application avec les types de comptes **Personal Microsoft accounts only** (ou incluant les comptes personnels).
2. Ajoutez une plateforme de type **Single-page application** — c'est ce type de plateforme qui autorise le flow code + PKCE sans secret (une plateforme « Web » exigerait un secret côté serveur).
   - Déclarez chaque URL de retour, en correspondance exacte avec `<origine>/app/`, par exemple :
     - `http://localhost:5500/app/` pour le serveur de développement
     - `https://mon-domaine.com/app/` pour un hébergement en ligne
   - Attention : contrairement à Dropbox, Microsoft interdit les query strings dans les URIs de redirection SPA — pas de `?connect=onedrive` (le nom du provider est transporté par le paramètre `state` à la place).
3. Dans **API permissions**, ajoutez les autorisations déléguées Microsoft Graph `Files.ReadWrite.AppFolder`, `User.Read` et `offline_access` (celle-ci délivre le refresh token de longue durée).
4. Reportez l'**Application (client) ID** dans `web/src/main.ts` (`ONEDRIVE_CLIENT_ID`).

### Google Drive

Pour permettre à l'application d'accéder à Google Drive depuis une URL donnée, vous devez déclarer cette URL comme origine JavaScript autorisée dans la Google Cloud Console :

1. Ouvrez la [Google Cloud Console](https://console.cloud.google.com/) et sélectionnez le projet contenant l'identifiant client OAuth utilisé par l'application.
2. Allez dans **APIs et services** > **Identifiants**.
3. Cliquez sur l'**Identifiant client OAuth 2.0** de type **Application Web** (celui dont le `client_id` est utilisé dans `web/src/main.ts`).
4. Dans la section **Origines JavaScript autorisées**, ajoutez l'URL exacte depuis laquelle l'application est servie, par exemple :
   - `http://localhost:8000` pour un serveur local (le port doit correspondre)
   - `https://mon-domaine.com` pour un hébergement en ligne
   - N'ajoutez pas de `/` à la fin de l'URL.
5. Enregistrez les modifications. Leur prise en compte peut prendre quelques minutes.
6. Assurez-vous également que l'**API Google Drive** est bien activée pour le projet via **APIs et services** > **Bibliothèque**.

> **Note** : pCloud n'est volontairement pas supporté — il est impossible de télécharger un fichier depuis un navigateur avec son API (voir la section « Pourquoi pCloud est abandonné » de [STORAGE_PROVIDERS.md](STORAGE_PROVIDERS.md)).

