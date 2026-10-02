const vscode = require('vscode');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');

const execFileAsync = promisify(execFile);

const EXEC_TIMEOUT_MS = 5000;

// User-profile files (keybindings.json, settings.json, snippets) are served over
// vscode-userdata rather than file, but on desktop their fsPath is still the real path.
let SENDABLE_SCHEMES = ['file', 'vscode-userdata'];

function herdrBinary() {
	return vscode.workspace.getConfiguration('sendPathToHerdr').get('herdrPath') || 'herdr';
}

function herdrErrorMessage(err) {
	try {
		return JSON.parse(err.stderr).error.message;
	} catch {
		return String(err.stderr || err.message).trim();
	}
}

// herdr prints its JSON envelope to stdout on success, and to stderr with exit 1 on
// failure. Commands such as `pane send-text` succeed with no stdout at all.
async function herdr(args) {
	const binary = herdrBinary();
	let stdout;
	try {
		({ stdout } = await execFileAsync(binary, args, { timeout: EXEC_TIMEOUT_MS }));
	} catch (err) {
		if (err.code === 'ENOENT') {
			throw new Error(`herdr not found at "${binary}". Set sendPathToHerdr.herdrPath.`);
		}
		if (err.killed) {
			throw new Error(`herdr ${args.join(' ')} timed out.`);
		}
		throw new Error(`herdr ${args.join(' ')} failed: ${herdrErrorMessage(err)}`);
	}
	if (!stdout.trim()) {
		return null;
	}
	try {
		return JSON.parse(stdout).result;
	} catch {
		// Most likely herdrPath points at something that is not herdr, so echo back
		// enough of the output to make that obvious.
		throw new Error(`herdr ${args.join(' ')} returned unexpected output: ${stdout.trim().slice(0, 200)}`);
	}
}

function realpath(dir) {
	try {
		return fs.realpathSync.native(dir);
	} catch {
		return dir;
	}
}

function agentDir(agent) {
	return agent.cwd || agent.foreground_cwd || null;
}

function isAtOrUnder(dir, root) {
	return dir === root || dir.startsWith(root + path.sep);
}

// Returns { agent, dir }, dir being the agent's resolved directory so the caller can
// compare it against the workspace root without resolving it a second time.
function pickAgent(agents, workspaceRoot) {
	const resolved = agents.map((agent) => {
		const dir = agentDir(agent);
		return { agent, dir: dir ? realpath(dir) : null };
	});

	const inWorkspace = workspaceRoot
		? resolved.filter((entry) => entry.dir && isAtOrUnder(entry.dir, workspaceRoot))
		: [];
	const candidates = inWorkspace.length ? inWorkspace : resolved;

	// A focused pane is the one last looked at in herdr, which beats any inferred
	// ordering. Otherwise fall back to state_change_seq, herdr's own recency counter;
	// it only moves when an agent changes status, so ties keep herdr's list order.
	return (
		candidates.find((entry) => entry.agent.focused) ||
		candidates.reduce((best, entry) =>
			(entry.agent.state_change_seq ?? 0) > (best.agent.state_change_seq ?? 0) ? entry : best
		)
	);
}

// A pane's shell is a descendant of the terminal emulator that launched herdr
// (shell -> herdr server -> herdr client -> the emulator's own shell chain), so the
// nearest ancestor running out of an .app bundle is the window to raise.
async function terminalApp(paneId) {
	const info = await herdr(['pane', 'process-info', '--pane', paneId]);

	const { stdout } = await execFileAsync('ps', ['-Ao', 'pid=,ppid=,comm='], {
		timeout: EXEC_TIMEOUT_MS
	});
	const parents = new Map();
	const commands = new Map();
	for (const line of stdout.split('\n')) {
		const columns = line.match(/^\s*(\d+)\s+(\d+)\s+(.+)$/);
		if (columns) {
			parents.set(Number(columns[1]), Number(columns[2]));
			commands.set(Number(columns[1]), columns[3]);
		}
	}

	let pid = info?.process_info?.shell_pid;
	while (pid > 1) {
		const bundle = commands.get(pid)?.match(/^(.+\.app)\/Contents\/MacOS\//);
		if (bundle) {
			return bundle[1];
		}
		pid = parents.get(pid);
	}
	return null;
}

// Raising the window relies on `open` and .app bundles, so elsewhere the send stands on
// its own and the user switches to their terminal themselves.
async function raiseTerminal(paneId) {
	if (process.platform !== 'darwin') {
		return;
	}

	const app = await terminalApp(paneId);
	if (!app) {
		throw new Error('Could not tell which terminal app herdr is running in.');
	}
	try {
		await execFileAsync('open', ['-a', app], { timeout: EXEC_TIMEOUT_MS });
	} catch {
		throw new Error(`Could not raise ${path.basename(app)}.`);
	}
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

// Returns { agent, text }, the agent a send would target and the exact text it would
// receive, or null when the active editor has no path to send.
async function resolveSend() {
	let editor = vscode.window.activeTextEditor;
	if (!editor || !SENDABLE_SCHEMES.includes(editor.document.uri.scheme)) {
		return null;
	}

	let uri = editor.document.uri;
	let folder = vscode.workspace.getWorkspaceFolder(uri);
	let workspaceRoot = folder ? realpath(folder.uri.fsPath) : null;

	let result = await herdr(['agent', 'list']);
	let agents = result?.agents ?? [];
	if (!agents.length) {
		throw new Error('No agents in herdr.');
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
	return { agent, text: `${filePath}${lineSuffix(editor.selection)} ` };
}

async function sendPath() {
	try {
		let send = await resolveSend();
		if (!send) {
			return;
		}

		await herdr(['pane', 'send-text', send.agent.pane_id, send.text]);
		await herdr(['agent', 'focus', send.agent.pane_id]);

		await raiseTerminal(send.agent.pane_id);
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
		vscode.commands.registerCommand('sendPathToHerdr.sendPath', sendPath),
		vscode.commands.registerCommand('sendPathToHerdr.copyPath', copyPath)
	);
}

module.exports = { activate };
