# City Shift Finance AI Recommendation Audit

Standing research instrument behind the "AI and the Future of Business Performance" Breakdowns.
Each study asks one standardized question across every combination of its variables
(for example 25 situations x 4 customer profiles), repeats each cell 5 times and sends it to
4 AI platforms through their official APIs with web search on: 2,000 answers per study.

## Run it
GitHub > Actions > "AI Recommendation Audit" > Run workflow.
- study: a file name in audit/studies/ without .json, or `all`
- limit: 0 for the full study; a small number (e.g. 3) for a test run
Results land in `results/<study>/<date>/` (committed to the repo and attached as an artifact):
`answers.jsonl` (every full answer, model, usage, latency), `coded.jsonl`, `summary.json`,
`summary.csv` (counts and % by every variable and by platform), `review_sample.csv`
(random 5% for human review of the coding), `run.log`.

## Keys (repo Settings > Secrets and variables > Actions > Secrets)
OPENAI_API_KEY (required, also used by the judge), GEMINI_API_KEY, ANTHROPIC_API_KEY,
PERPLEXITY_API_KEY. A platform without a key is skipped and the skip is written to run.log.

## Models (repo Variables, optional)
OPENAI_MODEL, GEMINI_MODEL, ANTHROPIC_MODEL, PERPLEXITY_MODEL, JUDGE_MODEL. Defaults are in
run_audit.py; every answer row records the model the API reports.

## Method notes for the published pieces
- API answers can differ from the consumer apps (search settings, personalization, system
  instructions); method lines say "through each platform's API with web search enabled".
- Each answer is coded by a judge model against the rubric in the study file; the coding is
  checked on review_sample.csv before publication.
- Never edit results by hand. To change a question, edit the study file and re-run.

## Adding a study
Copy a file in audit/studies/, keep the shape: id, prompt with {variable} slots, variables
(each value either a string or {"label","text"}), repetitions, platforms, coding.fields
(name, allowed values, rule).
