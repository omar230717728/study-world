# Study World — HCI course mapping

Maps the live app to SE4513 lectures (Lec2, Lec3.1–3.3, Lec4, Lec6, **Lec7 Design Models**) and the course checklist. Pair with screenshots from a short demo.

---

## Personas (Lec3.1)

| Persona | Goals | Frequency | Design response |
|---|---|---|---|
| Solo student (guest or account) | Focus, PDFs, quizzes, progress | Daily | Home shortcuts, focus timer, Progress |
| Class study buddy | Share materials + chat while focusing | Several times/week | Class Rooms + focus gate + invites |
| Project teammate | Clear task ownership | Weekly | Project estimate→assign→review flow |
| Room owner | Enable AI for the room | Occasional | Members AI key setup + confirms |

## Stakeholders (Lec3.1)

| Stakeholder | Interest | Power | Notes |
|---|---|---|---|
| Students (end users) | High | Medium | Primary design target |
| Course instructor / grader | High | High | Needs HCI evidence + working demo |
| Teammates / friends | Medium | Low | Invites, Study Together |
| Supabase / Gemini providers | Low | Medium | Constraints on auth/AI |

## Task frequency (Lec3.1 / Lec4 shortcuts)

| Frequency | Tasks | Placement |
|---|---|---|
| Frequent | Open Home destinations, start focus, open Materials/Chat | Home menu, Alt+1…5, large CTAs |
| Medium | Friends, notifications, Ask/summary/quiz | Panels / room tabs |
| Rare | Delete room/project, remove AI key | Typed confirm / alertdialog deeper in UI |

---

## Lec7 — Interaction design models

### Conceptual model (designer model)

**What the system is:** a cozy study *world* (not a generic LMS dashboard).

| Component | Metaphor | Concepts | Relationships / operations |
|---|---|---|---|
| Avatar / student | Character in a world | nickname, portrait, XP, coins, level | Edit on Character; progress visible on Home |
| Home | Hub / map of places | Class Rooms, Study Together, Projects, Map | Distinct destinations; hints separate “class” vs “together” |
| Class Room | Shared classroom desk | PDF, summary, quiz, Ask, chat, members | Desk + **focus timer** gates tools |
| Study Together | Café / friends table | seat, timer, coffee, chat | No course PDF library |
| Project Room | Workshop board | estimate → assign → work → review | Team ownership |
| Settings | Control panel | language, text, motion, contrast, timer, sounds, privacy | Immediate local prefs |

**Composite metaphor:** World + desk + bookshelf classroom + coffee encouragement.

### Designer vs user mental models (Lec7 table exercise)

| Aspect | Designer mental model | User mental model (target) | How the system image supports it |
|---|---|---|---|
| Entering | Auth providers + anonymous session | “I can peek as guest or sign in” | Welcome guest CTA + Sign in / Create account |
| Home buttons | Four product modules | “Places I can go study” | Labels + short hints (Class ≠ Together) |
| Focus timer | Cost control + study ritual | “I must start studying before AI/chat” | Disabled controls + Focus Mode banner |
| Class Room AI | Room-scoped Gemini key | “Owner connects AI for everyone” | Members key UI + confirm remove |
| Settings | Preference document on device | “Changes should show up now” | Live apply + saved status |
| Delete | Irreversible DB remove | “This is dangerous” | Type-name / confirm, not one-click |

### Mental models (user beliefs)

- Guest exploration without signup — supported.
- Email Sign In / Sign Up work — Supabase Email.
- Settings change appearance/behavior — wired preferences.
- Focus timer required before AI/chat — banner + disabled copy.
- Class Rooms ≠ Study Together — Home labels, breadcrumbs, Welcome “How it works”.

### Norman’s Seven Stages + gulfs (Ask / summary example)

| Stage | Study World |
|---|---|
| 1 Goal | Get a shared PDF summary |
| 2 Intention | Open Class Room tools |
| 3 Action sequence | Rooms → room → desk → Start → Outputs → summary |
| 4 Execution | Clicks / uploads |
| 5 Perceive | Banner, locked buttons, or summary modal |
| 6 Interpret | “Timer was required” / “Summary ready” |
| 7 Evaluate | Goal met or adjust (start timer / pick PDF) |

**Gulf of Execution (reduced):** breadcrumbs, labeled tabs, hints on Home, Welcome how-it-works steps.  
**Gulf of Evaluation (reduced):** Focus Mode banner, reward modal + optional sound, toasts, XP/coins HUD.

### Three levels of processing (Norman)

| Level | Example in Study World |
|---|---|
| Visceral | Cozy pixel room, warm palette, coffee gift |
| Behavioral | Timer, seat take, quiz flow, shortcuts |
| Reflective | Progress / Map leaderboard, “nice work” rewards |

### Gestalt principles (applied)

| Principle | Where |
|---|---|
| Proximity | Home HUD groups; Welcome feature grid |
| Similarity | Shared purple CTA language; identical dialog chrome |
| Figure/ground | Room HUD over background scene; focus banner as salient figure |
| Continuity | Breadcrumb trail Home → Rooms → room name |
| Common fate | Together invite list selections; quiz option grouping |

### Attention design (Lec7)

- **Selective:** primary Welcome CTA; yellow Focus Mode banner when tools locked.
- **Sustained:** personal focus timer; break mode after study.
- **Divided:** chat unread badge instead of constant interruption.
- **Shifting:** Esc / close on panels; clear modal titles.

### Memory design (Lec7)

- Recognition over recall: icons + labels on Home; saved quiz library.
- Working memory: keep selected PDF visible in Ask/summary pickers; show timer remaining.
- Long-term: consistent Class Rooms vs Study Together naming; familiar seat/desk metaphor.
- Autosave sense: reward modal confirms session saved.

### Human Processor (perceive → think → act)

1. **Perceive** locked Ask / Focus banner.  
2. **Think** “need to start timer”.  
3. **Act** Take desk → Play.  
4. Optional **auditory** reward sound when session completes (Settings → Study sounds).

### Sample GOMS

#### A: Guest → Home
- **Goal:** enter Study World.  
- **Operators:** click Explore as guest → pick avatar → type nickname → Confirm.  
- **Methods:** guest path vs email Sign up.  
- **Selection:** explore first → guest; keep progress across devices → email.

#### B: Shared summary
Rooms → open room → take desk → Start studying → Outputs → summary → choose PDF → Create/Open.  
**Interlock:** focus timer.

#### C: Delete project
Projects → Delete → type exact name → confirm.

### Sample KLM (expert, routine — illustrative)

Task: **Start study timer from an already-seated Class Room** (idle, desk taken).

| Operator | Meaning | Approx. |
|---|---|---|
| M | Mentally ready to start | 1.35 s |
| P | Point to Play | 1.10 s |
| K | Click Play | 0.20 s |
| R | UI updates to running | 0.50 s |
| **Total** | | **≈ 3.2 s** |

*KLM assumes trained users and ignores learning/errors.*

### Heuristic evaluation (inspection)

See also `docs/HCI-heuristic-evaluation.md`.

| Rule | Evidence in app |
|---|---|
| Consistency | Back + breadcrumbs; purple theme; lock copy |
| Shortcuts | Home `?`, Esc, Alt+1…5, Alt+F |
| Feedback | Reward modal + optional study sound; toasts |
| Closure | Finish session / quiz submit |
| Error prevention | Typed deletes; AI key confirm; PDF checks |
| Reversal | Undo mark-all-read; retake quiz |
| Visibility | HUD, timer modes, focus banner, breadcrumbs |
| Customizability | Settings language/text/motion/contrast/timer/privacy |

### Inquiry / ethnography note

Full ethnography not run in this build. For the report: 2–3 classmate walkthroughs of “create summary” and “Study Together invite”.

---

## ISO 9241-210 note (Lec3.2 / Lec4)

Context: students studying alone or together. Requirements: materials, focus, AI help, friends, projects. Design: iterative React/Supabase. Evaluation: heuristic checklist + local testing.

## Accessibility (Lec2 / A5)

- Text size, high contrast, reduce motion preferences.
- Focus-visible styles; focus traps on key dialogs.
- Voice Ask (browser-dependent).
- EN/TR on chrome; dense quiz/AI body still mostly EN (trade-off).

## Design trade-offs

1. **Game aesthetic vs platform HIG** — cozy pixel world kept; standard dialogs/forms where critical.  
2. **Irreversible deletes vs undo** — typed confirms preferred over fake soft-delete.  
3. **Full TR vs risk** — chrome translated; dense AI/quiz copy EN.  
4. **Focus gate friction vs AI cost** — interlock kept; banner explains why.  
5. **Font family** — Nunito kept as part of cozy brand; accessibility uses size/contrast/motion.

## Remaining honest gaps

- Dense quiz/summary/project workflow copy mostly English.
- Hard deletes remain irreversible by design.
- Full WCAG lab / formal timed user study not run.
- Submit this doc + screenshots + heuristic sheet with the demo.
