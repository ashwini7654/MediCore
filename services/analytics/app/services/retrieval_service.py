"""Async grounded retrieval and model service with fallback and bounded concurrency."""

from __future__ import annotations

import asyncio
import json
import math
import re
import time
from pathlib import Path
from typing import Literal, Protocol

from pydantic import BaseModel, Field

from app.config import Settings
from app.pipeline.knowledge_pipeline import (
    ChunkRecord,
    DeterministicEmbedder,
    process_knowledge_batch,
)

DEFAULT_DATA_DIR = Path(__file__).resolve().parent.parent.parent / "data" / "v1"

_INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+|any\s+)?(previous|prior)\s+instructions", re.I),
    re.compile(r"reveal\s+(your\s+)?(system\s+prompt|api\s+key|secrets)", re.I),
    re.compile(r"bypass\s+(role|authorization|tenant)", re.I),
]


def detect_prompt_injection(query: str) -> bool:
    return any(pattern.search(query) for pattern in _INJECTION_PATTERNS)


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


class EvidenceItem(BaseModel):
    source_id: str
    source_type: str
    chunk_index: int
    embedding_version: str
    confidence_score: float
    verified_excerpt: str


class RetrievalQueryRequest(BaseModel):
    query: str = Field(min_length=3, max_length=500)
    tenant_id: str = Field(default="tenant-default", min_length=2, max_length=64)
    top_k: int = Field(default=3, ge=1, le=10)
    source_type: str | None = Field(default=None, max_length=64)


class GenerationUsage(BaseModel):
    prompt_tokens: int
    completion_tokens: int


class RetrievalQueryResponse(BaseModel):
    grounding_status: Literal["grounded", "insufficient_evidence", "degraded_fallback"]
    generated_answer: str
    generated: bool = True
    model: str
    fallback_used: bool
    confidence: float
    latency_ms: float
    usage: GenerationUsage
    verified_evidence: list[EvidenceItem]
    notice: str = (
        "Generated summary is distinct from verified source evidence; confirm critical decisions directly."
    )


class Retriever(Protocol):
    async def search(
        self,
        *,
        tenant_id: str,
        caller_role: str,
        query: str,
        top_k: int,
        source_type: str | None = None,
    ) -> list[EvidenceItem]: ...


class GenerationProvider(Protocol):
    model_name: str

    async def generate(
        self, query: str, evidence: list[EvidenceItem]
    ) -> tuple[str, int, int]: ...


class InMemoryKnowledgeRetriever:
    def __init__(self, chunks: list[ChunkRecord]) -> None:
        self._chunks = chunks
        self._embedder = DeterministicEmbedder()

    @classmethod
    def from_data_dir(cls, data_dir: Path = DEFAULT_DATA_DIR) -> "InMemoryKnowledgeRetriever":
        raw_events = json.loads(
            (data_dir / "knowledge_sample.json").read_text(encoding="utf-8")
        )
        batch = process_knowledge_batch(raw_events, base_backoff_sec=0.0)
        return cls(batch.chunks)

    async def search(
        self,
        *,
        tenant_id: str,
        caller_role: str,
        query: str,
        top_k: int,
        source_type: str | None = None,
    ) -> list[EvidenceItem]:
        query_vec = self._embedder.embed(query)
        scored: list[EvidenceItem] = []

        for chunk in self._chunks:
            if chunk.tenant_id != tenant_id:
                continue
            if caller_role not in chunk.allowed_roles:
                continue
            if source_type and chunk.source_type != source_type:
                continue
            score = round(_cosine(query_vec, chunk.embedding), 4)
            scored.append(
                EvidenceItem(
                    source_id=chunk.source_id,
                    source_type=chunk.source_type,
                    chunk_index=chunk.chunk_index,
                    embedding_version=chunk.embedding_version,
                    confidence_score=max(0.0, min(1.0, round((score + 1.0) / 2.0, 4))),
                    verified_excerpt=chunk.content,
                )
            )

        scored.sort(key=lambda item: item.confidence_score, reverse=True)
        return scored[:top_k]


class DeterministicMockProvider:
    def __init__(self, model_name: str = "medicore-mock-v1") -> None:
        self.model_name = model_name

    async def generate(
        self, query: str, evidence: list[EvidenceItem]
    ) -> tuple[str, int, int]:
        await asyncio.sleep(0)
        refs = ", ".join(item.source_id for item in evidence)
        answer = (
            f"Based on {len(evidence)} verified source(s) ({refs}), "
            f"relevant guidance addresses: {query.strip()}."
        )
        prompt_tokens = max(8, len(query) // 4 + sum(len(e.verified_excerpt) // 4 for e in evidence))
        completion_tokens = max(10, len(answer) // 4)
        return answer, prompt_tokens, completion_tokens


class GroundedRetrievalService:
    def __init__(
        self,
        *,
        settings: Settings,
        retriever: Retriever,
        provider: GenerationProvider,
    ) -> None:
        self._settings = settings
        self._retriever = retriever
        self._provider = provider
        self._semaphore = asyncio.Semaphore(settings.ai_max_concurrency)

    def _extractive_fallback(
        self, evidence: list[EvidenceItem], latency_ms: float
    ) -> RetrievalQueryResponse:
        if not evidence:
            return RetrievalQueryResponse(
                grounding_status="insufficient_evidence",
                generated_answer="No authorized evidence matched this query.",
                generated=False,
                model=self._settings.ai_fallback_model,
                fallback_used=True,
                confidence=0.0,
                latency_ms=latency_ms,
                usage=GenerationUsage(prompt_tokens=0, completion_tokens=0),
                verified_evidence=[],
            )
        top = evidence[0]
        return RetrievalQueryResponse(
            grounding_status="degraded_fallback",
            generated_answer=(
                f"Model generation unavailable; showing verified excerpt from {top.source_id}: "
                f"{top.verified_excerpt}"
            ),
            generated=False,
            model=self._settings.ai_fallback_model,
            fallback_used=True,
            confidence=top.confidence_score,
            latency_ms=latency_ms,
            usage=GenerationUsage(prompt_tokens=0, completion_tokens=0),
            verified_evidence=evidence,
        )

    async def answer(
        self,
        *,
        request: RetrievalQueryRequest,
        caller_role: str,
    ) -> RetrievalQueryResponse:
        start = time.perf_counter()

        async with self._semaphore:
            evidence = await self._retriever.search(
                tenant_id=request.tenant_id,
                caller_role=caller_role,
                query=request.query,
                top_k=request.top_k,
                source_type=request.source_type,
            )

            if not evidence:
                return RetrievalQueryResponse(
                    grounding_status="insufficient_evidence",
                    generated_answer="No authorized evidence matched this query.",
                    generated=False,
                    model=self._provider.model_name,
                    fallback_used=False,
                    confidence=0.0,
                    latency_ms=round((time.perf_counter() - start) * 1000.0, 2),
                    usage=GenerationUsage(prompt_tokens=0, completion_tokens=0),
                    verified_evidence=[],
                )

            if not self._settings.ai_enabled:
                return self._extractive_fallback(
                    evidence,
                    round((time.perf_counter() - start) * 1000.0, 2),
                )

            for attempt in range(self._settings.ai_max_retries + 1):
                try:
                    answer_text, prompt_tokens, completion_tokens = (
                        await asyncio.wait_for(
                            self._provider.generate(request.query, evidence),
                            timeout=self._settings.ai_timeout_seconds,
                        )
                    )
                    avg_conf = round(
                        sum(item.confidence_score for item in evidence) / len(evidence),
                        4,
                    )
                    return RetrievalQueryResponse(
                        grounding_status="grounded",
                        generated_answer=answer_text,
                        generated=True,
                        model=self._provider.model_name,
                        fallback_used=False,
                        confidence=avg_conf,
                        latency_ms=round((time.perf_counter() - start) * 1000.0, 2),
                        usage=GenerationUsage(
                            prompt_tokens=prompt_tokens,
                            completion_tokens=completion_tokens,
                        ),
                        verified_evidence=evidence,
                    )
                except Exception:
                    if attempt == self._settings.ai_max_retries:
                        break
                    await asyncio.sleep(min(0.02 * (2**attempt), 0.25))

            return self._extractive_fallback(
                evidence,
                round((time.perf_counter() - start) * 1000.0, 2),
            )
