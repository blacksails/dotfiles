/**
 * model-provider-filter
 *
 * Restricts the amazon-bedrock provider's /model list to models matching a
 * whitelist of glob patterns. Native AWS auth (AWS_PROFILE / AWS_REGION / ...)
 * is preserved: only model filtering is added, everything else is delegated to
 * the built-in provider.
 *
 * Configure the whitelist in either place (env var wins):
 *
 *   1. Env var  PI_BEDROCK_MODEL_FILTER="private-value,eu.*claude*"
 *      Env var  PI_BEDROCK_MODEL_FILTER_EXCLUDE="private-value"
 *   2. JSON file <config-dir>/model-provider-filter.json
 *        { "include": ["private-value"], "exclude": ["private-value"] }
 *
 *      <config-dir> is $PI_CODING_AGENT_DIR when set, else ~/.pi/agent.
 *
 * Patterns are matched (case-insensitively) against both the bare model id
 * and "amazon-bedrock/<id>". Supports glob wildcards: * (any run) and ? (one
 * char). The list is first narrowed to models matching the include whitelist
 * (if none are configured, all Bedrock models pass this stage), then any model
 * matching an exclude pattern is removed from that result.
 */

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PROVIDER_ID = "amazon-bedrock";
const ENV_VAR = "PI_BEDROCK_MODEL_FILTER";
const ENV_VAR_EXCLUDE = "PI_BEDROCK_MODEL_FILTER_EXCLUDE";

/** Pi's config directory: $PI_CODING_AGENT_DIR if set, else ~/.pi/agent. */
function configDir(): string {
  const override = process.env.PI_CODING_AGENT_DIR;
  return override && override.trim() ? override : join(homedir(), ".pi", "agent");
}

const CONFIG_FILE = join(configDir(), "model-provider-filter.json");

/** Turn a glob pattern into an anchored, case-insensitive RegExp. */
function globToRegExp(glob: string): RegExp {
  const escaped = glob
    .trim()
    .replace(/[.+^${}()|[\]\\]/g, "\\$&") // escape regex specials
    .replace(/\*/g, ".*") // * -> any run
    .replace(/\?/g, "."); // ? -> single char
  return new RegExp(`^${escaped}$`, "i");
}

function splitEnv(value: string | undefined): string[] {
  if (!value || !value.trim()) return [];
  return value
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
}

function normalizeList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(String).map((p) => p.trim()).filter(Boolean);
}

/**
 * Load whitelist and exclude patterns. Env vars win over the JSON file, and
 * each list is resolved independently.
 */
function loadPatterns(notify?: (msg: string, level: string) => void): {
  include: string[];
  exclude: string[];
} {
  let include = splitEnv(process.env[ENV_VAR]);
  let exclude = splitEnv(process.env[ENV_VAR_EXCLUDE]);

  if (include.length === 0 || exclude.length === 0) {
    try {
      const raw = readFileSync(CONFIG_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (include.length === 0) include = normalizeList(parsed?.include);
      if (exclude.length === 0) exclude = normalizeList(parsed?.exclude);
    } catch (err: any) {
      // Missing file is fine; report malformed config.
      if (err?.code !== "ENOENT") {
        notify?.(`model-provider-filter: could not read ${CONFIG_FILE}: ${err.message}`, "warn");
      }
    }
  }

  return { include, exclude };
}

export default function activate(pi: any) {
  // Register inside session_start so ctx.modelRegistry is available.
  pi.on("session_start", async (_event: unknown, ctx: any) => {
    const notify = (msg: string, level: string) => ctx.ui?.notify?.(msg, level);

    const base = ctx.modelRegistry.getProvider(PROVIDER_ID);
    if (!base) return; // Bedrock not configured this session.

    const { include, exclude } = loadPatterns(notify);
    if (include.length === 0 && exclude.length === 0) {
      return; // Nothing configured; leave the Bedrock list unchanged.
    }

    const includeMatchers = include.map(globToRegExp);
    const excludeMatchers = exclude.map(globToRegExp);
    const matchesAny = (matchers: RegExp[], candidates: string[]) =>
      matchers.some((re) => candidates.some((c) => re.test(c)));
    const candidatesFor = (model: { id: string }) => [model.id, `${PROVIDER_ID}/${model.id}`];
    // Stage 1: keep only models matching the include whitelist (empty => all).
    const included = (model: { id: string }) =>
      includeMatchers.length === 0 || matchesAny(includeMatchers, candidatesFor(model));
    // Stage 2: drop anything matching an exclude pattern.
    const excluded = (model: { id: string }) => matchesAny(excludeMatchers, candidatesFor(model));
    const matches = (model: { id: string }) => included(model) && !excluded(model);

    const baseGetModels = base.getModels.bind(base);

    // Wrap the built-in provider: delegate everything, but narrow getModels()
    // (drives both the full catalog and the available list) and also add
    // filterModels as a belt-and-suspenders for the auth-gated path.
    const wrapped = {
      ...base,
      getModels: () => baseGetModels().filter(matches),
      stream: base.stream.bind(base),
      streamSimple: base.streamSimple.bind(base),
      ...(base.refreshModels ? { refreshModels: base.refreshModels.bind(base) } : {}),
      ...(base.fetchDeferred ? { fetchDeferred: base.fetchDeferred.bind(base) } : {}),
      ...(base.cancelDeferred ? { cancelDeferred: base.cancelDeferred.bind(base) } : {}),
      filterModels: (models: readonly { id: string }[]) => models.filter(matches),
    };

    pi.registerProvider(wrapped);
  });
}
