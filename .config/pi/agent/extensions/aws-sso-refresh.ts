import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

/**
 * aws-sso-refresh
 *
 * Automatically re-authenticates an expired AWS SSO session.
 *
 * How it works:
 *  - Watches bash tool results for the well-known AWS SSO "token expired"
 *    error messages.
 *  - Also watches failed assistant turns (`message_end` with stopReason
 *    "error"). This is how a provider whose credentials come from AWS SSO
 *    (e.g. Amazon Bedrock) surfaces an expired session: the LLM request
 *    itself fails before any tool runs.
 *  - When one is detected it runs `aws sso login` (scoped to the profile /
 *    sso-session used by the failing command, when it can figure it out),
 *    which opens the browser to complete the SSO flow.
 *  - For bash failures it annotates the tool result so the model re-runs the
 *    command. For provider failures it re-sends the last user prompt once the
 *    session is refreshed, so the turn that just failed is retried
 *    automatically.
 *
 * A `/aws-sso-refresh [profile]` command is also registered for manual use.
 *
 * Config (environment variables):
 *  - AWS_SSO_REFRESH_DISABLE=1   Disable the automatic reactive refresh.
 *  - AWS_SSO_REFRESH_CONFIRM=1   Ask before opening the browser.
 *  - AWS_SSO_REFRESH_TIMEOUT_MS  Login timeout in ms (default 180000).
 */

// Patterns that indicate an expired / invalid AWS SSO session.
// Cover the AWS CLI (botocore) wording plus the aws-sdk-go / wrapper variants
// ("... is invalid", "failed to refresh cached credentials", etc.).
const SSO_EXPIRED_PATTERNS: RegExp[] = [
  /error loading sso token/i,
  /the sso session associated with this profile has expired/i,
  /the sso session associated with this profile is invalid/i,
  /token has expired and refresh failed/i,
  /the sso session'?s token has expired/i,
  /session associated with this profile has expired or is otherwise invalid/i,
  /run aws sso login with the corresponding profile/i,
  /aws sso login .* corresponding profile/i,
  /failed to refresh cached credentials/i,
  /expired ?token(exception)?/i,
  /the security token included in the request is expired/i,
  /sso session .* (has expired|is (otherwise )?invalid)/i,
];

const LOGIN_TIMEOUT_MS = Number(process.env.AWS_SSO_REFRESH_TIMEOUT_MS) || 180_000;
// Avoid re-triggering repeatedly for the same expiry storm.
const DEBOUNCE_MS = 15_000;

function isSsoExpiredError(text: string): boolean {
  if (!text) return false;
  // Only bother if the failure is clearly SSO/credentials related.
  const looksAwsRelated = /sso|token|credential|profile/i.test(text);
  if (!looksAwsRelated) return false;
  return SSO_EXPIRED_PATTERNS.some((re) => re.test(text));
}

/** Pull the readable text out of a tool result content array. */
function contentToText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((part: any) => (part && typeof part.text === "string" ? part.text : ""))
    .join("\n");
}

/**
 * Best-effort extraction of the AWS profile from a shell command, e.g.
 *   aws s3 ls --profile lw-prod
 *   AWS_PROFILE=lw-dev aws sts get-caller-identity
 *   aws --profile=lw-prod ecr get-login-password
 */
function detectProfile(command: string | undefined): string | undefined {
  if (!command) return process.env.AWS_PROFILE || undefined;

  const flag =
    command.match(/--profile[=\s]+["']?([A-Za-z0-9._-]+)["']?/) ??
    command.match(/-\s*-profile[=\s]+["']?([A-Za-z0-9._-]+)["']?/);
  if (flag) return flag[1];

  const envInline = command.match(/AWS_PROFILE=["']?([A-Za-z0-9._-]+)["']?/);
  if (envInline) return envInline[1];

  return process.env.AWS_PROFILE || undefined;
}

/** Run `aws sso login`, returning true on success. */
async function runSsoLogin(
  pi: ExtensionAPI,
  profile: string | undefined,
  signal: AbortSignal | undefined,
): Promise<{ ok: boolean; message: string }> {
  const args = ["sso", "login"];
  if (profile) args.push("--profile", profile);

  try {
    const result = await pi.exec("aws", args, {
      signal,
      timeout: LOGIN_TIMEOUT_MS,
    });
    if (result.code === 0) {
      return { ok: true, message: (result.stdout || result.stderr || "").trim() };
    }
    return {
      ok: false,
      message: (result.stderr || result.stdout || `exit code ${result.code}`).trim(),
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export default function (pi: ExtensionAPI) {
  let lastRefreshAt = 0;
  let refreshing = false;

  // Track the last real user prompt so a provider-auth failure can be retried
  // automatically after the SSO session is refreshed. We only retry once per
  // prompt to avoid loops when login does not actually fix the credentials.
  let lastUserPrompt: string | undefined;
  let retriedForPrompt = false;
  let pendingRetry = false;

  const disabled = process.env.AWS_SSO_REFRESH_DISABLE === "1";
  const wantConfirm = process.env.AWS_SSO_REFRESH_CONFIRM === "1";

  async function refresh(
    ctx: ExtensionContext,
    profile: string | undefined,
    signal: AbortSignal | undefined,
  ): Promise<boolean> {
    const label = profile ? `profile "${profile}"` : "default profile";
    ctx.ui.setStatus("aws-sso", `Refreshing AWS SSO (${label})…`);
    ctx.ui.notify(`AWS SSO session expired — running "aws sso login" for ${label}…`, "warning");

    const { ok, message } = await runSsoLogin(pi, profile, signal);

    ctx.ui.setStatus("aws-sso", undefined);
    if (ok) {
      lastRefreshAt = Date.now();
      ctx.ui.notify(`AWS SSO session refreshed for ${label}.`, "info");
    } else {
      ctx.ui.notify(`AWS SSO login failed for ${label}: ${message}`, "error");
    }
    return ok;
  }

  // Reactive: detect expired SSO in bash output and refresh automatically.
  pi.on("tool_result", async (event, ctx) => {
    if (disabled) return;
    // Match the SSO error in the output regardless of exit status. Many
    // commands surface an expired-SSO error but still exit 0 (piped output,
    // `cmd && aws ...`, Go/CLI wrappers, etc.), so gating on `event.isError`
    // caused the auto-refresh to silently skip those cases.
    if (event.toolName !== "bash") return;

    const text = contentToText(event.content);
    if (!isSsoExpiredError(text)) return;

    if (refreshing) return;
    if (Date.now() - lastRefreshAt < DEBOUNCE_MS) return;

    const command = (event.input as { command?: string } | undefined)?.command;
    const profile = detectProfile(command);

    if (wantConfirm && ctx.hasUI) {
      const label = profile ? `profile "${profile}"` : "the default profile";
      const proceed = await ctx.ui.confirm(
        "AWS SSO expired",
        `Run "aws sso login" for ${label}? This opens your browser.`,
        { timeout: 20_000 },
      );
      if (!proceed) return;
    }

    refreshing = true;
    try {
      const ok = await refresh(ctx, profile, ctx.signal);
      if (!ok) return;
    } finally {
      refreshing = false;
    }

    // Nudge the model to retry now that credentials are valid again.
    return {
      content: [
        ...(Array.isArray(event.content) ? event.content : []),
        {
          type: "text",
          text:
            "\n\n[aws-sso-refresh] The AWS SSO session had expired and was " +
            "automatically refreshed via `aws sso login`. Re-run the command above.",
        },
      ],
    };
  });

  // Remember the last user-typed prompt (not our own injected retries) so we
  // can replay it after refreshing an SSO-backed model provider.
  pi.on("input", (event) => {
    if (event.source === "extension") return;
    const text = (event.text || "").trim();
    if (!text || text.startsWith("/")) return;
    lastUserPrompt = text;
    retriedForPrompt = false;
  });

  // Reactive: detect expired SSO in a failed assistant turn. When the active
  // model's credentials come from AWS SSO (e.g. Amazon Bedrock), the LLM call
  // fails before any tool runs and surfaces as an assistant message with
  // stopReason "error" and an errorMessage — never as a bash tool_result.
  pi.on("message_end", async (event, ctx) => {
    if (disabled) return;
    const msg = event.message as {
      role?: string;
      stopReason?: string;
      errorMessage?: string;
    };
    if (msg.role !== "assistant" || msg.stopReason !== "error") return;

    const text = msg.errorMessage ?? "";
    if (!isSsoExpiredError(text)) return;

    if (refreshing) return;
    if (Date.now() - lastRefreshAt < DEBOUNCE_MS) return;

    // The failing "command" is the LLM request itself, so fall back to the
    // ambient AWS_PROFILE (mirrors how the provider resolves credentials).
    const profile = detectProfile(undefined);

    if (wantConfirm && ctx.hasUI) {
      const label = profile ? `profile "${profile}"` : "the default profile";
      const proceed = await ctx.ui.confirm(
        "AWS SSO expired",
        `The model provider could not authenticate. Run "aws sso login" for ${label}? This opens your browser.`,
        { timeout: 20_000 },
      );
      if (!proceed) return;
    }

    refreshing = true;
    let ok = false;
    try {
      ok = await refresh(ctx, profile, ctx.signal);
    } finally {
      refreshing = false;
    }
    if (!ok) return;

    // Queue a one-shot retry of the prompt that just failed. Perform the actual
    // re-send from agent_settled, where the run has fully ended and Pi is idle.
    if (lastUserPrompt && !retriedForPrompt) {
      pendingRetry = true;
    }
  });

  // Perform the deferred retry once the failed run has fully settled.
  pi.on("agent_settled", (_event, ctx) => {
    if (!pendingRetry || refreshing) return;
    if (!lastUserPrompt || retriedForPrompt) {
      pendingRetry = false;
      return;
    }
    pendingRetry = false;
    retriedForPrompt = true;
    const prompt = lastUserPrompt;
    ctx.ui.notify("AWS SSO refreshed — retrying your last message…", "info");
    try {
      pi.sendUserMessage(prompt);
    } catch (err) {
      ctx.ui.notify(
        `Could not auto-retry after SSO refresh: ${err instanceof Error ? err.message : String(err)}`,
        "error",
      );
    }
  });

  // Manual: /aws-sso-refresh [profile]
  pi.registerCommand("aws-sso-refresh", {
    description: "Re-authenticate the AWS SSO session (aws sso login)",
    handler: async (args, ctx) => {
      const profile = args.trim() || process.env.AWS_PROFILE || undefined;
      if (refreshing) {
        ctx.ui.notify("AWS SSO refresh already in progress.", "warning");
        return;
      }
      refreshing = true;
      try {
        await refresh(ctx, profile, ctx.signal);
      } finally {
        refreshing = false;
      }
    },
  });
}
