import { AUTHORS } from "../authors";
import type { ArticleSource } from "../types";

export const article: ArticleSource = {
  slug: "how-to-write-a-perfect-research-proposal",
  title: "How to Write a Research Proposal Your Supervisor Approves First Time",
  excerpt:
    "Most rejected proposals fail on the same four things, and none of them are writing quality. A section-by-section guide to the document that decides whether your research happens at all.",
  category: "Research",
  tags: ["research proposal", "methodology", "postgraduate", "supervision"],
  cover: "student-focus",
  author: AUTHORS.obi,
  date: "2026-11-18",
  featured: true,
  content: `
A research proposal is not an essay about your topic. It is an argument that a
specific piece of work is worth doing, is doable by you, and is doable in the
time available. Supervisors and funding panels read it as a risk assessment,
not as a sample of your prose.

That distinction explains almost every rejection I have seen. The writing is
usually fine. What is missing is the argument.

> [!key] What actually gets proposals rejected
> In fifteen years of reviewing these, four problems account for the large
> majority: a question that is not answerable, a methodology that does not
> match the question, a timeline that assumes nothing will go wrong, and a
> literature review that summarises instead of arguing.

## Start with the question, not the topic

"The impact of social media on students" is a topic. A topic cannot be
answered, only discussed, which is why a proposal built on one never quite
finds its shape.

A question is answerable. It names a population, a variable, a relationship and
a boundary:

> To what extent does daily Instagram use predict self-reported academic
> procrastination among 200-level undergraduates at three federal universities
> in South-West Nigeria?

You now know who you are studying, what you are measuring, what you are
relating it to, and where you will stop. Every later section follows from this
sentence. If you cannot write it, you are not ready to write the proposal — and
no amount of drafting the introduction will fix that.

A practical test: hand your question to someone outside your field and ask them
what data you would need to collect. If they can tell you, it is specific
enough.

## Title

Specific, informative, and no longer than it needs to be. The title is read far
more often than the proposal.

- **Weak:** A Study of Digital Learning in Nigeria
- **Better:** Digital Learning Tools and Academic Performance Among Secondary
  School Students in Lagos State: A Cross-Sectional Study

The second one tells a reader the population, the variables and the design
before they have opened the document.

## Abstract

Two hundred to three hundred words, written last. Cover the problem, the gap,
your question, your method, and what you expect to find — roughly a sentence or
two each.

Write it last because an abstract written first describes the proposal you
intended, and reviewers notice when it describes a different study from the one
in the methodology.

## Introduction and background

Three jobs, in this order:

1. **Establish the problem.** Something is wrong, unknown or contested, and it
   matters to someone specific.
2. **Narrow to your corner of it.** Of everything wrong with this problem, here
   is the part you can address.
3. **State the gap.** What we do not yet know, stated as a claim you can defend
   from the literature.

The third is where proposals go soft. "Little research has been done on this"
is not a gap — it is an admission that you did not search properly. A real gap
sounds like: *studies of this relationship have been conducted almost entirely
on private-university samples, where fee structures differ materially from the
federal system, so the finding may not transfer.*

## Literature review

The purpose is not to prove you have read. It is to show that your question is
the next reasonable thing to ask.

Organise by **theme or by argument**, never by author. A review that reads
"Adeyemi (2019) found… Okafor (2021) found… Bello (2023) found…" is an
annotated bibliography with the headings removed. Organise it so that each
paragraph advances a claim and cites several studies in support or in tension.

Three things a strong review does:

- Groups studies that agree, and names what they agree on.
- Surfaces disagreements and offers an explanation for them — different
  populations, different instruments, different definitions.
- Ends by making your gap feel inevitable rather than asserted.

## Research objectives and questions

Keep them few. Three or four objectives is a thesis; eight is a career.

Each objective should be testable and should map onto something you will
actually do. If an objective has no corresponding step in your methodology, one
of the two is wrong.

The SMART framing is worth a pass here — specific, measurable, achievable,
relevant, time-bound — but the one that catches people out is *achievable*.
Achievable means achievable by you, with your access, your funding and your
calendar.

## Methodology

This is the section that is read most carefully and written most carelessly.
It needs to answer, without the reader having to infer anything:

| Question | What you must state |
|---|---|
| What kind of study? | Design: survey, experiment, case study, mixed methods |
| Who? | Population, sampling frame, sampling technique, target size |
| How will you measure? | Named instruments, with validity and reliability evidence |
| How will you analyse? | Specific tests, matched to your question and data type |
| What could go wrong? | Non-response, attrition, access refusal, and your mitigation |

Two failures are near-universal.

**Naming a method without justifying it.** "A survey design will be adopted" is
a decision, not a justification. Why a survey rather than interviews? Usually
because you need breadth and your variables are already well operationalised —
say so.

**Choosing an analysis that cannot answer the question.** If you ask whether A
predicts B while controlling for C, correlation will not do it. Decide on the
statistical test *before* you collect data, because the test determines your
sample size, and sample size determines your fieldwork budget.

> [!warning] Ethics is not an appendix
> If your work touches people — and most does — your ethics section needs
> informed consent, confidentiality, data storage, and the committee you will
> seek approval from. Institutions increasingly reject proposals outright on
> this section alone, and it is one of the few parts you cannot retrofit after
> data collection.

## Timeline

Build it backwards from the deadline, then add a third.

Fieldwork in particular runs late for reasons entirely outside your control:
gatekeepers travel, schools close, ethics committees meet monthly. A timeline
that assumes a four-week data collection window will finish in four weeks is
the clearest signal in the document that the writer has not collected data
before.

A credible timeline has slack in it and says where the slack is.

## References

Match the required style exactly — APA, MLA, Harvard, Chicago — and be
consistent to the comma. This is the cheapest marks in the document and the
most frequently thrown away.

Use a reference manager. Zotero is free and will do this correctly in less time
than it takes to format three entries by hand.

## A checklist before you submit

- **Question** — can a stranger tell you what data to collect, from the question alone?
- **Gap** — is it a defended claim rather than "little research exists"?
- **Method** — does every objective have a matching step in the methodology?
- **Analysis** — is the named statistical test capable of answering the question?
- **Sample** — does the size follow from the analysis, not from convenience?
- **Timeline** — is there explicit slack, and is it where the fieldwork is?
- **Ethics** — consent, confidentiality, storage and approving committee, all present?
- **References** — one style, applied consistently, generated by software?

## The underlying point

A proposal is approved when a reviewer finishes it and cannot think of a
question you have not already answered. Everything above is a way of getting
there: not better sentences, but fewer unanswered questions.

Read your draft once with a single instruction to yourself — at every paragraph
ask *"and how do you know that?"* Where there is no answer, that is where the
revision goes.
`,
};
