/**
 * Bylines, mirrored from the `team` list on /about.
 *
 * Names and roles are duplicated from that page rather than imported, because
 * /about's array also carries layout concerns (ordering, education strings) and
 * importing a page module into the content layer would make the blog depend on
 * a route. The keys are what articles reference; see `types.ts`.
 */

import type { Author } from "./types";

export const AUTHORS = {
  obi: {
    key: "obi",
    name: "Dr. Chukwuemeka Obi",
    role: "Founder & Chief Academic Officer",
    initials: "CO",
    bio: "PhD, University of Lagos. Has supervised and reviewed research proposals across the social sciences for fifteen years, and founded Altivance in 2017.",
  },
  nwosu: {
    key: "nwosu",
    name: "Prof. Amaka Nwosu",
    role: "Head of Research",
    initials: "AN",
    bio: "PhD, Covenant University. Teaches quantitative methods and has run the statistics clinic that sits behind most of Altivance's data analysis work.",
  },
  abdullahi: {
    key: "abdullahi",
    name: "Dr. Yusuf Abdullahi",
    role: "Study Abroad Director",
    initials: "YA",
    bio: "MSc, University of Oxford. A former Chevening applicant himself, he now reads the applications — several hundred a year — before they are submitted.",
  },
  eze: {
    key: "eze",
    name: "Ngozi Eze-Williams",
    role: "Head of Editorial Services",
    initials: "NE",
    bio: "MA English, University of Ibadan. Edits for clarity first and style second, on the grounds that no examiner has ever been won over by a semicolon.",
  },
  adeyemi: {
    key: "adeyemi",
    name: "Tunde Adeyemi",
    role: "Business Proposals Specialist",
    initials: "TA",
    bio: "MBA, Lagos Business School. Writes the documents that ask people for money, which is a narrower craft than it sounds.",
  },
  bello: {
    key: "bello",
    name: "Dr. Fatima Bello",
    role: "STEM Research Consultant",
    initials: "FB",
    bio: "PhD, Ahmadu Bello University. Works in SPSS and R daily, and spends most of her consultations talking people out of the wrong test.",
  },
} as const satisfies Record<string, Author>;

export type AuthorKey = keyof typeof AUTHORS;
