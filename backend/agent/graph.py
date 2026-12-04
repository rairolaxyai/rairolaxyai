"""LangGraph research agent: plan -> search (SearXNG) -> read (Crawl4AI) -> answer (Gemini)."""
import os
from typing import List, TypedDict

import httpx
from langgraph.graph import END, START, StateGraph

SEARXNG_URL = os.getenv("SEARXNG_URL", "http://localhost:8080").rstrip("/")
CRAWL4AI_URL = os.getenv("CRAWL4AI_URL", "http://localhost:11235").rstrip("/")
CRAWL4AI_TOKEN = os.getenv("CRAWL4AI_TOKEN", "")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("AGENT_GEMINI_MODEL", "gemini-2.0-flash")
MAX_PAGES = int(os.getenv("AGENT_MAX_PAGES", "3"))
MAX_CHARS = int(os.getenv("AGENT_MAX_CHARS_PER_PAGE", "6000"))


class State(TypedDict, total=False):
    question: str
    query: str
    hits: List[dict]
    pages: List[dict]
    answer: str


def _gemini(prompt: str) -> str:
    if not GEMINI_API_KEY:
        raise RuntimeError("GEMINI_API_KEY is not set")
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"{GEMINI_MODEL}:generateContent"
    )
    r = httpx.post(
        url,
        headers={"x-goog-api-key": GEMINI_API_KEY},
        json={"contents": [{"role": "user", "parts": [{"text": prompt}]}]},
        timeout=90,
    )
    r.raise_for_status()
    parts = r.json()["candidates"][0]["content"]["parts"]
    return "".join(p.get("text", "") for p in parts).strip()


def plan(state: State) -> State:
    q = _gemini(
        "Rewrite this question as one concise web search query. "
        f"Reply with the query only.\n\nQuestion: {state['question']}"
    )
    return {"query": q.splitlines()[0].strip('"') or state["question"]}


def search(state: State) -> State:
    r = httpx.get(
        f"{SEARXNG_URL}/search",
        params={"q": state["query"], "format": "json"},
        timeout=30,
    )
    r.raise_for_status()
    hits = [
        {"title": x.get("title"), "url": x.get("url"), "snippet": x.get("content", "")}
        for x in r.json().get("results", [])[:MAX_PAGES]
    ]
    return {"hits": hits}


def read(state: State) -> State:
    urls = [h["url"] for h in state.get("hits", []) if h.get("url")]
    if not urls:
        return {"pages": []}
    headers = {"Authorization": f"Bearer {CRAWL4AI_TOKEN}"} if CRAWL4AI_TOKEN else {}
    r = httpx.post(
        f"{CRAWL4AI_URL}/crawl",
        headers=headers,
        json={"urls": urls},
        timeout=120,
    )
    r.raise_for_status()
    pages = []
    for item in r.json().get("results", []):
        md = item.get("markdown")
        text = md if isinstance(md, str) else (md or {}).get("fit_markdown") or (md or {}).get("raw_markdown") or ""
        if text:
            pages.append({"url": item.get("url"), "text": text[:MAX_CHARS]})
    return {"pages": pages}


def answer(state: State) -> State:
    pages = state.get("pages") or []
    if pages:
        context = "\n\n".join(f"[{i+1}] {p['url']}\n{p['text']}" for i, p in enumerate(pages))
    else:
        context = "\n".join(f"- {h['title']}: {h['snippet']}" for h in state.get("hits", []))
    text = _gemini(
        "Answer the question using only the sources below. Cite sources as [n]. "
        "If the sources are insufficient, say so.\n\n"
        f"Question: {state['question']}\n\nSources:\n{context}"
    )
    return {"answer": text}


def build_graph():
    g = StateGraph(State)
    g.add_node("plan", plan)
    g.add_node("search", search)
    g.add_node("read", read)
    g.add_node("answer", answer)
    g.add_edge(START, "plan")
    g.add_edge("plan", "search")
    g.add_edge("search", "read")
    g.add_edge("read", "answer")
    g.add_edge("answer", END)
    return g.compile()
