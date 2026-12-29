"""The one door to NVIDIA's API. Every call goes cache -> rate limiter -> retry (CLAUDE.md rule 3)."""
import base64
import json
import re
import logging
from typing import Any

import httpx
from openai import APIConnectionError, APIStatusError, AsyncOpenAI
from tenacity import AsyncRetrying, retry_if_exception, stop_after_attempt, wait_exponential

from ..config import settings
from . import cache
from .rate_limiter import TokenBucket

log = logging.getLogger(__name__)


class LLMError(Exception):
    """A failure written so the founder can act on it."""


class Truncated(LLMError):
    """The model ran out of tokens before finishing. Never cached, so asking again really asks again."""


class ToolFormatError(LLMError):
    """The model or its server could not handle tool calls (a 400/422, or arguments that are not JSON).
    The agent loop then tries LLM_MODEL_TOOLS, and after that the JSON action format."""


def _retryable(exc: BaseException) -> bool:
    if isinstance(exc, (APIConnectionError, httpx.TransportError)):
        return True
    status = getattr(exc, "status_code", None) or getattr(getattr(exc, "response", None), "status_code", None)
    return status == 429 or (isinstance(status, int) and status >= 500)


def _friendly(exc: BaseException) -> LLMError:
    status = getattr(exc, "status_code", None) or getattr(getattr(exc, "response", None), "status_code", None)
    if status == 429:
        return LLMError("NVIDIA's free tier is busy. Wait a minute, then press Continue.")
    if status in (401, 403):
        return LLMError("NVIDIA did not accept the API key. Check NVIDIA_API_KEY in .env.")
    if "DEGRADED" in str(exc):
        return LLMError("This NVIDIA model is down for now. Try again later, or run make models and pick another model in .env.")
    if status == 410:
        return LLMError("NVIDIA has retired this model. Run make models to see what your key can use, then update .env.")
    if status == 404:
        return LLMError("NVIDIA does not know this model. Check the model IDs in .env against build.nvidia.com.")
    if isinstance(exc, (APIConnectionError, httpx.TransportError)):
        return LLMError("Could not reach NVIDIA. Check your internet connection.")
    return LLMError("NVIDIA could not answer just now. Try again in a minute.")


#: Seconds one tool round may take before it counts as failed and the next model is tried.
TOOL_ROUND_TIMEOUT_S = 25


class NimClient:
    def __init__(self, http: httpx.AsyncClient | None = None, retry_wait: float = 2.0):
        self.http = http or httpx.AsyncClient(timeout=90)
        self.limiter = TokenBucket(settings.RATE_LIMIT_RPM)
        self.retry_wait = retry_wait
        self._openai: AsyncOpenAI | None = None

    @property
    def openai(self) -> AsyncOpenAI:
        if self._openai is None:
            self._openai = AsyncOpenAI(base_url=settings.LLM_BASE_URL, api_key=settings.NVIDIA_API_KEY or "none",
                                       max_retries=0, http_client=self.http)
        return self._openai

    async def _run(self, kind: str, model: str, payload: Any, call, attempts: int = 4) -> Any:
        key = cache.cache_key(kind, model, payload)
        hit = await cache.get(key)
        if hit is not None:
            return hit
        if settings.DEMO_MODE:
            raise LLMError("Demo mode has no saved answer for this step. Run it once with DEMO_MODE=false first.")
        if not settings.NVIDIA_API_KEY:
            raise LLMError("No NVIDIA API key is set, so the agents use templates.")
        try:
            async for attempt in AsyncRetrying(retry=retry_if_exception(_retryable), stop=stop_after_attempt(attempts),
                                               wait=wait_exponential(multiplier=self.retry_wait, max=30), reraise=True):
                with attempt:
                    await self.limiter.acquire()
                    result = await call()
        except LLMError:
            raise
        except Exception as exc:  # noqa: BLE001  turned into a message the founder can act on
            log.warning("NVIDIA %s call failed: %r", kind, exc)
            raise _friendly(exc) from exc
        await cache.put(key, model, result)
        return result

    @staticmethod
    def _chat_payload(messages: list[dict[str, str]], max_tokens: int, temperature: float) -> dict[str, Any]:
        payload: dict[str, Any] = {"messages": messages, "max_tokens": max_tokens, "temperature": temperature}
        thinking = settings.LLM_THINKING.strip().lower()
        if thinking in ("on", "off"):
            payload["extra_body"] = {"chat_template_kwargs": {"enable_thinking": thinking == "on"}}
        return payload

    async def chat(self, messages: list[dict[str, str]], model: str | None = None, max_tokens: int = 1500,
                   temperature: float = 0.3) -> str:
        model = model or settings.LLM_MODEL
        payload = self._chat_payload(messages, max_tokens, temperature)

        async def call() -> str:
            resp = await self.openai.chat.completions.create(model=model, **payload)
            choice = resp.choices[0]
            if choice.finish_reason == "length":
                raise Truncated("The answer was too long and got cut off.")
            # Reasoning models put their thinking in reasoning_content; only the answer is kept.
            return choice.message.content or ""

        return await self._run("chat", model, payload, call)

    @staticmethod
    def _tools_payload(messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None, max_tokens: int,
                       temperature: float) -> dict[str, Any]:
        """Tool rounds always run with reasoning off (it would eat max_tokens) and tool_choice "auto":
        forcing a tool makes the model invent arguments for tools that take none."""
        payload: dict[str, Any] = {"messages": messages, "max_tokens": max_tokens, "temperature": temperature,
                                   "extra_body": {"chat_template_kwargs": {"enable_thinking": False}}}
        if tools:
            payload["tools"] = tools
            payload["tool_choice"] = "auto"
        return payload

    async def chat_tools(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None, model: str | None = None,
                         max_tokens: int = 1500, temperature: float = 0.2) -> dict[str, Any]:
        """One round of a tool conversation. Returns {"content", "tool_calls": [{"id", "name", "arguments"}]}.
        Same cache, rate limit and retry as chat(); every round counts against the rate limit."""
        model = model or settings.LLM_MODEL
        payload = self._tools_payload(messages, tools, max_tokens, temperature)

        async def call() -> dict[str, Any]:
            try:
                resp = await self.openai.chat.completions.create(model=model, timeout=TOOL_ROUND_TIMEOUT_S, **payload)
            except APIStatusError as exc:
                if exc.status_code in (400, 422):
                    raise ToolFormatError(f"{model} could not take this tool request ({exc.status_code}).") from exc
                raise
            choice = resp.choices[0]
            calls = []
            for tc in choice.message.tool_calls or []:
                args = tc.function.arguments or "{}"
                try:
                    json.loads(args)
                except ValueError as exc:
                    raise ToolFormatError(f"{model} sent tool arguments that are not JSON.") from exc
                calls.append({"id": tc.id or f"call_{len(calls)}", "name": tc.function.name, "arguments": args})
            if choice.finish_reason == "length" and not calls:
                raise Truncated("The answer was too long and got cut off.")
            return {"content": choice.message.content or "", "tool_calls": calls}

        # Two tries with a short timeout: a slow model hands over to the next one instead of holding the reply.
        return await self._run("chat_tools", model, payload, call, attempts=2)

    async def forget_chat(self, messages: list[dict[str, str]], model: str | None = None, max_tokens: int = 1500,
                          temperature: float = 0.3) -> None:
        """Drops a cached reply that turned out to be unusable, so the next try asks NVIDIA again."""
        model = model or settings.LLM_MODEL
        await cache.forget(cache.cache_key("chat", model, self._chat_payload(messages, max_tokens, temperature)))

    async def embed(self, texts: list[str], input_type: str) -> list[list[float]]:
        model = settings.EMBED_MODEL
        payload = {"input": texts, "input_type": input_type}

        async def call() -> list[list[float]]:
            resp = await self.openai.embeddings.create(model=model, input=texts, extra_body={"input_type": input_type})
            return [d.embedding for d in resp.data]

        return await self._run("embed", model, payload, call)

    async def image(self, prompt: str, seed: int) -> bytes:
        payload = {"prompt": prompt, "mode": "base", "steps": 4, "seed": seed}

        async def call() -> str:
            resp = await self.http.post(settings.IMAGE_URL, json=payload, headers={
                "Authorization": f"Bearer {settings.NVIDIA_API_KEY}", "Accept": "application/json"})
            resp.raise_for_status()
            return resp.json()["artifacts"][0]["base64"]

        return base64.b64decode(await self._run("image", settings.IMAGE_URL, payload, call))


def parse_json(text: str) -> Any:
    """Takes the JSON object out of a model reply, ignoring fences, stray words, and the
    <think>...</think> reasoning that some models write first."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    if "<think>" in text:  # reasoning cut off before it closed: drop the unfinished part
        text = text.split("<think>")[0]
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        raise ValueError("The reply has no JSON object.")
    return json.loads(text[start:end + 1])


client = NimClient()
