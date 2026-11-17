# Contrat de l'assistant, du bus de carte et de l'i18n (v1.0.0)

L'assistant de l'atlas est un assistant à outils typés, intégré à la carte. Les chiffres viennent
des outils, jamais du modèle de langage ; les actions sur la carte sont validées côté serveur puis
appliquées par le même bus que les clics.

Sources de vérité :

- `api/agent/schemas.py` (pydantic v2) : modèles, énumérations, limites, définitions d'outils ;
- `web/src/lib/agentTypes.ts` : miroir TypeScript, champ pour champ ;
- `docs/agent-contract-cases.json` : cas de test partagés (filtre multicritère) et flux d'exemple ;
- ce document : les parties entre marqueurs `<!-- debut:... -->` sont générées.

`python scripts/check_agent_contract.py` compare les deux côtés (énumérations, limites, noms de
champs, version), valide les exemples et vérifie que ce document est à jour ;
`tests/test_agent_contract.py` l'appelle. Après un changement de `schemas.py` :
`python scripts/check_agent_contract.py --write`. Tout changement du contrat passe par
l'orchestrateur : un lot ne modifie ni `schemas.py` ni `agentTypes.ts` de lui-même.

## Conventions

- Année : première année civile de l'année scolaire. `2023` signifie 2023/24, `2024` est l'année
  de la prévision (2024/25). L'interface affiche toujours « 2023/24 ».
- `pcode` : motif `^(R13_)?BF\d{2,6}$` (préfixe `R13_` pour les 13 anciennes régions).
- Indicateur : motif `^[a-z][a-z0-9_]{1,63}$` ; son existence dans `dim_indicator` est vérifiée
  à l'exécution, comme l'existence d'un pcode et la disponibilité d'une année.
- Chaque modèle refuse les champs inconnus : un appel d'outil avec un argument inventé est
  `invalid`.
- Libellés et titres : une ligne, 120 caractères au plus, sans caractère de contrôle.
- Nombres affichés : format français (virgule décimale, espace insécable avant `%`), produits par
  `web/src/lib/format.ts` ; le serveur envoie des nombres JSON bruts.

## Points d'entrée

| Méthode | Chemin | Corps | Réponse |
|---|---|---|---|
| POST | `/agent/chat` | `ChatRequest` | `text/event-stream` (événements ci-dessous) |
| GET | `/agent/status` | | `AgentStatus` : mode (`llm` ou `guide`), fournisseurs configurés (jamais la clé), service de traduction joignable |
| POST | `/agent/translate` | `TranslateRequest` (600 caractères au plus) | `TranslateResponse` : `text_mos`, `source` (`service`, `precomputed`, `none`), `mention` « traduction automatique, non relue » |

`/agent/chat` répond avec `Cache-Control: no-cache` et `X-Accel-Buffering: no`, sans compression
gzip (Starlette exclut `text/event-stream`).

### Requête

`ChatRequest` : `session_id` (8 à 64 caractères `[A-Za-z0-9_-]`), `lang` (`fr` par défaut ou
`mos`), `messages` (1 à 8 derniers messages, le dernier vient de l'utilisateur), `context` :

| Champ | Sens |
|---|---|
| `ind`, `level`, `year`, `unit` | vue courante de la carte |
| `sel` | unités surlignées (60 au plus) |
| `sel_label` | libellé de la surbrillance |
| `onglet` | onglet actif de la barre droite |

Avec `lang=mos`, l'assistant répond en français ; la traduction passe par `translate_moore` ou
`/agent/translate`, jamais par le modèle de langage.

### Événements

Trame SSE : une ligne `event: <nom>`, une ligne `data: <json>` (le JSON répète `event`), une ligne
vide. Le commentaire `: ping` arrive toutes les 15 s pendant les attentes.

Ordre garanti :

1. `meta` en premier, une fois ;
2. pour chaque outil, `tool_start` puis `tool_end` (même `id`) ; les événements `ui`, `chart`,
   `report` et `audio` d'un outil arrivent entre les deux ;
3. `delta` porte le texte de la réponse, par morceaux ;
4. `citations` et `check` après le texte ;
5. `error` éventuel, puis `done` en dernier, toujours.

<!-- debut:evenements -->
| Événement | Champs |
|---|---|
| `meta` | `session_id`, `mode`, `provider?`, `model?`, `lang?`, `contract?` |
| `delta` | `text` |
| `tool_start` | `id`, `name`, `label_fr`, `args?` |
| `tool_end` | `id`, `name`, `ok`, `duration_ms`, `summary_fr?` |
| `ui` | `action` |
| `chart` | `chart` |
| `report` | `report` |
| `audio` | `audio` |
| `citations` | `citations` |
| `check` | `status`, `unverified?` |
| `error` | `code`, `message`, `retry_after?` |
| `done` | `reason` |
<!-- fin:evenements -->

`check` : `ok` quand chaque nombre de la réponse se retrouve dans les sorties d'outils du tour ;
`retry` quand des nombres manquent et qu'une relance suit ; `unverified` quand ils manquent encore
après la relance (le front les souligne « non vérifié »).

Codes d'erreur : `no_key` (aucun fournisseur configuré, mode guidé), `quota` (quota du fournisseur
ou plafond du service, `retry_after` en secondes si connu), `timeout`, `provider` (fournisseur en
panne après bascule), `invalid` (requête ou appel d'outil refusé par le schéma).

## Outils

Trois natures : `data` (lecture seule, résultat renvoyé au modèle avec `sources[]`), `ui` (validé
puis émis en événement `ui`, le modèle reçoit `{ok, applied}`), `output` (construit un graphique,
un rapport, un audio ou une traduction ; les valeurs viennent du serveur). Aucun SQL libre, aucune
lecture de fichier, aucune requête web. `tool_definitions()` de `schemas.py` donne la liste au
format OpenAI (références JSON Schema déjà résolues).

<!-- debut:outils -->
| Outil | Nature | Libellé de la trace | Arguments (`?` : facultatif) |
|---|---|---|---|
| `find_units` | data | Recherche d'unités | `query`, `level?`, `limit?` |
| `unit_profile` | data | Profil d'une unité | `pcode`, `inds?` |
| `rank_units` | data | Classement | `ind`, `level?`, `year?`, `order?`, `n?`, `parent?` |
| `compare_units` | data | Comparaison | `pcodes`, `inds`, `year?` |
| `screen_units` | data | Filtre multicritère | `filtre`, `parent?` |
| `forecast` | data | Prévision 2024/25 | `pcodes?`, `level?` |
| `search_docs` | data | Recherche dans la méthode | `query`, `k?` |
| `ui_set_view` | ui | Changement de vue | `ind?`, `level?`, `year?`, `unit?` |
| `ui_highlight` | ui | Surbrillance sur la carte | `pcodes`, `mode?`, `label?`, `recadrer?` |
| `ui_select_unit` | ui | Sélection d'une unité | `pcode` |
| `ui_set_filter` | ui | Filtre sur la carte | `filtre` |
| `ui_add_to_basket` | ui | Ajout à la sélection | `pcodes` |
| `ui_clear` | ui | Effacement | `cible?` |
| `make_chart` | output | Graphique | `kind`, `ind`, `pcodes`, `year_from?`, `year_to?`, `title?` |
| `make_report` | output | Rapport | `pcodes`, `inds`, `title?` |
| `moore_audio` | output | Audio en mooré | `pcode` |
| `translate_moore` | output | Traduction en mooré | `text` |
<!-- fin:outils -->

Correspondance outil `ui_*` et action : `ui_set_view` donne `set_view`, `ui_highlight` donne
`highlight`, et ainsi de suite (`UI_TOOL_ACTION`).

### Spécifications émises

- `ChartSpec` : `kind` (`line`, `bar`, `range`), `title`, `unit`, `series` (1 à 20, 4 au plus pour
  une courbe ou une plage), chaque série `{pcode, name, points}` et chaque point
  `{year, value, lo, hi, kind, signale}`. `signale` marque une valeur portant une note (écrêtée à 0,
  exceptionnelle) : point creux. `source` toujours affichée sous le graphique.
- `ReportSpec` : `title`, `href`, `pcodes` (1 à 4), `inds` (1 à 8). `href` vaut
  `/rapport?u=<pcodes>&i=<indicateurs>[&t=<titre>]`, listes séparées par des virgules, titre encodé
  (`report_href()` côté Python, `parseReportParams()` côté TypeScript). La page `/rapport` refait
  toutes ses requêtes à l'API.
- `AudioSpec` : fichier précalculé `/audio/<fichier>`, suivi de `?v=<version>` (change quand le
  fichier est régénéré, pour qu'aucun navigateur ne rejoue l'ancien enregistrement) ;
  `voix_synthese` et `traduction_auto` valent toujours `true` et le front affiche « Voix de
  synthèse » et « Traduction automatique, non relue ».
- `Citation` : `id`, `title`, `href` (lien interne, par exemple `/methode#modele-fiabilite`), `excerpt`
  facultatif.

## Filtre multicritère

`FilterSpec` : `criteres` (8 au plus, chacun `{indicateur, op, seuil, annee}`, `op` valant `>=`
ou `<=`) et `preset` (`vigilance`, `priorite` ou `null`). Un filtre vide est refusé. Les mêmes
règles valent pour `web/src/lib/screen.ts` (front) et l'outil `screen_units` (serveur) ; elles sont
écrites dans `docs/agent-contract-cases.json` (clé `screen.regles`) avec une table synthétique et
cinq cas attendus que les deux côtés doivent passer. `tests/test_agent_contract.py` les vérifie
contre une implémentation de référence.

Résumé : un critère échoué exclut la province ; sinon un critère manquant la rend « non
évaluable » (valeur absente ou signalée, sans repli sur une autre année) ; `annee` nulle lit la
plus récente année observée ; les écoles fermées se lisent en t-1 ; vigilance : prévision au moins
10 % ; priorité : prévision au moins 20 %, ou au moins 10 % avec une hausse observée de Y-3 à Y-1.
Les presets portent toujours la mention « à vérifier sur le terrain ».

## Bus de carte (`web/src/lib/mapBus.ts`)

Un seul store, compatible `useSyncExternalStore`, sans dépendance à Leaflet. Les clics, les outils
de décision et l'assistant passent par `mapBus.apply(action)`.

| Champ d'état | Sens |
|---|---|
| `highlighted`, `highlightLabel`, `highlightFit` | surbrillance (60 au plus), son libellé, recadrage demandé |
| `basket` | panier de comparaison (4 au plus) |
| `filter` | `FilterSpec` actif ou `null` |
| `onglet` | `classement` (défaut), `unite`, `selection`, `assistant` |
| `outil` | `filtre`, `comparer`, `matrice`, `simuler` ou `null` |
| `pendingView` | changement de vue demandé (`ind`, `level`, `year`, `unit`), appliqué puis vidé par l'atlas avec `consumeView()` |
| `hover` | unité survolée dans un graphique ou la matrice (`setHover`), synchronisée avec la carte |
| `canUndo`, `rev` | annulation possible ; compteur incrémenté à chaque changement |

Actions : les six `UiAction` du contrat, plus quatre actions locales (`set_onglet`, `set_outil`,
`toggle_basket`, `remove_from_basket`). `apply` renvoie `{changed, truncated}` : `truncated` signale
un plafond atteint (60 surlignées, 4 au panier).

- `highlight` en `replace` remplace la liste et le libellé ; en `add`, la complète sans doublon et
  garde l'ancien libellé si aucun n'est donné.
- `set_view` et `select_unit` ne touchent pas la vue : ils remplissent `pendingView`. La vue
  (indicateur, niveau, année, unité) reste la propriété de l'atlas.
- `undo()` restaure la surbrillance, le panier et le filtre d'avant la dernière action annulable
  (pile de 20). Les changements d'onglet, d'outil, de vue et de survol ne s'annulent pas. Une action
  sans effet n'entre pas dans la pile.

URL : `toQuery`, `fromQuery`, `writeQuery` (garde les autres paramètres), `formatQuery` (virgules et
deux-points lisibles). `useMapUrlSync()` lit l'URL une fois puis la tient à jour par
`history.replaceState` ; la coquille le monte une seule fois par page.

| Paramètre | Exemple |
|---|---|
| `sel` | `sel=BF5401,BF6403` |
| `sel_label` | `sel_label=Provinces%20du%20nord` |
| `panier` | `panier=BF5401,BF5902` |
| `filtre` | `filtre=priorite,abandon_primaire:2024:ge:10,redoublement_primaire::le:5` (preset, puis `indicateur:annee:op:seuil` avec `op` valant `ge` ou `le`, année vide = dernière observée) |
| `onglet` | `onglet=assistant` (absent pour `classement`) |
| `outil` | `outil=filtre` |

Les valeurs invalides lues dans l'URL sont ignorées.

## Internationalisation (`web/src/lib/i18n.tsx`)

- `LangProvider` tient `<html lang>` à jour ; `useLang()` donne `{lang, setLang}` ; `useT(ns)` donne
  `t(clé, variables)`, `t.attrs(clé)` (`lang="mos"` et `title` = texte français quand le texte est
  en mooré) et `t.get(clé)`.
- Langue : paramètre d'URL `lang`, sinon `localStorage` (`atlas.lang`, lecture protégée), sinon
  `fr`. `setLang` écrit les deux.
- Messages plats par espace de noms, un fichier par lot : `web/src/messages/fr/common.json` (socle),
  `shell.json` (coquille), `atlas.json`, `decision.json`, `assistant.json`. Les fichiers existent
  vides dès le socle ; chaque lot remplit le sien.
- Variables `{nom}` ; pluriel par `clé_one` et `clé_other` selon `count` (règle française : 0 et 1
  au singulier). Les nombres arrivent déjà formatés.
- Repli clé par clé sur le français ; une clé absente partout s'affiche telle quelle (avertissement
  en développement).
- Mooré : `web/src/messages/mos/*.json`, générés par le lot mooré. Branchement dans
  `web/src/messages/catalog.ts` (objet `MOS`) pendant la fenêtre d'intégration.
- Un test vitest vérifie que toute clé passée à un traducteur `useT("ns")` existe en français, et
  que les messages ne contiennent ni tiret long ni caractère invisible.

## Jetons CSS ajoutés par le socle

`--rail-w` (56 px), `--nav-w` (288 px), `--aside-w` (400 px), `--hatch` (hachures « pas de
donnée », identiques à celles de la carte), `--dim-opacity` (0,35, zones estompées),
`--z-overlay` (1100, surcouches au-dessus de la carte). Classes `.skip-link`, `.badge-estime`,
`.badge-mt`, et `.visually-hidden` corrigée.

## Exemple de flux complet

Valeurs tirées de l'entrepôt (Loroum, BF5401), arrondies à deux décimales pour la lecture ; les
durées sont indicatives. Le même flux, en JSON (`exemple_flux` de
`docs/agent-contract-cases.json`), est rejoué par le faux client du front (`agent=fake`).

<!-- debut:exemple -->
Requête `POST /agent/chat` :

```json
{
  "session_id": "exemple-0001",
  "lang": "fr",
  "messages": [
    {
      "role": "user",
      "content": "Que retenir pour Loroum en 2024/25\u00a0?"
    }
  ],
  "context": {
    "ind": "abandon_primaire",
    "level": "province",
    "year": 2024,
    "unit": "BF5401",
    "sel": [],
    "sel_label": null,
    "onglet": "assistant"
  }
}
```

Réponse (`text/event-stream`), un commentaire `: ping` peut s'intercaler toutes les 15 s :

```text
event: meta
data: {"event":"meta","session_id":"exemple-0001","mode":"llm","provider":"groq","model":null,"lang":"fr","contract":"1.0.0"}

event: tool_start
data: {"event":"tool_start","id":"t1","name":"unit_profile","label_fr":"Profil d'une unité","args":{"pcode":"BF5401","inds":[]}}

event: tool_end
data: {"event":"tool_end","id":"t1","name":"unit_profile","ok":true,"duration_ms":38,"summary_fr":"Loroum, province de Yaadga\u00a0: série 2016/17 à 2023/24 et prévision 2024/25"}

event: tool_start
data: {"event":"tool_start","id":"t2","name":"ui_highlight","label_fr":"Surbrillance sur la carte","args":{"pcodes":["BF5401"],"label":"Loroum"}}

event: ui
data: {"event":"ui","action":{"pcodes":["BF5401"],"mode":"replace","label":"Loroum","recadrer":true,"type":"highlight"}}

event: tool_end
data: {"event":"tool_end","id":"t2","name":"ui_highlight","ok":true,"duration_ms":2,"summary_fr":"1 province surlignée"}

event: tool_start
data: {"event":"tool_start","id":"t3","name":"make_chart","label_fr":"Graphique","args":{"kind":"line","ind":"abandon_primaire","pcodes":["BF5401"]}}

event: chart
data: {"event":"chart","chart":{"kind":"line","title":"Taux d'abandon au primaire, Loroum","unit":"%","series":[{"pcode":"BF5401","name":"Loroum","points":[{"year":2016,"value":13.08,"lo":null,"hi":null,"kind":"observed","signale":false},{"year":2017,"value":39.39,"lo":null,"hi":null,"kind":"observed","signale":false},{"year":2018,"value":23.79,"lo":null,"hi":null,"kind":"observed","signale":false},{"year":2019,"value":31.99,"lo":null,"hi":null,"kind":"observed","signale":false},{"year":2020,"value":97.6,"lo":null,"hi":null,"kind":"observed","signale":true},{"year":2021,"value":0.0,"lo":null,"hi":null,"kind":"observed","signale":true},{"year":2022,"value":0.69,"lo":null,"hi":null,"kind":"observed","signale":false},{"year":2023,"value":34.34,"lo":null,"hi":null,"kind":"observed","signale":false},{"year":2024,"value":27.89,"lo":6.31,"hi":79.38,"kind":"forecast","signale":false}]}],"source":"DGESS, annuaires statistiques du primaire 2017/18 à 2024/25"}}

event: tool_end
data: {"event":"tool_end","id":"t3","name":"make_chart","ok":true,"duration_ms":21,"summary_fr":"Courbe de 9 points"}

event: delta
data: {"event":"delta","text":"Loroum (Yaadga)\u00a0: taux d'abandon prévu de 27,9\u00a0% en 2024/25, classe «\u00a0très élevé\u00a0», "}

event: delta
data: {"event":"delta","text":"2e sur 47 provinces. L'intervalle à 80\u00a0% va de 6,3 à 79,4\u00a0%. "}

event: delta
data: {"event":"delta","text":"Les valeurs de 2020/21 et 2021/22 sont signalées (écoles fermées, taux écrêté à 0) et se lisent avec prudence."}

event: citations
data: {"event":"citations","citations":[{"id":"methode:modele","title":"Le modèle de prévision","href":"/methode#modele-fiabilite","excerpt":null},{"id":"methode:ecretage","title":"Écrêtage à 0 et taux recalculé","href":"/methode#ecretage","excerpt":null}]}

event: check
data: {"event":"check","status":"ok","unverified":[]}

event: done
data: {"event":"done","reason":"end"}
```

Flux en erreur (quota atteint) :

```text
event: meta
data: {"event":"meta","session_id":"exemple-0002","mode":"llm","provider":"groq","model":null,"lang":"fr","contract":"1.0.0"}

event: error
data: {"event":"error","code":"quota","message":"Limite d'utilisation atteinte. Réessayez plus tard ou utilisez le mode guidé.","retry_after":30}

event: done
data: {"event":"done","reason":"error"}
```
<!-- fin:exemple -->

## Énumérations et limites

<!-- debut:enums -->
| Nom (TS) | Valeurs |
|---|---|
| `LANGS` | `fr`, `mos` |
| `LEVELS` | `region`, `region13`, `province`, `commune` |
| `ONGLETS` | `classement`, `unite`, `selection`, `assistant` |
| `OUTILS` | `filtre`, `comparer`, `matrice`, `simuler` |
| `ROLES` | `user`, `assistant` |
| `KINDS` | `observed`, `forecast` |
| `FILTER_OPS` | `>=`, `<=` |
| `FILTER_PRESETS` | `vigilance`, `priorite` |
| `HIGHLIGHT_MODES` | `replace`, `add` |
| `CLEAR_TARGETS` | `highlight`, `filter`, `basket`, `all` |
| `CHART_KINDS` | `line`, `bar`, `range` |
| `SORT_ORDERS` | `desc`, `asc` |
| `AGENT_MODES` | `llm`, `guide` |
| `PROVIDER_NAMES` | `free`, `groq`, `gemini`, `anthropic` |
| `CHECK_STATUSES` | `ok`, `retry`, `unverified` |
| `DONE_REASONS` | `end`, `tool_limit`, `timeout`, `error` |
| `TRANSLATE_SOURCES` | `service`, `precomputed`, `none` |
| `ERROR_CODES` | `no_key`, `quota`, `timeout`, `provider`, `invalid` |
| `UI_ACTION_TYPES` | `set_view`, `highlight`, `select_unit`, `set_filter`, `add_to_basket`, `clear` |
| `EVENT_NAMES` | `meta`, `delta`, `tool_start`, `tool_end`, `ui`, `chart`, `report`, `audio`, `citations`, `check`, `error`, `done` |
| `TOOL_NAMES` | `find_units`, `unit_profile`, `rank_units`, `compare_units`, `screen_units`, `forecast`, `search_docs`, `ui_set_view`, `ui_highlight`, `ui_select_unit`, `ui_set_filter`, `ui_add_to_basket`, `ui_clear`, `make_chart`, `make_report`, `moore_audio`, `translate_moore` |

| Limite | Valeur |
|---|---|
| `messages` | 8 |
| `message_chars` | 4000 |
| `sel` | 60 |
| `basket` | 4 |
| `criteria` | 8 |
| `label_chars` | 120 |
| `translate_chars` | 600 |
| `chart_series` | 20 |
| `chart_points` | 20 |
| `report_units` | 4 |
| `report_inds` | 8 |
| `citations` | 8 |
| `undo` | 20 |
| `tool_rounds` | 5 |
<!-- fin:enums -->

## JSON Schema

<!-- debut:schema -->
<details>
<summary>JSON Schema complet (généré)</summary>

```json
{
  "ChatRequest": {"$defs":{"ChatContext":{"additionalProperties":false,"description":"What the user sees: current view, highlighted units and their label, active tab.","properties":{"ind":{"anyOf":[{"pattern":"^[a-z][a-z0-9_]{1,63}$","type":"string"},{"type":"null"}],"default":null,"title":"Ind"},"level":{"anyOf":[{"enum":["region","region13","province","commune"],"type":"string"},{"type":"null"}],"default":null,"title":"Level"},"year":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Year"},"unit":{"anyOf":[{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},{"type":"null"}],"default":null,"title":"Unit"},"sel":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":60,"title":"Sel","type":"array"},"sel_label":{"anyOf":[{"maxLength":120,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","type":"string"},{"type":"null"}],"default":null,"title":"Sel Label"},"onglet":{"anyOf":[{"enum":["classement","unite","selection","assistant"],"type":"string"},{"type":"null"}],"default":null,"title":"Onglet"}},"title":"ChatContext","type":"object"},"ChatMessage":{"additionalProperties":false,"properties":{"role":{"enum":["user","assistant"],"title":"Role","type":"string"},"content":{"maxLength":4000,"minLength":1,"title":"Content","type":"string"}},"required":["role","content"],"title":"ChatMessage","type":"object"}},"additionalProperties":false,"properties":{"session_id":{"pattern":"^[A-Za-z0-9_-]{8,64}$","title":"Session Id","type":"string"},"lang":{"default":"fr","enum":["fr","mos"],"title":"Lang","type":"string"},"messages":{"items":{"$ref":"#/$defs/ChatMessage"},"maxItems":8,"minItems":1,"title":"Messages","type":"array"},"context":{"$ref":"#/$defs/ChatContext"}},"required":["session_id","messages"],"title":"ChatRequest","type":"object"},
  "UiAction": {"$defs":{"Critere":{"additionalProperties":false,"description":"One criterion: value of `indicateur` at `annee` compared to `seuil`.\n\n`annee` null means the latest observed year. For an indicator whose id starts with\n`ecoles_fermees`, year A reads the value of A-1, the latest known at the start of A.","properties":{"indicateur":{"pattern":"^[a-z][a-z0-9_]{1,63}$","title":"Indicateur","type":"string"},"op":{"enum":[">=","<="],"title":"Op","type":"string"},"seuil":{"title":"Seuil","type":"number"},"annee":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Annee"}},"required":["indicateur","op","seuil"],"title":"Critere","type":"object"},"FilterSpec":{"additionalProperties":false,"description":"Multi-criteria filter over provinces: every criterion and the preset must hold (AND).","properties":{"criteres":{"items":{"$ref":"#/$defs/Critere"},"maxItems":8,"title":"Criteres","type":"array"},"preset":{"anyOf":[{"enum":["vigilance","priorite"],"type":"string"},{"type":"null"}],"default":null,"title":"Preset"}},"title":"FilterSpec","type":"object"},"UiAddToBasket":{"additionalProperties":false,"properties":{"pcodes":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":4,"minItems":1,"title":"Pcodes","type":"array"},"type":{"const":"add_to_basket","default":"add_to_basket","title":"Type","type":"string"}},"required":["pcodes"],"title":"UiAddToBasket","type":"object"},"UiClear":{"additionalProperties":false,"properties":{"cible":{"default":"all","enum":["highlight","filter","basket","all"],"title":"Cible","type":"string"},"type":{"const":"clear","default":"clear","title":"Type","type":"string"}},"title":"UiClear","type":"object"},"UiHighlight":{"additionalProperties":false,"properties":{"pcodes":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":60,"minItems":1,"title":"Pcodes","type":"array"},"mode":{"default":"replace","enum":["replace","add"],"title":"Mode","type":"string"},"label":{"anyOf":[{"maxLength":120,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","type":"string"},{"type":"null"}],"default":null,"title":"Label"},"recadrer":{"default":true,"title":"Recadrer","type":"boolean"},"type":{"const":"highlight","default":"highlight","title":"Type","type":"string"}},"required":["pcodes"],"title":"UiHighlight","type":"object"},"UiSelectUnit":{"additionalProperties":false,"properties":{"pcode":{"pattern":"^(R13_)?BF\\d{2,6}$","title":"Pcode","type":"string"},"type":{"const":"select_unit","default":"select_unit","title":"Type","type":"string"}},"required":["pcode"],"title":"UiSelectUnit","type":"object"},"UiSetFilter":{"additionalProperties":false,"properties":{"filtre":{"anyOf":[{"$ref":"#/$defs/FilterSpec"},{"type":"null"}]},"type":{"const":"set_filter","default":"set_filter","title":"Type","type":"string"}},"required":["filtre"],"title":"UiSetFilter","type":"object"},"UiSetView":{"additionalProperties":false,"properties":{"ind":{"anyOf":[{"pattern":"^[a-z][a-z0-9_]{1,63}$","type":"string"},{"type":"null"}],"default":null,"title":"Ind"},"level":{"anyOf":[{"enum":["region","region13","province","commune"],"type":"string"},{"type":"null"}],"default":null,"title":"Level"},"year":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Year"},"unit":{"anyOf":[{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},{"type":"null"}],"default":null,"title":"Unit"},"type":{"const":"set_view","default":"set_view","title":"Type","type":"string"}},"title":"UiSetView","type":"object"}},"discriminator":{"mapping":{"add_to_basket":"#/$defs/UiAddToBasket","clear":"#/$defs/UiClear","highlight":"#/$defs/UiHighlight","select_unit":"#/$defs/UiSelectUnit","set_filter":"#/$defs/UiSetFilter","set_view":"#/$defs/UiSetView"},"propertyName":"type"},"oneOf":[{"$ref":"#/$defs/UiSetView"},{"$ref":"#/$defs/UiHighlight"},{"$ref":"#/$defs/UiSelectUnit"},{"$ref":"#/$defs/UiSetFilter"},{"$ref":"#/$defs/UiAddToBasket"},{"$ref":"#/$defs/UiClear"}]},
  "AgentEvent": {"$defs":{"AudioSpec":{"additionalProperties":false,"description":"Precomputed audio summary in Mooré: synthetic voice over a machine translation.","properties":{"pcode":{"pattern":"^(R13_)?BF\\d{2,6}$","title":"Pcode","type":"string"},"url":{"pattern":"^/audio/[A-Za-z0-9_.-]+(\\?v=[0-9a-f]{8,64})?$","title":"Url","type":"string"},"lang":{"const":"mos","default":"mos","title":"Lang","type":"string"},"text_fr":{"anyOf":[{"type":"string"},{"type":"null"}],"default":null,"title":"Text Fr"},"text_mos":{"anyOf":[{"type":"string"},{"type":"null"}],"default":null,"title":"Text Mos"},"voix_synthese":{"const":true,"default":true,"title":"Voix Synthese","type":"boolean"},"traduction_auto":{"const":true,"default":true,"title":"Traduction Auto","type":"boolean"}},"required":["pcode","url"],"title":"AudioSpec","type":"object"},"ChartPoint":{"additionalProperties":false,"properties":{"year":{"maximum":2100,"minimum":2000,"title":"Year","type":"integer"},"value":{"anyOf":[{"type":"number"},{"type":"null"}],"title":"Value"},"lo":{"anyOf":[{"type":"number"},{"type":"null"}],"default":null,"title":"Lo"},"hi":{"anyOf":[{"type":"number"},{"type":"null"}],"default":null,"title":"Hi"},"kind":{"enum":["observed","forecast"],"title":"Kind","type":"string"},"signale":{"default":false,"title":"Signale","type":"boolean"}},"required":["year","value","kind"],"title":"ChartPoint","type":"object"},"ChartSeries":{"additionalProperties":false,"properties":{"pcode":{"pattern":"^(R13_)?BF\\d{2,6}$","title":"Pcode","type":"string"},"name":{"maxLength":120,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","title":"Name","type":"string"},"points":{"items":{"$ref":"#/$defs/ChartPoint"},"maxItems":20,"minItems":1,"title":"Points","type":"array"}},"required":["pcode","name","points"],"title":"ChartSeries","type":"object"},"ChartSpec":{"additionalProperties":false,"description":"Chart drawn by the front. Every value comes from the server, never from the model.","properties":{"kind":{"enum":["line","bar","range"],"title":"Kind","type":"string"},"title":{"maxLength":120,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","title":"Title","type":"string"},"unit":{"maxLength":20,"pattern":"^[^\\x00-\\x1f\\x7f]*$","title":"Unit","type":"string"},"series":{"items":{"$ref":"#/$defs/ChartSeries"},"maxItems":20,"minItems":1,"title":"Series","type":"array"},"source":{"maxLength":200,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","title":"Source","type":"string"}},"required":["kind","title","unit","series","source"],"title":"ChartSpec","type":"object"},"Citation":{"additionalProperties":false,"properties":{"id":{"maxLength":40,"minLength":1,"pattern":"^[a-z0-9_:-]+$","title":"Id","type":"string"},"title":{"maxLength":120,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","title":"Title","type":"string"},"href":{"maxLength":200,"pattern":"^/[A-Za-z0-9/_#.?=&%,:-]*$","title":"Href","type":"string"},"excerpt":{"anyOf":[{"maxLength":300,"type":"string"},{"type":"null"}],"default":null,"title":"Excerpt"}},"required":["id","title","href"],"title":"Citation","type":"object"},"Critere":{"additionalProperties":false,"description":"One criterion: value of `indicateur` at `annee` compared to `seuil`.\n\n`annee` null means the latest observed year. For an indicator whose id starts with\n`ecoles_fermees`, year A reads the value of A-1, the latest known at the start of A.","properties":{"indicateur":{"pattern":"^[a-z][a-z0-9_]{1,63}$","title":"Indicateur","type":"string"},"op":{"enum":[">=","<="],"title":"Op","type":"string"},"seuil":{"title":"Seuil","type":"number"},"annee":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Annee"}},"required":["indicateur","op","seuil"],"title":"Critere","type":"object"},"EvAudio":{"additionalProperties":false,"properties":{"event":{"const":"audio","default":"audio","title":"Event","type":"string"},"audio":{"$ref":"#/$defs/AudioSpec"}},"required":["audio"],"title":"EvAudio","type":"object"},"EvChart":{"additionalProperties":false,"properties":{"event":{"const":"chart","default":"chart","title":"Event","type":"string"},"chart":{"$ref":"#/$defs/ChartSpec"}},"required":["chart"],"title":"EvChart","type":"object"},"EvCheck":{"additionalProperties":false,"description":"`retry`: numbers not found in the tool outputs, one new attempt follows; `unverified`:\nstill not found after it, the front underlines them.","properties":{"event":{"const":"check","default":"check","title":"Event","type":"string"},"status":{"enum":["ok","retry","unverified"],"title":"Status","type":"string"},"unverified":{"items":{"type":"string"},"maxItems":20,"title":"Unverified","type":"array"}},"required":["status"],"title":"EvCheck","type":"object"},"EvCitations":{"additionalProperties":false,"properties":{"event":{"const":"citations","default":"citations","title":"Event","type":"string"},"citations":{"items":{"$ref":"#/$defs/Citation"},"maxItems":8,"title":"Citations","type":"array"}},"required":["citations"],"title":"EvCitations","type":"object"},"EvDelta":{"additionalProperties":false,"properties":{"event":{"const":"delta","default":"delta","title":"Event","type":"string"},"text":{"title":"Text","type":"string"}},"required":["text"],"title":"EvDelta","type":"object"},"EvDone":{"additionalProperties":false,"properties":{"event":{"const":"done","default":"done","title":"Event","type":"string"},"reason":{"enum":["end","tool_limit","timeout","error"],"title":"Reason","type":"string"}},"required":["reason"],"title":"EvDone","type":"object"},"EvError":{"additionalProperties":false,"properties":{"event":{"const":"error","default":"error","title":"Event","type":"string"},"code":{"enum":["no_key","quota","timeout","provider","invalid"],"title":"Code","type":"string"},"message":{"title":"Message","type":"string"},"retry_after":{"anyOf":[{"minimum":0,"type":"integer"},{"type":"null"}],"default":null,"title":"Retry After"}},"required":["code","message"],"title":"EvError","type":"object"},"EvMeta":{"additionalProperties":false,"properties":{"event":{"const":"meta","default":"meta","title":"Event","type":"string"},"session_id":{"pattern":"^[A-Za-z0-9_-]{8,64}$","title":"Session Id","type":"string"},"mode":{"enum":["llm","guide"],"title":"Mode","type":"string"},"provider":{"anyOf":[{"enum":["free","groq","gemini","anthropic"],"type":"string"},{"type":"null"}],"default":null,"title":"Provider"},"model":{"anyOf":[{"type":"string"},{"type":"null"}],"default":null,"title":"Model"},"lang":{"default":"fr","enum":["fr","mos"],"title":"Lang","type":"string"},"contract":{"default":"1.0.0","title":"Contract","type":"string"}},"required":["session_id","mode"],"title":"EvMeta","type":"object"},"EvReport":{"additionalProperties":false,"properties":{"event":{"const":"report","default":"report","title":"Event","type":"string"},"report":{"$ref":"#/$defs/ReportSpec"}},"required":["report"],"title":"EvReport","type":"object"},"EvToolEnd":{"additionalProperties":false,"properties":{"event":{"const":"tool_end","default":"tool_end","title":"Event","type":"string"},"id":{"maxLength":64,"minLength":1,"title":"Id","type":"string"},"name":{"enum":["find_units","unit_profile","rank_units","compare_units","screen_units","forecast","search_docs","ui_set_view","ui_highlight","ui_select_unit","ui_set_filter","ui_add_to_basket","ui_clear","make_chart","make_report","moore_audio","translate_moore"],"title":"Name","type":"string"},"ok":{"title":"Ok","type":"boolean"},"duration_ms":{"minimum":0,"title":"Duration Ms","type":"integer"},"summary_fr":{"anyOf":[{"maxLength":200,"type":"string"},{"type":"null"}],"default":null,"title":"Summary Fr"}},"required":["id","name","ok","duration_ms"],"title":"EvToolEnd","type":"object"},"EvToolStart":{"additionalProperties":false,"properties":{"event":{"const":"tool_start","default":"tool_start","title":"Event","type":"string"},"id":{"maxLength":64,"minLength":1,"title":"Id","type":"string"},"name":{"enum":["find_units","unit_profile","rank_units","compare_units","screen_units","forecast","search_docs","ui_set_view","ui_highlight","ui_select_unit","ui_set_filter","ui_add_to_basket","ui_clear","make_chart","make_report","moore_audio","translate_moore"],"title":"Name","type":"string"},"label_fr":{"title":"Label Fr","type":"string"},"args":{"additionalProperties":true,"title":"Args","type":"object"}},"required":["id","name","label_fr"],"title":"EvToolStart","type":"object"},"EvUi":{"additionalProperties":false,"properties":{"event":{"const":"ui","default":"ui","title":"Event","type":"string"},"action":{"discriminator":{"mapping":{"add_to_basket":"#/$defs/UiAddToBasket","clear":"#/$defs/UiClear","highlight":"#/$defs/UiHighlight","select_unit":"#/$defs/UiSelectUnit","set_filter":"#/$defs/UiSetFilter","set_view":"#/$defs/UiSetView"},"propertyName":"type"},"oneOf":[{"$ref":"#/$defs/UiSetView"},{"$ref":"#/$defs/UiHighlight"},{"$ref":"#/$defs/UiSelectUnit"},{"$ref":"#/$defs/UiSetFilter"},{"$ref":"#/$defs/UiAddToBasket"},{"$ref":"#/$defs/UiClear"}],"title":"Action"}},"required":["action"],"title":"EvUi","type":"object"},"FilterSpec":{"additionalProperties":false,"description":"Multi-criteria filter over provinces: every criterion and the preset must hold (AND).","properties":{"criteres":{"items":{"$ref":"#/$defs/Critere"},"maxItems":8,"title":"Criteres","type":"array"},"preset":{"anyOf":[{"enum":["vigilance","priorite"],"type":"string"},{"type":"null"}],"default":null,"title":"Preset"}},"title":"FilterSpec","type":"object"},"ReportSpec":{"additionalProperties":false,"description":"Link to the printable comparison report built by the front from the API.","properties":{"title":{"maxLength":120,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","title":"Title","type":"string"},"href":{"pattern":"^/rapport\\?u=[A-Za-z0-9_,%]+&i=[a-z0-9_,%]+(&t=[^\\s]*)?$","title":"Href","type":"string"},"pcodes":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":4,"minItems":1,"title":"Pcodes","type":"array"},"inds":{"items":{"pattern":"^[a-z][a-z0-9_]{1,63}$","type":"string"},"maxItems":8,"minItems":1,"title":"Inds","type":"array"}},"required":["title","href","pcodes","inds"],"title":"ReportSpec","type":"object"},"UiAddToBasket":{"additionalProperties":false,"properties":{"pcodes":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":4,"minItems":1,"title":"Pcodes","type":"array"},"type":{"const":"add_to_basket","default":"add_to_basket","title":"Type","type":"string"}},"required":["pcodes"],"title":"UiAddToBasket","type":"object"},"UiClear":{"additionalProperties":false,"properties":{"cible":{"default":"all","enum":["highlight","filter","basket","all"],"title":"Cible","type":"string"},"type":{"const":"clear","default":"clear","title":"Type","type":"string"}},"title":"UiClear","type":"object"},"UiHighlight":{"additionalProperties":false,"properties":{"pcodes":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":60,"minItems":1,"title":"Pcodes","type":"array"},"mode":{"default":"replace","enum":["replace","add"],"title":"Mode","type":"string"},"label":{"anyOf":[{"maxLength":120,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","type":"string"},{"type":"null"}],"default":null,"title":"Label"},"recadrer":{"default":true,"title":"Recadrer","type":"boolean"},"type":{"const":"highlight","default":"highlight","title":"Type","type":"string"}},"required":["pcodes"],"title":"UiHighlight","type":"object"},"UiSelectUnit":{"additionalProperties":false,"properties":{"pcode":{"pattern":"^(R13_)?BF\\d{2,6}$","title":"Pcode","type":"string"},"type":{"const":"select_unit","default":"select_unit","title":"Type","type":"string"}},"required":["pcode"],"title":"UiSelectUnit","type":"object"},"UiSetFilter":{"additionalProperties":false,"properties":{"filtre":{"anyOf":[{"$ref":"#/$defs/FilterSpec"},{"type":"null"}]},"type":{"const":"set_filter","default":"set_filter","title":"Type","type":"string"}},"required":["filtre"],"title":"UiSetFilter","type":"object"},"UiSetView":{"additionalProperties":false,"properties":{"ind":{"anyOf":[{"pattern":"^[a-z][a-z0-9_]{1,63}$","type":"string"},{"type":"null"}],"default":null,"title":"Ind"},"level":{"anyOf":[{"enum":["region","region13","province","commune"],"type":"string"},{"type":"null"}],"default":null,"title":"Level"},"year":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Year"},"unit":{"anyOf":[{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},{"type":"null"}],"default":null,"title":"Unit"},"type":{"const":"set_view","default":"set_view","title":"Type","type":"string"}},"title":"UiSetView","type":"object"}},"discriminator":{"mapping":{"audio":"#/$defs/EvAudio","chart":"#/$defs/EvChart","check":"#/$defs/EvCheck","citations":"#/$defs/EvCitations","delta":"#/$defs/EvDelta","done":"#/$defs/EvDone","error":"#/$defs/EvError","meta":"#/$defs/EvMeta","report":"#/$defs/EvReport","tool_end":"#/$defs/EvToolEnd","tool_start":"#/$defs/EvToolStart","ui":"#/$defs/EvUi"},"propertyName":"event"},"oneOf":[{"$ref":"#/$defs/EvMeta"},{"$ref":"#/$defs/EvDelta"},{"$ref":"#/$defs/EvToolStart"},{"$ref":"#/$defs/EvToolEnd"},{"$ref":"#/$defs/EvUi"},{"$ref":"#/$defs/EvChart"},{"$ref":"#/$defs/EvReport"},{"$ref":"#/$defs/EvAudio"},{"$ref":"#/$defs/EvCitations"},{"$ref":"#/$defs/EvCheck"},{"$ref":"#/$defs/EvError"},{"$ref":"#/$defs/EvDone"}]},
  "AgentStatus": {"$defs":{"ProviderStatus":{"additionalProperties":false,"properties":{"name":{"enum":["free","groq","gemini","anthropic"],"title":"Name","type":"string"},"configured":{"title":"Configured","type":"boolean"},"model":{"anyOf":[{"type":"string"},{"type":"null"}],"default":null,"title":"Model"}},"required":["name","configured"],"title":"ProviderStatus","type":"object"}},"additionalProperties":false,"description":"GET /agent/status.","properties":{"mode":{"enum":["llm","guide"],"title":"Mode","type":"string"},"providers":{"items":{"$ref":"#/$defs/ProviderStatus"},"title":"Providers","type":"array"},"translate":{"title":"Translate","type":"boolean"},"contract":{"default":"1.0.0","title":"Contract","type":"string"}},"required":["mode","providers","translate"],"title":"AgentStatus","type":"object"},
  "TranslateRequest": {"additionalProperties":false,"description":"POST /agent/translate.","properties":{"text":{"maxLength":600,"minLength":1,"title":"Text","type":"string"}},"required":["text"],"title":"TranslateRequest","type":"object"},
  "TranslateResponse": {"additionalProperties":false,"properties":{"text_mos":{"anyOf":[{"type":"string"},{"type":"null"}],"title":"Text Mos"},"source":{"enum":["service","precomputed","none"],"title":"Source","type":"string"},"mention":{"const":"traduction automatique, non relue","default":"traduction automatique, non relue","title":"Mention","type":"string"}},"required":["text_mos","source"],"title":"TranslateResponse","type":"object"},
  "tool:find_units": {"additionalProperties":false,"description":"Approximate name search, accents ignored.","properties":{"query":{"maxLength":80,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","title":"Query","type":"string"},"level":{"anyOf":[{"enum":["region","region13","province","commune"],"type":"string"},{"type":"null"}],"default":null,"title":"Level"},"limit":{"default":5,"maximum":10,"minimum":1,"title":"Limit","type":"integer"}},"required":["query"],"title":"FindUnitsArgs","type":"object"},
  "tool:unit_profile": {"additionalProperties":false,"description":"Series, deltas (n.d. when a value carries a note), forecast, class, rank, estimated flag.","properties":{"pcode":{"pattern":"^(R13_)?BF\\d{2,6}$","title":"Pcode","type":"string"},"inds":{"items":{"pattern":"^[a-z][a-z0-9_]{1,63}$","type":"string"},"maxItems":8,"title":"Inds","type":"array"}},"required":["pcode"],"title":"UnitProfileArgs","type":"object"},
  "tool:rank_units": {"additionalProperties":false,"description":"Ranking with n, median and quartiles. `parent` keeps the units of one region.","properties":{"ind":{"pattern":"^[a-z][a-z0-9_]{1,63}$","title":"Ind","type":"string"},"level":{"default":"province","enum":["region","region13","province","commune"],"title":"Level","type":"string"},"year":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Year"},"order":{"default":"desc","enum":["desc","asc"],"title":"Order","type":"string"},"n":{"default":10,"maximum":60,"minimum":1,"title":"N","type":"integer"},"parent":{"anyOf":[{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},{"type":"null"}],"default":null,"title":"Parent"}},"required":["ind"],"title":"RankUnitsArgs","type":"object"},
  "tool:compare_units": {"additionalProperties":false,"properties":{"pcodes":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":4,"minItems":2,"title":"Pcodes","type":"array"},"inds":{"items":{"pattern":"^[a-z][a-z0-9_]{1,63}$","type":"string"},"maxItems":8,"minItems":1,"title":"Inds","type":"array"},"year":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Year"}},"required":["pcodes","inds"],"title":"CompareUnitsArgs","type":"object"},
  "tool:screen_units": {"$defs":{"Critere":{"additionalProperties":false,"description":"One criterion: value of `indicateur` at `annee` compared to `seuil`.\n\n`annee` null means the latest observed year. For an indicator whose id starts with\n`ecoles_fermees`, year A reads the value of A-1, the latest known at the start of A.","properties":{"indicateur":{"pattern":"^[a-z][a-z0-9_]{1,63}$","title":"Indicateur","type":"string"},"op":{"enum":[">=","<="],"title":"Op","type":"string"},"seuil":{"title":"Seuil","type":"number"},"annee":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Annee"}},"required":["indicateur","op","seuil"],"title":"Critere","type":"object"},"FilterSpec":{"additionalProperties":false,"description":"Multi-criteria filter over provinces: every criterion and the preset must hold (AND).","properties":{"criteres":{"items":{"$ref":"#/$defs/Critere"},"maxItems":8,"title":"Criteres","type":"array"},"preset":{"anyOf":[{"enum":["vigilance","priorite"],"type":"string"},{"type":"null"}],"default":null,"title":"Preset"}},"title":"FilterSpec","type":"object"}},"additionalProperties":false,"description":"Same rules as web/src/lib/screen.ts (shared cases in docs/agent-contract-cases.json).","properties":{"filtre":{"$ref":"#/$defs/FilterSpec"},"parent":{"anyOf":[{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},{"type":"null"}],"default":null,"title":"Parent"}},"required":["filtre"],"title":"ScreenUnitsArgs","type":"object"},
  "tool:forecast": {"additionalProperties":false,"description":"Forecast with its 80 % interval, risk class and model quality.","properties":{"pcodes":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":60,"title":"Pcodes","type":"array"},"level":{"default":"province","enum":["province","region"],"title":"Level","type":"string"}},"title":"ForecastArgs","type":"object"},
  "tool:search_docs": {"additionalProperties":false,"properties":{"query":{"maxLength":200,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","title":"Query","type":"string"},"k":{"default":4,"maximum":4,"minimum":1,"title":"K","type":"integer"}},"required":["query"],"title":"SearchDocsArgs","type":"object"},
  "tool:ui_set_view": {"additionalProperties":false,"properties":{"ind":{"anyOf":[{"pattern":"^[a-z][a-z0-9_]{1,63}$","type":"string"},{"type":"null"}],"default":null,"title":"Ind"},"level":{"anyOf":[{"enum":["region","region13","province","commune"],"type":"string"},{"type":"null"}],"default":null,"title":"Level"},"year":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Year"},"unit":{"anyOf":[{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},{"type":"null"}],"default":null,"title":"Unit"}},"title":"UiSetViewArgs","type":"object"},
  "tool:ui_highlight": {"additionalProperties":false,"properties":{"pcodes":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":60,"minItems":1,"title":"Pcodes","type":"array"},"mode":{"default":"replace","enum":["replace","add"],"title":"Mode","type":"string"},"label":{"anyOf":[{"maxLength":120,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","type":"string"},{"type":"null"}],"default":null,"title":"Label"},"recadrer":{"default":true,"title":"Recadrer","type":"boolean"}},"required":["pcodes"],"title":"UiHighlightArgs","type":"object"},
  "tool:ui_select_unit": {"additionalProperties":false,"properties":{"pcode":{"pattern":"^(R13_)?BF\\d{2,6}$","title":"Pcode","type":"string"}},"required":["pcode"],"title":"UiSelectUnitArgs","type":"object"},
  "tool:ui_set_filter": {"$defs":{"Critere":{"additionalProperties":false,"description":"One criterion: value of `indicateur` at `annee` compared to `seuil`.\n\n`annee` null means the latest observed year. For an indicator whose id starts with\n`ecoles_fermees`, year A reads the value of A-1, the latest known at the start of A.","properties":{"indicateur":{"pattern":"^[a-z][a-z0-9_]{1,63}$","title":"Indicateur","type":"string"},"op":{"enum":[">=","<="],"title":"Op","type":"string"},"seuil":{"title":"Seuil","type":"number"},"annee":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Annee"}},"required":["indicateur","op","seuil"],"title":"Critere","type":"object"},"FilterSpec":{"additionalProperties":false,"description":"Multi-criteria filter over provinces: every criterion and the preset must hold (AND).","properties":{"criteres":{"items":{"$ref":"#/$defs/Critere"},"maxItems":8,"title":"Criteres","type":"array"},"preset":{"anyOf":[{"enum":["vigilance","priorite"],"type":"string"},{"type":"null"}],"default":null,"title":"Preset"}},"title":"FilterSpec","type":"object"}},"additionalProperties":false,"properties":{"filtre":{"anyOf":[{"$ref":"#/$defs/FilterSpec"},{"type":"null"}]}},"required":["filtre"],"title":"UiSetFilterArgs","type":"object"},
  "tool:ui_add_to_basket": {"additionalProperties":false,"properties":{"pcodes":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":4,"minItems":1,"title":"Pcodes","type":"array"}},"required":["pcodes"],"title":"UiAddToBasketArgs","type":"object"},
  "tool:ui_clear": {"additionalProperties":false,"properties":{"cible":{"default":"all","enum":["highlight","filter","basket","all"],"title":"Cible","type":"string"}},"title":"UiClearArgs","type":"object"},
  "tool:make_chart": {"additionalProperties":false,"description":"The server fetches the values itself; the model only names what to draw.","properties":{"kind":{"enum":["line","bar","range"],"title":"Kind","type":"string"},"ind":{"pattern":"^[a-z][a-z0-9_]{1,63}$","title":"Ind","type":"string"},"pcodes":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":20,"minItems":1,"title":"Pcodes","type":"array"},"year_from":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Year From"},"year_to":{"anyOf":[{"maximum":2100,"minimum":2000,"type":"integer"},{"type":"null"}],"default":null,"title":"Year To"},"title":{"anyOf":[{"maxLength":120,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","type":"string"},{"type":"null"}],"default":null,"title":"Title"}},"required":["kind","ind","pcodes"],"title":"MakeChartArgs","type":"object"},
  "tool:make_report": {"additionalProperties":false,"properties":{"pcodes":{"items":{"pattern":"^(R13_)?BF\\d{2,6}$","type":"string"},"maxItems":4,"minItems":1,"title":"Pcodes","type":"array"},"inds":{"items":{"pattern":"^[a-z][a-z0-9_]{1,63}$","type":"string"},"maxItems":8,"minItems":1,"title":"Inds","type":"array"},"title":{"anyOf":[{"maxLength":120,"minLength":1,"pattern":"^[^\\x00-\\x1f\\x7f]*$","type":"string"},{"type":"null"}],"default":null,"title":"Title"}},"required":["pcodes","inds"],"title":"MakeReportArgs","type":"object"},
  "tool:moore_audio": {"additionalProperties":false,"properties":{"pcode":{"pattern":"^(R13_)?BF\\d{2,6}$","title":"Pcode","type":"string"}},"required":["pcode"],"title":"MooreAudioArgs","type":"object"},
  "tool:translate_moore": {"additionalProperties":false,"properties":{"text":{"maxLength":600,"minLength":1,"title":"Text","type":"string"}},"required":["text"],"title":"TranslateMooreArgs","type":"object"}
}
```

</details>
<!-- fin:schema -->

## Variables d'environnement du service

| Variable | Rôle |
|---|---|
| `AGENT_PROVIDERS` | fournisseurs dans l'ordre, par défaut `anthropic,gemini,groq` (Claude, puis Gemini et Groq en secours ; un fournisseur sans clé est ignoré) ; `free,groq` pour des essais locaux |
| `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `FREE_LLM_API` | clés, lues côté serveur, jamais écrites dans un journal |
| `ANTHROPIC_MODEL`, `ANTHROPIC_EFFORT` | modèle Claude (`claude-opus-5-5` par défaut) et profondeur de réflexion (`medium` par défaut, `low` ou `high`) ; `ANTHROPIC_BASE_URL` facultative |
| `ANTHROPIC_TIMEOUT_S`, `AGENT_FALLBACK_RESERVE_S` | délai d'une requête à Claude (20 s par défaut), raccourci pour laisser au secours au moins `AGENT_FALLBACK_RESERVE_S` (10 s) avant la fin du délai de la réponse ; un fournisseur qui laisse passer tout son délai est mis à l'écart 2 min |
| `FREE_LLM_BASE_URL`, `FREE_LLM_MODEL` | relais local ; refusé hors de `localhost` et quand `RENDER` ou `ENV=production` est posé |
| `AGENT_GEMINI` | `1` pour autoriser Gemini |
| `AGENT_TRUSTED_HOPS` | mandataires de confiance devant l'API (1 sur Render, 0 en local) ; sans eux, `X-Forwarded-For` est ignoré |
| `AGENT_RATE_BURST`, `AGENT_RATE_PER_MIN` | limites par adresse |
| `ANTHROPIC_DAILY_USD`, `AGENT_DAILY_TOKENS` | plafond journalier par fournisseur : en dollars pour Claude (8 par défaut, coût calculé sur l'usage, lectures de cache comprises à leur prix), en jetons pour chacun des autres (300 000) ; un fournisseur au plafond est sauté, le mode guidé ne répond que si tous le sont |
| `ASSISTANT_CORPUS` (ou `CORPUS_PATH`) | corpus de la recherche documentaire ; absent dans l'image, la recherche renvoie une liste vide |
| `MOORE_MT_URL` | service de traduction mooré des réponses libres (vide : phrases précalculées seulement) |
| `DEPOT_MOTS_INTERDITS` | noms refusés dans les livrables ; sans elle, `export_serving.py` s'arrête |
