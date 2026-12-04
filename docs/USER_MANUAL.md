# Compass 360 user manual

Compass 360 turns 360° feedback from surveys, reviews and peers into a clear picture of each person and a development plan they can track.

## Start the app

Needs Node.js 22.13 or newer.

```bash
npm install
npm start
```

Open http://127.0.0.1:3000.

The analysis runs locally with no LLM and no API key. It splits each comment into sentences, scores each one with a sentiment lexicon tuned for workplace language, tags themes by keywords, and compares the self review with what others say. Recommendations come from a development playbook, tied to the comments behind them.

Optional: setting `ANTHROPIC_API_KEY` in `.env` switches the analysis to Claude. The badge at the top right shows which mode is on.

## 1. Add feedback

Go to **Add feedback** and drop a file, or click **load the synthetic sample set**.

| Format | Shape |
|---|---|
| JSON | Array of objects |
| CSV | Header row with the same field names |
| TXT | One line per entry: `employee_id \| source \| comment` |

Fields: `employee_id` and `comment` are required. Optional: `source` (self, manager, peer, direct_report, survey), `rating` (1 to 5), `employee_name`, `role`, `department`, `reviewer`, `date`.

What happens on upload:

- Rows with a missing ID or empty comment are skipped and listed, nothing half-saved.
- The `reviewer` field is thrown away. It is only counted.
- Emails, phone numbers and known names inside comments become `[email]`, `[phone]`, `[name]`.
- Each comment is checked for personality words ("aggressive"), age references and comments too short to act on.

## 2. Overview

- **People table**: which feedback sources each person has (crossed-out chips are missing sources, so you can ask for them), overall sentiment, growth areas, plan progress and flagged comments. Click a row to open the person.
- **Organization themes**: the weakest themes across everyone analyzed, to plan group training.

## 3. Employee page

Opening a person runs the analysis the first time. **Re-run analysis** refreshes it after new feedback arrives (a yellow note tells you when it is out of date).

- **Summary** and **sentiment by source**: compare how the person sees themselves with how managers, peers and direct reports see them.
- **Themes**: sentiment per theme with the number of supporting comments.
- **Strengths, growth areas, blind spots, hidden strengths**: blind spots are where the self review is more positive than others; hidden strengths are where others see more than the person does, which often points to someone who is under-recognized.
- **Recommended development actions**: concrete steps with a timeframe. "Based on #12, #14" links jump to the exact comments behind each one.
- **Action plan**: click **Add to plan** on a recommendation, then move it through To do, In progress, Done.
- **Feedback**: every anonymized comment, split into sentences. Each sentence is underlined green, amber or red with its score; hover to see its themes. Bias and vagueness flags explain what to change.
- **Delete employee data** removes all feedback, analysis and plans for that person. The deletion itself is logged.

## 4. Audit log

Every upload, analysis, plan change and deletion, with who did it. Each analysis records the engine, a SHA-256 hash of the exact input, and how long it took, so any result can be traced back to its input.

## Privacy and responsible AI

- Analysis runs on the server itself. No feedback is sent to any outside service unless the optional Claude key is set, and even then only role, department and anonymized comments are sent.
- Sentiment totals are computed in code from per-comment scores, so the numbers are reproducible.
- Theme names come from a fixed list and every recommendation cites its evidence.
- Every score can be explained: sentence scores are shown on screen and the totals are averages of them.
- If the optional Claude path fails, the app falls back to the local analyzer and logs the error.
- The server listens on localhost only unless `HOST` is changed.
- Output says which engine produced it. It supports a conversation; a person makes every decision.

## Reset the demo

Stop the server and delete `feedback.db`.
