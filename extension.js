const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const cli = require('./cli');
const herdr = require('./herdr');
const rex = require('./rex');

// User-profile files (keybindings.json, settings.json, snippets) are served over
// vscode-userdata rather than file, but on desktop their fsPath is still the real path.
let SENDABLE_SCHEMES = ['file', 'vscode-userdata'];

async function pickBackend() {
	let choice = cli.setting('backend');
	if (choice === 'herdr') {
		return herdr;
	}
	if (choice === 'rex') {
		return rex;
	}
	if (await rex.isRunning()) {
		return rex;
	}
	if (await herdr.isRunning()) {
		return herdr;
	}
	throw new Error(
		'Found no running herdr or Rex. If one is running, set sendPathToAgent.herdrPath or sendPathToAgent.rexPath to its CLI.'
	);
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

// Returns null when the active editor has no path to send.
function activeFile() {
	let editor = vscode.window.activeTextEditor;
	if (!editor || !SENDABLE_SCHEMES.includes(editor.document.uri.scheme)) {
		return null;
	}

	let folder = vscode.workspace.getWorkspaceFolder(editor.document.uri);
	return { editor, folder, workspaceRoot: folder ? realpath(folder.uri.fsPath) : null };
}

// Returns { backend, agent, dir } for the agent the path should go to.
async function findAgent(workspaceRoot) {
	let backend = await pickBackend();
	let agents = await backend.listAgents();
	if (!agents.length) {
		throw new Error(`No agents in ${backend.name}.`);
	}
	return { backend, ...pickAgent(agents, workspaceRoot) };
}

// Returns the exact text an agent standing in agentDir should receive.
function pathText({ editor, folder, workspaceRoot }, agentDir) {
	let uri = editor.document.uri;

	// A workspace-relative path only resolves for an agent standing in that exact
	// directory. A subdirectory agent or a cross-workspace fallback gets an
	// absolute path instead, so what it receives is always resolvable.
	let filePath =
		folder && agentDir === workspaceRoot
			? path.relative(folder.uri.fsPath, uri.fsPath)
			: uri.fsPath;

	// Trailing space so successive sends stay readable and do not run into the
	// prompt typed after them.
	return `${filePath}${lineSuffix(editor.selection)} `;
}

async function sendPath() {
	try {
		let file = activeFile();
		if (!file) {
			return;
		}

		let { backend, agent, dir } = await findAgent(file.workspaceRoot);
		await backend.send(agent, pathText(file, dir));
		await backend.show(agent);
	} catch (err) {
		vscode.window.showErrorMessage(err.message);
	}
}

async function copyPath() {
	let file = activeFile();
	if (!file) {
		return;
	}

	let dir;
	try {
		({ dir } = await findAgent(file.workspaceRoot));
	} catch {
		// Copying needs no agent, so without one the path is written for an agent at
		// the workspace root.
		dir = file.workspaceRoot;
	}
	await vscode.env.clipboard.writeText(pathText(file, dir));
}

function activate(context) {
	context.subscriptions.push(
		vscode.commands.registerCommand('sendPathToAgent.sendPath', sendPath),
		vscode.commands.registerCommand('sendPathToAgent.copyPath', copyPath)
	);
}

module.exports = { activate };
