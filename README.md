# Send Path to Agent

Sends the active file's path to a [herdr](https://herdr.dev/) agent pane.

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
- If multiple agents exist in herdr, the ones working in the same directory as VS Code are prioritized.
- On a send, the target agent gets focus in herdr, and on MacOS the extension then
  tries to bring your terminal app to the front.

## Install from source

`npm i && npm run install`, then reload your VS Code window.

Or `npm i && npm run build`, then install the vsix file manually.

## Settings

- `sendPathToAgent.herdrPath` (default `herdr`) — set an absolute path if VS Code
  cannot resolve it from `PATH`.
