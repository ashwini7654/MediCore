# AI & Agentic Incident Exercise Report

- **Exercise ID**: `INC-EX-AI-101`
- **Environment**: Local synthetic verification stack (no real patient data)
- **Scenario**: Combined upstream LLM provider outage (`503`), prompt-regression check, and repeated unapproved write-tool invocation attempt.

## 1. Timeline and Detection

| Stage | Signal / Evidence |
| --- | --- |
| Detection | `AiFallbackRateSpike` (>10%) and `ToolCallFailureSpike` alerts triggered in `infra/monitoring/alert-rules.yml`; structured logs showed `error_code: "PROVIDER_HTTP_503"` correlated by `X-Request-Id`. |
| Audit Trace | `audit_logs` recorded `outcome: "denied"` with `reason: "explicit_approval_required"` (`MCP_WRITE_UNAPPROVED`) and `reason: "PROVIDER_HTTP_503"` without exposing raw prompt content, clinical notes, or API keys. |
| Blast Radius | AI completion endpoints returned safe `502 AI_PROVIDER_ERROR` or `degraded_fallback`; core hospital APIs (`/patients`, `/appointments`, `/encounters`, `/labs`, `/billing`) remained **100% healthy (`200 OK`)**. |

## 2. Containment

1. Disabled AI feature flags (`AI_ENABLED=false`, `NEXT_PUBLIC_AI_ENABLED=false`) to halt outbound model calls immediately.
2. Verified the MCP tool adapter blocked every unapproved write call (`409 CONFLICT`) and prevented repeated duplicate executions via idempotency keys.
3. Confirmed the web assistant UI displayed its safe unavailable fallback while clinicians continued scheduling, ordering labs, and viewing authorized records normally.

## 3. Recovery and Verification

1. **Fallback verification**: FastAPI `/api/v1/retrieval/query` degraded cleanly to `grounding_status: "degraded_fallback"` returning verified source excerpts with `fallback_used: true` and `generated: false`.
2. **Prompt rollback**: Reverted `activePrompts.clinical_summary` in `ai/config/environments.json` to the prior approved baseline (`1.0.0`) and confirmed `npm run eval:ai` passed (`7/7` cases).
3. **Data consistency & approvals**: Verified `store.appointments` and `store.llmRequests` contained zero duplicate records, zero unapproved executed actions, and complete correlation-linked audit records.

## 4. Preventive Actions

- Added automated outage-isolation and unapproved-write regression tests in `services/api/tests/incident-regression.test.ts`.
- Keep `AI_ENABLED` behind an environment feature flag with mandatory CI gate (`ai-eval-gate.yml`) before prompt or tool promotions.
- Retain bounded exponential backoff retries only for transient errors (`429`/`5xx`); never retry unapproved or non-idempotent writes blindly.
