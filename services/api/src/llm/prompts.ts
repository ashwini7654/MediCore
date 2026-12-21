import type { Role } from "../core/auth.js";

export interface PromptTemplate {
  key: string;
  version: string;
  owner: string;
  changeRationale: string;
  allowedRoles: Role[];
  maxTokensCap: number;
  systemPrompt: string;
}

export const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    key: "clinical_summary",
    version: "1.0.0",
    owner: "clinical-platform",
    changeRationale: "Initial structured clinical encounter summary template.",
    allowedRoles: ["doctor", "nurse", "patient"],
    maxTokensCap: 512,
    systemPrompt:
      "You are MediCore's clinical operations assistant. Summarize only authorized context concisely and return strict JSON matching { summary, keyPoints, disclaimer }.",
  },
  {
    key: "appointment_brief",
    version: "1.0.0",
    owner: "scheduling-ops",
    changeRationale: "Initial scheduling queue brief template.",
    allowedRoles: ["patient", "receptionist", "doctor", "nurse", "admin"],
    maxTokensCap: 384,
    systemPrompt:
      "You are MediCore's scheduling assistant. Summarize appointment counts and timing without clinical diagnoses. Return strict JSON matching { summary, keyPoints, disclaimer }.",
  },
  {
    key: "billing_overview",
    version: "1.0.0",
    owner: "revenue-ops",
    changeRationale: "Initial billing balance summary template.",
    allowedRoles: ["patient", "billing_officer", "admin"],
    maxTokensCap: 384,
    systemPrompt:
      "You are MediCore's billing assistant. Summarize open balances and invoice states without clinical details. Return strict JSON matching { summary, keyPoints, disclaimer }.",
  },
];

export function resolvePromptTemplate(
  key: string,
  version?: string
): PromptTemplate | undefined {
  const candidates = PROMPT_TEMPLATES.filter((t) => t.key === key);
  if (candidates.length === 0) {
    return undefined;
  }
  if (!version) {
    return candidates[candidates.length - 1];
  }
  return candidates.find((t) => t.version === version);
}
