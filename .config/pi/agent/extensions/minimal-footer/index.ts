/**
 * minimal-footer
 *
 * Replaces pi's built-in footer with a compact two-line status:
 *
 *   Line 1:  <cwd>  ⑃ <worktree>  (<branch>)
 *   Line 2:  $<cost>  ·  <context%>/<window>            <provider>/<model>
 *
 * - The current working directory is shown with $HOME collapsed to "~".
 * - If the cwd lives inside a git worktree stored at
 *   "<project>/.pi/worktrees/<name>", the project dir is shown followed by the
 *   worktree's directory <name>. Otherwise the plain cwd is shown.
 * - The git branch is always appended in parentheses when in a repo.
 * - Token up/down/cache metrics are intentionally omitted; only cumulative
 *   session cost and current context-window usage are shown.
 */

import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { homedir } from "node:os";
import { isAbsolute, relative, resolve, sep } from "node:path";

const WORKTREE_MARKER = `.pi${sep}worktrees${sep}`;

/** Collapse an absolute path's home prefix to "~". */
function collapseHome(dir: string): string {
	const home = process.env.HOME || process.env.USERPROFILE || homedir();
	if (!home) return dir;
	const rel = relative(resolve(home), resolve(dir));
	const inside = rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
	if (!inside) return dir;
	return rel === "" ? "~" : `~${sep}${rel}`;
}

/**
 * If cwd is inside "<project>/.pi/worktrees/<name>[/...]", return the project
 * dir and the worktree directory name. Otherwise return null.
 */
function detectWorktree(cwd: string): { project: string; name: string } | null {
	const idx = cwd.indexOf(WORKTREE_MARKER);
	if (idx === -1) return null;
	const project = cwd.slice(0, idx).replace(new RegExp(`${sep}+$`), "");
	const rest = cwd.slice(idx + WORKTREE_MARKER.length);
	const name = rest.split(sep)[0];
	if (!name) return null;
	return { project, name };
}

/** Map a thinking level to a short label and its matching theme color. */
const THINKING_META: Record<ThinkingLevel, { label: string; color: string }> = {
	off: { label: "off", color: "thinkingOff" },
	minimal: { label: "min", color: "thinkingMinimal" },
	low: { label: "low", color: "thinkingLow" },
	medium: { label: "med", color: "thinkingMedium" },
	high: { label: "high", color: "thinkingHigh" },
	xhigh: { label: "xhigh", color: "thinkingXhigh" },
	max: { label: "max", color: "thinkingMax" },
};

/** Widest thinking label, so the model segment stays put when it changes. */
const THINKING_LABEL_WIDTH = Math.max(...Object.values(THINKING_META).map((m) => m.label.length));

/** Compact token/number formatting: 999, 1.2k, 42k, 1.5M. */
function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	if (count < 10000000) return `${(count / 1000000).toFixed(1)}M`;
	return `${Math.round(count / 1000000)}M`;
}

export default function (pi: ExtensionAPI) {
	pi.on("session_start", (_event, ctx) => {
		let footerTui: { requestRender(): void } | undefined;
		pi.on("thinking_level_select", () => footerTui?.requestRender());

		ctx.ui.setFooter((tui, theme, footerData) => {
			footerTui = tui;
			const unsubBranch = footerData.onBranchChange(() => tui.requestRender());
			return {
				dispose: unsubBranch,
				invalidate() {},
				render(fullWidth: number): string[] {
					// Reserve one blank column on each side.
					const width = Math.max(0, fullWidth - 2);
					// ----- Line 1: location -----
					const cwd = ctx.sessionManager.getCwd();
					const wt = detectWorktree(cwd);
					let location: string;
					if (wt) {
						location =
							theme.fg("mdLink", collapseHome(wt.project)) +
							theme.fg("muted", "  ") +
							theme.bold(theme.fg("accent", wt.name));
					} else {
						location = theme.fg("mdLink", collapseHome(cwd));
					}

					const branch = footerData.getGitBranch();
					if (branch) {
						location +=
							theme.fg("muted", " (") + theme.fg("success", branch) + theme.fg("muted", ")");
					}

					const line1 = truncateToWidth(location, width, theme.fg("dim", "..."));

					// ----- Line 2: model + cost + context -----
					const modelId = ctx.model?.id ?? "?";
					const provider = ctx.model?.provider ?? "?";
					const level = pi.getThinkingLevel();
					const thinking = THINKING_META[level] ?? THINKING_META.off;
					const thinkingStr = theme.fg(thinking.color, thinking.label.padEnd(THINKING_LABEL_WIDTH));
					const modelStr =
						theme.fg("muted", `${provider}/`) +
						theme.fg("accent", modelId) +
						theme.fg("muted", " ") +
						thinkingStr;

					let cost = 0;
					for (const e of ctx.sessionManager.getEntries()) {
						if (e.type === "message" && e.message.role === "assistant") {
							cost += (e.message as AssistantMessage).usage.cost.total;
						} else if (e.type === "message" && e.message.role === "toolResult" && e.message.usage) {
							cost += e.message.usage.cost.total;
						} else if ((e.type === "branch_summary" || e.type === "compaction") && e.usage) {
							cost += e.usage.cost.total;
						}
					}
					const costStr = theme.fg("warning", `$${cost.toFixed(3)}`);

					const usage = ctx.getContextUsage();
					const window = usage?.contextWindow ?? ctx.model?.contextWindow ?? 0;
					const percent = usage?.percent ?? null;
					const ctxText =
						percent === null
							? `?/${formatTokens(window)}`
							: `${percent.toFixed(1)}%/${formatTokens(window)}`;
					let ctxStr: string;
					if (percent !== null && percent > 90) ctxStr = theme.fg("error", ctxText);
					else if (percent !== null && percent > 70) ctxStr = theme.fg("warning", ctxText);
					else ctxStr = theme.fg("success", ctxText);

					const sep2 = theme.fg("muted", "  ·  ");
					const left = `${costStr}${sep2}${ctxStr}`;

					// Right-align the model/provider segment. Drop it if there isn't
					// room for both segments plus a single-space gap.
					const leftW = visibleWidth(left);
					const rightW = visibleWidth(modelStr);
					let line2: string;
					if (leftW + 1 + rightW <= width) {
						const gap = " ".repeat(width - leftW - rightW);
						line2 = `${left}${gap}${modelStr}`;
					} else {
						line2 = truncateToWidth(left, width, theme.fg("dim", "..."));
					}

					return [` ${line1} `, ` ${line2} `];
				},
			};
		});
	});
}
