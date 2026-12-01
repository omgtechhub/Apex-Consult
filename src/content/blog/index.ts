/**
 * The bundled article set.
 * ----------------------------------------------------------------------------
 * These are hand-written and ship with the build. They are the blog's floor:
 * `src/lib/blog.ts` layers anything published through /admin/posts on top, so
 * the site is never empty, never depends on the database being reachable to
 * render /blog, and an editor's draft and an authored article go through
 * exactly the same renderer.
 *
 * This mirrors the approach already taken for scholarships
 * (`FALLBACK_SCHOLARSHIPS` in `src/lib/scholarships/client.ts`), for the same
 * reason: a content surface that returns nothing when its source is down looks
 * broken, and looks broken specifically to the first visitor after a quiet
 * spell.
 *
 * ADDING AN ARTICLE
 *   1. Create `articles/<name>.ts` exporting `article`.
 *   2. Import it below and add it to `BUNDLED`.
 * Read time is computed, never written by hand — a hand-written one drifts the
 * first time anybody edits the body.
 */

import { estimateReadTime } from "@/lib/post-utils";
import { blur } from "@/lib/imageBlur";
import type { BlogPost } from "./types";

import { article as researchProposal } from "./articles/research-proposal";
import { article as cheveningGuide } from "./articles/chevening-guide";
import { article as spssForBeginners } from "./articles/spss-for-beginners";
import { article as statementOfPurpose } from "./articles/statement-of-purpose";
import { article as avoidPlagiarism } from "./articles/avoid-plagiarism";
import { article as ukStudentVisa } from "./articles/uk-student-visa";
import { article as literatureReview } from "./articles/literature-review";
import { article as academicCv } from "./articles/academic-cv";

const SOURCES = [
  researchProposal,
  cheveningGuide,
  spssForBeginners,
  statementOfPurpose,
  avoidPlagiarism,
  ukStudentVisa,
  literatureReview,
  academicCv,
];

export const BUNDLED: BlogPost[] = SOURCES.map((a) => ({
  ...a,
  // The authored `cover` is a key into `/public/images`; the rest of the app
  // only ever sees the resolved `Cover`. See `ArticleSource` in ./types.
  cover: {
    src: `/images/${a.cover}.jpg`,
    blurDataURL: blur[a.cover],
    key: a.cover,
  },
  readTime: estimateReadTime(a.content),
  source: "bundled" as const,
}));
