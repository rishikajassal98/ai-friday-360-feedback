# AI-Driven 360° Inclusive Feedback for Actionable Development

AI Friday Season 3, Use Case 8. Build window: 15 hours.

## Prototype: Compass 360

```bash
npm install
npm start              # http://127.0.0.1:3000
npm test
```

Needs Node.js 22.13+. Runs fully offline with no LLM and no API key: sentiment uses the AFINN lexicon (`sentiment` package) plus workplace terms, scored per sentence. Storage is Node's built-in SQLite. An optional Claude integration switches on only if `ANTHROPIC_API_KEY` is set (see `.env.example`).

- `server.js`: HTTP API, SQLite storage, audit log
- `lib/ingest.js`: JSON/CSV/TXT parsing, validation, anonymization, bias and vagueness checks
- `lib/analyze.js`: sentence-level sentiment, theme detection, blind spots and hidden strengths, narrative summary, recommendations (optional Claude path)
- `public/`: the dashboard (plain HTML, CSS, JS)
- `data/`: synthetic feedback in all three formats
- `docs/USER_MANUAL.md`, `docs/API.md`: deliverables

Demo path: Add feedback → load sample set → Overview → open Priya Nair (blind spot on communication, a flagged "aggressive" comment, per-sentence scores) → add a recommendation to the plan → mark it done → open Sara Thomas (hidden strength in visibility) → Audit log.

Pitch for the AI criterion: the NLP is explainable by design. Every score traces to sentence-level evidence on screen, nothing leaves the company network, and it costs nothing per run. An LLM can be added behind the same interface later.

## Problem

Large, diverse companies run 360° feedback (self, peers, managers, HR) but get little out of it:

| Current challenge | Business impact |
|---|---|
| Delayed feedback cycles reduce relevance | Limits timely development actions |
| Feedback lacks constructive, actionable insights | Reduces behavior change and performance gains |
| Diverse employee signals are poorly integrated | Undermines inclusivity and full understanding |
| Qualitative feedback is interpreted manually | More HR workload, inconsistent recommendations |

## Constraints

- Confidentiality and data privacy of feedback; comply with internal and legal rules.
- Integrate with engagement and performance systems via APIs.
- Focus on essential AI sentiment analysis and UI features achievable in 15 hours.
- Feedback processing must be auditable.

## Data

- Qualitative and quantitative feedback from surveys, performance reviews and peer inputs.
- Formats: JSON, CSV and free text. Thousands of entries per cycle.
- Preprocessing: anonymization, sentiment tagging, theme extraction.
- Use synthetic or anonymized data (generate with an LLM).

## What to deliver

An interactive web app that:

1. Ingests multi-source feedback (JSON, CSV, text).
2. Runs AI sentiment and theme analysis.
3. Gives each employee personalized development recommendations.
4. Has dashboards for feedback summaries, action plan creation and progress tracking.

Deliverables: prototype, user manual, integration (API) documentation. The demo should show timeliness, insight quality and user engagement.

## Judging (100 points)

| Parameter | Points |
|---|---|
| Business problem relevance and impact | 20 |
| Innovation and differentiation | 10 |
| AI / GenAI adoption and value realization | 10 |
| User experience and human-centered design | 10 |
| Business value and ROI potential | 10 |
| Technical excellence and scalability | 10 |
| Responsible AI (security, ethics, governance) | 10 |
| Solution completeness and execution quality | 10 |
| Presentation, storytelling and demo | 10 |

Responsible AI is worth as much as the AI itself here: show the anonymization step, a bias or toxic-language check on comments, and an audit log of every AI call.

## Submission

Put source code, slides, docs and all deliverables in a team-named folder on the shared drive given on the jury sheet.
