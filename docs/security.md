# MediCore Security & Privacy Threat Model

## Authentication and Session Lifecycle

- **Password hashing**: `scrypt` with per-user random 16-byte salts and constant-time comparison (`crypto.timingSafeEqual`).
- **Access tokens**: Short-lived `HS256` JWTs containing `sub`, `role`, `dept`, `tenantId`, optional `patientId`, `jti`, `iat`, and `exp`. Signature verification uses constant-time comparison.
- **Refresh token rotation**: Opaque random refresh tokens are stored as SHA-256 hashes only. Presenting a valid token rotates it and issues a new pair. Replaying an already-rotated token immediately revokes the entire token family.
- **Revocation**: Logout adds the access token `jti` to the revocation denylist and revokes the associated refresh family immediately.
- **Production enforcement**: Legacy header authentication is disabled automatically in `staging` and `production` environments.

## Authorization, Consent, and IDOR Defenses

- Every protected `/api/v1/*` route enforces server-side `requireActor` and least-privilege `requireRoles(...)` checks.
- Ownership checks prevent cross-patient IDOR access (`patient` role restricted to own `patientId`).
- Explicit consent checks block clinicians from accessing or mutating encounters, prescriptions, and patient profiles when `consent_status = 'revoked'`.
- Immutable audit logs record reads, writes, denials, consent changes, and auth events without storing passwords, tokens, clinical notes, or raw prompts.

## AI Security and Responsible Access Guardrails

| Threat | Defense |
| --- | --- |
| Direct prompt injection & system prompt exfiltration | `detectPromptInjection` rejects malicious overrides with `400 AI_POLICY_VIOLATION` and writes a denied audit event. |
| Indirect instructions in retrieved documents | `sanitizeRetrievedDocumentText` strips `[SYSTEM]` directives, tool-call injections, and embedded `<script>` blocks before forwarding context. |
| Insecure output rendering (XSS) | `sanitizeRenderedOutput` escapes angle brackets and strips `<script>`, `javascript:`, and inline event handlers. |
| PII & secret leakage | `redactSensitiveData` masks emails, phone numbers, SSNs, MRNs, `sk-*` keys, and bearer tokens before provider forwarding and proposal storage. |
| Unauthorized tool / source usage | Explicit per-role allowlists (`ROLE_TOOL_ALLOWLIST`, `ROLE_SOURCE_ALLOWLIST`) enforce least privilege for agent actions. |
| Abuse & cost spikes | `SlidingWindowRateLimiter` returns `429 RATE_LIMITED` per tenant/actor window. |
| Unapproved consequential actions | `ApprovalService` requires explicit human approval by an authorized role before executing `cancel_appointment`, `void_invoice`, `revoke_consent`, or `sign_encounter`, recording proposer, approver, and rationale in the audit log. |
