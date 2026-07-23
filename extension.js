const vscode = require('vscode');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');

const execFileAsync = promisify(execFile);

const ITERM_BUNDLE_ID = 'com.googlecode.iterm2';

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
		({ stdout } = await execFileAsync(binary, args));
	} catch (err) {
		if (err.code === 'ENOENT') {
			throw new Error(`herdr not found at "${binary}". Set sendPathToHerdr.herdrPath.`);
		}
		throw new Error(`herdr ${args.join(' ')} failed: ${herdrErrorMessage(err)}`);
	}
	return stdout.trim() ? JSON.parse(stdout).result : null;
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

function pickAgent(agents, workspaceRoot) {
	const inWorkspace = workspaceRoot
		? agents.filter((agent) => {
				const dir = agentDir(agent);
				return dir && isAtOrUnder(realpath(dir), workspaceRoot);
			})
		: [];
	const candidates = inWorkspace.length ? inWorkspace : agents;

	// A focused pane is the one last looked at in herdr, which beats any inferred
	// ordering. Otherwise fall back to state_change_seq, herdr's own recency counter;
	// it only moves when an agent changes status, so ties keep herdr's list order.
	return (
		candidates.find((agent) => agent.focused) ||
		candidates.reduce((best, agent) =>
			(agent.state_change_seq ?? 0) > (best.state_change_seq ?? 0) ? agent : best
		)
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

async function sendPath() {
	const editor = vscode.window.activeTextEditor;
	if (!editor || editor.document.uri.scheme !== 'file') {
		return;
	}

	const uri = editor.document.uri;
	const folder = vscode.workspace.getWorkspaceFolder(uri);
	const workspaceRoot = folder ? realpath(folder.uri.fsPath) : null;

	try {
		const result = await herdr(['agent', 'list']);
		const agents = result?.agents ?? [];
		if (!agents.length) {
			vscode.window.showErrorMessage('No agents in herdr.');
			return;
		}

		const agent = pickAgent(agents, workspaceRoot);

		// A workspace-relative path only resolves for an agent standing in that exact
		// directory. A subdirectory agent or a cross-workspace fallback gets an
		// absolute path instead, so what it receives is always resolvable.
		const dir = agentDir(agent);
		const filePath =
			folder && dir && realpath(dir) === workspaceRoot
				? path.relative(folder.uri.fsPath, uri.fsPath)
				: uri.fsPath;

		// Trailing space so successive sends stay readable and do not run into the
		// prompt typed after them.
		await herdr(['pane', 'send-text', agent.pane_id, `${filePath}${lineSuffix(editor.selection)} `]);
		await herdr(['agent', 'focus', agent.pane_id]);

		try {
			await execFileAsync('open', ['-b', ITERM_BUNDLE_ID]);
		} catch {
			throw new Error(`Could not raise iTerm2 (${ITERM_BUNDLE_ID}).`);
		}
	} catch (err) {
		vscode.window.showErrorMessage(err.message);
	}
}

function activate(context) {
	context.subscriptions.push(
		vscode.commands.registerCommand('sendPathToHerdr.sendPath', sendPath)
	);
}

module.exports = { activate };
