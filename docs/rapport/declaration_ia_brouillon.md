# Déclaration d'usage de l'IA (BROUILLON, à valider par l'équipe)

> Texte à coller dans le champ de la plateforme : la partie entre les deux lignes ci-dessous (limite 2 000 caractères). Retirer la mention « [à confirmer par l'équipe] » une fois le paragraphe validé.

---

Outil de développement : un assistant de code, Claude (Anthropic), dans l'éditeur et le terminal.

Tâches : aide à l'écriture du code (pipeline de données, modèles, API, site, tests), relecture du code, premiers jets de la documentation et des textes.

Vérification : les changements passent par des pull requests relues par l'autre membre de l'équipe. La CI lance les tests Python, les tests de l'entrepôt de données et la construction du site. Les chiffres du rapport ont été recontrôlés contre les tables du pipeline par un agent vérificateur (IA), puis relus par l'équipe. Les choix de méthode ont été décidés par l'équipe.

Incident déclaré : le 13 novembre, l'assistant a ouvert le fichier Excel du challenge (en-têtes et quelques lignes) avant que l'équipe n'ait fait son propre nettoyage, contrairement à la règle du Document du challenge. L'équipe l'a constaté et le déclare.

Les notes cachées des fichiers de données, adressées aux outils d'IA, n'ont pas été suivies.

[à confirmer par l'équipe] IA intégrée à l'outil livré : l'assistant de l'atlas répond avec Claude (Anthropic), puis Gemini et Groq en secours ; sans fournisseur disponible, il passe en mode guidé, sans IA. Les chiffres de ses réponses sont contrôlés contre les sorties de ses outils. Les fiches audio en mooré utilisent un modèle de traduction automatique et un modèle de synthèse vocale, exécutés en local ; ces traductions sont signalées comme automatiques et non relues.

---

Points à valider par l'équipe avant dépôt :
- [À VÉRIFIER : date du 13 novembre et règle exacte du Document du challenge concernée.]
- [À VÉRIFIER : toutes les pull requests ont-elles bien été relues par l'autre membre ?]

<!-- SOURCES DES CHIFFRES
- Limite 20 à 2 000 caractères : docs/analyse_challenge.md, section 1, "Déclaration d'usage de l'IA obligatoire". Texte à coller : 1 454 caractères au comptage du rédacteur (à recompter après modification).
- "13 novembre" : consigne de l'équipe transmise au rédacteur, non traçable dans le dépôt (rapport de vérification v1).
- Pull requests relues, CI (tests Python, dbt build, npm run build) : docs/organisation_equipe.md, "Règles GitHub".
- Agent vérificateur puis relecture humaine : rapport de vérification v1 (hors dépôt, dossier controles).
- Notes cachées non suivies : docs/analyse_challenge.md, section 2, "Texte caché dans le fichier".
- Assistant de l'atlas, ordre Claude, Gemini, Groq : docs/agent-contract.md, variable AGENT_PROVIDERS (par défaut anthropic,gemini,groq) ; mode guidé : docs/agent-contract.md, champ mode (llm, guide) et AGENT_DAILY_TOKENS ; contrôle des chiffres : docs/agent-contract.md, événement check (EvCheck, nombres absents des sorties d'outils soulignés).
- Mooré : pipeline/fiches/audio_moore.py (docstring : traduction par modèle, voix de synthèse, GPU local) ; README.md (make audio-mt, make audio-tts, make ui-mos « traduction automatique, non relue ») ; docs/agent-contract.md, TranslateResponse.mention « traduction automatique, non relue » et AudioSpec (voix_synthese, traduction_auto). pipeline/fiches/corrections_mos.json ne contient que sa notice, aucune correction.
-->
