import { AUTHORS } from "../authors";
import type { ArticleSource } from "../types";

export const article: ArticleSource = {
  slug: "academic-cv-writing",
  title: "Academic CV or Professional CV? Nigerian Graduates Keep Sending the Wrong One",
  excerpt:
    "They are different documents with opposite rules — length, ordering, what counts as evidence. Sending an academic CV to a bank costs you the interview, and the reverse costs you the PhD place.",
  category: "Career",
  tags: ["cv", "resume", "career", "applications"],
  cover: "study-group",
  author: AUTHORS.adeyemi,
  date: "2026-04-09",
  featured: false,
  content: `
A professional CV argues that you will be useful to an employer. An academic CV
argues that you are a credible scholar. Those are different claims, so they
need different evidence, different ordering and different lengths.

Most graduates maintain one document and send it everywhere. It underperforms
in both directions, and the failure is invisible — nobody writes back to
explain that your CV was four pages too long.

## The differences, stated plainly

| | Professional CV | Academic CV |
|---|---|---|
| Length | 1–2 pages, hard limit | As long as the record requires; 4–10 is normal |
| Leads with | A targeted summary, then experience | Education, then research and publications |
| Emphasis | Outcomes and business impact | Publications, funding, teaching, service |
| Tailoring | Rewritten for every single role | Stable core, lightly adjusted |
| Publications | Omitted, or one line | A full, formatted, numbered list |
| Referees | "Available on request" | Named, with titles and institutional emails |
| Read by | A recruiter, in roughly 30 seconds | A search committee, in detail |

The length row is the one that causes the most damage in both directions. A
six-page CV sent to a Lagos bank is discarded unread. A two-page CV sent to a
PhD admissions committee looks like someone with no research record.

## The professional CV

### One page if you have under five years' experience

This is not a style preference. A recruiter screening 200 applications gives
each one a first pass measured in seconds, and a second page is often simply
not opened.

### Lead with a summary that names the job

Three or four lines, rewritten for each application.

**Weak:** "A hardworking and dedicated graduate seeking a challenging position
in a reputable organisation where I can utilise my skills."

This says nothing, and the reader has seen it two hundred times today.

**Better:** "Statistics graduate with two years building reporting pipelines
for a 40-branch microfinance network. Reduced monthly close from nine days to
two by automating reconciliation in Python and SQL. Looking for a data analyst
role in financial services."

Specific, quantified, and clearly aimed at a particular job.

### Write achievements, not duties

A duty describes what the role involved. An achievement describes what changed
because you were in it.

- **Duty:** "Responsible for managing the company's social media accounts."
- **Achievement:** "Grew Instagram following from 1,200 to 14,000 in eleven
  months; inbound enquiries from social rose from roughly 3 to 40 a week."

The formula: **action verb + what you did + measurable result**. If you have no
number, use a proportion, a time saving, or a before-and-after.

> [!tip] Numbers you already have and have not thought to use
> How many people you served or supervised. How much money you handled or
> saved. How long something took before you, and after. How many events,
> reports or clients. Percentage change in anything you tracked. Almost every
> role has three of these available.

### Make it survive an applicant tracking system

Many larger Nigerian employers now screen with software before a human reads
anything.

- Standard section headings: *Experience*, *Education*, *Skills*.
- A single-column layout. Two-column designs frequently parse into nonsense.
- No tables, text boxes, headers or footers for anything that matters.
- Submit \`.docx\` or PDF, whichever the posting asks for.
- Mirror the exact terminology in the job advert. If they say "financial
  modelling", do not write "financial modeling analysis work".
- No photograph, unless specifically requested.

### Order

Summary → Experience → Education → Skills → Certifications. Education moves
above Experience only while you are a current student or a recent graduate
with little work history.

### NYSC

List it as a role, with achievements, exactly as you would any other job.
"NYSC, Federal Ministry of Education, 2024–2025" with two achievement bullets
is a year of experience. Listed as a bare line, it is a year of nothing.

## The academic CV

### Structure

1. **Name and contact details** — institutional email if you have one, plus an
   ORCID identifier.
2. **Education** — degrees, reverse chronological, with thesis titles and
   supervisors.
3. **Research interests** — three or four lines.
4. **Publications** — the heart of the document.
5. **Conference presentations** — distinguish oral from poster.
6. **Grants, awards and funding** — amounts included.
7. **Teaching experience** — courses, levels, class sizes, your role.
8. **Supervision** — students supervised or co-supervised.
9. **Professional service** — peer review, committees, editorial work.
10. **Technical skills** — software, laboratory techniques, languages.
11. **Professional memberships.**
12. **Referees** — named, with full titles and institutional email addresses.

### Publications, formatted honestly

Group them, and label the groups:

- Peer-reviewed journal articles
- Book chapters
- Conference proceedings
- Manuscripts under review
- Manuscripts in preparation

Use your field's citation style throughout, number the entries, and bold your
own name so a reader can see your position in each author list instantly.

> [!warning] Two things committees check, and both end applications
> **Do not inflate status.** "In press" means accepted; "under review" means
> submitted; "in preparation" means written. Listing a submitted manuscript as
> published is misrepresentation, and it is trivially verifiable.
>
> **Do not list predatory journals.** A record padded with pay-to-publish
> outlets reads worse than a short honest one, because it tells a committee
> something about your judgement rather than about your productivity.

### Teaching

Name the course, the level, the institution, the year, the approximate class
size and what you were responsible for — designing it, delivering lectures,
running tutorials, marking. "Taught undergraduate statistics" could mean any
of those.

### Keep it current

Update the academic CV the week something happens. Reconstructing six years of
conference presentations from memory is a lost afternoon and the list will be
incomplete.

## What belongs on neither

- Date of birth, marital status, state of origin, religion, number of
  children. None are relevant, several invite discrimination, and UK and US
  institutions in particular expect them to be absent.
- A photograph, unless the employer asks.
- "References available on request" on an academic CV — name them.
- Secondary school results, once you hold a degree.
- Unexplained gaps. A line — "2023: full-time carer for a family member" —
  closes the question.

## Keep two documents

Maintain a long **master CV** containing everything you have ever done, and cut
each application's version from it. Trying to maintain one document that serves
both purposes produces something that serves neither — too long for a
recruiter, too thin for a committee.

Ten minutes with the master document is all a tailored CV takes, and it is the
highest-return ten minutes in any application.
`,
};
