import { AUTHORS } from "../authors";
import type { ArticleSource } from "../types";

export const article: ArticleSource = {
  slug: "literature-review-guide",
  title: "Writing a Literature Review That Argues Instead of Summarising",
  excerpt:
    "A chapter that lists what everyone found is not a literature review. It is a reading log. The difference is a single organising decision, made before you write a word.",
  category: "Research",
  tags: ["literature review", "research", "thesis", "synthesis"],
  cover: "reading-room",
  author: AUTHORS.bello,
  date: "2026-05-20",
  featured: false,
  content: `
Here is the most common literature review chapter in Nigerian postgraduate
work, compressed:

> Adeyemi (2018) studied X and found A. Okonkwo (2020) studied X and found B.
> Ibrahim (2021) studied X and found C. Musa (2023) studied X and found D.

Forty pages of it. Every study accurately reported, every citation correct,
and the chapter contributes nothing — because it has no argument.

A literature review is an argument. The argument is always some version of:
*given what is known, the sensible next question is mine.* Everything else is
in service of that.

> [!key] The test
> Cover your reference list and ask: what does this chapter claim? If the only
> answer is "that these studies exist", it is organised by author, and
> reorganising it is the single highest-value edit available to you.

## Organise by idea, never by author

An author-organised review writes one paragraph per study. An idea-organised
review writes one paragraph per claim, and cites whichever studies bear on it.

**Author-organised**

> Adeyemi (2018) surveyed 300 SMEs in Lagos and found that access to credit
> predicted growth. Okonkwo (2020) surveyed 250 SMEs in Enugu and found no
> such relationship.

**Idea-organised**

> The relationship between credit access and SME growth appears to depend on
> the market being served. Studies in Lagos consistently find a positive
> association (Adeyemi, 2018; Bako, 2021), while work in smaller regional
> markets does not (Okonkwo, 2020). One explanation is demand: credit relieves
> a binding constraint only where there is unmet demand to expand into.

The second does three things the first cannot — it names a pattern, it groups
studies by what they show, and it offers an explanation for the disagreement.
That explanation is *your* contribution, and it is what a reviewer is reading
for.

## Four organising structures that work

Pick one before you write. Mixing them is how a review loses its thread.

| Structure | Use when | Shape |
|---|---|---|
| Thematic | Most of the time | One section per concept or variable |
| Chronological | The field's thinking visibly evolved | Early work → shifts → current position |
| Methodological | Findings differ by how they were measured | Grouped by design or instrument |
| Theoretical | Rival frameworks explain the same phenomenon | One section per framework, then a comparison |

Thematic is the right default. Chronological is tempting and usually wrong —
it produces a history of a field rather than an argument about it, unless the
history *is* your point.

## Searching, so you can defend your coverage

A reviewer may ask how you know you have not missed the key paper. Have an
answer.

1. **Write down your search terms**, including synonyms and the spellings used
   in other regions.
2. **Search more than one database.** Google Scholar for reach, then a
   subject-specific index — PubMed, ERIC, JSTOR, AJOL for African scholarship.
3. **Record the dates you searched and the number of results.** Three lines in
   your methodology, and it converts "I read widely" into something checkable.
4. **Follow citations both ways.** Backwards through a key paper's reference
   list, forwards through who has cited it since.
5. **Stop when you stop finding new names.** Saturation is a real and
   defensible stopping rule.

> [!tip] Keep a matrix, not a pile
> One row per study; columns for author, year, country, sample, design,
> measures, key finding and limitation. Twenty studies in a table reveal
> patterns that twenty PDFs never will — and the patterns you spot there
> become the section headings of your chapter.

## Read critically, which means reading the methods

Summarising a finding takes the abstract. Evaluating one takes the methods
section, and the evaluation is the part that earns marks.

For each study, ask:

- Who was sampled, and how? A convenience sample of 40 students supports a
  narrower claim than a stratified sample of 1,200 workers.
- Were the measures validated, and are they the same measures other studies
  used? Where instruments differ, findings are not directly comparable, and
  saying so explains a lot of apparent contradiction.
- Is the design capable of supporting the causal language the authors use?
  Cross-sectional data with causal conclusions is extremely common.
- What do the authors themselves flag as limitations?

A review that notes *why* two studies disagree is doing analysis. One that
reports that they disagree is doing stenography.

## Writing the gap

The gap is the hinge between the review and your study, and most are asserted
rather than demonstrated.

**Weak:** "There is a dearth of literature in this area."

This is nearly always false, and a reviewer who knows the field will say so.

**Strong, and the four shapes it usually takes:**

- **Population** — the relationship is established in one population and
  untested in yours, and there is a reason to expect it might differ.
- **Method** — everything so far is cross-sectional, so the direction of the
  relationship is unestablished.
- **Context** — findings come from settings whose institutional arrangements
  differ materially from Nigeria's.
- **Contradiction** — the literature disagrees, nobody has explained why, and
  you have a hypothesis about the moderator.

Each of those is a claim you can defend from the studies you just reviewed —
which is exactly why the review has to come first.

## The theoretical framework

If your chapter has one, it must do work. A framework introduced in section 2.2
and never mentioned again is decoration, and examiners ask about it precisely
because it is so often decorative.

A framework that is working will: define your constructs, justify which
variables you measure, predict the direction of your relationships, and give
you the language you interpret your results in. If yours does none of those,
either find the right one or drop it.

## How long, and what goes where

Typically 20–30% of a thesis. A common and workable shape:

| Section | Share |
|---|---|
| Introduction — scope and how the chapter is organised | 5% |
| Conceptual and theoretical framework | 20% |
| Thematic review of empirical work | 55% |
| Synthesis — what is settled, what is contested | 15% |
| Gap and how your study addresses it | 5% |

The synthesis section is the one most often missing, and it is where the
chapter earns its keep. Before the gap, tell the reader plainly: here is what
the literature agrees on, here is what it does not, and here is my reading of
why.

## Practical habits

- **Write as you read.** A review drafted after reading sixty papers is a
  memory exercise. Write the paragraph while the paper is fresh.
- **Use a reference manager** from the first paper, not the fiftieth.
- **Never cite an abstract.** If you cannot get the full text, ask a librarian
  or email the author — they almost always send it.
- **Revisit the chapter after your results.** A literature review is the one
  chapter that should change once you know what you found, because the studies
  worth foregrounding are the ones your results speak to.

## One sentence to keep

Your literature review is not an account of what you read. It is the argument
that makes your study the obvious thing to do next — and a reviewer who
finishes it already knowing what your research question will be is a reviewer
who is going to approve it.
`,
};
