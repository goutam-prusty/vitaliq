# Project Overview

## 1. Product vision

Vitaliq gives one person a unified, long-term, trustworthy view of their own health data. Today that data lives in Samsung Health, a Bluetooth scale app, paper or memory (blood pressure, glucose), a food-tracking habit, and PDF lab reports. Vitaliq pulls it into one database the owner controls, keeps every record traceable to its origin, and never silently rewrites history.

Central principle: **The user owns the health data. Vitaliq organizes it. The user controls how it is collected and used.**

## 2. Goals

| ID | Goal |
|---|---|
| G1 | One authoritative PostgreSQL database for all health records, accessible from Android and web. |
| G2 | Reliable offline-first capture on Android (scale, manual entries) with safe synchronization. |
| G3 | Every record carries provenance: source, device, method, timestamps, algorithm/protocol version where relevant. |
| G4 | Historical integrity: measurements, lab results and logged nutrition do not change when algorithms, food entries or profiles change later. |
| G5 | Honest data: missing is shown as missing, never zero; estimates are labelled as estimates. |
| G6 | Data portability: complete export in open formats at any time. |
| G7 | Low operating cost (target: free tiers plus the domain). |
| G8 | Maintainable modular monolith that one developer plus AI coding agents can sustain. |
| G9 | Portfolio-quality engineering (clear docs, tests, decisions) without needless complexity. |

## 3. Non-goals

- Diagnosis, treatment recommendations, risk scores, or any medical interpretation.
- Multi-tenant SaaS, billing, organizations, invitations, sharing with clinicians (at launch).
- Writing data back into Samsung Health or Health Connect (initial scope is read-only).
- Built-in OCR, built-in AI, embedded chat, vector search, RAG, MCP server, agents (future scope only).
- Storing raw vendor payloads as a default ingestion mechanism.
- Scraping or copying proprietary food databases.
- Claiming legal or regulatory compliance (HIPAA, GDPR, DPDP Act, etc.). No compliance assessment has been done.
- iOS app.
- Microservices, Kubernetes, message brokers.

## 4. Target user

Single user: the project owner, based in India (timezone Asia/Kolkata), using a Samsung Android phone and Galaxy wearable (assumed; **confirm exact devices**, see OD-02), a Doctor 360 Bluetooth scale, an offline BP monitor, an offline glucometer, and receiving lab reports every 3–6 months.

Secondary audience: recruiters and engineers reviewing the project as a portfolio piece (documentation and code quality matter; the live deployment is private).

## 5. Product principles

1. **Ownership.** Data is exportable in full in open formats. No lock-in.
2. **Provenance.** If we cannot say where a number came from, we do not store it as a measurement.
3. **Immutability of history.** Corrections are new records that supersede old ones; nothing is silently overwritten.
4. **Missing ≠ zero.** Null/absent is a first-class state.
5. **Estimates are estimates.** Consumer-scale body composition and user-estimated nutrition are labelled and distinguishable from lab or label values.
6. **Offline first for capture.** The phone never loses a measurement because the network was down.
7. **Privacy by default.** No health data in logs, no third-party analytics, minimal retention of original documents.
8. **Boring technology.** Prefer well-understood tools. Add infrastructure only when a requirement forces it.
9. **Not medical.** Display data and trends; do not interpret.

## 6. Scope boundaries

| In scope (MVP) | Deferred | Out of scope |
|---|---|---|
| See `PRODUCT_REQUIREMENTS.md` §6 | Phase 2 and Future lists there | Section 3 above |

## 7. Key assumptions (not yet confirmed)

| ID | Assumption | Risk if wrong |
|---|---|---|
| A1 | Owner's phone has Samsung Health installed and is Samsung-Health-Data-SDK-compatible. | Samsung integration blocked; fall back to Health Connect only. |
| A2 | Vercel Hobby plan is acceptable because the project is non-commercial and personal. | If use becomes commercial, Pro plan ($20/mo per Vercel pricing page) or another host is required. |
| A3 | Data volume stays well under 1 GB for years (see `DEPLOYMENT_AND_OPERATIONS.md` §9 estimate). | Neon free-tier storage cap hit; upgrade or prune. |
| A4 | Owner supplies Doctor 360 protocol and algorithm before hardware tasks start. | Hardware tasks blocked; they are scheduled last in MVP for this reason. |
| A5 | Health Connect on the owner's phone contains Samsung Health data (Samsung documents that sync exists). | Duplicate-handling rules still needed, but fewer. |

## 8. Glossary (use these terms exactly)

| Term | Meaning |
|---|---|
| **Workspace** | Ownership container for all user data. One workspace per user at launch; every user-owned row has `workspace_id`. |
| **Owner** | The single human user. |
| **Observation** | A normalized quantitative health datum over a point or interval (e.g. steps in a day, one heart-rate sample, SpO2 reading) stored in the generic `observations` table. |
| **Domain record** | A richer typed record with its own table: blood pressure reading, glucose reading, body composition measurement, sleep session, exercise session, meal log, lab result. |
| **Source** (data source) | The origin system of a record: `samsung_health`, `health_connect`, `doctor360_scale`, `manual_entry`, `food_database`, `user_food`, `lab_import`, `system`. |
| **Device** | A physical measuring device (scale model, BP monitor, glucometer, watch). |
| **Provenance** | The set of fields identifying source, device, method, timestamps, and versions for a record. |
| **Canonical unit** | The single unit used for storage and comparison per metric (e.g. mg/dL for glucose). The original value and unit are always also kept. |
| **Estimate** | A value computed or approximated rather than directly measured by a reference method (scale body fat %, user-estimated meal macros). |
| **Snapshot** | A frozen copy of derived values at logging time (nutrition per meal item; profile inputs per body measurement). |
| **Supersession** | Correction mechanism: a new record marks an older one as `superseded_by`; the old row is retained. |
| **Outbox** | Android Room table of pending local changes awaiting upload. |
| **Change log** | Server table `sync_changes` that gives every syncable change a monotonically increasing sequence for incremental pull. |
| **Local date** | Calendar date in the timezone in effect when the measurement occurred, stored with the record. |
| **MVP / Phase 2 / Future** | Scope tiers defined in `PRODUCT_REQUIREMENTS.md`. |

## 9. Disclaimer text (to appear in the apps' About screen)

> Vitaliq is a personal data-tracking tool. It does not provide medical advice, diagnosis or treatment. Values from consumer devices and calculations are estimates. Consult a qualified clinician about any health concern.
