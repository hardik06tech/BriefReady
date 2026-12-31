# Truth Engine (P0)

## What this is
P0 Truth Engine endpoint (`POST /v1/analyze`) that extracts requirement candidates from client text using a configurable Gemini model, then applies code-owned validation:
- exact quote verification (code-point offsets)
- unsupported quote rejection
- client/provider separation
- malformed model-output handling
- checklist-based missing items + template questions

## Configure
1. Copy `backend/.env.example` to `backend/.env` (local only; do not commit).
2. Set `GEMINI_API_KEY`.
3. Set `GEMINI_MODEL` to a Gemini model ID you have access to.

How to choose `GEMINI_MODEL`:
- Use a model ID available to your Google AI Studio / Gemini API project.
- Check the current model IDs in Google AI Studio or the Gemini API models documentation for your account.
- Do not assume a default; this project reads `GEMINI_MODEL` from environment.

## Run locally (Windows PowerShell)
```powershell
cd backend
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
# set env vars (or use backend/.env with your own loader)
$env:GEMINI_API_KEY="your_key"
$env:GEMINI_MODEL="your-model-id"
uvicorn main:app --reload
```

## Example request
```powershell
curl -X POST http://127.0.0.1:8000/v1/analyze `
  -H "Content-Type: application/json" `
  -d '{"project_type":"website","raw_text":"I want a modern e-commerce website with payment integration, delivered quickly."}'
```

## Tests (no real Gemini calls)
All tests use `FakeModelClient`.
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q
```

## Notes / P0 limits
- P0 only: `/v1/analyze`. No `/v1/clarify`, no persistence, no frontend wiring.
- Call 2 (ambiguity/contradiction model analysis) is not enabled in P0.
- Use synthetic data on unpaid/free Gemini tiers.
