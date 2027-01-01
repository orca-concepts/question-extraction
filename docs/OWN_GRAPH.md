# One command, and a graph that can be handed over (Phase Z)

Specified January 1, 2027. Numbers 7 and 8 of "The list since December 31, 2026" in `orca-public/ORCA_STATUS.md`.

**Goal.** Someone who becomes an owner of a graph in Orca can keep it up to date from their own computer, with their own keys, without help from the owner before them. They type one line. The graph's working files live in a GitHub project of their own, which every owner can read and write.

**Good enough when**
- on a computer with only Git and Node, four commands lead from an empty folder to the question "Add them? (y/n)", and a run from there ends with an import file that passes `validateOrcaImport` and in which every earlier question and answer keeps its id;
- while one owner's run is going on, a second owner cannot spend money on the same graph;
- a run that was interrupted goes on with the same command, and pays for nothing twice;
- no key is ever in a file, in the log, or in a commit.

**Not part of this phase:** sending the file to Orca without a person (number 10), learning from what owners did in Orca (number 9), starting a new graph with one command, any change in `orca-public`, and any change to a prompt, to `src/discover*.js`, `src/discovery/` or `src/venues.js`.

## The three commands

| Command | Who | How often |
|---|---|---|
| `node src/cli.js publish <run> <address>` | the first owner | once |
| `node src/cli.js get <address>` | every new owner | once |
| `node src/cli.js go [<run>]` | any owner | for every update |

`go` needs no name when `runs/` holds one graph. All other commands stay as they are, and keep working on a graph that was published or fetched.

## Z1. The graph's own GitHub project

The run folder `runs/<run>/` itself becomes a Git project with its own `.git`, and the tool's repository ignores it. So every path in the code stays as it is.

**Files that belong to it** (one list in the code, used by `publish` and `go`, each only if it exists): `config.json`, `choices.json`, `sources.json`, `feedback.md`, `papers.json`, `stage1/`, `graph.json`, `notes.json`, `root_candidates.json`, `restructure_skip.json`, `match_done.json`, `link_named_done.json`, `gaps_done.json`, `conflicts_done.json`, `compare_tags.json`, `split_examined.json`, `reasons.json`, `approaches.json`, `code_links.json`, `updates/`, `usage.jsonl`, `orca-import.json`, `orca-choices.json`, and the files below. **Look for every file that an update or a tidy-up reads, and say in the report what is missing from this list.** Trials, look-backs, `run-log.txt`, `report.*`, `discovery/` and `cache/` stay out. `git add` always names files from this list, never everything.

**Files that `publish` writes:**
- `qx-graph.json`: `{ "format": "qx-graph/1", "run": "…", "name": "<config.field>", "orca": "<address from choices.json>", "tool_version": "<the version in SPEC.md>" }`. Every finished run sets `tool_version` again.
- `.gitattributes` with `* -text`, in the first commit, so that no computer changes the line ends. Otherwise every line of a 9 MB file counts as changed when a Mac follows a Windows computer.
- `.gitignore`: everything that is not on the list, at least `cache/`, `discovery/`, `*.tmp-*`, `.env`.
- `README.md`, only when there is none: the name of the field, the link to the graph on Orca, two sentences on what these files are, the commands to run it, a link to `docs/RUN_A_GRAPH.md` in the tool's repository, and: "The questions and answers are free to reuse with credit (CC BY 4.0), as on Orca. Titles and abstracts of papers are not covered."

**`publish`** checks first and changes nothing when something is wrong: the graph is complete, no update is open, the address is an `https` address of GitHub without a name or key in it, the project there is empty, the folder is not a Git project yet. It shows the files with their sizes and asks: "Everyone who can see that project can see these files. Publish? (y/n)". The earlier history stays in the tool's repository.

**`get`** clones into a temporary folder inside `runs/`, reads `qx-graph.json`, and renames the folder to the run's name. It stops, and leaves nothing behind, when the project is not a graph, when the folder exists already, or when the graph was last run with a newer version of the tool ("Get the newest tool first: git pull, then npm install").

**Texts of papers are not in the project,** because the papers belong to others. A new owner's `cache/` is empty. An update must not need the text of a paper that is in the graph already, and must never fetch those 600 texts again. Where a step can use such a text (`link-named`, `code`), it does without, as today.

## Z2. `go`, step by step

1. **Check the setup,** one line for each point, all points before it stops, each problem with what to do about it:
   - Node 18 or newer; Git is there; `user.name` and `user.email` are set in Git (they are public in every commit, so the text says how to use GitHub's private address);
   - the folder is a complete graph with a GitHub project, this computer can write to it (`git push --dry-run`), and the tool is not older than the graph's `tool_version`;
   - the keys (Z3) work, and every model in `config.json` is available and has a price.
2. **Get the newest state** and look whether someone else is running (Z4).
3. **Changed choices** from Orca, as today. Its question comes only when something was changed.
4. **Search and screen,** as today. Screening costs a few cents and comes before the question; the text says so.
5. **Ask once:**

   ```
   2 new papers belong in this graph:
     - Sparse Autoencoders Reveal Temporally Stable Medical Semantics… (December 25, 2026)
     - Causal Abstraction: A Theoretical Foundation… (January 2023), older than the last run
   Adding them costs about $1.53. Tidying up after the older one costs about $0.90.
   It never goes above $30. It takes about 15 minutes; leave this window open.
   Add them? (y/n)
   ```
6. **Run** `qx update`, then `qx consolidate` when older papers are waiting for it, under one common limit (`--max-cost`, 30 without it). What is left of the limit after the update is the limit of the tidy-up. If that is less than its estimate, the tidy-up waits, and the end says so. **With nothing new but a tidy-up waiting,** `go` offers the tidy-up alone. With neither, it says that the graph is up to date, puts everything back, and ends.
7. **Save and send** (Z4).
8. **Say what to do now:**
   - what was added: papers, new questions, new answers, moved questions, disagreements, compared with the export **from before this `go`** (the update and the tidy-up each write one);
   - what it cost;
   - **"Have a look before you import":** up to five of the new questions with their answer and paper, then the papers that failed, the answers that are held back, and the questions that fit nowhere, and the path of the full report;
   - "Import this file in Orca", with the full path, the address of the graph, and the numbers that Orca's preview should show.

**What it costs and how long it takes** comes from the graph's own finished records in `updates/`: cost by step and the time from start to end, divided by the papers, for updates and for tidy-ups apart. Today's estimate counts only reading and placing, and says $0.43 a paper where the first update cost $0.77. **Large groups count too:** an update also splits groups that have grown, and how many are due is known before the question (too large, and grown since they were last examined). Name them with their own average. On January 1 they were much of the cost: $4.80 for two papers, with 18 groups due. Without a finished record, today's estimate is used. `qx update` and `qx consolidate` use the same better numbers.

**Text on the screen:** the lines of the existing steps may stay as they are. Every line that `go` adds is plain: no name of a file, step or variable unless the person has to type it.

## Z3. Keys

- Used from the environment when they are there. When one is missing, `go` asks for it: "Paste your Anthropic key. It is not shown, not saved, and forgotten when this run ends." Nothing appears while it is typed. Without a keyboard (`stdin` is not a terminal) it stops and names the variable.
- An asked key lives only in the `env` object that is handed from step to step, never in `process.env`, a file, or an argument of another program.
- `QX_PROVIDER` is not asked: when it is missing and every model in the config starts with `claude-`, it is `anthropic`.
- **Checked before anything is spent, for free:** Anthropic with `GET /v1/models/<model>` for each model in the config (401: the key is wrong; 404: this model is not available); OpenAlex with one small request through the existing client. Whether an account has credit cannot be seen in advance; when the first paid call fails for that reason, the text says it in plain words and where to add credit.
- The logger of `go` replaces every key in use by `[key]`. Before every commit, the files to be committed are searched for the keys in use and for anything that looks like an Anthropic key. If there is a hit, nothing is committed.

## Z4. Never two at once

Two marks: **`running.json` in the GitHub project,** seen by all owners (`{ "id": "<random>", "started_at": "…" }`, no name; who it was is in the commit), and **`cache/own-run.json` on this computer** (the same id, and `looking`, `running` or `finished`).

- **The mark is set when the person has said yes, before the first paid step after it:** `running.json` alone is committed and pushed, although other files are changed at that moment. If GitHub does not take it, because someone was faster or because this person may not write, nothing more is spent.
- **At the end,** in one commit: all results, and `running.json` is gone. The text: `Update 3: 2 papers, 9 new questions`. If sending fails, the results stay on this computer, and the next `go` only sends them.

| On this computer | On GitHub | `go` does |
|---|---|---|
| nothing, unchanged | newer | takes the newer state |
| files changed by hand | the same | lists them and asks whether to save them in the project first; no: stops |
| files changed by hand | newer | stops and lists both; joins nothing by itself |
| `looking` | any | the last try was never confirmed: sets it aside, says so in one line, starts anew |
| `running` | our mark | goes on where it stopped |
| `running` | no mark, or another one | someone took over: sets the unfinished work aside after asking, takes the newer state |
| `finished` | our mark | sends the results |
| nothing | another mark | "Another run started on January 3 at 10:12 and is not finished (by <name>)." Stops. Only the words `take over` go on, from the last finished state |

- "Sets aside" is `git stash` with the new files and a clear name, never a deletion. When the person says no to the cost, the files are also set aside, so that the next start is clean, and another owner's run does not collide with it.
- `go --stop` gives a run up: it sets the unfinished work aside and removes our mark.
- A run that stopped at its limit keeps both marks. The text says how to go on with a higher limit, and how to give it up.

## Z5. The guide

`docs/RUN_A_GRAPH.md`, one page, for someone who works with models and has never seen this tool. In this order: what you need (a computer with Git and Node; to be an owner in Orca and a collaborator of the graph's GitHub project; an Anthropic key with credit; a free OpenAlex key, and where to get both); once (the commands, for Windows, and for Mac and Linux where they differ); every time (`go`, what it asks, what to look at before the import, the import in Orca); what it costs (the real numbers: about $0.65 to $0.80 for a paper, about $0.17 for each large group, about $0.90 more for a paper that is older than what is in the graph); what you can change, and where (the choices in Orca; the rest in `config.json`); when something stops; several owners. No word about how the code works.

## Z6. The tool's own repository

`.gitignore` gets `runs/`. README.md: a short part "Keep a graph up to date" at the top of run mode, with the link to the guide. CLAUDE.md: the new files and rules. The run's files are taken out of the repository by Miles, after `publish` (`git rm -r --cached`, which leaves them on the disk).

## What was decided while building (January 1, 2027)

- **The project is saved twice in a run that also tidies up:** once after the update, with the mark still there, and once at the end. A failure in the tidy-up then never holds back the new papers.
- **`cache/own-run.json` also holds** the commit the run started from, so that the numbers at the end compare with it after an interruption too, and the numbers of the finished update and tidy-up, so that neither runs twice.
- **When nothing is added** (a no, no new papers, a mark that GitHub did not take), a mark that was set or taken over is taken off again, and the commit for a mark that was not taken is undone.
- **Files changed by hand are committed and sent before the run starts.** A later no then does not set them aside.
- **An empty account, a refused key and missing internet stop the run as the limit does.** Before this, every remaining paper was tried and recorded as failed, and a paper that failed three times is given up.
- **The text of a paper that is not in the graph yet is fetched again** when it is not on this computer, because another owner may have fetched it in a run in which the paper failed.
- **The cost of papers and of large groups** is worked out from all finished updates together: on January 1, $0.63 for a paper and $0.17 for a group. One average per paper would have mixed them, because two papers with 18 groups cost $4.80.
- **`.gitignore` names what belongs to the project** and ignores the rest. `git stash` would otherwise have taken the first owner's trial files and reports out of the folder.

## Check

Done on a copy of the real run, in a temporary folder, with `git init --bare` folders in the place of GitHub, and a stand-in for the models, arXiv and OpenAlex:

1. `publish`, then `get` into a fresh clone of the tool: no `cache/` texts, no trial files. Size of the project, and the list of files.
2. `go` there, with two new papers, one of them older: the whole way to the import file. All 3,311 questions and 2,263 answers of today keep id, parent, wording and tags unless the tidy-up moved them. No request for the text of an old paper.
3. A second clone at the same time: stops before spending.
4. Every row of the table in Z4, each as a test with real Git.
5. Stopped in the middle (the process is killed during placement), then `go` again: nothing paid twice.
6. A search for the made-up keys in every file of both clones, in the bare project, in the log and in the output: none.
