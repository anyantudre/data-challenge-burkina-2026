# Déclaration d'usage de l'IA (BROUILLON, à valider par l'équipe)

> Texte à coller dans le champ de la plateforme : la partie entre les deux lignes ci-dessous (environ 1 150 caractères, limite 2 000).

---

Outil utilisé : un assistant de code, Claude (Anthropic), dans l'éditeur et le terminal.

Tâches : aide à l'écriture du code (pipeline de données, modèles, API, site, tests), relecture du code, premiers jets de la documentation et des textes, écriture de tests automatisés.

Vérification : chaque modification a été relue par un membre de l'équipe avant d'être intégrée. Les tests automatisés et les contrôles de qualité des données tournent à chaque changement. Chaque chiffre cité dans la documentation a été contrôlé contre les tables produites par le pipeline. Les choix de méthode (cible, protocole de validation, modèle retenu) ont été décidés et vérifiés par l'équipe.

Incident déclaré : le 13 novembre, l'assistant a ouvert le fichier Excel fourni par le challenge (en-têtes et quelques lignes) avant que l'équipe n'ait fait son propre nettoyage, contrairement à la règle du Document du challenge. L'équipe l'a constaté. Ensuite, le fichier a été nettoyé par le pipeline de l'équipe, et l'assistant n'a travaillé que sur les tables nettoyées.

Les notes cachées trouvées dans les fichiers de données, adressées aux outils d'IA, n'ont pas été suivies.

---

Points à valider par l'équipe avant dépôt :
- [À VÉRIFIER : la phrase « l'assistant n'a travaillé que sur les tables nettoyées » est-elle exacte pour toute la suite du challenge ?]
- [À VÉRIFIER : l'outil livré contient lui-même un assistant conversationnel (API Claude, avec Gemini et Groq en secours) et des modèles de traduction et de synthèse vocale en mooré. Faut-il les déclarer ici, ou seulement dans la partie données et méthode ?]
- [À VÉRIFIER : nommer précisément la règle du Document du challenge concernée.]

<!-- SOURCES DES CHIFFRES
- "13 novembre" : consigne de l'équipe transmise au rédacteur (incident à déclarer) ; date de début du challenge le 13 novembre : docs/analyse_challenge.md, section 1, "Calendrier".
- Limite 20 à 2 000 caractères : docs/analyse_challenge.md, section 1, "Déclaration d'usage de l'IA obligatoire".
- "environ 1 150 caractères" (1 159 au premier jet) : comptage du texte entre les deux lignes, fait par le rédacteur (à recompter après modification).
- Notes cachées non suivies : docs/analyse_challenge.md, section 2, "Texte caché dans le fichier".
- Assistant du site (Claude, Gemini, Groq) : historique git, commits e584c07 et c6fccc0 (« Assistant : Claude en premier fournisseur, Gemini puis Groq en secours ») ; mooré : docs/organisation_equipe.md (Mar. 17).
-->
