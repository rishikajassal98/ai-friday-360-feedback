# Integration API

Base URL: `http://127.0.0.1:3000`. All bodies are JSON. Send an `X-User` header to name the caller in the audit log (defaults to `demo-hr`).

Errors return `{"error": "..."}` with status 400, 404 or 413.

## Push feedback from another system

`POST /api/feedback`

Records directly (from a survey tool, HRIS or performance system):

```json
[
  {"employee_id": "E101", "source": "peer", "rating": 4, "comment": "Clear design docs.", "reviewer": "someone@corp.example", "date": "2026-11-20"}
]
```

Or a file's text:

```json
{"filename": "export.csv", "content": "employee_id,source,comment\nE101,peer,Clear design docs."}
```

Response:

```json
{"file": "api.json", "accepted": 1, "rejected": 0, "pii_masked": 0, "reviewer_identities_dropped": 1, "errors": []}
```

Example:

```bash
curl -X POST http://127.0.0.1:3000/api/feedback -H 'content-type: application/json' -H 'X-User: survey-sync' -d '[{"employee_id":"E101","source":"peer","comment":"Clear design docs."}]'
```

## Read results

| Method | Path | Returns |
|---|---|---|
| GET | `/api/status` | `{ai, model}` which analysis mode is on |
| GET | `/api/overview` | Employees with coverage, sentiment, plan progress; org themes; totals |
| GET | `/api/employees/{id}` | Employee, anonymized feedback with flags, latest analysis, action plan |
| GET | `/api/audit` | Last 200 audit events |

## Run analysis

`POST /api/employees/{id}/analyze` runs the local NLP analysis (or Claude, if configured) on that person's feedback and returns the same shape as `GET /api/employees/{id}`.

Analysis fields: `summary`, `overall`, `by_source`, `item_sentiment`, `themes[{name, sentiment, evidence_ids}]`, `strengths`, `growth_areas`, `blind_spots`, `hidden_strengths`, `sentences[{id, text, score, themes}]`, `recommendations[{title, why, steps, theme, timeframe_weeks, evidence_ids}]`, `rewrites[{feedback_id, suggestion}]`, `mode`, `stale`.

Sentiment is -1 to 1.

## Action plans (push to a performance system)

| Method | Path | Body |
|---|---|---|
| POST | `/api/employees/{id}/actions` | `{title, detail?, theme?, weeks?}` returns `{id}` |
| PATCH | `/api/actions/{id}` | `{status: "todo" \| "doing" \| "done"}` |

## Erase an employee's data

`DELETE /api/employees/{id}` removes feedback, analysis and actions for that person and writes an `erase_employee_data` audit event.

## Not built yet

- Authentication: add SSO or an API token before exposing the server beyond localhost.
- Webhooks out to other systems when a plan changes.
