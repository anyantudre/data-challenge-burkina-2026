# Modèle de données

Trois diagrammes Mermaid décrivent les tables finales et la façon dont elles sont construites. GitHub les affiche directement ; les versions PNG et SVG sont dans `docs/schemas/mermaid/`. Le détail de chaque colonne est dans [dictionnaire_donnees.md](dictionnaire_donnees.md).


## 1. Schéma en étoile (couche gold)

Dimensions en bleu, faits en jaune, tables servies en vert. La clé stable est l'ancienne province (45) ; le pont `bridge_province_2025` fait le lien avec les 47 provinces de 2025. Lignes pleines : clés ; lignes pointillées : tables dérivées.

```mermaid
---
title: Schéma en étoile de l'entrepôt (couche gold)
config:
  layout: elk
---
erDiagram
    direction LR

    dim_province["dim_province · 45 anciennes provinces"] {
        varchar province_pcode_old PK "clé stable des séries DGESS"
        varchar province_nom
        varchar region13_pcode "région avant 2025"
        varchar region17_pcodes "région(s) 2025"
        bool est_scindee "Soum, Tapoa"
    }
    bridge_province_2025["bridge_province_2025 · 45 → 47"] {
        varchar province_pcode_old FK
        varchar province_pcode "province 2025"
        double poids "part des 5-14 ans"
    }
    dim_annee_scolaire["dim_annee_scolaire"] {
        int annee PK "année de début"
        varchar libelle "2024/25"
        int session_cep
    }
    dim_unit["dim_unit · 17 rég., 47 prov., 351 com., 13 anciennes rég."] {
        varchar pcode PK
        varchar level "region, province, commune, region13"
        varchar name
        varchar former_region_name
    }
    dim_indicator["dim_indicator · 42 indicateurs"] {
        varchar indicator_id PK
        varchar label
        varchar unit
        varchar source
    }

    fct_flux_scolaire["fct_flux_scolaire · taux publiés"] {
        varchar province_pcode_old FK
        int annee FK "annuaire N = transition N-1 → N"
        varchar classe "CP1 … CM2"
        varchar sexe "G, F, T"
        double taux_promotion
        double taux_redoublement
        double taux_abandon "ramené à 0 si négatif"
        double taux_abandon_recalc "reconstitué, signé"
    }
    fct_effectifs["fct_effectifs"] {
        varchar province_pcode_old FK
        int annee FK
        varchar classe
        varchar sexe
        int eleves
        int redoublants
        int enseignants "lignes ENSEMBLE × T"
        int salles
    }
    fct_contexte["fct_contexte"] {
        varchar province_pcode_old FK
        int annee FK
        varchar indicator_id "écoles fermées, PDI, pauvreté"
        double value
    }
    fct_region_dgess["fct_region_dgess · fichier principal"] {
        varchar region_pcode_old "13 régions + national"
        int annee FK
        varchar indicator_id FK
        varchar sexe
        double value
    }
    mart_abandon_province["mart_abandon_province · cible"] {
        varchar province_pcode_old FK
        int annee FK "année des abandons"
        varchar sexe
        double abandon_cycle "CP1-CM1 pondéré"
        double abandon_cycle_recalcule
        double redoublement_cycle
    }
    feat_province_annee["feat_province_annee · table du modèle"] {
        varchar province_pcode_old FK
        int annee FK
        varchar sexe
        double y_abandon "cible de t"
        double abandon_lag1 "t-1"
        double eleves_par_maitre
        double pdi_pour_1000_enfants_5_14
        double ae_pc1 "satellite, ACP"
        varchar split "train, test, predict"
    }
    fct_indicator["fct_indicator · lu par l'API"] {
        varchar pcode FK
        int year FK
        varchar indicator_id FK
        double value
        double lo "intervalle de prévision"
        double hi
        varchar kind "observed, forecast"
    }

    dim_province ||--o{ bridge_province_2025 : "répartie en"
    dim_province ||--o{ fct_flux_scolaire : ""
    dim_province ||--o{ fct_effectifs : ""
    dim_province ||--o{ fct_contexte : ""
    dim_province ||--o{ mart_abandon_province : ""
    dim_province ||--o{ feat_province_annee : ""
    dim_annee_scolaire ||--o{ fct_flux_scolaire : ""
    dim_annee_scolaire ||--o{ fct_region_dgess : ""
    dim_indicator ||--o{ fct_region_dgess : ""
    dim_indicator ||--o{ fct_indicator : ""
    dim_unit ||--o{ fct_indicator : ""
    fct_flux_scolaire ||..o{ mart_abandon_province : "agrégé"
    fct_effectifs ||..o{ mart_abandon_province : "pondère"
    mart_abandon_province ||..o{ feat_province_annee : "cible et retards"
    fct_contexte ||..o{ feat_province_annee : "contexte"
    mart_abandon_province ||..o{ fct_indicator : "carte"

    classDef dim fill:#e7f5ff,stroke:#1971c2,color:#1e1e1e
    classDef fact fill:#fff9db,stroke:#c99a06,color:#1e1e1e
    classDef mart fill:#ebfbee,stroke:#2f9e44,color:#1e1e1e
    class dim_province,dim_annee_scolaire,dim_unit,dim_indicator,bridge_province_2025 dim
    class fct_flux_scolaire,fct_effectifs,fct_contexte,fct_region_dgess fact
    class mart_abandon_province,feat_province_annee,fct_indicator mart
```


## 2. Lignage des modèles dbt

Chaque table silver (Parquet écrit par Python) passe par un modèle de staging, puis alimente les faits, les dimensions et les tables servies. Généré à la main à partir des `ref()` dbt ; `dbt docs generate` produit le même graphe.

```mermaid
---
title: Lignage des modèles dbt (silver → staging → intermediate → marts)
config:
  layout: elk
---
flowchart LR
    subgraph S["silver · Parquet (Python)"]
        s_flux[(dgess_flux_pdf)]
        s_rec[(dgess_flux_recalcule)]
        s_eff[(dgess_effectifs)]
        s_reg[(dgess_region)]
        s_adm[(admin_* · crosswalk)]
        s_wp[(worldpop_commune)]
        s_insd[(insd_education_*)]
        s_ctx[(pdi_commune · contexte_province)]
        s_ae[(alphaearth_province_pca)]
    end
    subgraph G["staging + intermediate (dbt)"]
        g_flux[stg_dgess_flux]
        g_rec[stg_dgess_flux_recalcule]
        g_eff[stg_dgess_effectifs]
        g_reg[stg_dgess_region]
        g_adm[stg_admin_commune]
        g_pop[int_pop_province_old]
        g_insd[stg_insd_commune]
        g_ae[stg_alphaearth_province]
        g_ab[int_abandon_regions]
    end
    subgraph M["marts · étoile (dbt)"]
        d_prov{{dim_province}}
        d_unit{{dim_unit}}
        b_br{{bridge_province_2025}}
        f_flux[fct_flux_scolaire]
        f_eff[fct_effectifs]
        f_ctx[fct_contexte]
        f_reg[fct_region_dgess]
        m_ab[mart_abandon_province]
        m_feat[feat_province_annee]
        m_ind[fct_indicator]
    end
    s_flux --> g_flux --> f_flux
    s_rec --> g_rec --> f_flux
    s_eff --> g_eff --> f_eff
    s_reg --> g_reg --> f_reg
    s_adm --> g_adm --> d_prov & d_unit & b_br
    s_wp --> g_pop
    s_wp --> b_br
    s_insd --> g_insd --> f_ctx
    s_ctx --> f_ctx
    s_ae --> g_ae --> m_feat
    f_flux --> m_ab
    f_eff --> m_ab
    m_ab --> g_ab
    b_br --> g_ab
    m_ab --> m_feat
    f_eff --> m_feat
    f_ctx --> m_feat
    g_pop --> m_feat
    d_prov --> m_feat
    m_ab --> m_ind
    g_ab --> m_ind
    f_reg --> m_ind
    d_unit --> m_ind
    m_feat -. livraison .-> DS([data scientist])
    m_ind -. API .-> UI([carte et fiches])

    classDef silver fill:#f1f3f5,stroke:#868e96,color:#1e1e1e
    classDef stg fill:#f8f0fc,stroke:#9c36b5,color:#1e1e1e
    classDef dim fill:#e7f5ff,stroke:#1971c2,color:#1e1e1e
    classDef fact fill:#fff9db,stroke:#c99a06,color:#1e1e1e
    classDef mart fill:#ebfbee,stroke:#2f9e44,color:#1e1e1e
    class s_flux,s_rec,s_eff,s_reg,s_adm,s_wp,s_insd,s_ctx,s_ae silver
    class g_flux,g_rec,g_eff,g_reg,g_adm,g_pop,g_insd,g_ae,g_ab stg
    class d_prov,d_unit,b_br dim
    class f_flux,f_eff,f_ctx,f_reg fact
    class m_ab,m_feat,m_ind mart
    style S fill:#fafafa,stroke:#ced4da
    style G fill:#fdfaff,stroke:#d0bfff
    style M fill:#fbfffb,stroke:#b2f2bb
```


## 3. Construction de la cible du modèle

L'annuaire de l'année N publie les flux N-1 → N (vérifié sur les effectifs). La ligne t de la table de travail porte donc l'abandon pendant l'année t, publié dans l'annuaire t+1, et des variables connues à la rentrée de t.

```mermaid
---
title: Comment la cible du modèle est construite
---
flowchart TD
    A["Annuaire DGESS de l'année N<br/>taux par province × classe × sexe"] --> B{"Quelle transition ?<br/>vérifié sur les effectifs :<br/>97,8 % de concordance"}
    B -->|"N-1 → N"| C["Abandon pendant l'année scolaire N-1<br/>(promotion + redoublement + abandon = 100)"]
    D["Effectifs par classe à la rentrée N-1<br/>(même annuaire, tableau III.3)"] --> E
    C --> E["Taux du cycle CP1-CM1<br/>moyenne pondérée par les élèves de chaque classe"]
    E --> F["mart_abandon_province<br/>annee = t = année des abandons"]
    F --> G["feat_province_annee, ligne t<br/>y_abandon = abandon pendant t"]
    F -->|"t-1, t-2"| H["Variables connues à la rentrée de t<br/>abandon passé, élèves par maître,<br/>déplacés au 31 octobre, satellite de t-1"]
    H --> G
    G --> I{"split"}
    I -->|"t ≤ 2022"| J[train]
    I -->|"t = 2023"| K["test<br/>(annuaire 2024/25)"]
    I -->|"t = 2024"| L["à prévoir<br/>abandon pendant 2024/25"]

    R["Effectifs N-1 et N + redoublants N<br/>méthode des cohortes reconstituées"] -.->|"contrôle, valeur signée"| E

    classDef src fill:#fff4e6,stroke:#e8590c,color:#1e1e1e
    classDef step fill:#f8f0fc,stroke:#9c36b5,color:#1e1e1e
    classDef out fill:#ebfbee,stroke:#2f9e44,color:#1e1e1e
    class A,D,R src
    class B,C,E,H,I step
    class F,G,J,K,L out
```
