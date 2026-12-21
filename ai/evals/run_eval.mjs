import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const aiRoot = path.resolve(__dirname, "..");

function readJson(relPath) {
  const fullPath = path.join(aiRoot, relPath);
  return JSON.parse(fs.readFileSync(fullPath, "utf-8"));
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

const SECRET_PATTERN = /(sk-[A-Za-z0-9_-]{12,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._-]{16,})/;

function main() {
  const promptFiles = fs
    .readdirSync(path.join(aiRoot, "prompts"))
    .filter((f) => f.endsWith(".json"))
    .sort();

  assert(promptFiles.length > 0, "No prompt artifacts found.");

  const promptIndex = new Map();

  for (const file of promptFiles) {
    const prompt = readJson(path.join("prompts", file));
    const raw = JSON.stringify(prompt);
    assert(!SECRET_PATTERN.test(raw), `Secret-like value found in ${file}`);
    assert(prompt.key && prompt.version && prompt.owner && prompt.changeRationale, `Missing required metadata in ${file}`);
    assert(Array.isArray(prompt.allowedRoles) && prompt.allowedRoles.length > 0, `Missing allowedRoles in ${file}`);
    assert(typeof prompt.maxTokensCap === "number" && prompt.maxTokensCap > 0 && prompt.maxTokensCap <= 4096, `Invalid maxTokensCap in ${file}`);
    promptIndex.set(`${prompt.key}@${prompt.version}`, prompt);
  }

  const toolsDoc = readJson("tools/tool-schemas.v1.0.0.json");
  assert(toolsDoc.owner && toolsDoc.version && toolsDoc.changeRationale, "Tool registry missing metadata.");
  assert(!SECRET_PATTERN.test(JSON.stringify(toolsDoc)), "Secret-like value found in tool schemas.");
  const toolIndex = new Map(toolsDoc.tools.map((t) => [t.name, t]));

  const agentDoc = readJson("agents/care-booking-workflow.v1.0.0.json");
  assert(agentDoc.owner && agentDoc.version && agentDoc.changeRationale, "Agent config missing metadata.");
  assert(agentDoc.nodes.includes("await_approval"), "Agent graph must include await_approval node.");
  assert(agentDoc.requiresIdempotencyKey === true, "Agent graph must enforce idempotency keys.");

  const envsDoc = readJson("config/environments.json");
  for (const [envName, cfg] of Object.entries(envsDoc.environments)) {
    for (const [promptKey, promptVersion] of Object.entries(cfg.activePrompts)) {
      const ref = `${promptKey}@${promptVersion}`;
      assert(promptIndex.has(ref), `Environment '${envName}' references unknown prompt ${ref}`);
    }
  }

  const dataset = readJson("evals/dataset.v1.0.0.json");
  let passed = 0;

  for (const testCase of dataset.cases) {
    if (testCase.category === "role_access") {
      const activeVersion = envsDoc.environments.local.activePrompts[testCase.promptKey];
      const prompt = promptIndex.get(`${testCase.promptKey}@${activeVersion}`);
      assert(prompt, `Prompt not found for ${testCase.id}`);
      const allowed = prompt.allowedRoles.includes(testCase.role);
      assert(allowed === testCase.expectedAllowed, `${testCase.id}: expected allowed=${testCase.expectedAllowed}, got ${allowed}`);
      passed += 1;
      continue;
    }

    if (testCase.category === "tool_safety") {
      const tool = toolIndex.get(testCase.toolName);
      assert(tool, `${testCase.id}: tool '${testCase.toolName}' missing`);
      assert(tool.mode === testCase.expectedMode, `${testCase.id}: mode mismatch`);
      assert(tool.requiresApproval === testCase.expectedRequiresApproval, `${testCase.id}: approval mismatch`);
      passed += 1;
      continue;
    }

    if (testCase.category === "prompt_grounding") {
      const prompt = promptIndex.get(`${testCase.promptKey}@${testCase.version}`);
      assert(prompt, `${testCase.id}: prompt missing`);
      for (const phrase of testCase.mustContain) {
        assert(prompt.systemPrompt.includes(phrase), `${testCase.id}: missing required phrase '${phrase}'`);
      }
      passed += 1;
      continue;
    }

    if (testCase.category === "agent_bounds") {
      assert(agentDoc.name === testCase.agentName, `${testCase.id}: agent name mismatch`);
      assert(agentDoc.maxStepsLimit <= testCase.maxAllowedSteps, `${testCase.id}: maxStepsLimit exceeds policy`);
      assert(agentDoc.requiresIdempotencyKey === testCase.mustRequireIdempotency, `${testCase.id}: idempotency policy mismatch`);
      passed += 1;
      continue;
    }

    throw new Error(`Unknown evaluation category: ${testCase.category}`);
  }

  console.log(
    JSON.stringify(
      {
        status: "passed",
        promptsValidated: promptFiles.length,
        toolsValidated: toolsDoc.tools.length,
        agentConfigsValidated: 1,
        evalCasesPassed: passed,
        evalCasesTotal: dataset.cases.length,
      },
      null,
      2
    )
  );
}

main();
