# Send Path to Herdr

Sends the active file's path to a [herdr](https://github.com/) agent pane, then raises iTerm2
with that pane focused. Local single-machine extension; not published.

## Install from source

`npm run install`, then reload your VS Code window.

## Available commands

`Send path to herdr` (`sendPathToHerdr.sendPath`)

## Settings

- `sendPathToHerdr.herdrPath` (default `herdr`) — set an absolute path if VS Code
  cannot resolve it from `PATH`.
