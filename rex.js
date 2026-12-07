const path = require('node:path');
const cli = require('./cli');

const LIST_SCRIPT = path.join(__dirname, 'rex-agents.lua');

// Autostart is off so that the extension never starts a Rex server of its own.
function rex(args) {
	return cli.runJson('rex', ['--autostart=false', ...args], (stderr) => stderr.replace(/^Error: /, ''));
}

async function isRunning() {
	try {
		await rex(['server', 'status', '--json']);
		return true;
	} catch (err) {
		// A missing rex means Rex is not in use, unless rexPath was set to point at one.
		if (err.code === 'ENOENT' && cli.binary('rex') !== 'rex') {
			throw err;
		}
		return false;
	}
}

// Rex has no notion of an agent. A terminal counts as one when the program in front
// reports its status (OSC 7501) under one of the configured app names.
function asAgent(terminal) {
	let agentApps = cli.setting('rexAgentApps');
	let records = terminal.records.filter(
		(record) =>
			agentApps.includes(record.effective_app) &&
			// A `done` record outlives the program that reported it, so the reporter has
			// to be the one still running in front.
			record.owner?.pid === terminal.foreground?.pid
	);
	if (!records.length) {
		return null;
	}

	return {
		id: terminal.block_id,
		sessionId: terminal.session_id,
		dir: terminal.foreground.cwd || null,
		// Each session has its own focused pane, and Rex does not report which session
		// the app is showing, so focus cannot tell which agent the user is looking at.
		focused: false,
		recency: Math.max(...records.map((record) => Date.parse(record.updated_at)))
	};
}

async function listAgents() {
	// Lua turns an empty list into an empty object, which Object.values reads as no
	// terminals.
	let terminals = Object.values(await rex(['do', LIST_SCRIPT]));
	return terminals.map(asAgent).filter(Boolean);
}

async function send(agent, text) {
	await rex(['send', '-s', agent.sessionId, '-b', agent.id, '--', text]);
}

async function show(agent) {
	await rex(['focus', '-s', agent.sessionId, agent.id]);

	if (process.platform === 'darwin') {
		try {
			await cli.exec('open', ['-b', 'com.superlogical.rex']);
		} catch {
			throw new Error('Could not raise Rex.');
		}
	}

	// The Rex app refuses this unless Remote Control is on in its settings. Any failure
	// only leaves Rex on its current session, so it is not reported.
	try {
		await rex(['do', 'session.select', `session_id=${agent.sessionId}`]);
	} catch {}
}

module.exports = { name: 'Rex', isRunning, listAgents, send, show };
