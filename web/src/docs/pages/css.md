---
title: CSS
description: The classes and variables of the player.
---

[Styling](../styling/) shows how they are used. These names change only in a new major version.

## Variables

Set them on `.jasm`.

| Variable | What | At first |
| --- | --- | --- |
| `--jasm-accent` | the focus ring and the open tab | the text colour |
| `--jasm-radius` | round corners | `8px` |
| `--jasm-key` | the ground of keys and buttons | a light grey |
| `--jasm-line` | lines and borders | a grey |
| `--jasm-space` | between picture, toolbar and keys | `8px` |

## The player

| Class | What |
| --- | --- |
| `jasm` | the whole player, with `data-state` |
| `jasm-stage` | the room for the picture |
| `jasm-screen` | the phone's screen |
| `jasm-picture` | the game in it |
| `jasm-cover` | what lies over the picture: Play, loading, errors |
| `jasm-message` | the words and buttons in the cover |
| `jasm-notice` | short messages at the lower edge |

## The toolbar

| Class | What |
| --- | --- |
| `jasm-bar` | the toolbar |
| `jasm-button-pause` | pause |
| `jasm-button-sound` | sound |
| `jasm-button-type` | letters, only in games that ask for a name |
| `jasm-button-keep` | saves a moment, only with a storage |
| `jasm-button-settings` | settings |
| `jasm-button-full` | full screen |
| `jasm-button-close` | another game, only with `drop` |
| `jasm-icon` | the picture on a button |

## The keys

| Class | What |
| --- | --- |
| `jasm-soft` | the two soft keys |
| `jasm-arrows` | arrows and OK |
| `jasm-digits` | the digits |
| `jasm-down` | a key while it is held |

A single key is `.jasm-digits [data-key='5']`.

## The settings

| Class | What |
| --- | --- |
| `jasm-settings` | the settings |
| `jasm-tabs`, `jasm-page` | the tabs, and what the open one shows |
| `jasm-row`, `jasm-seg` | a setting, and a row of choices |
| `jasm-hint` | a note |
| `jasm-moments`, `jasm-moment` | the saved moments, and one of them |

## While it is so

These are on `.jasm` itself.

| Class | When |
| --- | --- |
| `jasm-touch` | the touch keys are shown |
| `jasm-tuning` | the settings are open |
| `jasm-fill` | `layout: 'fill'` |
| `jasm-full` | full screen |
| `jasm-over` | a file is held over the player |
