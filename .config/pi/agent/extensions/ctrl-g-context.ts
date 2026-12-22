/**
 * ctrl-g-context
 *
 * Makes Ctrl+G (the external editor) show the last response you received as
 * plain text below a "scissors" line, with your prompt above it, so you can
 * refer to it while writing the next prompt in vim without it being included
 * in what you send.
 *
 * How it fits together
 * --------------------
 * pi's Ctrl+G opens the command configured in the `externalEditor` setting on
 * a temp file containing the current prompt text. This extension does not open
 * the editor itself (an in-process extension can't hand the TTY to vim). It
 * only captures the most recent assistant *text* response and writes it to a
 * per-session file. The `externalEditor` command is pointed at a small wrapper
 * script (bin/ctrl-g-editor.sh) that reads that file, appends it below a
 * scissors line as plain text, launches your real editor, and then strips the
 * context back out before pi reads the prompt.
 *
 * Per-session isolation
 * ---------------------
 * The context file is keyed on the session id so that sessions running in
 * parallel never read each other's last response. Each session gets its own
 * file (ctrl-g-last-response.<session-id>.md); an explicit
 * PI_CTRLG_CONTEXT_FILE override, if set, always wins.
 *
 * IMPORTANT: the session id must come from ctx.sessionManager.getSessionId()
 * inside session_start, NOT from process.env.PI_SESSION_ID. pi injects
 * PI_SESSION_ID into tool subprocesses (e.g. the bash tool), but it is not
 * populated in the extension host's own process.env at load time, so reading
 * it there resolves every session to the same "default" file.
 *
 * Setup performed on session_start:
 *   - Resolves this session's context file and exports PI_CTRLG_CONTEXT_FILE
 *     so the wrapper (a child process) can find it.
 *   - Clears the file so a new session never carries over a previous
 *     session's last response.
 *   - Sweeps stale per-session context files so they don't accumulate.
 *
 * You must set `externalEditor` in settings.json to the wrapper script:
 *   "externalEditor": "ctrl-g-editor.sh"
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

const CACHE_DIR = join(homedir(), ".cache", "pi");

// An explicit PI_CTRLG_CONTEXT_FILE override always wins; otherwise we use a
// per-session file. NOTE: PI_SESSION_ID is *not* reliably present in the
// extension's own process.env at load time (pi injects it into tool
// subprocesses, not the extension host), so we must read the session id from
// ctx.sessionManager inside session_start rather than from the environment.
const OVERRIDE_FILE = process.env.PI_CTRLG_CONTEXT_FILE;

// The active context file for this session. Resolved in session_start and used
// by the message_end handler. Defaults to a shared file only as a last resort.
let contextFile =
	OVERRIDE_FILE || join(CACHE_DIR, "ctrl-g-last-response.default.md");

function sessionContextFile(sessionId: string | undefined): string {
	if (OVERRIDE_FILE) return OVERRIDE_FILE;
	const id = sessionId && sessionId.length > 0 ? sessionId : "default";
	return join(CACHE_DIR, `ctrl-g-last-response.${id}.md`);
}

// Remove per-session context files that haven't been touched recently so they
// don't accumulate. The current session's file is always kept.
const STALE_MS = 7 * 24 * 60 * 60 * 1000;
function sweepStaleContextFiles(keepFile: string): void {
	let entries: string[];
	try {
		entries = readdirSync(CACHE_DIR);
	} catch {
		return; // Cache dir may not exist yet; nothing to sweep.
	}
	const keep = basename(keepFile);
	const now = Date.now();
	for (const name of entries) {
		if (name === keep) continue;
		if (
			!name.startsWith("ctrl-g-last-response.") ||
			!name.endsWith(".md")
		) {
			continue;
		}
		const file = join(CACHE_DIR, name);
		try {
			if (now - statSync(file).mtimeMs > STALE_MS) {
				rmSync(file, { force: true });
			}
		} catch {
			// Best-effort; ignore files we can't stat or remove.
		}
	}
}

/** Pull the plain-text portion out of an assistant message's content blocks. */
function extractText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter(
			(block): block is { type: string; text: string } =>
				!!block &&
				typeof block === "object" &&
				(block as { type?: unknown }).type === "text" &&
				typeof (block as { text?: unknown }).text === "string",
		)
		.map((block) => block.text)
		.join("\n")
		.trim();
}

export default function activate(pi: ExtensionAPI) {
	// Resolve the per-session context file once the session is known, and
	// expose it to the external-editor wrapper (a child process). This runs on
	// startup as well as on new/resume/fork, so the wrapper always points at
	// the current session's file.
	pi.on("session_start", async (event, ctx) => {
		const sessionId = ctx.sessionManager?.getSessionId?.();
		contextFile = sessionContextFile(sessionId);
		process.env.PI_CTRLG_CONTEXT_FILE = contextFile;

		// Start non-resumed sessions with a clean slate so they never show an
		// unrelated session's last response. On "resume" the file already holds
		// this session's own last response, so leave it intact.
		const reason = (event as { reason?: string } | undefined)?.reason;
		if (reason !== "resume") {
			try {
				mkdirSync(dirname(contextFile), { recursive: true });
				writeFileSync(contextFile, "", "utf8");
			} catch {
				// Best-effort; ignore write failures.
			}
		}
		sweepStaleContextFiles(contextFile);
	});

	pi.on("message_end", async (event) => {
		if (event.message.role !== "assistant") return;

		const text = extractText(event.message.content);
		// Only overwrite when this assistant turn actually produced prose, so a
		// trailing tool-only turn doesn't wipe the last real answer.
		if (!text) return;

		try {
			mkdirSync(dirname(contextFile), { recursive: true });
			writeFileSync(contextFile, text, "utf8");
		} catch {
			// Best-effort; never break the turn over a context-file write.
		}
	});
}
