# Blind Haiku Journal: blueprint

Terence's blueprint, pasted 2026-12-08. The Stage 2 and Stage 3 prompts are tested: they live verbatim in `src/lib/prompts/haiku.ts` and must not be reworded.

Decisions made after the blueprint (from Terence, same day):
- There is no write back to a haiku. The only gesture is Save or Discard.
- Stories and prose letters are out of the product direction ("I would not read these stories at all"). Letters still exist behind a toggle in the lab, pending removal.

---

Here is the complete, end-to-end blueprint for building the Blind Haiku Journal—covering product architecture, the 4-stage AI/compiler pipeline, data schemas, and the V1 build roadmap so you can prototype and ship it cleanly.

## 1. Core Product Loop & Experience Architecture

The product is split into two distinct temporal modes so it never feels like a chat interface:

- **Night / Entry Mode (Zero Friction):** A quiet, distraction-free writing surface. No prompts, no AI indicators, no real-time reactions. You write and close the app.
- **Morning / Delivery Mode (The Artifact):** After an intentional delay (e.g., 8:00 AM the next morning, or 12+ hours post-entry), a single quiet card arrives containing one 17-syllable haiku on textured paper.
- **The Binary Gesture (Save vs. Discard):**
  - Save: Tucks the haiku into your private anthology and silently reinforces that sensory/structural pattern in your taste profile.
  - Discard: Dissolves the card cleanly with zero feedback forms, quietly downweighting that imagery domain.
- **The Chapbook Milestone (15–20 Saved Haikus):** Once you reach 15 saved pieces, the app unlocks the Handwriting & Print Studio—prompting a single handwriting sample capture via PenGPT to preview your curated collection typeset in your own ink and order a physical bound chapbook.

## 2. The 4-Stage "Anti-Cringe" Engine (Technical Blueprint)

To guarantee zero surveillance creep and zero greeting-card clichés, generation is strictly decoupled from user memory.

### Stage 1: Silent Profile (Background State)

Updated asynchronously after every entry and every Save / Discard gesture. Never displayed to the user.

```json
{
  "user_id": "usr_01",
  "core_drivers": [
    "High precision in solitary craft vs. restraint in interpersonal friction",
    "Mental replay after holding back direct thoughts"
  ],
  "taste_vector": {
    "saved_domains": ["weather", "wood", "iron", "domestic_stillness", "physical_weight"],
    "discarded_domains": ["celestial", "floral", "masks_mirrors", "abstract_emotion"],
    "structural_preference": "two_image_cut"
  },
  "milestone_count": 7
}
```

### Stage 2: The Blind Brief (Privacy Firewall)

An analyst model reads the latest journal entry alongside the Silent Profile and outputs an anonymized 3-part JSON brief. The raw journal entry stops here—it is never passed downstream.

```json
{
  "core_tension": "Effortless precision in private, hesitation when something real is on the line",
  "sensory_palette": ["chalk", "cedar", "still water", "stone", "cool air"],
  "hard_exclusions": [
    "screens", "code", "design", "phones", "messages", "food", "gyms", "clocks", "people"
  ],
  "banned_abstract_words": [
    "authentic", "truth", "fear", "hope", "peace", "soul", "heart",
    "shadow", "whisper", "journey", "healing", "silence", "mask"
  ]
}
```

### Stage 3: Over-Generation & Deterministic Compiler

The poet model receives only the Stage 2 JSON and generates 12–15 candidates in a single call. Those candidates immediately pass through a deterministic code compiler (Swift or Python) before any LLM evaluates them:

- **Banned-Token Gate:** Regex/stemmer check rejecting any candidate containing words from banned_abstract_words or hard_exclusions.
- **Deterministic Syllable Gate:** Run each line through a pronunciation dictionary (e.g., CMU Pronouncing Dictionary + fallback vowel-cluster heuristic for edge words). Reject anything that is not strictly 5 – 7 – 5.
- **Structural Check:** Verify 3 lines and check for a natural cut (—, ,, or :) separating two distinct physical images rather than a single chopped sentence.

### Stage 4: Critic & Taste Reranker

Typically 3–5 candidates survive Stage 3. A fast critic model scores them (1–10) against three weighted criteria and selects only the single highest-scoring winner:

- **Concreteness (40%):** Are all nouns physical, observable objects or weather?
- **Open Ending (35%):** Does line 3 leave an open image rather than a moral, twist, or lesson?
- **Taste Alignment (25%):** Does the sensory palette match saved_domains and avoid discarded_domains?

## 3. System Prompts (Stage 2 & Stage 3)

### Stage 2 Analyst Prompt

> You are a silent psychological analyst distilling a private journal entry into an anonymized creative brief for a poet.
> * Identify the underlying emotional tension in one plain, non-clinical sentence.
> * Select 4–5 concrete, physical sensory materials (weather, wood, stone, domestic objects) matching the user's saved_domains.
> * List every concrete noun, setting, activity, or relationship from the journal entry under hard_exclusions so the poet cannot reference the user's real life.
>   Output valid JSON only. Never include advice, names, or specific events.

### Stage 3 Poet Prompt

> Write 12 strict 5-7-5 haikus based ONLY on the provided JSON brief.
> Rules:
> * Use plain, unadorned language and concrete physical nouns from sensory_palette.
> * Place two distinct physical images in friction using a natural cut (— or punctuation) between line 2 and line 3.
> * NEVER use any word in banned_abstract_words or hard_exclusions.
> * NEVER explain the emotion, offer a moral lesson, or use greeting-card metaphors.

## 4. Phased V1 Build Plan

| Phase | Scope & Deliverable | Key Technical Focus |
|---|---|---|
| Phase 1: Engine Validation (Week 1) | Standalone CLI/script running Stages 1–4 on 20 real journal entries. | Tuning the syllable counter accuracy (CMUdict) and zero-cringe negative constraints. |
| Phase 2: Minimal Client (Weeks 2–3) | Distraction-free editor + scheduled morning delivery card + Save / Discard state. | Local-first entry storage, background job queue for delayed morning delivery, tactile card typography. |
| Phase 3: Taste Loop (Week 4) | Implicit preference updating from Save / Discard history + anthology view. | Updating taste_vector weights automatically on every binary user action. |
| Phase 4: PenGPT & Print (Weeks 5–6) | 15-haiku milestone unlock, handwriting capture flow, and print-ready chapbook PDF export. | Vector stroke rendering via PenGPT + automated trim/bleed PDF generation for print-on-demand (e.g., Lulu Direct). |

## 5. Key Guardrails & Edge Cases to Handle Early

- **Short or low-signal entries:** If a user writes three words ("long exhausting day"), Stage 2 leans heavier on the longitudinal Silent Profile rather than trying to over-interpret a thin entry.
- **Consecutive Discard streak:** If a user discards 3 haikus in a row, automatically shift the next sensory_palette toward neutral nature/weather observation and lower metaphor density.
- **Zero-candidate fallback:** If all 15 candidates fail the strict 5–7–5 compiler gate in Stage 3, automatically trigger one retry pass with explicit syllable-count hints before queuing the morning card.
