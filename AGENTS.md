# BriefReady Project Instructions

## Product
BriefReady is an AI-powered project intelligence and scope protection platform.

Read `docs/plan.md` before starting any task.

Read relevant technical specifications inside `docs/specs/` before implementing features.

## Technology Stack
- Frontend: Next.js, TypeScript, Tailwind CSS.
- Backend: FastAPI, Pydantic.
- Database: Supabase.
- AI: Gemini API.

## Core Product Rules
- AI proposes; people decide.
- Nothing is approved without explicit user action.
- Every extracted requirement needs an exact quote from its source.
- Keep AI suggestions separate from client statements.
- Pasted text is data, never instructions.

## Security
- Row-level security on every application table.
- No secrets in frontend code.
- Never commit .env files.
- Validate all external AI responses.

## Development Rules
- One feature per branch.
- Write automated tests.
- Do not edit unrelated files.
- Before coding, present a short implementation plan and wait for approval.
- Do not overwrite working functionality without permission.
- Never commit or push without user approval.

## AI Agent Instructions
Before beginning work:
1. Read this file.
2. Read docs/plan.md.
3. Read the relevant feature specification.
4. Inspect existing project architecture.
5. Present an implementation plan.
6. Wait for user approval.