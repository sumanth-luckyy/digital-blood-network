# BloodLink — Digital Blood Donation & Emergency Response Network

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel-000000?logo=vercel)](https://digital-blood-network.vercel.app/)
[![GitHub](https://img.shields.io/badge/Repository-sumanth--luckyy%2Fdigital--blood--network-181717?logo=github)](https://github.com/sumanth-luckyy/digital-blood-network)
[![React](https://img.shields.io/badge/React-19.2.8-61DAFB?logo=react&logoColor=000)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0.2-3178C6?logo=typescript&logoColor=fff)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.3.0-646CFF?logo=vite&logoColor=fff)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-4.3.3-06B6D4?logo=tailwindcss&logoColor=fff)](https://tailwindcss.com/)
[![MapLibre GL](https://img.shields.io/badge/MapLibre%20GL-6.23.1-396CB2)](https://maplibre.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.104%2B-009688?logo=fastapi&logoColor=fff)](https://fastapi.tiangolo.com/)
[![scikit-learn](https://img.shields.io/badge/scikit--learn-1.3.2%2B-F7931E?logo=scikit-learn&logoColor=fff)](https://scikit-learn.org/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL%20%7C%20RLS%20%7C%20Edge%20Functions-3ECF8E?logo=supabase&logoColor=fff)](https://supabase.com/)

**BloodLink** (BloodLink 2.0 Command Center) is an emergency blood donation coordination platform that connects voluntary blood donors, patients/caregivers, verified hospitals, accredited blood banks, and platform administrators. It combines real-time geospatial mapping, explainable compatibility-first donor ranking, atomic PostgreSQL inventory reservation, Ridge regression demand forecasting, and role-based workflows in a single web application with a zero-config **Sandbox Demo Mode** and optional **Supabase + FastAPI** production backend.

- **Live Website:** https://digital-blood-network.vercel.app/
- **Repository:** https://github.com/sumanth-luckyy/digital-blood-network

---

## Table of Contents

- [Overview](#overview)
- [Problem Statement](#problem-statement)
- [Proposed Solution](#proposed-solution)
- [Key Features & Implementation Status](#key-features--implementation-status)
- [User Roles & Permissions](#user-roles--permissions)
- [System Architecture](#system-architecture)
- [Technology Stack](#technology-stack)
- [Project Directory Structure](#project-directory-structure)
- [Database Architecture](#database-architecture)
- [Authentication & Security](#authentication--security)
- [Donor Matching System](#donor-matching-system)
- [Map & Geolocation](#map--geolocation)
- [AI & Machine Learning](#ai--machine-learning)
- [Application Workflows](#application-workflows)
- [Installation & Local Setup](#installation--local-setup)
- [Environment Variables](#environment-variables)
- [API Documentation](#api-documentation)
- [Deployment Guide](#deployment-guide)
- [Testing & Verification](#testing--verification)
- [Troubleshooting](#troubleshooting)
- [Future Roadmap](#future-roadmap)
- [Privacy, Medical Safety & Disclaimer](#privacy-medical-safety--disclaimer)
- [Contribution Guidelines](#contribution-guidelines)
- [License](#license)
- [Acknowledgements](#acknowledgements)

---

## Overview

During medical emergencies—trauma, surgery, postpartum hemorrhage, or oncology care—locating clinically compatible blood units or eligible voluntary donors quickly is difficult when information is fragmented across phone calls, spreadsheets, and disconnected facilities.

**BloodLink** provides a centralized coordination workspace where:
- **Patients and caregivers** submit structured emergency blood requisitions and track verification and fulfillment status.
- **Hospital staff** verify requests, review explainable compatible donor rankings, coordinate outreach, and request stock allocations.
- **Blood bank staff** track component-level inventory batches (`Whole Blood`, `Red Blood Cells`, `Platelets`, `Fresh Frozen Plasma`, `Cryoprecipitate`), thresholds, expiry dates, and stock movements.
- **Voluntary donors** manage availability, consent, travel radius, donation history, and respond to emergency invitations without exposing exact home addresses publicly.
- **Administrators** review healthcare facility verification records and audit system activity.

The application runs **out of the box in Sandbox Demo Mode** (synthetic data persisted in browser `localStorage`) when Supabase environment variables are absent, and connects seamlessly to **Supabase PostgreSQL, Auth, Realtime, Edge Functions**, and the **Python FastAPI AI engine** when configured.

---

## Problem Statement

Traditional emergency blood coordination faces recurring operational bottlenecks:

1. **Difficulty locating eligible donors** — ABO/Rh compatibility, component rules, and recovery cooldowns are often checked manually under time pressure.
2. **Delayed emergency communication** — Unstructured outreach across messaging apps creates duplicate calls, delays, and donor fatigue.
3. **Lack of centralized coordination** — Patients, hospitals, blood banks, and donors lack a shared operational view of active requests and fulfillment progress.
4. **Difficulty identifying nearby facilities** — Caregivers struggle to locate verified hospitals and blood banks with relevant stock and real driving directions.
5. **Limited inventory visibility** — Aggregate blood group totals hide component-level shortages, reservations, and approaching expiries.
6. **Manual allocation risks** — Concurrent stock updates without transactional row locking risk double-allocation or negative inventory counts.

---

## Proposed Solution

| Traditional Process | BloodLink Approach |
| :--- | :--- |
| Manual phone calls & social media posts | Structured digital emergency requests with verification before wide donor outreach |
| Ad-hoc donor compatibility checks | Hard ABO/Rh + plasma/RBC compatibility and cooldown-interval filters executed before scoring |
| Static directories with no map context | Real MapLibre GL JS + OpenFreeMap vector street maps with clustering, light/dark styles, and OSRM road routes |
| Unclear stock availability | Batch-level inventory tracking by blood group and component with atomic `SELECT ... FOR UPDATE` RPCs |
| Reactive shortage discovery | Ridge regression time-series demand forecasting and aggregated regional shortage risk matrix |
| Exposed personal phone numbers & addresses | Approximate consent-based donor map zones (~1 km jitter) and strict PostgreSQL Row-Level Security (RLS) |
| No operational audit trail | Centralized `audit_logs`, `blood_stock_transactions`, and `blood_request_events` tables |

---

## Key Features & Implementation Status

> Status legend: **Implemented** (verified in code), **Partial** (implemented with noted limitations), **Requires Configuration** (depends on external credentials/services), **Planned** (not yet implemented).

| # | Feature | Status | Primary Roles | Route(s) & Technical Implementation |
| :---: | :--- | :--- | :--- | :--- |
| 1 | **Donor Registration & Management** | Implemented (Demo + Supabase) | Donor | `/auth/register`, `/donor/dashboard`, `/donor/profile`, `/donor/history`, `/donor/invitations`. Availability toggle, consent flags, travel radius, cooldown tracking, badges. |
| 2 | **Patient Emergency Requests** | Implemented | Patient, Hospital, Admin | `/patient/dashboard`, `/patient/new-request`, `/patient/requests/:id`. Zod + React Hook Form validation, hospital selection, urgency, component, and status tracking. |
| 3 | **Command Center Dashboard** | Implemented | Public / All (synthetic in demo) | `/command-center`. 6 live KPI cards, embedded MapLibre map, Active Emergency Queue, Critical Stock Alerts (`<= 3` units), Expiry Warnings (`<= 7` days), Recharts visualizations, CSV export. |
| 4 | **Hospital Portal** | Implemented | Hospital Staff, Admin | `/hospital/dashboard`, `/hospital/requests`, `/hospital/requests/:id`, `/hospital/inventory`, `/hospital/donors`. Verification/rejection triage, explainable donor ranking, batch outreach UI, stock allocation modal. |
| 5 | **Blood Bank Management** | Implemented | Blood Bank Staff, Admin | `/blood-bank/dashboard`, `/blood-bank/inventory`, `/blood-bank/transactions`. Batch accessioning, expiry dates, stock movements, and transaction ledger (`blood_stock_transactions` in SQL; local ledger in demo mode). |
| 6 | **Admin Control Center** | Implemented (Partial) | Admin | `/admin/dashboard`, `/admin/organizations`, `/admin/audit-logs`. Facility verification/rejection/suspension via `dataService.updateOrganizationVerification` and audit log viewing. Full user/permission CRUD UI is not implemented. |
| 7 | **Explainable Donor Matching** | Implemented | Hospital Staff, Admin | FastAPI `POST /api/v1/matching/rank-donors`, local TS fallback (`clinicalCompatibility.ts`), and Supabase Edge Function `match-donors`. Hard ABO/Rh, consent, interval, and radius filters + 40/30/20/10 scoring. |
| 8 | **Interactive Vector Map & Routing** | Implemented | Public / All | `/map`, `/emergency-map`, `/command-center`, `/find-blood`. MapLibre GL JS + OpenFreeMap (`positron` light & `dark`), GeoJSON clustering, radius filter, GPS detection, and real **OSRM** road routing (including *"Route from Nearest Stocked Bank"*). |
| 9 | **Blood Inventory Tracking** | Implemented | Hospital, Blood Bank, Admin | `blood_stock` table + atomic `reserve_stock_atomic` & `release_stock_atomic` RPCs (`SELECT ... FOR UPDATE`). Local `localStorage` fallback updates stock & logs transactions in demo mode. |
| 10 | **Real-Time Notifications** | Partial / Requires Config | All authenticated | In-app notification center (`/notifications`, Navbar bell) synchronized via `subscribeToDataChanges` and Supabase Realtime (`notifications` table). External SMS/email/Web Push providers are **not configured**. |
| 11 | **AI Demand Forecasting & Regional Risk** | Implemented | Public / All | `/forecast`. FastAPI `POST /api/v1/forecast/demand` (scikit-learn `Ridge`) + `POST /api/v1/intelligence/regional-risk`, component-accurate stock filtering, upper/lower confidence bands, and clearly labeled local heuristic fallback when AI service is offline. |
| 12 | **Analytics & CSV Export** | Implemented | Public / All | `/analytics`, `/command-center`. Recharts visualizations for blood group supply/reserved/requested, component breakdown, and regional distribution, with formula-injection-neutralized CSV export (`exportCsv.ts`). |
| 13 | **Role-Based Access Control (RBAC)** | Implemented | All | Frontend `ProtectedRoute` + backend PostgreSQL RLS policies, `handle_new_user()` role restriction, and JWT/role/org-membership checks in all 3 Edge Functions. Demo role switcher is gated strictly to `!isSupabaseConfigured`. |
| 14 | **Real-Time Sync** | Requires Config | All | Supabase Realtime subscriptions on `blood_requests`, `blood_stock`, `donor_matches`, and `notifications` in `dataService.ts`. Active only when `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are configured. |
| 15 | **Audit Logs** | Implemented | Admin / Actors | `audit_logs` table (append-only for authenticated actors where `actor_id = auth.uid()`), `log_audit_event()` helper, and `/admin/audit-logs` viewer. |

### Public Informational & Support Pages
- `/` (`LandingPage.tsx`) — Command-center hero, emergency blood search, live KPI strip, capability overview, workflow steps, trust & safety, FAQ accordion.
- `/find-blood` (`FindBloodPage.tsx`) — Searchable directory and MapLibre facility view (`defaultShowDonors={false}`).
- `/blood-banks` (`BloodBanksPage.tsx`) — Public directory of accredited blood banks and hospitals.
- `/how-it-works`, `/about`, `/contact`, `/settings`.

### Sandbox Demo Mode Accounts

When Supabase is not configured, the top **Role Sandbox Switcher** switches between 5 synthetic profiles stored in [storage.ts](apps/web/src/lib/storage.ts):

| Role | Demo Email | Display Name (Frontend Storage) |
| :--- | :--- | :--- |
| `admin` | `admin@bloodlink.demo` | Dr. Sarah Mitchell (Platform Admin) |
| `hospital_staff` | `hospital@bloodlink.demo` | Dr. Rajesh Rao (NIMS Trauma Lead) |
| `blood_bank_staff` | `bloodbank@bloodlink.demo` | Dr. K. Srilatha (Blood Bank Officer) |
| `donor` | `donor@bloodlink.demo` | K. Sai Krishna (O- Universal Donor) |
| `patient` | `patient@bloodlink.demo` | P. Venkat Rao (Emergency Caregiver) |

> **Note:** Demo mode is automatically disabled (role switcher hidden, silent local login fallback blocked) whenever valid Supabase environment variables are configured.

---

## User Roles & Permissions

Based on [App.tsx](apps/web/src/App.tsx), [ProtectedRoute.tsx](apps/web/src/components/common/ProtectedRoute.tsx), [AuthContext.tsx](apps/web/src/context/AuthContext.tsx), [20261001000000_initial_schema.sql](supabase/migrations/20261001000000_initial_schema.sql), and the Edge Functions:

| Capability | Donor | Patient | Hospital Staff | Blood Bank Staff | Admin |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Public pages (`/`, `/map`, `/find-blood`, `/blood-banks`, `/forecast`, `/analytics`, `/command-center`) | Yes | Yes | Yes | Yes | Yes |
| Donor portal (`/donor/*`: profile, availability, consent, invitations, history) | Own | — | — | — | Yes |
| Patient portal (`/patient/*`: create/track own requests) | — | Own | Yes | — | Yes |
| Hospital portal (`/hospital/*`: triage, match donors, view inventory) | — | — | Yes (org-scoped in DB) | — | Yes |
| Blood bank portal (`/blood-bank/*`: batch inventory, transaction ledger) | — | — | — | Yes (org-scoped in DB) | Yes |
| Admin portal (`/admin/*`: org verification, audit logs) | — | — | — | — | Yes |
| Invoke `match-donors` Edge Function | No | No | Yes | Yes | Yes |
| Invoke `reserve-stock` Edge Function | No | No | Org member | Org member | Yes |
| Send notification to *other* users (`send-notification`) | No | No | Yes | Yes | Yes |
| Self-assign privileged role at public signup | Blocked | Blocked | Blocked | Blocked | Blocked |
| Update `blood_stock` via RLS | No | No | Org member | Org member | Yes |
| View all `audit_logs` via RLS | Own only | Own only | Own only | Own only | All |

> The PostgreSQL `user_role` enum also includes legacy `'hospital'` and `'blood_bank'` values alongside `'hospital_staff'` and `'blood_bank_staff'`, which are recognized by `is_staff()` and the Edge Functions.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Client["Web Client (apps/web — React 19 + Vite 8 + TypeScript)"]
        UI["Role Portals, Command Center,\nAnalytics & Forecast UI"]
        MAP["MapLibre GL JS 6.23\n(Clustered GeoJSON + Worker)"]
        SVC["dataService.ts\n(Supabase Sync + localStorage Fallback)"]
        AIC["aiServiceClient.ts\n(FastAPI Client + Local Fallback)"]
    end

    subgraph Hosting["Deployment (vercel.json)"]
        WEB["Vercel Web Service\n(apps/web -> /*)"]
        API["Vercel API Service\n(ai-service -> /api/v1/*, /health)"]
    end

    subgraph AI["AI Engine (ai-service — Python FastAPI)"]
        FAST["app.py\n(REST API + CORS)"]
        MATCH["matching.py\n(ABO/Rh + Haversine + 40/30/20/10)"]
        FCST["forecasting.py\n(scikit-learn Ridge Regression)"]
    end

    subgraph Supa["Supabase Backend (Optional — Required for Multi-User Prod)"]
        AUTH["Supabase Auth (JWT)"]
        PG["PostgreSQL\n(14 Tables + RLS + Atomic RPCs)"]
        RT["Supabase Realtime\n(requests, stock, matches, notifs)"]
        EF["Edge Functions (Deno)\nmatch-donors | reserve-stock | send-notification"]
    end

    subgraph Geo["External Geospatial Services"]
        OFM["OpenFreeMap Vector Tiles\n(positron light & dark styles)"]
        OSRM["OSRM Public Router\n(Driving Geometry & ETA)"]
    end

    UI --> SVC
    UI --> AIC
    UI --> MAP
    WEB -.serves.-> Client
    API -.routes.-> FAST
    AIC -->|"REST (JSON)"| FAST
    FAST --> MATCH
    FAST --> FCST
    SVC -->|"supabase-js"| AUTH
    SVC -->|"PostgREST / RPC"| PG
    SVC -->|"WebSocket"| RT
    EF -->|"Service Role (after JWT check)"| PG
    MAP -->|"Vector Style & Tiles"| OFM
    MAP -->|"Driving Route GeoJSON"| OSRM
```

---

## Technology Stack

Versions below are taken directly from [apps/web/package.json](apps/web/package.json) and [ai-service/requirements.txt](ai-service/requirements.txt).

### Frontend (`apps/web`)
| Technology | Version | Purpose | Where Used |
| :--- | :--- | :--- | :--- |
| React | `^19.2.8` | UI library (with `React.lazy` code splitting) | Entire frontend |
| TypeScript | `~6.0.2` | Static typing | Entire frontend |
| Vite | `^8.3.0` | Dev server, proxy, and bundler | Build & local dev |
| React Router DOM | `^7.18.4` | Client-side routing & role protection | `App.tsx`, `ProtectedRoute.tsx` |
| Tailwind CSS | `^4.3.3` | Utility-first styling (`@custom-variant dark`) | `index.css` and all components |
| TanStack React Query | `^5.104.0` | Query client provider | `App.tsx` |
| React Hook Form + Zod | `^7.89.0` / `^3.25.76` | Schema-validated forms | `NewRequestPage.tsx`, auth/contact forms |
| Recharts | `^3.10.1` | Bar, Pie, and Area charts | `CommandCenterPage`, `AnalyticsPage`, `ForecastPage` |
| Lucide React | `^1.49.0` | Iconography | All pages & components |
| Framer Motion | `^15.0.3` | Animation dependency (installed) | `apps/web/package.json` |
| Supabase JS | `^2.117.2` | Auth, database, RPC, and Realtime client | `lib/supabase.ts`, `lib/dataService.ts` |

### Mapping & Geospatial
| Technology | Version | Purpose | Where Used |
| :--- | :--- | :--- | :--- |
| MapLibre GL JS | `^6.23.1` | WebGL vector map rendering & GeoJSON clustering | `MapLibreCommandMap.tsx` |
| OpenFreeMap | Hosted service | Free OpenStreetMap vector styles (`positron`, `dark`) | `MapLibreCommandMap.tsx` |
| OSRM | Public API | Driving route geometry, distance, and ETA | `MapLibreCommandMap.tsx` |
| Leaflet / React-Leaflet | `^1.9.4` / `^5.0.0` | Legacy dependency (no longer imported by active pages) | `apps/web/package.json` |

### Backend & AI Service (`ai-service`)
| Technology | Version | Purpose | Where Used |
| :--- | :--- | :--- | :--- |
| FastAPI | `>=0.104.0` | Python REST API framework | `ai-service/app.py` |
| Uvicorn | `>=0.24.0` | ASGI server | Local/production execution |
| Pydantic | `>=2.5.0` | Request validation | `ai-service/app.py` |
| scikit-learn | `>=1.3.2` | `Ridge` regression & `mean_absolute_error` | `ai-service/forecasting.py` |
| pandas / numpy | `>=2.1.0` / `>=1.26.0` | Feature engineering & numerical ops | `ai-service/forecasting.py` |
| httpx | `>=0.25.2` | HTTP test client support | `ai-service/requirements.txt` |

### Database, Edge Functions & Tooling
| Technology | Version | Purpose | Where Used |
| :--- | :--- | :--- | :--- |
| Supabase PostgreSQL | Managed | Relational DB, RLS, triggers, atomic RPCs | `supabase/migrations/` |
| Supabase Edge Functions | Deno (`std@0.168.0`) | Authenticated server-side actions | `supabase/functions/` |
| Vitest | `^5.0.3` | Frontend unit testing | `apps/web/src/tests/` |
| pytest | `>=7.4.3` | AI service unit testing (optional in env) | `ai-service/tests/` |
| Oxlint | `^1.81.0` | Fast JS/TS linter | `apps/web/.oxlintrc.json` |
| Vercel | Multi-service | Web + FastAPI hosting & rewrites | `vercel.json` |

---

## Project Directory Structure

Generated directly from the workspace (excluding `node_modules`, `.git`, `dist`, and `supabase/.temp`):

```text
digital-blood-network/
├── .env.example                        # Root environment variable template
├── .gitignore
├── package.json                        # Root npm workspace scripts
├── package-lock.json
├── README.md                           # This documentation
├── vercel.json                         # Multi-service Vercel deployment config
│
├── ai-service/                         # Python FastAPI + scikit-learn AI service
│   ├── app.py                          # FastAPI app, CORS, REST endpoints
│   ├── matching.py                     # ABO/Rh compatibility, cooldown, Haversine & 40/30/20/10 ranker
│   ├── forecasting.py                  # Ridge regression time-series demand forecaster
│   ├── requirements.txt                # Python dependencies
│   └── tests/
│       └── test_ai_service.py          # AI matching & forecasting unit tests
│
├── apps/
│   └── web/                            # React 19 + Vite 8 + TypeScript frontend
│       ├── .env.example                # Frontend environment variable template
│       ├── .oxlintrc.json              # Oxlint configuration
│       ├── index.html                  # HTML entry with Inter & Plus Jakarta Sans fonts
│       ├── package.json
│       ├── package-lock.json
│       ├── postcss.config.js
│       ├── tailwind.config.js
│       ├── tsconfig.json
│       ├── tsconfig.app.json
│       ├── tsconfig.node.json
│       ├── vite.config.ts              # Vite config (proxy + maplibre-gl optimizeDeps exclude)
│       ├── public/
│       │   ├── favicon.svg
│       │   └── icons.svg
│       └── src/
│           ├── App.tsx                 # Providers, ErrorBoundary, lazy-loaded routes
│           ├── main.tsx                # React root mount
│           ├── index.css               # Tailwind v4, dark variant, theme tokens, MapLibre CSS tweaks
│           ├── components/
│           │   ├── common/             # Badge, BloodStockRealtimeGrid, Button, Card, EmptyState,
│           │   │                       # ErrorBoundary, Footer, Modal, Navbar, ProtectedRoute, Skeleton
│           │   └── maps/
│           │       └── MapLibreCommandMap.tsx  # Real MapLibre GL JS + OpenFreeMap + OSRM map
│           ├── context/
│           │   ├── AuthContext.tsx     # Supabase Auth & demo mode state
│           │   ├── NotificationContext.tsx # Live in-app notification state
│           │   ├── ThemeContext.tsx    # Persisted light/dark theme toggle
│           │   └── ToastContext.tsx    # Accessible toast notification queue
│           ├── lib/
│           │   ├── aiServiceClient.ts  # FastAPI client + local fallbacks (matching, forecast, risk)
│           │   ├── clinicalCompatibility.ts # ABO/Rh rules, interval checks, local ranker
│           │   ├── dataService.ts      # Unified Supabase / localStorage CRUD + Realtime pub/sub
│           │   ├── exportCsv.ts        # Formula-injection-safe CSV export helper
│           │   ├── indianGeoData.ts    # Indian states & city coordinates helper
│           │   ├── storage.ts          # Synthetic demo seed & localStorage persistence
│           │   └── supabase.ts         # Conditional Supabase client initialization
│           ├── pages/
│           │   ├── LandingPage.tsx
│           │   ├── CommandCenterPage.tsx
│           │   ├── AnalyticsPage.tsx
│           │   ├── EmergencyMapPage.tsx
│           │   ├── FindBloodPage.tsx
│           │   ├── BloodBanksPage.tsx
│           │   ├── AboutPage.tsx
│           │   ├── HowItWorksPage.tsx
│           │   ├── ContactPage.tsx
│           │   ├── NotificationsPage.tsx
│           │   ├── SettingsPage.tsx
│           │   ├── admin/              # AdminDashboard, AdminOrganizationsPage, AdminAuditLogsPage
│           │   ├── auth/               # LoginPage, RegisterPage, ForgotPasswordPage
│           │   ├── blood-bank/         # BloodBankDashboard, BloodBankInventoryPage, BloodBankTransactionsPage
│           │   ├── donor/              # DonorDashboard, DonorHistoryPage, DonorInvitationsPage, DonorProfilePage
│           │   ├── forecast/           # ForecastPage
│           │   ├── hospital/           # HospitalDashboard, HospitalDonorsPage, HospitalInventoryPage,
│           │   │                       # HospitalRequestDetailPage, HospitalRequestsPage
│           │   └── patient/            # NewRequestPage, PatientDashboard, RequestDetailPage
│           ├── tests/
│           │   ├── clinicalCompatibility.test.ts
│           │   └── dataService.test.ts
│           └── types/
│               └── index.ts            # Shared TypeScript domain interfaces
│
├── docs/                               # Supporting technical docs
│   ├── API.md
│   ├── ARCHITECTURE.md
│   └── SECURITY.md
│
└── supabase/
    ├── seed.sql                        # Synthetic India-localized SQL seed data
    ├── migrations/
    │   └── 20261001000000_initial_schema.sql # 14 tables, enums, indexes, RLS, triggers, atomic RPCs
    └── functions/
        ├── match-donors/index.ts       # Authenticated donor matching & outreach Edge Function
        ├── reserve-stock/index.ts      # Authenticated atomic stock reservation Edge Function
        └── send-notification/index.ts  # Authenticated in-app notification Edge Function
```

---

## Database Architecture

Defined in [supabase/migrations/20261001000000_initial_schema.sql](supabase/migrations/20261001000000_initial_schema.sql) (14 tables, 10 custom enums, indexes, triggers, Realtime publication, RLS policies, and atomic RPCs).

### Entity-Relationship Diagram

```mermaid
erDiagram
    PROFILES ||--o| DONOR_PROFILES : "has donor profile"
    PROFILES ||--o{ ORGANIZATION_MEMBERS : "belongs to"
    ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERS : "has staff"
    PROFILES ||--o{ BLOOD_REQUESTS : "submits (requester_id)"
    ORGANIZATIONS ||--o{ BLOOD_REQUESTS : "assigned hospital"
    ORGANIZATIONS ||--o{ BLOOD_STOCK : "owns batches"
    BLOOD_STOCK ||--o{ BLOOD_STOCK_TRANSACTIONS : "ledger entries"
    BLOOD_REQUESTS ||--o{ DONOR_MATCHES : "matched to"
    DONOR_PROFILES ||--o{ DONOR_MATCHES : "candidate"
    DONOR_PROFILES ||--o{ DONATIONS : "completes"
    ORGANIZATIONS ||--o{ DONATIONS : "collects"
    BLOOD_REQUESTS ||--o{ DONATIONS : "fulfills (optional)"
    BLOOD_REQUESTS ||--o{ BLOOD_REQUEST_EVENTS : "timeline events"
    PROFILES ||--o{ NOTIFICATIONS : "receives"
    ORGANIZATIONS ||--o{ DEMAND_FORECASTS : "forecasted for"
    PROFILES ||--o{ AUDIT_LOGS : "actor"
    PROFILES ||--o{ SUPPORT_REPORTS : "reports (optional)"
```

### Tables Summary

| Table | Key Columns & Constraints | RLS Summary |
| :--- | :--- | :--- |
| `profiles` | `id` (PK -> `auth.users`), `email` (UNIQUE), `full_name`, `phone`, `role` (`user_role`), `is_active` | Authenticated users read own / staff / admin; self-insert/update restricted to `donor`/`patient` unless admin. No `anon` access. |
| `organizations` | `id` (PK), `name`, `type` (`hospital` \| `blood_bank`), `license_number`, `city`, `state`, `latitude`, `longitude`, `verification_status` | Public read for directory; staff/admin insert; org member/admin update. |
| `organization_members` | `id` (PK), `organization_id` (FK), `user_id` (FK), `member_role` (`admin` \| `staff` \| `manager`), UNIQUE(`organization_id`, `user_id`) | Members & admin read; org members & admin insert. |
| `donor_profiles` | `id` (PK), `user_id` (UNIQUE FK), `blood_group`, `city`, `latitude`, `longitude`, `travel_radius_km` (1–150), `is_available`, `consent_emergency_alerts`, `consent_share_approx_location`, `last_donation_date`, `total_donations`, `badges` | Own profile, staff, or admin read; own insert/update. **No `anon` access** (protects DOB and raw coordinates). |
| `blood_requests` | `id` (PK), `request_code` (UNIQUE), `requester_id` (FK), `hospital_id` (FK), `blood_group`, `blood_component`, `units_needed` (`> 0`), `units_fulfilled` (`>= 0`), `urgency`, `needed_by`, `verification_status`, `status` | Authenticated read for requester, org member, staff, admin, or verified active requests. Update restricted to requester, org member, or admin. |
| `blood_stock` | `id` (PK), `organization_id` (FK), `batch_number`, `blood_group`, `blood_component`, `units_available` (`>= 0`), `units_reserved` (`>= 0`), `expiry_date`, `status`, UNIQUE(`organization_id`, `batch_number`) | Public read; insert/update/delete restricted strictly to `is_org_member(organization_id)` or `is_admin()`. |
| `donor_matches` | `id` (PK), `request_id` (FK), `donor_id` (FK), `match_score` (0–100), `match_reasons` (JSONB), `distance_km`, `outreach_status`, UNIQUE(`request_id`, `donor_id`) | Authenticated donor (own), requester, org member, staff, or admin read. Staff/admin insert. Donor/org member/admin update. |
| `donations` | `id` (PK), `donor_id` (FK), `request_id` (FK), `organization_id` (FK), `donation_date`, `units_donated` (`> 0`), `blood_component`, `screening_status` | Donor (own), org member, or admin read; org member/admin insert. |
| `notifications` | `id` (PK), `user_id` (FK), `type`, `title`, `message`, `link`, `metadata` (JSONB), `is_read` | Own or admin read/update; insert allowed for self, staff, or admin. |
| `demand_forecasts` | `id` (PK), `organization_id` (FK), `blood_group`, `blood_component`, `forecast_date`, `forecast_units`, `lower_bound`, `upper_bound`, `risk_level`, `model_version`, `is_synthetic` | Readable by users; insert by staff/admin. |
| `audit_logs` | `id` (PK), `actor_id` (FK), `action`, `resource_type`, `resource_id`, `details` (JSONB) | Actor (own) or admin read; authenticated insert requires `actor_id = auth.uid()`. |
| `blood_stock_transactions` | `id` (PK), `stock_id` (FK), `organization_id` (FK), `request_id` (FK), `transaction_type`, `units` (`> 0`), `previous_available`, `new_available`, `previous_reserved`, `new_reserved`, `performed_by` | Org member or admin read/insert. |
| `blood_request_events` | `id` (PK), `request_id` (FK), `actor_id` (FK), `event_type`, `notes` | Authorized participants read; insert requires `actor_id = auth.uid()`. |
| `support_reports` | `id` (PK), `reporter_id` (FK), `reporter_email`, `category`, `subject`, `description`, `status` | Reporter or admin read; public insert allowed; admin update. |

### Stored Procedures (Atomic Concurrency Protection)
- **`reserve_stock_atomic(p_batch_id, p_units, p_request_id, p_user_id)`** — Locks the target `blood_stock` row with `SELECT ... FOR UPDATE`, verifies `status = 'available'` and sufficient `units_available`, decrements available / increments reserved atomically, inserts into `blood_stock_transactions`, and records an `audit_logs` entry. Execute permission is revoked from `PUBLIC` and `anon`.
- **`release_stock_atomic(p_batch_id, p_units, p_request_id, p_user_id, p_reason)`** — Atomically releases reserved units back to available stock under row lock, logs transaction and audit records. Execute permission is revoked from `PUBLIC` and `anon`.
- **`handle_new_user()`** — Auth trigger on `auth.users` creating a `profiles` row; restricts public signup metadata to `'donor'` or `'patient'` (defaults to `'donor'`).
- **Realtime publication** — `blood_requests`, `blood_stock`, `notifications`, and `donor_matches` are added to `supabase_realtime`.

---

## Authentication & Security

Verified security controls implemented in the codebase:

- **Signup Role Hardening** — `handle_new_user()` in PostgreSQL and `AuthContext.register()` both restrict self-selected roles on public signup to `'donor'` or `'patient'`. Privileged roles require administrator assignment.
- **No Silent Login Bypass** — When Supabase is configured (`isSupabaseConfigured === true`), `AuthContext.login()` returns `false` on failed credentials instead of falling back to local demo accounts. Demo role switching (`switchDemoRole`, top switcher bar, `ProtectedRoute` switch button) is hidden and blocked outside demo mode.
- **PostgreSQL Row-Level Security (RLS)** — Enabled on all 14 tables; `anon` access to `profiles`, `donor_profiles`, `blood_requests`, and `donor_matches` is removed.
- **Edge Function Authorization** — `match-donors`, `reserve-stock`, and `send-notification` validate the caller's JWT (`Authorization` header via anon client `auth.getUser()`) before using `SUPABASE_SERVICE_ROLE_KEY`, enforcing staff/admin roles and (for `reserve-stock`) organization membership.
- **CORS Configuration (FastAPI)** — `ALLOWED_ORIGINS` env var controls allowed origins (defaulting to `http://localhost:5173,http://127.0.0.1:5173`); `allow_credentials` is disabled automatically if `*` is set.
- **Secret Hygiene** — Client code only reads public `VITE_*` variables. Service-role keys are confined strictly to server-side Edge Functions.
- **Safe CSV Export** — [exportCsv.ts](apps/web/src/lib/exportCsv.ts) neutralizes spreadsheet formula injection characters (`=`, `+`, `-`, `@`, tab, CR).
- **Donor Location Privacy** — Map markers apply deterministic jitter (~0.8–1.4 km) for donors with `consent_share_approx_location = true`, and public `anon` access to `donor_profiles` is blocked in RLS.

### Known Security Considerations
- **Rate limiting** is not yet implemented on FastAPI endpoints or Supabase Edge Functions.
- **External `npm audit`** currently reports dependency vulnerabilities (4 high, 1 critical) in the existing dependency tree; review before production rollout.
- **Public `blood_stock` and `organizations` reads** are intentionally open (`USING (true)`) for directory lookup; ensure only non-sensitive institutional metadata is placed there.

---

## Donor Matching System

The matching pipeline is unified across **three runtimes** with identical rules and weights:
1. Python FastAPI: [ai-service/matching.py](ai-service/matching.py)
2. Frontend local fallback: [apps/web/src/lib/clinicalCompatibility.ts](apps/web/src/lib/clinicalCompatibility.ts)
3. Supabase Edge Function: [supabase/functions/match-donors/index.ts](supabase/functions/match-donors/index.ts)

### Stage 1: Hard Non-Overridable Filters
Candidates failing **any** filter are excluded before scoring:
1. **Clinical Compatibility** — ABO/Rh RBC matrix for `Whole Blood`, `Red Blood Cells`, `Platelets`, and `Cryoprecipitate`; reverse-ABO Plasma matrix for `Fresh Frozen Plasma` (`AB+`/`AB-` universal plasma donors).
2. **Availability & Consent** — Must have `is_available = true` and `consent_emergency_alerts = true`.
3. **Recovery Interval Eligibility** — Minimum days since `last_donation_date`:
   - `Whole Blood`: **56 days**
   - `Red Blood Cells`: **112 days**
   - `Platelets`: **7 days**
   - `Fresh Frozen Plasma` / `Cryoprecipitate`: **28 days**
   - **Fail-closed:** Malformed or future dates return `ineligible` and flag manual clinical screening.
4. **Geographic Radius** — When both request and donor coordinates exist, great-circle Haversine distance must be `<= travel_radius_km`.

### Stage 2: Explainable 100-Point Scoring
| Factor | Max Points | Basis |
| :--- | :---: | :--- |
| **Clinical Compatibility** | **40** | Exact blood group match (`40`) vs. compatible non-exact group (`35`) |
| **Proximity** | **30** | Scaled linearly within donor's `travel_radius_km` (floor `5`); `15` when GPS coords are absent |
| **Interval Eligibility** | **20** | Awarded to donors passing the required recovery window |
| **History & Experience** | **10** | `2 + min(total_donations, 8)` prior verified donations |

> AI/scoring outputs are strictly decision-support rankings and **never replace pre-donation clinical screening or cross-matching by licensed medical personnel**.

---

## Map & Geolocation

Implemented in [apps/web/src/components/maps/MapLibreCommandMap.tsx](apps/web/src/components/maps/MapLibreCommandMap.tsx) using **MapLibre GL JS 6.23.1** (WebGL vector rendering).

- **Geographic Data & Tile Provider:** OpenStreetMap data via **OpenFreeMap** vector styles:
  - Light style: `https://tiles.openfreemap.org/styles/positron`
  - Dark style: `https://tiles.openfreemap.org/styles/dark`
- **Vite Worker Configuration:** Explicitly binds `maplibregl.setWorkerUrl(maplibreWorkerUrl)` using `maplibre-gl/dist/maplibre-gl-worker.mjs?url` and excludes `maplibre-gl` from `optimizeDeps` in [vite.config.ts](apps/web/vite.config.ts).
- **Theme Switching:** Switching between Light Map and Dark Map saves `{ center, zoom, bearing, pitch }`, reloads the style, reinstalls all GeoJSON sources/layers, and preserves filters and selected markers.
- **Clustering & Layer Styling:** Separate clustered GeoJSON sources (`clusterRadius: 48`, `clusterMaxZoom: 12`) for:
  - **Blue (`H`)** — Hospitals
  - **Purple (`BB`)** — Blood Banks (shows component inventory on click)
  - **Red (blood group)** — Active emergency requests
  - **Emerald (blood group)** — Consented donors (approximate zone, hidden by default on `/find-blood`)
- **Controls & Filtering:** Debounced search bar, blood group filter, city quick jump, `Verified Only` toggle, radius filter (`2`, `5`, `10`, `25`, custom km drawn as a geodesic circle), browser geolocation (`navigator.geolocation`), layer toggles, legend, zoom/compass, scale bar, and error/retry overlay.
- **Real Road Routing (OSRM):** Uses `https://router.project-osrm.org/route/v1/driving/...` to draw actual road geometry and display driving distance (km) + ETA (minutes) for both GPS-to-marker routing and **"Route from Nearest Stocked Bank"** on emergency requests. Straight-line distances are never presented as driving routes.
- **Attribution & Usage Limits:** Displays OpenFreeMap / OpenStreetMap attribution (`compact: false`). Note that the public OSRM demo server and OpenFreeMap have fair-use rate limits; consider self-hosted instances or commercial SLA providers for high-traffic production deployments.

---

## AI & Machine Learning

Implemented in [ai-service/forecasting.py](ai-service/forecasting.py) and exposed via [ai-service/app.py](ai-service/app.py).

- **Demand Forecasting Model:** `scikit-learn` **`Ridge(alpha=1.0)`** regression (`model_version: "Ridge-TimeSeries-v1.2"`).
- **Features (leakage-free):** `day_of_week`, `is_weekend`, `lag_1`, `lag_7`, and shifted 7-day rolling mean (`rolling_7_mean`).
- **Validation & Refit:**
  - Uses an **80/20 chronological train/test split** to compute `model_mae` vs. `baseline_rolling_mae` (7-day rolling average) and `performance_improvement_pct`.
  - Refits `Ridge` on 100% of the historical series after evaluation before recursively generating `1–30` day forward forecasts with `+/- 1.5 * model_mae` bounds.
- **Training Data Note:** When fewer than 14 `historical_records` are supplied in the API request, the service generates **90 days of synthetic demand data** using `np.random.default_rng(42)` with blood-group and weekday multipliers. **No real hospital dataset is bundled in the repository**, so accuracy metrics returned without real `historical_records` reflect performance on synthetic data only.
- **Local Frontend Fallback:** When the FastAPI service is unreachable, `aiServiceClient.ts` returns a deterministic heuristic fallback (`Heuristic-LocalFallback-v1.0`) with `model_mae: 0`, `baseline_rolling_mae: 0`, and `performance_improvement_pct: 0`, explicitly labeled `"Heuristic fallback (AI offline)"` in the UI—never fabricated metrics.
- **Regional Shortage Risk:** `POST /api/v1/intelligence/regional-risk` aggregates `units_available` and `units_requested` by `(city, blood_group)` and classifies risk as `critical` (`net_gap < 0` or `units_available <= 2`), `moderate` (`units_available <= 5` or `net_gap <= 2`), or `low`. No personal donor data is included.

---

## Application Workflows

### 1. Donor Registration & Response
```mermaid
sequenceDiagram
    actor D as Donor
    participant W as Web App (AuthContext)
    participant S as Supabase Auth / DB
    participant H as Hospital Portal

    D->>W: Register (name, email, password, blood group)
    W->>S: signUp() -> role constrained to 'donor'
    S-->>W: Profile + Donor Profile created
    D->>W: Set availability, consent & travel radius
    H->>W: Verify request & run donor ranking
    W-->>D: Emergency invitation in /donor/invitations
    D->>W: Accept or Decline invitation
    W->>S: Update donor_matches + blood_requests status
    W-->>H: Hospital notification & response update
```

### 2. Emergency Request, Verification, Matching & Atomic Allocation
```mermaid
flowchart LR
    A["Patient / Caregiver\nCreates SOS Request\n(/patient/new-request)"] --> B["Status: submitted\nPending Verification"]
    B --> C["Hospital Staff Reviews\n(/hospital/requests/:id)"]
    C -->|"Rejected"| D["Status: cancelled\n(Audit logged)"]
    C -->|"Verified"| E["Matching Pipeline\nABO/Rh + Consent + Interval + Radius"]
    E --> F["Explainable 40/30/20/10\nDonor Ranking"]
    F --> G["Donor Outreach\nAccept / Decline"]
    E --> H["Check Blood Bank Stock\n(blood_stock)"]
    H --> I["reserve_stock_atomic()\nSELECT ... FOR UPDATE"]
    I --> J["blood_stock_transactions\n+ audit_logs"]
    G --> K["Status: donor_response_received\n-> fulfilled"]
    J --> K
```

---

## Installation & Local Setup

### Prerequisites
- **Git**
- **Node.js** (verified with `v24.14.1`) & **npm** (`11.11.0`)
- **Python 3.10+** (verified with Python 3.14)
- **Supabase account** *(optional — app runs standalone in Sandbox Demo Mode without it)*

### 1. Clone the Repository
```bash
git clone https://github.com/sumanth-luckyy/digital-blood-network.git
cd digital-blood-network
```

### 2. Install & Run the Frontend (`apps/web`)
```bash
npm --prefix apps/web install
npm run dev
```
The Vite dev server starts at **http://localhost:5173** and proxies `/api` and `/health` to `http://localhost:8000`.

*(Windows PowerShell note: if script execution policy blocks `npm`, use `npm.cmd` instead of `npm`.)*

### 3. Install & Run the AI Service (`ai-service`)
```bash
cd ai-service
python -m venv .venv
```
Activate the virtual environment:
- **macOS / Linux:** `source .venv/bin/activate`
- **Windows (PowerShell):** `.\.venv\Scripts\Activate.ps1`

Install dependencies and launch FastAPI:
```bash
pip install -r requirements.txt
python -m uvicorn app:app --reload --port 8000
```
- API root / health: **http://127.0.0.1:8000/health**
- Interactive Swagger docs: **http://127.0.0.1:8000/docs**

### 4. Optional: Connect Supabase
1. Create a Supabase project.
2. Open the **SQL Editor** and execute [supabase/migrations/20261001000000_initial_schema.sql](supabase/migrations/20261001000000_initial_schema.sql).
3. *(Optional for synthetic test data)* Execute [supabase/seed.sql](supabase/seed.sql).
4. Copy `apps/web/.env.example` to `apps/web/.env` and fill in your project URL and public anon key.
5. Deploy Edge Functions with the Supabase CLI if needed:
   ```bash
   supabase functions deploy match-donors
   supabase functions deploy reserve-stock
   supabase functions deploy send-notification
   ```

---

## Environment Variables

Inspected from [.env.example](.env.example), [apps/web/.env.example](apps/web/.env.example), [apps/web/src/lib/supabase.ts](apps/web/src/lib/supabase.ts), [apps/web/src/lib/aiServiceClient.ts](apps/web/src/lib/aiServiceClient.ts), [ai-service/app.py](ai-service/app.py), and `supabase/functions/*/index.ts`:

| Variable | Scope | Required | Purpose |
| :--- | :--- | :---: | :--- |
| `VITE_SUPABASE_URL` | Frontend (`apps/web/.env`) | Production only | Supabase project URL. Omit to run in Sandbox Demo Mode. |
| `VITE_SUPABASE_ANON_KEY` | Frontend (`apps/web/.env`) | Production only | Public Supabase anonymous key (client-safe with RLS). |
| `VITE_AI_SERVICE_URL` | Frontend (`apps/web/.env`) | Optional | Base URL of FastAPI AI service (defaults to `http://localhost:8000` in dev, same-origin in prod). |
| `ALLOWED_ORIGINS` | AI Service (`ai-service`) | Optional | Comma-separated allowed CORS origins (default: `http://localhost:5173,http://127.0.0.1:5173`). |
| `SUPABASE_URL` | Edge Functions | Required (Functions) | Supabase project URL (provided automatically by Supabase runtime). |
| `SUPABASE_ANON_KEY` | Edge Functions | Required (Functions) | Used to verify caller JWTs via `auth.getUser()`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Functions | Required (Functions) | Privileged server-only key used **after** JWT/role checks. **Never expose to frontend.** |
| `AI_SERVICE_SECRET_KEY` | Root `.env.example` | Not enforced in code | Listed in template for optional future internal API authentication. |
| `VITE_FIREBASE_*` | Root `.env.example` | Unused / Optional | Commented placeholders for optional Web Push (not implemented). |

**Safe `apps/web/.env` template:**
```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key-here
VITE_AI_SERVICE_URL=http://localhost:8000
```

---

## API Documentation

### FastAPI AI Service (`ai-service/app.py`)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/` or `/health` | Public | Health status and readiness check |
| `POST` | `/api/v1/matching/rank-donors` | Public (CORS-restricted) | Filters & ranks donor candidates using clinical rules and 40/30/20/10 scoring |
| `POST` | `/api/v1/forecast/demand` | Public (CORS-restricted) | Trains/validates Ridge model & returns 1–30 day forecast with confidence bounds |
| `POST` | `/api/v1/intelligence/regional-risk` | Public (CORS-restricted) | Aggregates city × blood group supply vs. demand shortage risk matrix |
| `GET` | `/api/v1/clinical/compatibility-check` | Public | Checks ABO/Rh compatibility for `donor_group`, `recipient_group`, and `component` |

#### `POST /api/v1/matching/rank-donors`
Request body:
```json
{
  "request": {
    "blood_group": "O-",
    "blood_component": "Red Blood Cells",
    "units_needed": 2,
    "urgency": "critical",
    "city": "Hyderabad",
    "latitude": 17.4225,
    "longitude": 78.4527
  },
  "donors": [
    {
      "id": "donor-1",
      "donor_name": "Consented Donor",
      "blood_group": "O-",
      "city": "Hyderabad",
      "latitude": 17.418,
      "longitude": 78.435,
      "travel_radius_km": 25,
      "is_available": true,
      "consent_emergency_alerts": true,
      "last_donation_date": "2026-06-15",
      "total_donations": 8
    }
  ]
}
```
Returns `{ success, request_blood_group, blood_component, total_candidates_evaluated, qualified_donors_count, ranked_donors }`. Errors return HTTP `500` with `{ detail }`.

#### `POST /api/v1/forecast/demand`
Request body:
```json
{
  "blood_group": "O-",
  "blood_component": "Red Blood Cells",
  "forecast_horizon_days": 7,
  "current_available_stock": 5,
  "historical_records": null
}
```
- `forecast_horizon_days` must be `1..30`; `current_available_stock >= 0`.
- If `historical_records` has `>= 14` rows, each row must include `date` and `units_demanded` (missing/invalid values return HTTP `400`).
- Returns `{ success: true, data: { blood_group, blood_component, model_version, model_mae, baseline_rolling_mae, performance_improvement_pct, total_projected_demand, current_available_stock, stock_gap, shortage_risk, shortage_warning, forecast_points, disclaimer } }`.

#### `POST /api/v1/intelligence/regional-risk`
Request body:
```json
{
  "items": [
    {
      "city": "Hyderabad",
      "blood_group": "O-",
      "units_available": 2,
      "units_requested": 5
    }
  ]
}
```
Returns `{ success, regions_evaluated, critical_count, risk_matrix, disclaimer }`.

### Supabase Edge Functions (`supabase/functions/*`)

All three Edge Functions require `Authorization: Bearer <supabase-jwt>`.

| Function | Required Role | Request JSON | Error Codes |
| :--- | :--- | :--- | :--- |
| `match-donors` | `hospital`, `hospital_staff`, `blood_bank`, `blood_bank_staff`, `admin` | `{ requestId, batchLimit? }` (batchLimit clamped `1..50`) | `400`, `401`, `403` (role or unverified request), `404`, `500` |
| `reserve-stock` | Staff/admin **and** active member of batch's organization (or `admin`) | `{ batchId, units, requestId? }` (`units` must be positive integer) | `400`, `401`, `403`, `404`, `409` (insufficient stock), `500` |
| `send-notification` | Self (`userId === caller`) or staff/admin for notifying other users | `{ userId, type?, title, message, link?, metadata? }` | `400`, `401`, `403`, `500` |

### Supabase PostgreSQL RPCs
- `reserve_stock_atomic(p_batch_id, p_units, p_request_id, p_user_id)` -> `JSONB`
- `release_stock_atomic(p_batch_id, p_units, p_request_id, p_user_id, p_reason)` -> `JSONB`

---

## Deployment Guide

### Multi-Service Configuration (`vercel.json`)
The repository includes a [vercel.json](vercel.json) defining two Vercel services:
- **`web`** (`apps/web`, framework: `vite`) — serves `/*`.
- **`api`** (`ai-service`, framework: `fastapi`) — receives `/api/v1/(.*)` and `/health`.
- Binds `api` service URL to `web` via the `AI_SERVICE_URL` env binding.

### Production Deployment Steps
1. **Supabase Setup**
   - Create a Supabase project and run `supabase/migrations/20261001000000_initial_schema.sql`.
   - Deploy Edge Functions (`match-donors`, `reserve-stock`, `send-notification`).
   - Do **not** run `seed.sql` in a real clinical production database.
2. **Vercel Deployment**
   - Import the GitHub repository in Vercel.
   - Configure environment variables:
     - `VITE_SUPABASE_URL`
     - `VITE_SUPABASE_ANON_KEY`
     - `VITE_AI_SERVICE_URL` (if hosting `ai-service` separately)
     - `ALLOWED_ORIGINS` (your production frontend URL on the `api` service)
   - Deploy from `main`.
3. **Post-Deployment Verification**
   - Check `/health` returns `{"status": "healthy", ...}`.
   - Open `/map` and verify OpenFreeMap vector tiles load and Light/Dark switching works.
   - Open `/forecast` and verify the green `Live FastAPI Ridge Model` badge appears.
   - Verify Supabase Auth login/signup enforces `'donor' | 'patient'` roles and rejects invalid credentials.

> If your hosting tier does not use Vercel multi-service Python deployments, deploy `ai-service/` separately on any ASGI host (e.g., Render, Railway, Fly.io, Cloud Run) using `uvicorn app:app --host 0.0.0.0 --port $PORT` and point `VITE_AI_SERVICE_URL` to that URL.

---

## Testing & Verification

### Existing Test Files
- [apps/web/src/tests/clinicalCompatibility.test.ts](apps/web/src/tests/clinicalCompatibility.test.ts) — ABO/Rh compatibility, reverse-ABO plasma, Haversine distance, fail-closed cooldown parsing, unified 40/30/20/10 matching filters (6 tests).
- [apps/web/src/tests/dataService.test.ts](apps/web/src/tests/dataService.test.ts) — Request creation & audit logging, matching score structure, stock update & transaction recording, donor match acceptance (4 tests).
- [ai-service/tests/test_ai_service.py](ai-service/tests/test_ai_service.py) — Compatibility rules, Haversine distance, cooldown eligibility (including malformed & future dates), ranking pipeline, and Ridge demand forecasting (5 test functions).

### Commands
```bash
# Frontend unit tests (Vitest)
npm test

# Frontend linter (Oxlint)
npm run lint

# TypeScript type-check + Vite production build
npm run build

# AI service tests (pytest — requires pytest installed)
cd ai-service
python -m pytest tests/test_ai_service.py
```

### Verified Run Results
- `vitest run`: **2 test files passed, 10/10 tests passed**.
- `tsc -b && vite build`: **Succeeded** (production bundle emitted `dist/assets/maplibre-gl-worker-*.mjs` and code-split routes; main entry chunk `335.61 kB`, `102.89 kB` gzipped).
- `oxlint`: **0 errors** (legacy unused-import warnings remain across older pages).
- AI service test functions + `regional_shortage_risk`: **Passed with 0 warnings** when invoked directly with Python (`pytest` package was not installed in the verification environment).
- Live browser checks on `http://localhost:5173`: Verified `/`, `/command-center`, `/map` (real OpenFreeMap light & dark tiles, clustered markers, filters), and `/forecast` (live FastAPI Ridge model, component-level stock, confidence bounds, Regional Shortage Risk Matrix) with **0 console or network errors**.
- **Not verified in this workspace:** End-to-end execution against a live Supabase project (no credentials configured).

---

## Troubleshooting

| Issue | Likely Cause & Fix |
| :--- | :--- |
| **PowerShell blocks `npm` (`PSSecurityException`)** | Windows execution policy blocks `npm.ps1`. Run `npm.cmd` instead (e.g., `npm.cmd run dev`). |
| **`vitest` / `tsc` / `vite` not recognized** | Dependencies not installed in `apps/web`. Run `npm --prefix apps/web install`. |
| **Blank/black map or `maplibre-gl-worker.mjs` 504** | Ensure [vite.config.ts](apps/web/vite.config.ts) contains `optimizeDeps: { exclude: ['maplibre-gl'] }` and restart the dev server. Check internet access to `tiles.openfreemap.org`. |
| **OSRM driving route fails** | Browser geolocation must be allowed for GPS-to-marker routes, and `router.project-osrm.org` must be reachable. Straight-line distances are not substituted. |
| **`/forecast` shows "Local Heuristic Fallback"** | FastAPI service is not running on port `8000` or `VITE_AI_SERVICE_URL` is misconfigured. Start it with `python -m uvicorn app:app --reload --port 8000` inside `ai-service/`. |
| **Python module errors (`No module named pytest` / `fastapi`)** | Activate the virtual environment and run `pip install -r ai-service/requirements.txt`. On Windows, ensure the real `python.exe` is used rather than the Microsoft Store stub. |
| **CORS errors calling FastAPI** | Set `ALLOWED_ORIGINS` on the FastAPI server to include your frontend origin (e.g., `https://your-app.vercel.app`). |
| **Supabase login always fails / app stays in Demo Mode** | Verify `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set in `apps/web/.env` without `"placeholder"` or the example URL, and restart Vite. |
| **RLS permission denied in Supabase** | Confirm `20261001000000_initial_schema.sql` ran cleanly and that the user is signed in with the proper `organization_members` row for org-scoped inventory edits. |

---

## Future Roadmap

The items below are **planned** and not yet implemented:
- **External notification channels:** Integrate SMS (e.g., Twilio), email (e.g., Resend), and Firebase Web Push with donor consent & rate limiting.
- **Full Admin user & role management UI:** Add dedicated user directory, role assignment, and permission management screens.
- **Request timeline UI:** Render `blood_request_events` visually on patient and hospital request detail pages.
- **Real historical forecasting datasets:** Replace synthetic fallback training with anonymized hospital consumption logs stored in PostgreSQL.
- **Geocoding search on the map:** Add OpenStreetMap Nominatim search (debounced) for street/district lookup beyond the prelisted Indian cities.
- **Rate limiting & automated E2E tests:** Add API rate limiting and Playwright workflows covering request -> verify -> match -> accept -> reserve -> fulfill.
- **Legacy cleanup & dependency updates:** Remove unused `leaflet` / `react-leaflet` packages from `apps/web/package.json`, resolve `npm audit` findings, and clean up remaining Oxlint warnings.

---

## Privacy, Medical Safety & Disclaimer

- **Coordination Tool Only:** BloodLink is a digital coordination and decision-support platform. It does **not** provide medical advice, diagnoses, or clinical transfusion approval.
- **Mandatory Medical Screening:** Automated blood group compatibility and donation interval calculations never replace on-site medical screening, hemoglobin checks, infectious disease testing, and cross-matching performed by licensed healthcare professionals.
- **Forecast Limitations:** Demand forecasts and shortage risk indicators are probabilistic estimates and must not replace independent clinical emergency reserve policies.
- **Emergency Services:** In life-threatening emergencies, always contact local emergency medical services and accredited hospital blood banks directly.
- **Data Privacy:** Do not store real patient or donor personally identifiable information (PII) in public demo deployments or unencrypted local environments.

---

## Contribution Guidelines

1. Fork the repository and clone your fork.
2. Create a feature branch: `git checkout -b feat/your-feature-name`.
3. Keep changes focused, preserve existing API contracts, and never commit `.env` files or secrets.
4. Add or update unit tests for behavioral changes.
5. Verify before opening a pull request:
   - `npm test && npm run lint && npm run build`
   - `python -m pytest ai-service/tests/test_ai_service.py`
6. Open a Pull Request describing the problem, solution, and verification steps.

---

## License

No `LICENSE` file is currently present in this repository. Until an explicit license file is added by the repository owner, all rights remain reserved by default.

---

## Acknowledgements

- [React](https://react.dev/), [Vite](https://vite.dev/), [TypeScript](https://www.typescriptlang.org/), [Tailwind CSS](https://tailwindcss.com/)
- [MapLibre GL JS](https://maplibre.org/), [OpenFreeMap](https://openfreemap.org/), [OpenStreetMap](https://www.openstreetmap.org/), and [OSRM](https://project-osrm.org/)
- [FastAPI](https://fastapi.tiangolo.com/) and [scikit-learn](https://scikit-learn.org/)
- [Supabase](https://supabase.com/) (PostgreSQL, Auth, Realtime, Edge Functions)
- [Recharts](https://recharts.org/), [Lucide React](https://lucide.dev/), [React Hook Form](https://react-hook-form.com/), and [Zod](https://zod.dev/)
- For project inquiries or issues, use the [GitHub repository issue tracker](https://github.com/sumanth-luckyy/digital-blood-network/issues).
