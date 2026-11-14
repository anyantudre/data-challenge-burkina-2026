import sys; sys.path.insert(0, sys.argv[1])
from xl import *
C={"src":("#c92a2a","#ffe3e3","#fff5f5"),"ing":("#2b8a3e","#d3f9d8","#ebfbee"),"tr":("#862e9c","#f3d9fa","#f8f0fc"),"sv":("#1864ab","#d0ebff","#e7f5ff"),"us":("#e67700","#fff3bf","#fff9db")}
txt("title",0,0,1600,"Pipeline de données du Défi 1 : de la source à la décision",28)
txt("sub",0,44,1600,"EtLT · batch annuel · idempotent · relance en une commande : make build",16,"#868e96")
cols=[("src","1. Sources",0,340),("ing","2. Ingestion · Python",400,340),("tr","3. Transformation · dbt + DuckDB",800,360),("sv","4. Service",1220,330),("us","5. Usages",1610,320)]
for k,label,x,w in cols:
    s,b,z=C[k]; rect(f"z-{k}",x,90,w,640,s,z,dashed=True)
    box(f"h-{k}",x+15,105,w-30,48,label,s,b,18,True)
src=["DGESS · fichier principal\nExcel, 13 régions, 2015-2024","DGESS · annuaires du primaire\nPDF, 45 provinces, 2017-2024","Data Pack · rapports ESU,\nPDI, pauvreté, EDS 2021","INSD · annuaires régionaux 2024\nprovinces et communes","OCHA HDX · limites COD-AB v03\net population COD-PS","WorldPop R2025A\nrasters 100 m, 5-14 ans","Google Earth Engine\nAlphaEarth (satellite)"]
for i,t in enumerate(src): box(f"s{i}",15,172+i*78,310,64,t,C["src"][0],"#ffffff")
ing=["Téléchargement idempotent\nURL, SHA-256, licence","Lecture des PDF (pdfplumber)\net des Excel (openpyxl)","Retrait des notes cachées\njournalisé, bloqué par la CI","Noms et codes harmonisés\nP-codes, passage 13 → 17","Rasters → communes\nexactextract, Earth Engine","Doublons : gardés si concordants,\nécartés sinon, jamais devinés","Journal de nettoyage\nsource, cellule, règle"]
for i,t in enumerate(ing): box(f"i{i}",415,172+i*78,310,64,t,C["ing"][0],"#ffffff")
tr=["staging\ntypage 1 pour 1, une vue par source","intermediate\npondérations, population par province","étoile\ndim_province · dim_annee_scolaire\nfct_flux_scolaire · fct_region_dgess","mart_abandon_province\ncible : abandon du cycle CP1-CM1","feat_province_annee\ntable du modèle, sans fuite","47 tests dbt\ncomplétude, P + R + A = 100, plages"]
ys=[172,250,328,422,500,578]; hs=[64,64,80,64,64,64]
for i,t in enumerate(tr): box(f"t{i}",815,ys[i],330,hs[i],t,C["tr"][0],"#ffffff")
sv=["API FastAPI\nlecture seule, en local","JSON statiques\nsite en ligne, adresse neutre","Livraisons au data scientist\nParquet + CSV","5 zips de dépôt + LISEZ-MOI\nnommage imposé"]
for i,t in enumerate(sv): box(f"v{i}",1235,172+i*100,300,70,t,C["sv"][0],"#ffffff")
us=["Carte Next.js + Leaflet\ncurseur d'années, fiches","Modèle de prévision\nLightGBM, spatio-temporel","Fiches province\n+ audio en mooré","Décideurs et jury"]
for i,t in enumerate(us): box(f"u{i}",1625,172+i*100,290,70,t,C["us"][0],"#ffffff")
for a,b in [("h-src","h-ing"),("h-ing","h-tr"),("h-tr","h-sv"),("h-sv","h-us")]: arrow(a,b,"#212529")
rect("z-st",400,770,1150,160,"#495057","#f1f3f5",dashed=True)
txt("st-l",420,782,600,"Stockage · couches medallion",18,"#495057")
box("b",420,822,340,84,"bronze · data/bronze/\nfichiers d'origine + manifest.json","#a0522d","#f4e3d7",15)
box("sl",805,822,340,84,"silver · data/silver/\nParquet nettoyé, découpage d'origine","#5c636a","#e9ecef",15)
box("g",1190,822,340,84,"gold · data/warehouse.duckdb\nschéma en étoile et marts","#946c00","#fff3bf",15)
arrow("b","sl"); arrow("sl","g")
txt("uc-l",0,965,900,"Fondations transverses",18,"#495057")
uc=["Sécurité et anonymat\naucun nom, données hors git","Gestion des données\ndictionnaire, lignage, sources","DataOps\nCI sur exécuteur local, tests","Architecture\nEtLT, couplage faible, Parquet","Orchestration\nMakefile, DAG Airflow aligné","Génie logiciel\ngit, revue, dépendances figées"]
for i,t in enumerate(uc): box(f"c{i}",i*322,1000,302,66,t,"#495057","#ffffff")

def vline(id,x,y0,y1,label):
    E.append({"id":id,"type":"arrow","x":x,"y":y0,"points":[[0,0],[0,y1-y0]],"strokeColor":"#868e96","strokeWidth":2,"roughness":0,"strokeStyle":"dashed"})
    txt(id+"-l",x+8,(y0+y1)/2-9,150,label,13,"#868e96")
vline("w-ing",720,742,820,"écrit")
vline("r-tr",1100,742,820,"lit")
vline("r-sv",1480,820,742,"lit")
txt("leg",1600,800,340,"Flèche pleine : flux principal\nFlèche pointillée : écriture ou\nlecture du stockage",14,"#868e96")
print(save(sys.argv[2]))
