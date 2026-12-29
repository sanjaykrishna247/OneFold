"""nim_client: cache, retry on 429, demo mode; prompts; chunking."""
import json

import httpx
import pytest

from app.config import settings
from app.llm.nim_client import LLMError, NimClient, parse_json
from app.prompts import system_prompt
from app.rag.ingest import chunk, read_knowledge


def nvidia(responses: list[int], seen: list):
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        status = responses.pop(0) if responses else 200
        if status != 200:
            return httpx.Response(status, json={"error": "busy"})
        return httpx.Response(200, json={"id": "1", "object": "chat.completion", "created": 0, "model": "m",
                                         "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": "hello"}}]})
    return handler


async def test_retry_then_cache(api, monkeypatch):
    monkeypatch.setattr(settings, "NVIDIA_API_KEY", "nvapi-test")
    seen: list = []
    client = NimClient(http=httpx.AsyncClient(transport=httpx.MockTransport(nvidia([429, 503], seen))), retry_wait=0)
    messages = [{"role": "user", "content": "retry test"}]
    assert await client.chat(messages) == "hello"
    assert len(seen) == 3  # two failures, then success
    assert await client.chat(messages) == "hello"
    assert len(seen) == 3  # served from llm_cache


async def test_demo_mode_never_calls(api, monkeypatch):
    monkeypatch.setattr(settings, "NVIDIA_API_KEY", "nvapi-test")
    monkeypatch.setattr(settings, "DEMO_MODE", True)
    seen: list = []
    client = NimClient(http=httpx.AsyncClient(transport=httpx.MockTransport(nvidia([], seen))))
    with pytest.raises(LLMError, match="Demo mode"):
        await client.chat([{"role": "user", "content": "never asked before"}])
    assert seen == []


async def test_bad_key_is_explained(api, monkeypatch):
    monkeypatch.setattr(settings, "NVIDIA_API_KEY", "nvapi-test")
    client = NimClient(http=httpx.AsyncClient(transport=httpx.MockTransport(nvidia([401], []))), retry_wait=0)
    with pytest.raises(LLMError, match="did not accept the API key"):
        await client.chat([{"role": "user", "content": "key test"}])


async def test_cut_off_answer_is_retried_shorter_and_bad_answers_are_not_kept(api, monkeypatch):
    from app.agents.base import BaseAgent
    from app.agents.schemas import Reaction
    from app.llm import cache, nim_client

    monkeypatch.setattr(settings, "NVIDIA_API_KEY", "nvapi-test")
    asked = []

    def reply(content: str, finish: str) -> httpx.Response:
        return httpx.Response(200, json={"id": "1", "object": "chat.completion", "created": 0, "model": "m",
                                         "choices": [{"index": 0, "finish_reason": finish, "message": {"role": "assistant", "content": content}}]})

    answers = [reply('{"kind": "note", "text": "cut', "length"), reply('{"kind": "note", "text": "Short."}', "stop")]

    def handler(request: httpx.Request) -> httpx.Response:
        asked.append(json.loads(request.content))
        return answers.pop(0)

    monkeypatch.setattr(nim_client, "client", NimClient(http=httpx.AsyncClient(transport=httpx.MockTransport(handler)), retry_wait=0))
    import app.agents.base as base
    monkeypatch.setattr(base, "client", nim_client.client)

    class Tiny(BaseAgent):
        name, prompt = "reaction", 10

    r = await Tiny().ask(Reaction, next_agent="Legal", prev_agent="Strategy", prev_summary="cut-off test")
    assert r.text == "Short."
    assert asked[1]["max_tokens"] == 4500 and "too long" in asked[1]["messages"][-1]["content"]

    bad = [reply("not json at all", "stop"), reply("still not json", "stop")]
    monkeypatch.setattr(nim_client.client, "http", httpx.AsyncClient(transport=httpx.MockTransport(lambda _r: bad.pop(0))))
    nim_client.client._openai = None
    with pytest.raises(LLMError, match="expected format"):
        await Tiny().ask(Reaction, next_agent="Legal", prev_agent="Strategy", prev_summary="bad answer test")
    first = [{"role": "system", "content": base.system_prompt(10, next_agent="Legal", prev_agent="Strategy", prev_summary="bad answer test")},
             {"role": "user", "content": "Reply with the JSON object now."}]
    key = cache.cache_key("chat", settings.LLM_MODEL, NimClient._chat_payload(first, 3000, 0.3))
    assert await cache.get(key) is None  # the bad answer was not kept, so Continue asks again


def test_parse_json_ignores_fences_and_reasoning():
    assert parse_json('```json\n{"a": {"b": 1}}\n```') == {"a": {"b": 1}}
    assert parse_json('<think>Maybe {"wrong": 1}? No.</think>\n{"right": 2}') == {"right": 2}


def test_prompts_are_filled():
    text = system_prompt(2, company_profile="PROFILE", stage_focus="FOCUS", feedback="FB")
    assert "PROFILE" in text and "{company_profile}" not in text and "Reply with ONLY valid JSON" in text


def test_chunking_and_knowledge():
    pieces = chunk("## A\n" + "word " * 1200 + "\n## B\nshort\nTODO: paste this\n")
    assert [h for h, _ in pieces] == ["A", "A", "A", "B"] and pieces[-1][1] == "short"
    assert len(pieces[0][1].split()) == 500 and pieces[1][1].split()[0] == "word"
    rows = read_knowledge()
    assert {r["source_id"] for r in rows} >= {"mca", "gst", "fssai", "seedfund", "startuptn"}
    assert not any("TODO" in r["text"] for r in rows)
