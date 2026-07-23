# Send Path to Herdr

Command: Send path to herdr (`sendPathToHerdr.sendPath`)

Sends the active file's path to a [herdr](https://github.com/) agent pane.

The target agent gets focused in herdr afterwards.

If there are multiple agents exist in herdr, the ones working in the same directory as VS Code are prioritized.

If on MacOS, it then brings the terminal app to the front.

If no file path is discernible (non-file editor etc), the command does nothing.

## Install from source

`npm run install`, then reload your VS Code window.

## Settings

- `sendPathToHerdr.herdrPath` (default `herdr`) — set an absolute path if VS Code
  cannot resolve it from `PATH`.
