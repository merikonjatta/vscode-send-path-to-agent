const vscode = require('vscode');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const EXEC_TIMEOUT_MS = 5000;

function setting(name) {
	return vscode.workspace.getConfiguration('sendPathToAgent').get(name);
}

function binary(name) {
	return setting(`${name}Path`) || name;
}

function exec(file, args) {
	return execFileAsync(file, args, { timeout: EXEC_TIMEOUT_MS });
}

// Runs the CLI called `name`, which prints JSON to stdout, and returns the parsed output,
// or null when there is none. describeError turns its stderr into the reason shown to
// the user.
async function runJson(name, args, describeError) {
	let file = binary(name);
	let stdout;
	try {
		({ stdout } = await exec(file, args));
	} catch (err) {
		if (err.code === 'ENOENT') {
			throw Object.assign(new Error(`${name} not found at "${file}". Set sendPathToAgent.${name}Path.`), {
				code: 'ENOENT'
			});
		}
		if (err.killed) {
			throw new Error(`${name} ${args.join(' ')} timed out.`);
		}
		throw new Error(`${name} ${args.join(' ')} failed: ${describeError(String(err.stderr || err.message).trim())}`);
	}
	if (!stdout.trim()) {
		return null;
	}
	try {
		return JSON.parse(stdout);
	} catch {
		// Most likely the path setting points at some other program, so echo back enough
		// of the output to make that obvious.
		throw new Error(`${name} ${args.join(' ')} returned unexpected output: ${stdout.trim().slice(0, 200)}`);
	}
}

module.exports = { setting, binary, exec, runJson };
