# Rairolaxy speech service

Separate Python service that gives the backend four extra abilities:

| Endpoint | Model | Use |
|---|---|---|
| `POST /transcribe` | faster-whisper (`WHISPER_MODEL`, default `small`, int8 on CPU) | voice -> text in any language, primed with the app's vocabulary |
| `POST /lang` | fastText `lid.176` | language of a sentence (176 languages) |
| `POST /translate?src=ta` | AI4Bharat IndicTrans2 (`INDIC_TRANSLATE=1`) | Indian language -> English so the English rules understand it |
| `GET /health` | - | status, which models are loaded |

Models load on first use. The backend calls this service only when `SPEECH_SERVICE_URL` is set; without it nothing changes.

## Needs
RAM: ~1 GB (whisper small + fastText); ~3 GB with IndicTrans2. Render's free web service has 512 MB, so host this elsewhere
(e.g. a Hugging Face Space with the Docker SDK on free CPU, or a paid Render service), then set on the Node backend:

    SPEECH_SERVICE_URL=https://<your-speech-host>
    SPEECH_TOKEN=<same secret as the service>

Run locally: `docker build -t rx-speech . && docker run -p 8000:8000 -e SPEECH_TOKEN=x rx-speech`.

## Backend flow
`/api/phone/understand`: rules -> (fastText language -> IndicTrans2 English -> rules) -> model with similar labelled examples + language hint.
`/api/speech/transcribe` (raw audio body): Whisper -> the same pipeline.

Not verified: the Python service was only syntax-checked in the build sandbox (no network, no model files). The Node side is tested against a mock service.
