import { AUTHORS } from "../authors";
import type { ArticleSource } from "../types";

export const article: ArticleSource = {
  slug: "avoid-plagiarism-academic-writing",
  title: "How to Avoid Plagiarism When You Are Not Trying to Cheat",
  excerpt:
    "Most plagiarism findings in Nigerian universities are accidental — patchwriting, lost notes, a citation that drifted away from its sentence. Here is how the accidents happen and how to stop them.",
  category: "Academic Writing",
  tags: ["plagiarism", "citation", "academic integrity", "editing"],
  cover: "library-desks",
  author: AUTHORS.eze,
  date: "2026-07-03",
  featured: false,
  content: `
Almost nobody arrives at our desk having deliberately copied a thesis. What
arrives is a chapter with a 38% similarity score, written by someone who read
forty papers over six months, took notes in a single document, and can no
longer tell which sentences were theirs.

That is the real shape of the problem. Plagiarism in student work is usually a
note-taking failure that surfaces eighteen months later, and the remedies are
practical rather than moral.

## The five kinds, and which one you are at risk of

| Kind | What it looks like | Who it catches |
|---|---|---|
| Direct | Copied text, no quotation marks, no citation | Rare, and usually deliberate |
| Mosaic / patchwriting | A source's sentence with some words swapped | Nearly everyone, at least once |
| Paraphrase without citation | Faithfully reworded, but unattributed | Writers who think rewording removes the debt |
| Self-plagiarism | Reusing your own earlier submitted work | Students on long programmes |
| Citation of a source you did not read | Copying a citation out of another paper | Anyone under deadline |

The second one is the common case, and the most misunderstood.

## Patchwriting: the trap that looks like good practice

You read a sentence, you put it in your own words, you move on. But "your own
words" turn out to be the author's words with synonyms substituted and the
clauses in a different order.

**Original**

> The rapid expansion of mobile banking in sub-Saharan Africa has
> substantially reduced the transaction costs associated with remittances.

**Patchwriting — still plagiarism**

> The quick growth of mobile banking in sub-Saharan Africa has considerably
> lowered the transaction costs connected with remittances.

Every content word has been swapped and the sentence structure is identical.
Detection software matches on structure, so this is caught; and even where it
is not caught, it is not a paraphrase.

**An actual paraphrase**

> Okafor (2023) attributes the fall in remittance costs across sub-Saharan
> Africa largely to the spread of mobile banking.

Different structure, different emphasis, and — crucially — it now says
something *about* the source rather than merely restating it.

> [!key] The technique that fixes this permanently
> Read the passage. Close the document. Write what it said from memory, in a
> sentence that explains why it matters to your argument. Reopen the source
> only to check you got the facts right. If the source is on screen while you
> write, you will patchwrite; it is almost involuntary.

## Note-taking is where this is won or lost

The six-month gap between reading and writing is what makes honest people
plagiarise. Solve it at the note-taking stage.

Use three visibly distinct markers in your notes, from day one:

- **"Quoted text"** — in quotation marks, with page number, always.
- *[P] Paraphrase* — flagged as a paraphrase, with the citation attached.
- **[ME] My own thought** — your idea, your interpretation, your connection.

The cost is about two seconds per note. The alternative is rereading forty
papers in week three of your write-up to establish which thoughts were yours.

Better still, use a reference manager — Zotero is free and open source — and
keep the note attached to the source record rather than in a separate file.
Then a note can never become detached from where it came from.

## Citation mechanics that actually catch people

### Cite the source you read

If Adeyemi (2019) quotes Chukwu (2004) and you have not read Chukwu, you cannot
cite Chukwu as though you had. Either find Chukwu and read it, or write
*Chukwu (2004), as cited in Adeyemi (2019)*.

This matters practically, not just ethically: secondary citations frequently
carry forward errors, and a panel that checks one and finds the original says
something different will check the rest.

### Cite at the point of the claim

A citation at the end of a five-sentence paragraph is ambiguous about which
sentences it covers — and a reader will assume it covers only the last one.
Put the attribution where the borrowed claim is, in the sentence itself:
*Nwosu (2021) found that…*

### Common knowledge is narrower than you think

Nigeria gained independence in 1960 — no citation needed. The unemployment rate
among Nigerian graduates — citation needed, because it is a measured figure
that comes from somewhere and changes.

The test: would a reader need to check this, and could they? If yes, cite it.

### Figures, tables and images count

A table reproduced from a paper needs a citation and usually permission. A
table you built from someone else's numbers needs a source note:
*Source: adapted from NBS (2025)*.

## Self-plagiarism

Submitting your 300-level term paper as part of your final-year project is an
academic offence at most institutions, even though you wrote both.

If you want to build on your own earlier work, say so and cite yourself. The
offence is the undisclosed reuse, not the reuse.

## Similarity scores, and how to read one

Turnitin and iThenticate report a similarity percentage. That number is not a
plagiarism score, and treating it as one causes two opposite errors.

- A 25% score made up of correctly quoted and cited material, reference-list
  entries and standard methodological phrasing may be entirely clean.
- A 7% score consisting of one uncited paragraph from someone's thesis is a
  serious finding.

**Read the report, not the number.** Work through the matches and ask of each:
is it quoted, is it cited, is it unavoidable boilerplate, or is it a problem?

Things that inflate the number harmlessly: your reference list, your
institution's required cover page, standard phrases like "a simple random
sampling technique was adopted", and your own earlier draft if it was uploaded
before.

> [!warning] On "paraphrasing tools" and AI rewriters
> Running a copied paragraph through a rewriter does not make it yours. It
> produces patchwriting at scale, often mangles the meaning, and increasingly
> trips AI-detection checks — which many Nigerian universities now run
> alongside similarity checks. You end up answering two allegations instead of
> one.

## A pre-submission routine

1. Run your own similarity check before your supervisor does, if your
   institution gives you access.
2. Read the report match by match. Fix, quote or cite each one.
3. Check every in-text citation appears in the reference list, and vice versa.
   Mismatches are the most common clerical finding and are trivially avoidable
   with a reference manager.
4. Verify that every direct quotation still has its quotation marks — they get
   lost during editing more often than anything else.
5. Confirm page numbers on all direct quotations.

## The principle underneath all of it

Citation is not a tax on your writing. It is the mechanism that lets a reader
tell your contribution apart from everyone else's — which means a
well-referenced chapter makes your own thinking *more* visible, not less.

Students who understand that stop treating references as a formatting chore,
and their writing improves for reasons that have nothing to do with integrity.
`,
};
