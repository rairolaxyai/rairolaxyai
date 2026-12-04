from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from graph import build_graph

app = FastAPI(title="Rairolaxy research agent")
graph = build_graph()


class ResearchRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/research")
def research(req: ResearchRequest):
    try:
        out = graph.invoke({"question": req.question})
    except Exception as exc:  # surface upstream failures as 502
        raise HTTPException(status_code=502, detail=str(exc)[:300])
    return {
        "answer": out.get("answer", ""),
        "query": out.get("query", ""),
        "sources": [
            {"title": h.get("title"), "url": h.get("url")} for h in out.get("hits", [])
        ],
    }
