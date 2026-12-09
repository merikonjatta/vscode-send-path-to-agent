const path = require('node:path');
const cli = require('./cli');

function describeError(stderr) {
	try {
		return JSON.parse(stderr).error.message;
	} catch {
		return stderr;
	}
}

// herdr wraps its output in a JSON envelope, on stdout on success and on stderr with
// exit 1 on failure. Commands such as `pane send-text` succeed with no stdout at all.
async function herdr(args) {
	let output = await cli.runJson('herdr', args, describeError);
	return output?.result ?? null;
}

async function isRunning() {
	try {
		// `status` prints bare JSON, without the envelope herdr() unwraps.
		let status = await cli.runJson('herdr', ['status', 'server', '--json'], describeError);
		return Boolean(status?.running);
	} catch (err) {
		// A missing herdr means herdr is not in use, unless herdrPath was set to point at one.
		if (err.code === 'ENOENT' && cli.binary('herdr') === 'herdr') {
			return false;
		}
		throw err;
	}
}

async function listAgents() {
	let result = await herdr(['agent', 'list']);
	return (result?.agents ?? []).map((agent) => ({
		id: agent.pane_id,
		dir: agent.cwd || agent.foreground_cwd || null,
		// The focused pane is the one last looked at in herdr.
		focused: Boolean(agent.focused),
		// herdr's own recency counter. It only moves when an agent changes status.
		recency: agent.state_change_seq ?? 0
	}));
}

async function send(agent, text) {
	await herdr(['pane', 'send-text', agent.id, text]);
}

// A pane's shell is a descendant of the terminal emulator that launched herdr
// (shell -> herdr server -> herdr client -> the emulator's own shell chain), so the
// nearest ancestor running out of an .app bundle is the window to raise.
async function terminalApp(paneId) {
	let info = await herdr(['pane', 'process-info', '--pane', paneId]);

	let { stdout } = await cli.exec('ps', ['-Ao', 'pid=,ppid=,comm=']);
	let parents = new Map();
	let commands = new Map();
	for (let line of stdout.split('\n')) {
		let columns = line.match(/^\s*(\d+)\s+(\d+)\s+(.+)$/);
		if (columns) {
			parents.set(Number(columns[1]), Number(columns[2]));
			commands.set(Number(columns[1]), columns[3]);
		}
	}

	let pid = info?.process_info?.shell_pid;
	while (pid > 1) {
		let bundle = commands.get(pid)?.match(/^(.+\.app)\/Contents\/MacOS\//);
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

	let app = await terminalApp(paneId);
	if (!app) {
		throw new Error('Could not tell which terminal app herdr is running in.');
	}
	try {
		await cli.exec('open', ['-a', app]);
	} catch {
		throw new Error(`Could not raise ${path.basename(app)}.`);
	}
}

async function show(agent) {
	await herdr(['agent', 'focus', agent.id]);
	await raiseTerminal(agent.id);
}

module.exports = { name: 'herdr', isRunning, listAgents, send, show };
