# Prompt Change Review: `clinical_summary` `1.0.0` -> `1.1.0`

- **Owner**: `clinical-platform`
- **Status**: Approved
- **Change rationale**: Tighten grounding language, explicitly refuse unsupported diagnostic inference, and reduce `maxTokensCap` from `512` to `448` with at most 4 concise bullet points.

## Before vs. After

| Dimension | `1.0.0` (Before) | `1.1.0` (After) |
| --- | --- | --- |
| Grounding rule | "Summarize only authorized context concisely" | "Summarize only verified authorized context; explicitly state if evidence is insufficient" |
| Clinical safety | Implicit | Explicit refusal to infer diagnoses or treatment plans |
| Token ceiling | `512` | `448` (reduces cost and tail latency) |
| Key points | Unbounded in prompt text | Capped at 4 concise points |

## Risk Review

- **Behavior**: Slightly shorter summaries when encounter context is dense; clearer uncertainty statement on sparse records.
- **Security**: Strengthens resistance against unsupported clinical extrapolation and keeps JSON output schema unchanged.
- **Cost & latency**: ~12.5% lower maximum completion token cap.
- **Regression risk**: Low; verified against `ai/evals/dataset.v1.0.0.json` via `npm run eval:ai`.

## Rollback Path

To revert to the previously approved `clinical_summary@1.0.0`:

1. Update `activePrompts.clinical_summary` from `"1.1.0"` to `"1.0.0"` in `ai/config/environments.json`.
2. Re-run `npm run eval:ai` to verify schema and guardrail checks pass.
3. Deploy the configuration update (no database migration required).
