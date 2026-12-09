# Send Path to Agent

Sends the active file's path to an agent pane in [herdr](https://herdr.dev/) or
[Rex](https://www.superlogical.com/rex/).

Provides two commands:

- Send path to agent (`sendPathToAgent.sendPath`)
- Copy path for agent (`sendPathToAgent.copyPath`)

You can bind keys to them:

```json
{
  "key": "shift+f1",
  "command": "sendPathToAgent.sendPath"
}
```

Behavior:
- If no file path is discernible (non-file editor etc), the commands do nothing.
- Rex is used if its server is running, otherwise herdr if its server is. Set `sendPathToAgent.backend` to pick one.
- If multiple agents exist, the ones working in the same directory as VS Code are prioritized.
- If no agent can be found, copying still works and gives the path as seen from the workspace root.
- On a send, the target agent gets focus, and on MacOS the extension then
  tries to bring your terminal app to the front.

### Rex

Rex has no notion of an agent, so a terminal counts as one when the program running in it
reports its status under one of the app names in `sendPathToAgent.rexAgentApps`.
Claude Code reports as `claude-code`.

To have the Rex app switch to the agent's session after a send, turn on Remote Control
in its settings. Without it, the path is still sent, but Rex stays on its current session.

## Install from source

`npm i && npm run install`, then reload your VS Code window.

Or `npm i && npm run build`, then install the vsix file manually.

## Settings

- `sendPathToAgent.backend` (default `auto`) — `auto`, `herdr` or `rex`.
- `sendPathToAgent.herdrPath` (default `herdr`) — set an absolute path if VS Code
  cannot resolve it from `PATH`.
- `sendPathToAgent.rexPath` (default `rex`) — same, for rex.
- `sendPathToAgent.rexAgentApps` (default `["claude-code"]`) — app names that mark a
  Rex terminal as an agent.
