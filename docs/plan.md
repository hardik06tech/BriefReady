# BriefReady: Round 1 Submission, The Plan

**Date:** Dec 28, 2026  
*From Vague Conversations to Crystal-Clear Commitments.*

## Solution Summary

BriefReady is an AI-powered project intelligence platform that transforms vague client requests into clear, actionable, and mutually agreed project requirements. Its Truth Engine analyses conversations, identifies ambiguities, contradictions, and missing information, and interactively converts them into specific requirements. It provides project simulations, budget and timeline estimates, client collaboration, scope-change detection, and delivery tracking. Through its Scope Firewall and shared project workspace, it protects freelancers from scope creep while helping clients receive what was agreed. Our goal is to make every project transparent, predictable, and accountable from the first conversation to final delivery.

**Product vision:** An AI-powered Project Intelligence and Scope Protection Platform that turns ambiguous client conversations into structured, validated, cost-estimated, and mutually agreed requirements.

---

## 1. Problem Definition and Evidence

Project requests reach freelancers and small agencies through fragmented, informal channels such as WhatsApp, email, calls, and documents. They often carry vague expectations, incomplete or contradictory requirements, and unrealistic budgets or deadlines.

**Example:** A client asks for a *"modern e-commerce website with payment integration, delivered quickly"*. The request does not give the number of pages, payment methods, inventory needs, content responsibilities, or a definition of completion.

This causes:
* Misunderstandings between clients and service providers.
* Unclear scope and unrealistic expectations.
* Unanticipated development costs and dependencies.
* Frequent requirement changes.
* Unpaid additional work and scope creep.
* Difficulty tracking client decisions and approvals.
* Disputes about deliverables and completion.

Existing AI tools can generate summaries and project documents. A document alone does not establish mutual agreement or protect the project from later changes.

**The gap we close:** Between what clients communicate, what freelancers understand, what both agree, and what is delivered.

### Evidence that the problem is real

| Finding | Source |
| :--- | :--- |
| 52% of projects completed in the previous 12 months had scope creep, up from 43% five years earlier | PMI Pulse of the Profession 2018 |
| 37% of organisations named inaccurate requirements as the primary reason for project failure | PMI, citing its 2014 Pulse |
| 57% of agencies lose USD 1,000 to 5,000 a month to unbilled scope creep | Ignition 2025 report, US agencies |

*Note: These figures cover organisations and US agencies, not Indian freelancers. Our own interviews are designed to test that gap.*

---

## 2. Target Users, Needs and Organisational Setting

Our primary users run client projects themselves, usually without a dedicated business analyst.

| User | Need |
| :--- | :--- |
| Freelance developers and designers | Clarify scope before quoting, and get paid for extra work |
| Independent consultants | A written, agreed definition of the engagement |
| Small software development agencies | One shared record across sales and delivery |
| Digital marketing and creative agencies | Control revisions and track client approvals |

**Secondary users:** Startups hiring external development teams, small businesses outsourcing digital projects, and project managers or product consultants.

**Organisational setting:** Solo practices and small agencies where requests arrive over chat, email, and calls. The provider owns the BriefReady workspace and invites the client to answer questions and approve scope through a shared link. BriefReady is used at enquiry, before quotation, during delivery whenever a new request arrives, and at handover.

**Initial focus:** Website and web-application projects by freelancers and small agencies.

---

## 3. Research and Supporting Evidence

Our desk research shows that turning a request into a brief already exists, so our difference has to be agreement and change control.

| Existing option | What its publisher describes | What BriefReady emphasises |
| :--- | :--- | :--- |
| **Briefance** | Turns messy client emails into project briefs | Client approval and checking later requests against it |
| **ReqBrief** | AI interviews the client and produces a structured brief | An approved baseline, change control, and delivery tracking |
| **Gemini in Google Docs** | Drafts a brief with deliverables and open questions from emails | Item-level evidence, status, and version history |

*Note: This comparison rests on published descriptions. We have not tested these products.*

### Primary research plan
1. **Interviews:** 8 to 10 freelancers and small-agency owners about their most recent scope dispute: cause, cost, and resolution.
2. **Request samples:** About 30 anonymised, consented, or team-written project requests, hand-labelled as a test set.
3. **Usability test:** 5 users take one real or realistic request from paste to approved scope.

**Assumptions to test:** Freelancers will review an AI draft before sending it; clients will answer short cards through a link; users will pay for change control rather than for summaries.

**Interview findings:** `[TO ADD: number of people interviewed, roles, top three findings. Delete this line if no interviews are done before submission.]`

---

## 4. Proposed Solution, Value Proposition and Workflow

**Value proposition:** BriefReady turns a messy request into an approved scope and flags later changes, so providers avoid unpaid work and clients see what they are agreeing to. It maintains a continuously updated source of truth for both parties.

### End-to-end workflow
1. **Submit:** The provider pastes a request, or a client uses an intake form.
2. **Analyse:** The Truth Engine extracts requirements with exact source quotes and labels each one *Confirmed*, *Unclear*, or *Missing*. Contradictions are flagged.
3. **Clarify:** The client answers one tap-through card at a time, choosing an option or writing a reply.
4. **Compare:** The provider reviews Basic, Standard, and Advanced configurations with indicative budget and timeline.
5. **Edit and copy:** The provider edits the brief, deliverables checklist, and prioritised client questions, then copies or shares them.
6. **Approve:** The client approves or rejects items, and the approved version becomes the baseline.
7. **Control changes:** The Scope Firewall compares each new request with the baseline and drafts a change request.
8. **Deliver:** The Delivery Checker tracks acceptance criteria, and the Scope Receipt records what was agreed and changed.

*"Confirmed" means explicitly stated in the request or answered by the client. Client approval is recorded separately.*

**Business model (to be validated):** A free tier with limited projects, a paid tier with unlimited projects and change tracking, and an agency tier with embedded intake and white-label branding.

---

## 5. Planned Features, Technology Stack, Integrations and Data Sources

### A. Truth Engine: requirement discovery
The core intelligence layer accepts text, with an architecture designed to add documents, images, audio, and transcripts. It:
1. Extracts explicit requirements, deliverables, features, deadlines, and responsibilities.
2. Flags ambiguous phrases such as "modern", "simple", "premium", and "ASAP".
3. Detects missing information, contradictions, and potentially unrealistic expectations.
4. Preserves exact source quotations.
5. Separates confirmed facts from interpretations and AI suggestions.

Its most important capability is **adaptive clarification**: targeted questions turn vague statements into specific, implementable requirements. For *"I want a modern e-commerce website"*, it marks design as *Unclear* and marks page count, payments, product management, and mobile responsiveness as *Missing*. Each requirement keeps its evidence, clarification history, and approval status.

### B. Three-level scope generator

| Version | Contents |
| :--- | :--- |
| **Basic** | Minimum viable functionality, essential deliverables, lower cost, shorter timeline |
| **Standard** | Balanced functionality, better user experience, fuller deliverables |
| **Advanced** | Extended functionality, advanced integrations, more scalability and customisation |

Users compare scope, complexity, budget, and timeline. These are proposals, not approved client requirements.

### C. Project Simulation Engine
Users test what happens if the deadline drops from 30 to 15 days, the budget falls by 30%, features are added, or an integration is removed. It shows effects on complexity, dependencies, budget, and delivery.

### D. Clarity Meter
A Project Clarity Score (for example, 40%) shows confirmed, unclear, missing, and contradictory items and unresolved dependencies. It uses a transparent completeness model, not an AI confidence score, so users see what blocks quotation and approval.

### E. Client collaboration workspace
* Tap-through clarification cards instead of long questionnaires.
* Tracking and prioritising of unanswered and critical questions, with reminders.
* Client approval or rejection of requirements.
* Communication and decision history, with the brief updating as answers arrive.
* A live scope board: `Missing → Unclear → Proposed → Approved`.

### F. Scope Firewall
Compares each new request with the approved baseline and identifies new, modified, removed, and already-covered requirements and affected dependencies. For out-of-scope work it drafts a polite change request with possible cost and timeline effects for the freelancer to review.

### G. Budget and timeline estimator
Considers requirement count and complexity, effort, expertise, third-party services, infrastructure, testing, deployment, and maintenance. It gives indicative ranges for all three versions, lets users set rates and assumptions, and marks uncertain estimates.

### H. Delivery Checker
Links each approved requirement to acceptance criteria and completion status, and compares agreed deliverables with reported progress and final delivery. It highlights missing evidence and deviations, such as four of five agreed pages marked complete.

### I. Scope Receipt and history
A shareable record of deliverables, included functionality, exclusions, pending decisions, responsibilities, approved changes, and version history.

### J. Embeddable intake and white label
Agencies embed a branded intake form on their website, and submissions enter the discovery workflow. White-label accounts use the agency's logo and identity.

### K. Integrations
The first version is standalone: shared workspace, shareable links, and document exports. No external integration is required. Later, through APIs and authorised connectors: Slack, email, WhatsApp, Notion, Google Drive, Trello, Jira, ClickUp, and calendars.

### Technology stack

| Layer | Tools |
| :--- | :--- |
| **Frontend** | Next.js, React, TypeScript, Tailwind CSS |
| **Backend** | Python FastAPI, Pydantic, REST APIs |
| **AI** | OpenAI API or Google Gemini API, structured JSON outputs, prompt and context management, rule-based validation |
| **Data and authentication** | Supabase PostgreSQL, Authentication, and Storage |
| **Delivery** | Git, GitHub, Vercel (frontend), Render (backend), Figma (design) |

**Architecture:** Five modular layers: user interface; API and backend; AI intelligence and Truth Engine; requirement and project data; collaboration and scope management. All engines share one structured project data model, so requirement changes appear consistently.

### Data sources
* User-provided requests, client replies, and approvals.
* Team-authored checklists of required decisions for each project type.
* User-entered rates and cost assumptions.
* A team-built, anonymised or synthetic test set. No model training is planned.

---

## 6. Responsible Design: Privacy, Security and Human Oversight

**AI proposes, people decide:** nothing becomes approved scope without a person's action.

| Risk | Planned safeguard |
| :--- | :--- |
| **Invented requirements** | Each extracted quote is checked in code against the source; AI suggestions are labelled separately |
| **Wrong label** | Users can edit or override every item |
| **Personal data in pasted chats** | Mask phone numbers, emails, and passwords before the model call; ask users to share only what is needed |
| **Third-party AI processing** | Disclose the provider and review its data-retention terms before launch |
| **Unauthorised access** | Supabase authentication, row-level security, expiring and revocable client links |
| **Instructions hidden in pasted text** | Treat input as data, validate output against a schema, give the model no power to send or approve |
| **Misleading estimates** | Show ranges and assumptions; the provider reviews before sharing |
| **Data retention** | Users can delete a project and its attachments |
| **Over-reliance** | A Scope Receipt is a record of agreement, not legal advice or a guaranteed contract |
| **Accessibility** | Keyboard use, readable contrast, and status shown with text as well as colour |

---

## 7. Development Plan, Role Allocation and Expected Impact

We build one working end-to-end flow first, then extend it, rather than a set of disconnected AI demonstrations.

### Three improvements beyond the core brief
1. **Contradiction detection:** Conflicting statements shown side by side with their quotes.
2. **Client clarification loop:** Replies update the brief, with change history.
3. **Approval and Scope Firewall:** Client sign-off creates a baseline, and later requests are checked against it.

### Development plan

| Phase | Deliverables | Exit test |
| :--- | :--- | :--- |
| **1. Core** | Dashboard, paste input, Truth Engine, labels and quotes, editable brief, checklist, questions, copy | A request becomes an editable brief end to end |
| **2. Improvements** | Contradictions, clarification cards, history, approval, Scope Firewall, Clarity Meter | A new request is correctly flagged against an approved scope |
| **3. Extensions** | Three-level scopes, simulation and estimates, Delivery Checker, Scope Receipt | Each works on the test set |
| **Later** | Embedded forms, white label, external integrations, extra input formats | After user validation |

*Development starts only within the official build window. We will report missed, invented, and mislabelled requirements on the test set.*

### Role allocation
The team collectively builds the platform: dashboard, Truth Engine, scope generator, Clarity Meter and requirement board, simulation and estimation, collaboration workspace, Scope Firewall, Delivery Checker, Scope Receipt, and an architecture ready for integrations, embedded forms, and white-label accounts.

**My contribution: product intelligence and requirement engineering**
1. Design the Truth Engine's classification logic, keeping explicit statements, ambiguities, missing information, and AI suggestions distinct.
2. Develop and test prompts and structured extraction for evidence-backed requirements.
3. Design the adaptive logic that picks the next question from earlier answers.
4. Contribute to the Clarity Meter, scope comparison, and requirement validation.
5. Integrate requirement data with brief generation and the Scope Firewall.
6. Test against varied requests for hallucinations, wrong classifications, and missed requirements.

I will also contribute to architecture, feature prioritisation, and end-to-end testing.

| Member | Role |
| :--- | :--- |
| `[TO ADD: your name]` | Product intelligence and requirement engineering |
| `[TO ADD: name]` | `[TO ADD: frontend]` |
| `[TO ADD: name]` | `[TO ADD: backend and data]` |

### Expected impact
* Fewer misunderstandings and disputes through a shared, approved scope.
* Less unpaid work because changes are visible before they are built.
* Faster movement from enquiry to quotation.

**Measures:** Time from request to approved brief, open decisions at quotation, out-of-scope requests flagged, and users who reuse it on a second project. These are targets to measure, not results.

### Long-term vision
BriefReady aims to become an AI-powered Project Intelligence Operating System covering discovery, simulation, negotiation, collaborative requirement management, scope protection, delivery verification, and project history.

**BriefReady: Understand Better. Agree Clearly. Deliver Exactly.**