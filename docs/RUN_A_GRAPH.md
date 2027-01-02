# Keep a question graph up to date

This page is for an owner of a graph on Orca who keeps it current from their own
computer. One command finds the new papers, tells you what adding them costs, adds
them, and ends with a file that you import in Orca.

The graph's working files live in a GitHub project that all its owners share. Any
owner can run the next update.

## What you need

- **Git and Node 18 or newer** on your computer.
- **To be an owner of the graph on Orca, and a collaborator on its GitHub project.**
  Another owner can add you to both.
- **Your computer signed in to GitHub.** On Windows, Git opens a sign-in window the
  first time. On a Mac or Linux, install <https://cli.github.com> and run
  `gh auth login` once.
- **An Anthropic key with credit**, from <https://console.anthropic.com>. See "What it
  costs".
- **A free OpenAlex key**, from <https://openalex.org>. OpenAlex is the index that new
  papers are found in.

## Once

```
git clone https://github.com/orca-concepts/question-extraction
cd question-extraction
npm install
node src/cli.js get https://github.com/<owner>/<graph-project>
```

The last line fetches the graph. Its address is the address of its GitHub project.

## Every time

In the `question-extraction` folder:

```
git pull
node src/cli.js go
```

The first line brings the newest version of the tool. If you have several graphs, add
the name: `node src/cli.js go <name>`.

The command asks for your two keys without showing them, and forgets them when it ends.
They are never written to a file. (If you would rather not paste them each time, set
them as `ANTHROPIC_API_KEY` and `OPENALEX_API_KEY` in your environment.)

It then looks for new papers, which costs a few cents, and asks:

```
2 new papers belong in this graph:
  - Causal Abstraction: A Theoretical Foundation for Mechanistic… (January 2023), older than what is here
  - Sparse Autoencoders Reveal Temporally Stable Medical Semantics… (December 25, 2026)
Adding them costs about $1.26.
17 groups have grown large and may be divided: about $2.87.
Tidying up after 1 older paper costs about $0.90.
It never goes above $30. It takes about 22 minutes; leave this window open.
Add them? (y/n)
```

With `n`, everything stays as it was. With `y`, leave the window open and the computer
awake until it says "Done."

If an owner changed something on the graph's "How this graph is made" page in Orca, the
change is shown first, with a question of its own.

What people changed in the graph itself since the last import is shown first, and the run
builds on it: new wordings and places, removed questions, and questions and answers that
were added. There is nothing to answer, and a question that a person worded or placed
stays that way.

### Before you import

At the end you see how much was added, a few of the new questions with their answers,
anything that did not work, and where the full report is. Read a few of the new
questions and answers. If one is wrong, you can correct it in Orca after the import.

The full report also shows two kinds of text that an AI wrote for readers. Read these too:

- **Later work that changes an earlier answer:** up to five of the new links, in full.
- **Sentences for "What changed":** one to three sentences on what the new results say
  together. You can remove one for good on that page in Orca.

If either part did not finish, the report says so. The next update makes up for it.

### Import

Open the graph in Orca, choose the import, and pick the file that the command named.
Orca shows a preview before anything changes. Its numbers should match the ones that
the command gave. They are higher when the file of an earlier update was never
imported; the new file holds that update too.

## What it costs

- **About $0.65 to $0.80 for each new paper.**
- **About $0.17 for each group of questions that has grown large** and has to be looked
  at for dividing.
- **About $0.90 for each older paper**, one that was found late, because its neighborhood
  is gone through again.

- **About $0.10 for each new paper** to find the earlier answers it changes and to write
  the sentences for "What changed": about $3 for 30 papers. This is an estimate from one trial; no
  real update has done it yet.

Two real updates, from before that last part: 35 papers cost $27, and 2 papers with 18 large groups cost $5.

A run never goes above its limit, $30 unless you say otherwise:
`node src/cli.js go --max-cost 50`.

## What you can change

- **How the graph is made** (what belongs in it, how questions are split, how large a
  group may become, which model checks the answers): on its "How this graph is made"
  page in Orca. Changes count from the next update on.
- **Everything else** is in `runs/<name>/config.json`, such as the prices of the models.
  The next run notices the change and offers to save it for all owners.

## When something stops

Nothing that was paid for is paid for twice. In each of these cases, run the same
command again:

- **The computer went to sleep, the internet was gone, or the window was closed.** It
  goes on where it stopped.
- **The limit was reached.** Add a higher one, as the message shows.
- **Your Anthropic account is out of credit.** Add some first.
- **The results could not be sent to GitHub.** They are on your computer, and the next
  run sends them.

To give a run up, use `node src/cli.js go --stop`.

A line that starts with `STOP` says what is missing on your computer and what to do.

## Several owners

Only one owner can run an update at a time. While one is running, the others are told
who started it and when. If a run was given up without `--stop`, another owner can
continue from the last finished state:

```
node src/cli.js go take over
```

## The first owner: making the GitHub project

Whoever built the graph does this once. Make an empty, public project on GitHub, without
a README, and then:

```
node src/cli.js publish <name> https://github.com/<owner>/<graph-project>
```

It shows the files that would be published and asks before it sends them. Trial files,
reports and the papers' texts are not among them.
