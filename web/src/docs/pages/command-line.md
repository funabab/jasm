---
title: The command
description: npx jasm-player game.jar opens a phone game in a window of its own.
---

```sh
npx jasm-player game.jar
```

The game opens in a window of its own. Close the window, and the command ends.

It needs Node 20.11 or later. The window comes from Chrome, Edge, Brave or Chromium, whichever is there. Without any of them the game opens in a tab of your browser.

## Options

| Option | What it does |
| --- | --- |
| `--no-saves` | keeps nothing |
| `--browser FILE` | opens the window with this browser, which has to be made from Chromium |
| `--version`, `-v` | says which version this is |
| `--help`, `-h` | says what there is |

## Saves

Saves, moments and settings are kept between games, in a folder of your account:

| System | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/jasm-player` |
| Windows | `%APPDATA%\jasm-player` |
| Linux | `~/.local/share/jasm-player`, or in `$XDG_DATA_HOME` |

## Exit codes

| Code | Why |
| --- | --- |
| 0 | the window was closed |
| 1 | the file cannot be read or played |
| 2 | no file, or an option that is not there |
| 130 | ended with Ctrl+C |
