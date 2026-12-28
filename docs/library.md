# The list of games

How `web/catalog/archive.json` is made, and what a person decides about it. How the site uses the list is in [website.md](website.md#the-list-in-the-browser).

The list is never written by hand. It comes out of `sh tools/library/build.sh WORK`, from the Internet Archive to the checked site. Run in the same folder again, it only does what is new: a pack that changed is fetched and read again, and games it has not met are played. The same packs give the same list, since no step reads the list it makes.

## An entry

```json
{ "title": "Snake", "file": "snake.jar", "size": 61440, "sum": "jA3NWRV9qPssU1jWMC8cCg", "maker": "Nokia", "screen": "240x320", "attrs": { "Level-Count": "9" } }
```

| Field | What |
| --- | --- |
| `file` | relative to the list's `base`, or an address of its own |
| `sum` | the first half of the JAR's SHA-256 |
| `screen` | the screen the game asks for, found by [running it](browser-host.md#which-screen-a-game-was-made-for) |
| `still` | [the moment](browser-host.md#same-clock-same-portions) worth a picture, `a12500`; `""` where nothing is |
| `attrs` | what the game's `.jad` file said that it needs |
| `in` | the same game's files in other languages: `{ "it": { "title": "1Contro 100", "file": …, "size": …, "sum": …, "screen": …, "still": … } }` |
| `speaks` | the languages one file can be had in, where that is not English alone. It goes by the language of the phone |
| `asks` | with `speaks`: the visitor chooses the language inside the game |
| `turn` | the game was drawn lying on its side: `"ccw"` has to be turned against the clock to stand upright, `"cw"` with it. Anybody can turn a game by hand under Settings, Game |
| `adult` | the library shows the painted cover and asks for the visitor's age before the game starts. The game stays in the list |

The list has one entry for a game, in English where there is an English file. `packs` has the size and SHA-1 of every file of the Archive that games come from. To allow another server, add it to `web/src/emulator/games/allowed-hosts.ts`.

## Running it

`sh tools/library/build.sh --help` lists the steps. `-f STEP` and `-u STEP` do a part of them, `-t SECONDS` begins no new game after that time, which is how the long steps are done in portions.

- The same command starts the work, continues it and brings it up to date. WORK needs 40 GB. `WORK/zips` may be deleted after `ingest`: later steps then read single files out of the packs at the Archive (`packs.py`) and keep them in `WORK/jars`.
- `play`, `selectable`, `orientation` and `pictures` take hours the first time. Their results are kept, a line per file: `plays.jsonl`, `speak.jsonl`, `turn.jsonl`, and `web/pictures`. To have a file tried again, delete its line. `lang.jsonl`, `tongues.jsonl`, `asked.json` and `words.json` keep the results of the reading steps in the same way.
- After a change to how a step decides, its kept results are still used. Delete the file of that step first. `words.json` is the exception: it knows the pattern it was made with and starts anew.
- `write` copies the present list to `WORK/before.json`, which only `check` reads, to tell what is new and gone. `check` also looks for doubles and missing data and compares a sample with the files in the Archive.
- The names in WORK differ from those of the steps: `speak.jsonl` belongs to `selectable`, `turn.jsonl` and `turned/` to `orientation`, `tongues.jsonl` to `languages`, `lang.jsonl` to `pick`, `asked.json` to `descriptors`. Renaming them would throw away days of playing.
- A step can be proved unchanged by running it on a copy of WORK and comparing the files. The clock (`secs` in `plays.jsonl`) and the order of lines differ from run to run, nothing else.

## What a person decides

These files are read by the steps and never written by them.

- `tools/library/looked.json` has the names, makers, screens and moments of the first 1,357 games, which a person looked at one by one.
- `tools/library/known.json` has what no script can tell, by the MD5 of the JAR: the one screen size a game runs on, a better moment for its picture (`still`), the languages of a game that writes with pictures (`langs`), `turn`.
- `tools/library/doubles.txt` says which names are one game. `A = B` makes two names one game, called B. `A # B` keeps them apart whatever they share, since a bundle has the pictures of all games in it. `A ~ B` is one game in two languages, B in English; `A ~ru B` says that A is Russian. `A > B` changes a name, `A @Maker > B` only for the game of that maker, where two makers used one name.

What helps to decide:

- `write` keeps the pairs that share half of their pictures or more and are two games by name in `pairs.json`, most alike first. `python3 tools/library/compare.py WORK FILE` tells more about a pair.
- `orientation` only finds candidates: it reads the text in upright and turned pictures with macOS (`tools/library/read.swift`), and reading errs. A person looks at `WORK/turned` and writes `turn` into `known.json`.
- `node tools/library/show-opening.ts GAME.jar OUT.png --keys "3000:-5 ..."` lays out the pictures of a game played by those keys, to find the way into play or a better moment.

## One game or two

- Files with the same name are the same game, and so are files with other names that share most of their pictures and sounds, unless a number or a season tells them apart (`group.py`). `doubles.py` looks a second time, for names that differ only by a phone or a publisher.
- A file that lies in games of more than six names is a logo or a font and says nothing.
- Files with one name that share no picture, sound or class, and whose file names say more than that name, are other games: many call themselves just "Pinball".
- Makers get the spelling that most of their games have. Two entries with one name and one maker are joined at the end; with two makers they stay two.

## Which file is taken

- By the screen in its name, or by its largest picture where no name says it (`ranking.py`). 240x320 comes first. Touch and landscape editions, demos and files changed by somebody lose points.
- Two files of a game are tried, and a third when both seem to be small and another does not (`choose_jars`). One that reached moving pictures is kept, with one for each other language.
- Files are used only if a name of them is all ASCII (`ascii_place` in `packs.py`), in the packs as well as in the list.

## Languages

- `languages.py` reads what language each file is in. A word that two languages have counts for neither. A file in another language has some English in it too, about its maker and other games, so a little English beside much Russian is left out (`spoken_languages.py`).
- Russian text (`language_words.py`): many games have fonts and encodings of their own. Gameloft used KOI8-R, EA ISO 8859-5, some a table where a letter is its place in the alphabet plus something. For those tables the steps between the letters of long menu words are looked for. Words of two or three letters count only in UTF-8 and UTF-16, since in one byte each they come up by chance.
- A file may hold words of a language that nobody gets to see. So `selectable.py` starts a file once for each language and looks whether the pictures change. A game that is never twice the same tells nothing.

## Adults only

`adult.py` marks games whose name or texts say so, and those the collections keep in a folder for such games. Words in the texts count only inside a sentence, because crosswords have them all in their lists. Quizzes are excepted, since they ask about everything. The folders of the collections count, their file names do not.

## Playing the games

- The time limit of a game is processor time, not the clock (`play.py`), so other work on the machine does not make games fail.
- A game that never pauses is played once more on a slower phone, work 4000, as the web player does.
- `inspect-games.ts` answers one line of JSON for each question it gets (`screen`, `moment`, `picture` and others). Its memory only grows, so `inspector.py` starts it anew after 60 questions.
- `read.swift` takes the path of a PNG on each line and answers the path, then `up`, `cw` and `ccw` with a score and the words found, with tabs between. `ccw` means that the text stands upright once the picture is turned against the clock. It uses the fast recogniser on purpose: that one cannot read text upside down, which is what tells the two ways of turning apart. Pictures are enlarged three times because letters of phone games are only a few pixels high.
- `python3 tools/library/survey.py .blood/jasm DIR OUT.json --work 20000`, then `--report`, tells how many games of any folder play.

## Addresses

A game keeps its address for ever, since people will have shared it. `tests/unit/catalog.test.ts` holds them.

## Pictures for links

- They are packed into 128 colours (`pictures.py`). The colours of the mark and the words are kept whole and the game's own share the rest.
- `pictures` never deletes a picture that no game has any more. The [release](development.md#releases-of-share-pictures) leaves them out.

## When the Archive changes

`node tools/library/watch-packs.ts` compares `packs` with the Archive's own notes. Every build of the site does so and leaves out the games of a pack that was uploaded again. Between two builds the player refuses a game whose checksum is not the listed one, so nobody gets another file than the one that was checked. The workflow Archive is started by hand, on GitHub under Actions or with `gh workflow run archive.yml`: an issue then says what was added and what is gone. The games come back when somebody has run `build.sh` again and committed the list.

- The "last updated" of an item is no use to see a change: it moves with every review. So the SHA-1 of each file is compared.
- An item that is gone answers with nothing at all, and so does the Archive on a bad day. It is asked twice, and nothing is hidden when it cannot be reached.
- `--names FOLDER --save` keeps the names in each pack, so that a later run with `--names FOLDER` can say what was added. It reads only the directory at the end of a zip. The workflow takes these names from the release `packs-1`.
