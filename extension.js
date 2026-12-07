const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const cli = require('./cli');
const herdr = require('./herdr');
const rex = require('./rex');

// User-profile files (keybindings.json, settings.json, snippets) are served over
// vscode-userdata rather than file, but on desktop their fsPath is still the real path.
let SENDABLE_SCHEMES = ['file', 'vscode-userdata'];

async function backend() {
	let choice = cli.setting('backend');
	if (choice === 'herdr') {
		return herdr;
	}
	if (choice === 'rex') {
		return rex;
	}
	return (await rex.isRunning()) ? rex : herdr;
}

function realpath(dir) {
	try {
		return fs.realpathSync.native(dir);
	} catch {
		return dir;
	}
}

function isAtOrUnder(dir, root) {
	return dir === root || dir.startsWith(root + path.sep);
}

// Returns { agent, dir }, dir being the agent's resolved directory so the caller can
// compare it against the workspace root without resolving it a second time.
function pickAgent(agents, workspaceRoot) {
	const resolved = agents.map((agent) => ({ agent, dir: agent.dir ? realpath(agent.dir) : null }));

	const inWorkspace = workspaceRoot
		? resolved.filter((entry) => entry.dir && isAtOrUnder(entry.dir, workspaceRoot))
		: [];
	const candidates = inWorkspace.length ? inWorkspace : resolved;

	// Being focused beats any inferred ordering. Ties in recency keep the backend's
	// list order.
	let focused = candidates.filter((entry) => entry.agent.focused);
	return (focused.length ? focused : candidates).reduce((best, entry) =>
		entry.agent.recency > best.agent.recency ? entry : best
	);
}

function lineSuffix(selection) {
	if (selection.isEmpty) {
		return '';
	}
	let endLine = selection.end.line;
	// Selecting whole lines by dragging the gutter leaves the end at column 0 of the
	// line after the last one selected.
	if (selection.end.character === 0 && endLine > selection.start.line) {
		endLine -= 1;
	}
	const start = selection.start.line + 1;
	const end = endLine + 1;
	return start === end ? `:${start}` : `:${start}-${end}`;
}

// Returns { backend, agent, text }: the agent a send would target, the backend it lives
// in, and the exact text it would receive. Returns null when the active editor has no
// path to send.
async function resolveSend() {
	let editor = vscode.window.activeTextEditor;
	if (!editor || !SENDABLE_SCHEMES.includes(editor.document.uri.scheme)) {
		return null;
	}

	let uri = editor.document.uri;
	let folder = vscode.workspace.getWorkspaceFolder(uri);
	let workspaceRoot = folder ? realpath(folder.uri.fsPath) : null;

	let target = await backend();
	let agents = await target.listAgents();
	if (!agents.length) {
		throw new Error(`No agents in ${target.name}.`);
	}

	let { agent, dir } = pickAgent(agents, workspaceRoot);

	// A workspace-relative path only resolves for an agent standing in that exact
	// directory. A subdirectory agent or a cross-workspace fallback gets an
	// absolute path instead, so what it receives is always resolvable.
	let filePath =
		folder && dir === workspaceRoot
			? path.relative(folder.uri.fsPath, uri.fsPath)
			: uri.fsPath;

	// Trailing space so successive sends stay readable and do not run into the
	// prompt typed after them.
	return { backend: target, agent, text: `${filePath}${lineSuffix(editor.selection)} ` };
}

async function sendPath() {
	try {
		let send = await resolveSend();
		if (!send) {
			return;
		}

		await send.backend.send(send.agent, send.text);
		await send.backend.show(send.agent);
	} catch (err) {
		vscode.window.showErrorMessage(err.message);
	}
}

async function copyPath() {
	try {
		let send = await resolveSend();
		if (!send) {
			return;
		}

		await vscode.env.clipboard.writeText(send.text);
	} catch (err) {
		vscode.window.showErrorMessage(err.message);
	}
}

function activate(context) {
	context.subscriptions.push(
		vscode.commands.registerCommand('sendPathToAgent.sendPath', sendPath),
		vscode.commands.registerCommand('sendPathToAgent.copyPath', copyPath)
	);
}

module.exports = { activate };
