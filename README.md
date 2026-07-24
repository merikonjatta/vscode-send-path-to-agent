# Send Path to Herdr

Provides a single command: Send path to herdr (`sendPathToHerdr.sendPath`).

Sends the active file's path to a [herdr](https://herdr.dev/) agent pane.

You can bind a key to it:

```json
{
  "key": "shift+f1",
  "command": "sendPathToHerdr.sendPath"
}
```

Behavior:
- If no file path is discernible (non-file editor etc), the command does nothing.
- If multiple agents exist in herdr, the ones working in the same directory as VS Code are prioritized.
- The target agent gets focus in herdr.
- If on MacOS, it then tries to bring your terminal app to the front.

## Install from source

`npm i && npm run install`, then reload your VS Code window.

Or `npm i && npm run build`, then install the vsix file manually.

## Settings

- `sendPathToHerdr.herdrPath` (default `herdr`) — set an absolute path if VS Code
  cannot resolve it from `PATH`.
