import { AUTHORS } from "../authors";
import type { ArticleSource } from "../types";

export const article: ArticleSource = {
  slug: "spss-data-analysis-beginners",
  title: "SPSS for Beginners: Choosing the Right Test and Reading the Output",
  excerpt:
    "Most SPSS problems are not software problems. They are a mismatch between the question, the data type and the test — and the software will happily run the wrong one for you.",
  category: "Data Analysis",
  tags: ["spss", "statistics", "quantitative", "data analysis"],
  cover: "peer-review",
  author: AUTHORS.nwosu,
  date: "2026-09-22",
  featured: false,
  content: `
SPSS will run almost any test on almost any data. It will not tell you the test
was inappropriate. That single fact causes more trouble in undergraduate and
master's projects than every menu and dialog box combined.

So this guide is organised the way the work actually goes: decide what you are
asking, check what kind of data you have, pick the test that those two imply,
then read the output.

## First, know your variable types

Every decision downstream depends on this, and it takes two minutes.

| Type | What it is | Examples |
|---|---|---|
| Nominal | Named categories, no order | Gender, state of origin, department |
| Ordinal | Ordered categories, uneven gaps | Likert agreement, class of degree |
| Scale | Numbers where differences are meaningful | Age, CGPA, test score, income |

SPSS asks you to set this in the **Measure** column of Variable View, and it
genuinely uses it — several dialogs will refuse a variable of the wrong type,
and several charts silently change shape.

A note on Likert items, because it is the most argued-about point in Nigerian
project work: a *single* Likert item is ordinal. A *summed scale* of several
Likert items measuring one construct is routinely treated as scale data, and
that is defensible. Treating one five-point item as continuous is harder to
defend, and a reviewer may press you on it.

## Setting up the file so later steps do not hurt

1. **Variable View first, Data View second.** Name, label, values and measure
   for every variable before you type a single response.
2. **Use value labels.** Enter 1 and 2, label them Male and Female. Your output
   then reads in words instead of numbers.
3. **Define missing values explicitly** — 99 or blank, chosen deliberately and
   declared in the Missing column. Leaving real zeros and missing data
   indistinguishable will quietly corrupt every mean you compute.
4. **Never analyse your only copy.** Save the raw file, work in a duplicate.

> [!warning] The single most expensive mistake
> Recoding a variable in place, with no backup. Transformations are easy to get
> wrong and impossible to reverse once saved. Always recode **into a different
> variable**, which is an explicit option in the Recode dialog.

## Choosing the test

Work down this list. The question comes first; the test is a consequence.

### I want to describe the sample

**Analyze → Descriptive Statistics → Frequencies** for categorical variables —
counts and percentages.

**Analyze → Descriptive Statistics → Descriptives** for scale variables —
mean, standard deviation, minimum, maximum.

Nearly every project needs a demographics table, and this is it. Report counts
with percentages; report means with standard deviations, not standard errors,
unless you have a reason.

### I want to know whether two groups differ on a scale variable

**Independent-samples t-test.** Two groups, one continuous outcome. Mean CGPA
of day students versus boarding students.

Three or more groups: **one-way ANOVA**, followed by a post-hoc test (Tukey is
the usual default) to find *which* groups differ — ANOVA only tells you that
some pair does.

Same people measured twice: **paired-samples t-test**. Pre-test and post-test
scores for the same students.

### I want to know whether two categorical variables are related

**Chi-square test of independence.** Analyze → Descriptive Statistics →
Crosstabs, then tick Chi-square under Statistics.

Watch the footnote under the output table. If more than 20% of cells have an
expected count below 5, the chi-square is unreliable and you should report
Fisher's Exact Test instead — SPSS prints it in the same table for 2×2 designs.

### I want to know whether two scale variables move together

**Pearson correlation** for linear relationships between two scale variables.
**Spearman** if either variable is ordinal, or the relationship is monotonic
but not straight.

Correlation gives you direction and strength. It does not give you causation,
and the discussion chapter is where that gets forgotten.

### I want to predict one variable from others

**Linear regression** when the outcome is continuous. **Binary logistic
regression** when the outcome is yes/no.

Regression is where most projects reach beyond what they can defend. Before
you report a model, check the assumptions — SPSS will produce a tidy table
regardless of whether they hold.

### I want to know whether my questionnaire is internally consistent

**Analyze → Scale → Reliability Analysis**, and report Cronbach's alpha.

Above 0.7 is conventionally acceptable; above 0.8 is good. If alpha is low,
the "Cronbach's Alpha if Item Deleted" column tells you which item is pulling
against the others.

## Reading the output without fooling yourself

### The p-value

SPSS labels it **Sig.** — and it is the one number everybody looks at and most
people describe incorrectly.

A p-value below your threshold (conventionally .05) means the result is
unlikely to have arisen if there were genuinely no effect. It does **not** mean
the effect is large, important, or proven.

> [!note] Report it correctly
> SPSS prints *.000*, which is a rounding artefact — a probability is never
> zero. Write **p < .001**. A supervisor spotting "p = .000" in your results
> chapter knows immediately that the output was copied without being read.

### Effect size

Significance tells you an effect probably exists. Effect size tells you whether
it matters, and with a large enough sample almost anything becomes significant.

Report both. For a t-test, Cohen's d. For ANOVA, eta squared. For correlation,
r is already an effect size. For regression, R².

### Levene's test

Printed inside the t-test output, and routinely ignored. It tests whether the
two groups have equal variances.

- **Sig. above .05** — variances are comparable, read the *top* row ("Equal
  variances assumed").
- **Sig. below .05** — read the *bottom* row.

Reading the wrong row is the most common silent error in reported t-tests.

## Assumptions worth checking before regression

- **Linearity** — scatterplot of outcome against each predictor.
- **Normality of residuals** — the histogram and P-P plot SPSS offers under
  Plots in the regression dialog.
- **Homoscedasticity** — plot standardised residuals (ZRESID) against
  standardised predicted values (ZPRED); you want a formless cloud, not a cone.
- **Multicollinearity** — tick Collinearity Diagnostics. A VIF above 10 means
  two predictors are carrying the same information.
- **Independent observations** — a design question, not an output question.

## Writing up a result

A results chapter is tables plus interpretation, in that order, with nothing
that is not interpreted.

> An independent-samples t-test compared mean CGPA between day students
> (M = 3.42, SD = 0.51, n = 84) and boarding students (M = 3.18, SD = 0.62,
> n = 76). Levene's test indicated equal variances (F = 1.21, p = .273). The
> difference was statistically significant, t(158) = 2.68, p = .008, with a
> small-to-moderate effect size (d = 0.42).

Means, standard deviations, group sizes, the test statistic with its degrees of
freedom, the exact p-value, and an effect size. Everything a reader needs to
evaluate the claim without your data file.

## When the result is not significant

A non-significant result is a result. It is not a failure, and it is not a
reason to go hunting through your variables for something that does reach .05 —
that practice has a name, it inflates false positives, and examiners ask about
it.

Report what you tested, report what you found, and discuss why the expected
relationship may not have appeared: sample size, measurement, population,
or the possibility that it genuinely is not there.

That last option is allowed. It is, in fact, what research is for.
`,
};
