"""Mooré text and synthetic voice for the audio fiches, computed offline on a local GPU.

Steps (each in its own environment, they talk through the fiche JSON files):

    .venv-moore/Scripts/python -m pipeline.fiches.audio_moore mt      # templates -> text_mos
    .venv-tts/Scripts/python   -m pipeline.fiches.audio_moore ecoute  # test clips for the voice choice
    .venv-moore/Scripts/python -m pipeline.fiches.audio_moore cer     # optional ASR check of the clips
    .venv-tts/Scripts/python   -m pipeline.fiches.audio_moore tts     # text_mos -> <pcode>.mp3

Environment (set in the shell, never written in the code): MOORE_MT_REPO and HF_TOKEN for the
translation, MOORE_TTS_DIR (default ~/models/moore-tts, a local download of the voice model with its
code/ folder) for the voice, MOORE_ASR_REPO for the optional `cer` check.

Translation by templates: each French template (pipeline/fiches/generer_fiches.py, `mt` field) is
translated once with sentinel names and numbers, the sentinels are turned back into markers, then
every fiche fills the markers: names as they are, numbers in Mooré words (nombres_moore.py). A native
reviewer's fix of a template goes into pipeline/fiches/corrections_mos.json and wins over the model.

Only <pcode>.json and <pcode>.mp3 are written in data/gold/audio (served as is on /audio). The cache,
the template translations and the report go to data/work/moore/ (not served).
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import importlib.util
import json
import os
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AUDIO = ROOT / "data" / "gold" / "audio"
WORK = ROOT / "data" / "work" / "moore"
CORRECTIONS = Path(__file__).with_name("corrections_mos.json")
NOMS = ("NOM", "REGION", "ANCIENNE")
VOIX = ("V04", "V11", "V13")
VOIX_RETENUE = "V13"  # chosen after the listening test (see the report of the `ecoute` step)
SILENCE_S = 0.25
SR = 24000


def _gf():
    from pipeline.fiches import generer_fiches

    return generer_fiches


def tts_dir() -> Path:
    return Path(os.environ.get("MOORE_TTS_DIR", Path.home() / "models" / "moore-tts"))


def g2p_module():
    """The Mooré G2P shipped with the voice model (loaded from its folder, never copied here)."""
    path = tts_dir() / "code" / "g2p_moore.py"
    spec = importlib.util.spec_from_file_location("g2p_moore", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def lire_json(p: Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))


def ecrire_json(p: Path, d: dict) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")


def phrases(texte: str) -> list[str]:
    return [s for s in re.split(r"(?<=[.!?])\s+", texte.strip()) if s]


# ---------------------------------------------------------------- translation of the templates


def marqueurs(src: str) -> list[str]:
    return re.findall(r"\{(\w+)\}", src)


def sonde(src: str, essai: int) -> tuple[str, dict[str, str]]:
    """Template source with sentinels in place of the markers, and sentinel -> marker."""
    from pipeline.moore.mt import NOMS_SENTINELLES, SENTINELLES

    noms = NOMS_SENTINELLES[essai % len(NOMS_SENTINELLES)]
    nums = SENTINELLES[essai % len(SENTINELLES)]
    back, vals = {}, {}
    i_nom = i_num = 0
    for m in marqueurs(src):
        if m in NOMS:
            s = noms[i_nom]
            i_nom += 1
        else:
            s = str(nums[i_num])
            i_num += 1
        vals[m] = s
        back[s] = m
    return src.format(**vals), back


def vers_gabarit(sortie: str, back: dict[str, str]) -> str | None:
    """Model output with the sentinels turned back into markers; None if one is missing or repeated."""
    for s in back:
        if len(re.findall(rf"(?<![\w,.]){re.escape(s)}(?![\w,])", sortie)) != 1:
            return None
    pat = re.compile(r"(?<![\w,.])(" + "|".join(re.escape(s) for s in back) + r")(?![\w,])")
    return pat.sub(lambda x: "{" + back[x.group(1)] + "}", sortie) if back else sortie


def traduire_gabarits(tr, ids: list[str], essais: int = 4) -> dict[str, dict]:
    """Translate each template once; returns id -> {src, mos, essai} (mos None when it failed)."""
    gf = _gf()
    out = {i: {"src": gf.TEMPLATES[i]["mt"], "mos": None, "essai": 0} for i in ids}
    todo = list(ids)
    for k in range(essais):
        if not todo:
            break
        sondes = [sonde(gf.TEMPLATES[i]["mt"], k) for i in todo]
        sorties = tr.traduire([s for s, _ in sondes])
        reste = []
        for i, (s, back), o in zip(todo, sondes, sorties):
            g = vers_gabarit(o, back)
            out[i].update({"essai": k + 1, "brut": o})
            if g is None:
                reste.append(i)
            else:
                out[i]["mos"] = g
        todo = reste
    return out


def remplir(gabarit: str, params: dict) -> tuple[str, list[int]]:
    """Fill a Mooré template: names as they are, numbers in Mooré words. Also returns the numbers
    whose compound form still needs a native check."""
    from pipeline.fiches.nombres_moore import moore

    vals, a_valider = {}, []
    for k, v in params.items():
        if k in NOMS:
            vals[k] = v
        else:
            mot, douteux = moore(int(v))
            vals[k] = mot
            if douteux:
                a_valider.append(int(v))
    return gabarit.format(**vals), a_valider


def controles(mos: str, src: str, noms: list[str], g2p, gabarit: str) -> list[str]:
    """Automatic checks of one translated sentence; returns the failed ones."""
    from pipeline.moore.mt import a_du_moore, trigramme_repete

    err = []
    if re.search(r"[\d%]", mos):
        err.append("chiffre")
    try:
        g2p.g2p(mos, strict=True)
    except (ValueError, AssertionError):
        err.append("g2p")
    ratio = len(mos) / max(1, len(src))
    if not 0.6 <= ratio <= 2.5:
        err.append(f"longueur {ratio:.2f}")
    if trigramme_repete(re.sub(r"\{\w+\}", "X", gabarit)):  # on the template: number words repeat "la a"
        err.append("trigramme")
    if not a_du_moore(mos):
        err.append("pas de moore")
    for n in noms:
        if n not in mos:
            err.append(f"nom {n}")
    return err


def cmd_mt(args) -> dict:
    from pipeline.moore.mt import Traducteur

    gf = _gf()
    segs_all = lire_json(WORK / "segments.json")
    ids = sorted({s["t"] for v in segs_all.values() for s in v["segments"]})
    corrections = lire_json(CORRECTIONS).get("gabarits", {}) if CORRECTIONS.exists() else {}
    cache_path = WORK / "_mt_cache.json"
    cache = lire_json(cache_path) if cache_path.exists() and not args.force else {}
    t0 = time.time()
    tr = None
    a_faire = [i for i in ids if i not in corrections and cache.get(i, {}).get("src") != gf.TEMPLATES[i]["mt"]]
    if a_faire:
        tr = Traducteur()
        cache.update(traduire_gabarits(tr, a_faire))
        ecrire_json(cache_path, cache)
    gabarits = {}
    for i in ids:
        if i in corrections:
            gabarits[i] = {"src": gf.TEMPLATES[i]["mt"], "mos": corrections[i], "voie": "correction"}
        else:
            c = cache[i]
            gabarits[i] = {"src": c["src"], "mos": c["mos"], "voie": "gabarit" if c["mos"] else "echec",
                           "brut": c.get("brut")}
    ecrire_json(WORK / "gabarits_mos.json", gabarits)

    g2p = g2p_module()
    rapport, pretes, a_valider_tot = [], 0, set()
    for pcode, v in segs_all.items():
        path = AUDIO / f"{pcode}.json"
        meta = lire_json(path)
        if gf.src_hash(meta["text_fr"]) != v["src_hash"]:
            rapport.append({"pcode": pcode, "gabarit": "", "ok": False, "erreurs": "texte francais change"})
            continue
        morceaux, ok_fiche = [], True
        for seg in v["segments"]:
            g = gabarits[seg["t"]]
            p = gf.params_mt(seg)
            src = gf.rendre_mt(seg)
            if not g["mos"]:
                errs, mos, douteux = ["traduction du gabarit"], "", []
            else:
                mos, douteux = remplir(g["mos"], p)
                errs = controles(mos, src, [p[k] for k in NOMS if k in p], g2p, g["mos"])
            a_valider_tot.update(douteux)
            ok_fiche &= not errs
            morceaux.append(mos)
            rapport.append({"pcode": pcode, "gabarit": seg["t"], "fr": src, "mos": mos, "voie": g["voie"],
                            "ok": not errs, "erreurs": "; ".join(errs),
                            "nombres_a_valider": " ".join(map(str, douteux))})
        if ok_fiche:
            text_mos = " ".join(morceaux)
            if meta.get("text_mos") != text_mos:
                stale = meta.pop("file", None)
                if stale and (AUDIO / stale).exists():
                    (AUDIO / stale).unlink()
                meta.pop("voice", None)
                meta.pop("synthetic", None)
            meta.update({"text_mos": text_mos, "src_hash": v["src_hash"]})
            pretes += 1
        else:
            for k in ("text_mos", "src_hash", "file", "voice", "synthetic"):
                meta.pop(k, None)
        ecrire_json(path, meta)
    with (WORK / "_rapport_mos.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["pcode", "gabarit", "fr", "mos", "voie", "ok", "erreurs",
                                           "nombres_a_valider"])
        w.writeheader()
        w.writerows(rapport)
    res = {
        "fiches": len(segs_all), "pretes": pretes, "gabarits": len(ids),
        "gabarits_echec": [i for i, g in gabarits.items() if not g["mos"]],
        "phrases_en_echec": sum(not r["ok"] for r in rapport),
        "nombres_a_valider": sorted(a_valider_tot),
        "secondes": round(time.time() - t0, 1),
        "memoire_gpu_max_go": round(tr.memoire_max(), 2) if tr else None,
    }
    ecrire_json(WORK / "_resume_mt.json", res)
    return res


# ---------------------------------------------------------------- voice


def charger_voix(device: str):
    import torch

    code = tts_dir() / "code"
    sys.path.insert(0, str(code))
    import speak  # noqa: E402  (the voice model's own loader, from its folder)

    model = speak.load(str(tts_dir()), device)
    packs = {}

    def pack(v: str):
        if v not in packs:
            packs[v] = torch.load(tts_dir() / "voices" / f"{v}.pt", map_location=device, weights_only=True)
        return packs[v]

    return speak, model, pack


def synthese(speak, model, pack, texte: str):
    import numpy as np

    silence = np.zeros(int(SILENCE_S * SR), dtype=np.float32)
    parts = []
    for ph in phrases(texte):
        parts += [speak.speak(model, pack, ph).astype(np.float32), silence]
    return np.concatenate(parts[:-1]) if parts else silence


def ecrire_audio(base: Path, wav) -> str:
    import soundfile as sf

    if "MP3" in sf.available_formats():
        out = base.with_suffix(".mp3")
        sf.write(out, wav, SR, format="MP3")
    else:
        out = base.with_suffix(".wav")
        sf.write(out, wav, SR)
    return out.name


def cmd_ecoute(args) -> dict:
    """Test clips: the reference sentence of the voice model (compare with samples/1_model.wav) and
    one fiche per candidate voice. Written to data/work/moore/ecoute/ (not served)."""
    import soundfile as sf
    import torch

    device = "cuda" if torch.cuda.is_available() else "cpu"
    speak, model, pack = charger_voix(device)
    dest = WORK / "ecoute"
    dest.mkdir(parents=True, exist_ok=True)
    manifeste = []
    if args.ref_texte:
        ref = Path(args.ref_texte).read_text(encoding="utf-8").strip()
        sf.write(dest / "ref_V13.wav", speak.speak(model, pack("V13"), ref), SR)
        manifeste.append({"wav": "ref_V13.wav", "texte": ref})
        ref_model = tts_dir() / "samples" / "1_model.wav"
        if ref_model.exists():
            manifeste.append({"wav": str(ref_model), "texte": ref})
    for pcode in args.pcodes:
        meta = lire_json(AUDIO / f"{pcode}.json")
        for v in VOIX:
            name = f"{pcode}_{v}.wav"
            sf.write(dest / name, synthese(speak, model, pack(v), meta["text_mos"]), SR)
            manifeste.append({"wav": name, "texte": meta["text_mos"], "voix": v, "pcode": pcode})
    ecrire_json(dest / "manifeste.json", {"clips": manifeste})
    return {"clips": len(manifeste), "dossier": str(dest)}


def cmd_cer(args) -> dict:
    """Character error rate of the test clips through a Mooré ASR model (MOORE_ASR_REPO)."""
    import torch
    import torchaudio
    from transformers import AutoModelForCTC, AutoProcessor

    repo = os.environ.get("MOORE_ASR_REPO")
    if not repo:
        raise SystemExit("MOORE_ASR_REPO manque dans l'environnement du shell")
    token = os.environ.get("HF_TOKEN") or None
    proc = AutoProcessor.from_pretrained(repo, token=token)
    model = AutoModelForCTC.from_pretrained(repo, token=token).to("cuda").eval()
    dest = WORK / "ecoute"
    clips = lire_json(dest / "manifeste.json")["clips"]

    def norm(s: str) -> str:
        return " ".join(re.sub(r"[^\w\s']", " ", s.lower()).split())

    def cer(a: str, b: str) -> float:
        a, b = norm(a), norm(b)
        prev = list(range(len(b) + 1))
        for i, ca in enumerate(a, 1):
            cur = [i]
            for j, cb in enumerate(b, 1):
                cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
            prev = cur
        return prev[-1] / max(1, len(a))

    out = []
    for c in clips:
        p = Path(c["wav"]) if Path(c["wav"]).is_absolute() else dest / c["wav"]
        wav, sr = torchaudio.load(str(p))
        wav = torchaudio.functional.resample(wav.mean(0), sr, 16000)
        hyps = []
        for i in range(0, len(wav), 16000 * 20):  # 20 s windows
            feats = proc(wav[i:i + 16000 * 20].numpy(), sampling_rate=16000, return_tensors="pt").to("cuda")
            with torch.no_grad():
                ids = model(**feats).logits.argmax(-1)
            hyps.append(proc.batch_decode(ids)[0])
        hyp = " ".join(hyps)
        out.append({**{k: v for k, v in c.items() if k != "texte"}, "cer": round(cer(c["texte"], hyp), 3),
                    "transcription": hyp})
    ecrire_json(dest / "cer.json", {"clips": out})
    par_voix: dict[str, list[float]] = {}
    for o in out:
        if o.get("voix"):
            par_voix.setdefault(o["voix"], []).append(o["cer"])
    return {"ref": [o["cer"] for o in out if not o.get("voix")],
            "par_voix": {v: round(sum(x) / len(x), 3) for v, x in par_voix.items()}}


def cmd_tts(args) -> dict:
    import torch

    gf = _gf()
    device = "cuda" if torch.cuda.is_available() else "cpu"
    speak, model, pack = charger_voix(device)
    faites, sautees, t0 = 0, [], time.time()
    for path in sorted(AUDIO.glob("*.json")):
        meta = lire_json(path)
        if args.pcodes and meta.get("pcode") not in args.pcodes:
            continue
        if not meta.get("text_mos") or meta.get("src_hash") != gf.src_hash(meta["text_fr"]):
            sautees.append(path.stem)
            continue
        if meta.get("file") and (AUDIO / meta["file"]).exists() and meta.get("voice") == args.voix and not args.force:
            continue
        name = ecrire_audio(AUDIO / path.stem, synthese(speak, model, pack(args.voix), meta["text_mos"]))
        for ext in (".mp3", ".wav"):
            other = AUDIO / f"{path.stem}{ext}"
            if other.name != name and other.exists():
                other.unlink()
        meta.update({"file": name, "voice": args.voix, "synthetic": True})
        ecrire_json(path, meta)
        faites += 1
    autres = [p.name for p in AUDIO.iterdir() if p.suffix not in (".json", ".mp3")]
    return {"synthetisees": faites, "sautees": sautees, "secondes": round(time.time() - t0, 1),
            "fichiers_inattendus": autres}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("mt")
    p.add_argument("--force", action="store_true", help="retraduire les gabarits deja en cache")
    p = sub.add_parser("ecoute")
    p.add_argument("--ref-texte", help="fichier texte de la phrase de reference du modele de voix")
    p.add_argument("--pcodes", nargs="*", default=["BF6403"])
    sub.add_parser("cer")
    p = sub.add_parser("tts")
    p.add_argument("--voix", default=os.environ.get("MOORE_VOICE", VOIX_RETENUE), choices=VOIX)
    p.add_argument("--pcodes", nargs="*")
    p.add_argument("--force", action="store_true")
    a = ap.parse_args()
    res = {"mt": cmd_mt, "ecoute": cmd_ecoute, "cer": cmd_cer, "tts": cmd_tts}[a.cmd](a)
    print(json.dumps(res, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
