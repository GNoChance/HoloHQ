# HoloHQ

**Un cockpit holographique pour tous vos projets GitHub : voyez où en est chacun d'un coup d'œil, reprenez en un clic.**

[English](README.md) · [Français](README.fr.md)

[![CI](https://github.com/GNoChance/HoloHQ/actions/workflows/ci.yml/badge.svg)](https://github.com/GNoChance/HoloHQ/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/holohq)](https://www.npmjs.com/package/holohq)
[![Licence : MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![Accueil HoloHQ : un globe 3D de vos projets](docs/assets/globe.gif)

## Pourquoi

Vous travaillez sur beaucoup de dépôts avec Claude Code. Certains sont actifs, d'autres dorment, et vous oubliez où chacun s'est arrêté.

HoloHQ affiche tous vos projets sur un seul écran, classés par date de dernière activité. Chacun montre sa prochaine échéance, ce qui demande votre attention et où s'est arrêtée la dernière session. Un clic le rouvre.

Tout tourne sur votre machine et lit via `git` et `gh`. Il ne parle qu'à GitHub, avec votre propre connexion `gh`, et n'a aucune télémétrie.

## Fonctionnalités

- **Globe des projets.** Vos projets tournent sur des orbites selon l'activité : actif (7 jours au plus), récent (7 à 30 jours), en veille (plus de 30 jours). Les plus récents pulsent. Repli sur des orbites SVG sans WebGL.
- **Reprendre, Échéances, À traiter.** Le dernier projet travaillé, les jalons ouverts, et ce qui vous attend : PR à relire, fichiers non commités, journal manquant.
- **Page projet.** Un fil « Où j’en suis » qui mêle vos dernières conversations Claude Code, les dernières sessions du journal et les commits récents (avec des pastilles « non poussé »), une carte « À traiter » (PR ouvertes avec leur titre, commits non poussés, fichiers modifiés, bugs ouverts) et une carte sprint compacte.
- **Carte des idées.** Une matrice impact/effort de vos idées.
- **Un clic pour reprendre.** « Continuer » rouvre la dernière conversation exacte avec `claude --resume`, et ignore celle qui semble ouverte dans un autre terminal (écrite il y a moins de 2 minutes, affichée « en cours », avec confirmation). Un menu « Nouvelle session » propose la dernière conversation, une nouvelle avec la skill de reprise, ou toutes les skills. « + Nouvelle skill » ouvre Claude avec une consigne intégrée pour suggérer et créer des skills pour le projet.
- **Skills du plugin.** `/holohq:catch-up`, `/holohq:wrap-up` et `/holohq:kickoff` gardent le journal et le plan dans GitHub.
- **Thèmes.** Holo, Mars, Terminal, Nebula, Day, ou le vôtre, avec un réglage d'effets complets ou discrets.
- **Anglais et français.**

![Accueil : globe et panneaux](docs/assets/home.png)
![Une page projet](docs/assets/project.png)
![La carte des idées](docs/assets/ideas.png)

## L'étage : vos agents au travail

![L'étage : les sessions et sous-agents Claude Code, par projet](docs/assets/floor.gif)

Cliquez sur **Étage** dans la barre latérale (ou ajoutez `?view=floor` à l'URL) pour voir en direct chaque session et sous-agent Claude Code, par projet. Choisissez le rendu dans Réglages → « Rendu de l'étage » : **Planètes** (par défaut), **Immeuble** ou **Open-space**. Un agent est en fonction (animé, avec une bulle de sa dernière action), attend votre réponse (un « ! » qui pulse) ou est au repos (« z »), et les sous-agents se tiennent à côté de leur session avec une courte étiquette « rôle · modèle ».
Il lit seulement les transcriptions locales de Claude Code : rien à installer, rien ne quitte votre machine. Limites connues : une demande de permission en attente ressemble à « en fonction », et un terminal fermé peut encore afficher « attend ta réponse » pendant un moment.

## Installation

Prérequis : Node 22 ou plus, `git`, et le [GitHub CLI](https://cli.github.com) connecté. [Claude Code](https://claude.com/claude-code) (`claude`) est facultatif : seuls les boutons « Ouvrir dans Claude » en ont besoin.

```
gh auth login
npx holohq
```

Pour un usage quotidien et le démarrage automatique : `npm i -g holohq`, puis `holohq autostart on`.

HoloHQ s'ouvre dans votre navigateur sur `http://localhost:4242` (`127.0.0.1` fonctionne aussi). Un écran Bienvenue vérifie `git`, `gh` et `claude`, détecte votre compte GitHub, et propose vos dossiers de projets et la langue. Il est en lecture seule sur GitHub : labels, journal et jalons ne sont créés que sur votre demande.

Pour ajouter les skills de session, dans Claude Code :

```
/plugin marketplace add GNoChance/HoloHQ
/plugin install holohq@holohq
```

Voir [plugin/README.md](plugin/README.md) (en anglais) pour le détail de chaque skill.

## Démo

Pas encore de projets, ou simple curiosité ?

```
npx holohq --demo
```

Le mode démo tourne sur le port 4243 avec des projets fictifs. Il n'appelle jamais `git` ni `gh`, et n'écrit rien. Les données de démo suivent la langue du système ; `--lang en|fr` en impose une.

## Configuration

Ligne de commande :

| Commande | Effet |
| --- | --- |
| `holohq` ou `holohq start` | démarre le serveur et ouvre le navigateur |
| `--no-open` | n'ouvre pas le navigateur |
| `--port <n>` | utilise un autre port (4242 par défaut) |
| `holohq autostart on\|off` | lance HoloHQ tout de suite et à chaque ouverture de session (ou l'arrête) |
| `holohq convention <owner/repo> [--lang en\|fr]` | met en place la convention de journal sur un dépôt |
| `holohq config path` | affiche le chemin du fichier de config |
| `holohq config import <fichier>` | importe une config (validée, fusionnée avec les valeurs par défaut, ancien fichier gardé en `.bak`) |
| `--version`, `--help` | les classiques |

Le fichier de config est créé à l'enregistrement de l'écran Bienvenue :

- Windows : `%APPDATA%\holohq\config.json`
- macOS : `~/Library/Application Support/holohq/config.json`
- Linux : `$XDG_CONFIG_HOME/holohq/config.json` (sinon `~/.config/holohq/config.json`)

Champs principaux :

| Champ | Rôle |
| --- | --- |
| `owner` | identifiant GitHub (détecté avec `gh api user`) |
| `projectsRoot` | dossier des nouveaux projets (chemin absolu, l'un des `roots`) |
| `roots` | dossiers scannés (chemins absolus) |
| `exclude` | noms de dossier ou chemins absolus ignorés |
| `language` | `en` ou `fr` |
| `labelSet` | jeu de labels GitHub créés : `en` ou `fr` |
| `editorCommand` | exécutable de l'éditeur (`code` par défaut) |
| `terminal` | exécutable du terminal, ou `null` pour le choix automatique |
| `skills` | `resume`, `wrapUp`, `kickoff` : noms des skills lancés |
| `globalSkillsDir` | dossier de vos skills Claude Code globaux (`~/.claude/skills` par défaut) |
| `port` | port local (4242 par défaut) |
| `appearance` | thème et niveau d'effets ; un thème personnalisé y est enregistré |

Variables d'environnement :

- `HOLOHQ_CONFIG` : chemin d'un autre fichier de config.
- `HOLOHQ_PORT` : force le port pour un lancement (dev, tests, second exemplaire). Jamais enregistré dans le fichier.

Le démarrage automatique (`holohq autostart on`) utilise une tâche planifiée sous Windows, un LaunchAgent sous macOS, et un service systemd utilisateur sous Linux (autostart XDG sans `systemctl`, qui ne lance HoloHQ qu'à la prochaine ouverture de session). Relancez `on` si Node ou votre `PATH` change.

## Comment ça marche

- Un serveur local lié à `127.0.0.1` uniquement, avec contrôle des en-têtes Host et Origin.
- Il lit via `git` et `gh`. Il ne parle qu'à GitHub, avec votre propre connexion `gh`, et n'a aucune télémétrie.
- L'historique des conversations est lu en local dans les fichiers de Claude Code (`~/.claude/projects`, ou `$CLAUDE_CONFIG_DIR/projects`) et n'est envoyé nulle part.
- Il n'écrit sur GitHub que sur action explicite.
- Les skills du plugin n'ont besoin que de `git` et `gh` ; ils demandent avant de créer quoi que ce soit.

## Développement

```
npm install
npm run dev
npm test
npm run typecheck
```

Lancez l'instance de dev avec ses propres `HOLOHQ_PORT` et `HOLOHQ_CONFIG` pour ne pas entrer en conflit avec celle du quotidien. Voir [CONTRIBUTING.md](CONTRIBUTING.md).

---

Non affilié à Anthropic. Claude Code est un produit d'Anthropic.

## Licence

[MIT](LICENSE)
