"""Rairolaxy speech service: Whisper (faster-whisper) STT, fastText language ID, optional AI4Bharat IndicTrans2.
Runs SEPARATELY from the Node backend (these models need 1-4 GB RAM; Render's free web service has 512 MB).
Every model loads lazily on first use, so /health is instant and a missing model only disables its own endpoint."""
import os, io, tempfile, time, threading
from typing import Optional
from fastapi import FastAPI, UploadFile, File, Form, Header, HTTPException
from pydantic import BaseModel

TOKEN = os.getenv("SPEECH_TOKEN", "")                     # shared secret, sent by the backend as x-speech-token
WHISPER_MODEL = os.getenv("WHISPER_MODEL", "small")       # tiny/base/small/medium/large-v3 or a CTranslate2 model path
WHISPER_COMPUTE = os.getenv("WHISPER_COMPUTE", "int8")    # int8 = fast on CPU
LID_PATH = os.getenv("FASTTEXT_LID", "/models/lid.176.ftz")
INDIC_ON = os.getenv("INDIC_TRANSLATE", "0") == "1"       # AI4Bharat IndicTrans2 (heavy, optional)
INDIC_MODEL = os.getenv("INDIC_MODEL", "ai4bharat/indictrans2-indic-en-dist-200M")
# words that Whisper tends to mangle: priming it with them makes names/apps come out right
PROMPT = os.getenv("WHISPER_PROMPT", "Rairolaxy, WhatsApp, YouTube, Instagram, Facebook, mummy, papa, bhaiya, alarm, timer, kholo, bhejo, call karo")

app = FastAPI(title="Rairolaxy speech service")
_lock = threading.Lock()
_m = {}

def auth(tok: Optional[str]):
    if TOKEN and tok != TOKEN:
        raise HTTPException(401, "bad token")

def whisper():
    with _lock:
        if "w" not in _m:
            from faster_whisper import WhisperModel
            _m["w"] = WhisperModel(WHISPER_MODEL, device="cpu", compute_type=WHISPER_COMPUTE)
        return _m["w"]

def lid():
    with _lock:
        if "l" not in _m:
            import fasttext
            _m["l"] = fasttext.load_model(LID_PATH)
        return _m["l"]

def indic():
    with _lock:
        if "i" not in _m:
            import torch
            from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
            from IndicTransToolkit import IndicProcessor
            tok = AutoTokenizer.from_pretrained(INDIC_MODEL, trust_remote_code=True)
            mod = AutoModelForSeq2SeqLM.from_pretrained(INDIC_MODEL, trust_remote_code=True, torch_dtype=torch.float32).eval()
            _m["i"] = (tok, mod, IndicProcessor(inference=True))
        return _m["i"]

# fastText code -> IndicTrans2 / FLORES code (the 22 scheduled Indian languages that fastText knows)
FLORES = {"hi": "hin_Deva", "bn": "ben_Beng", "ta": "tam_Taml", "te": "tel_Telu", "mr": "mar_Deva", "gu": "guj_Gujr",
          "kn": "kan_Knda", "ml": "mal_Mlym", "pa": "pan_Guru", "or": "ory_Orya", "as": "asm_Beng", "ur": "urd_Arab",
          "ne": "npi_Deva", "sa": "san_Deva", "sd": "snd_Arab", "ks": "kas_Arab", "mai": "mai_Deva", "gom": "gom_Deva"}

class Text(BaseModel):
    text: str

@app.get("/health")
def health():
    return {"ok": True, "whisper": WHISPER_MODEL, "indic": INDIC_ON, "loaded": sorted(_m.keys())}

@app.post("/lang")
def lang(b: Text, x_speech_token: Optional[str] = Header(None)):
    auth(x_speech_token)
    t = b.text.replace("\n", " ").strip()[:300]
    if not t:
        raise HTTPException(400, "text is required")
    labels, probs = lid().predict(t, k=3)
    top = [{"lang": l.replace("__label__", ""), "p": round(float(p), 3)} for l, p in zip(labels, probs)]
    return {"lang": top[0]["lang"], "p": top[0]["p"], "top": top}

@app.post("/transcribe")
async def transcribe(audio: UploadFile = File(...), language: Optional[str] = Form(None), x_speech_token: Optional[str] = Header(None)):
    auth(x_speech_token)
    data = await audio.read()
    if not data or len(data) > 12 * 1024 * 1024:
        raise HTTPException(400, "audio missing or larger than 12 MB")
    with tempfile.NamedTemporaryFile(suffix=os.path.splitext(audio.filename or ".wav")[1] or ".wav") as f:
        f.write(data); f.flush()
        t0 = time.time()
        segs, info = whisper().transcribe(f.name, language=language or None, beam_size=1, vad_filter=True,
                                          initial_prompt=PROMPT, condition_on_previous_text=False)
        text = " ".join(s.text.strip() for s in segs).strip()
    return {"text": text, "lang": info.language, "p": round(float(info.language_probability), 3), "sec": round(time.time() - t0, 2)}

@app.post("/translate")
def translate(b: Text, src: str = "hi", x_speech_token: Optional[str] = Header(None)):
    """Indic language -> English with AI4Bharat IndicTrans2, so the English rule reader can understand it."""
    auth(x_speech_token)
    if not INDIC_ON:
        raise HTTPException(503, "INDIC_TRANSLATE is off")
    code = FLORES.get(src)
    if not code:
        raise HTTPException(400, "language not supported by IndicTrans2: " + src)
    import torch
    tok, mod, ip = indic()
    batch = ip.preprocess_batch([b.text[:300]], src_lang=code, tgt_lang="eng_Latn")
    enc = tok(batch, truncation=True, padding="longest", return_tensors="pt")
    with torch.no_grad():
        out = mod.generate(**enc, num_beams=1, max_length=96)
    txt = tok.batch_decode(out, skip_special_tokens=True)
    return {"text": ip.postprocess_batch(txt, lang="eng_Latn")[0], "src": src}
