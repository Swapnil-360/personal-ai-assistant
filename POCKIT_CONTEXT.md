# POCKIT (Pocket Kit) — Canonical Project Context

## Project Identity
- **Project Name & Meaning:** **POCKIT** (short for **Pocket Kit**) — *"Spend smarter. Live easier."* (`Pockit Student Expense Tracker` / `Pockit by Swapnil` / `Pocket Kit Apps`)
- **Latest Version:** `v2.1.2` (delivered via Expo EAS OTA on top of the `v2.1.0` Android APK; `runtimeVersion: 2.1.0`)
- **Creator & Team:** Built by **Md. Miftahur Rahman Swapnil** (`@Swapnil-360`) alongside BUBT CSE (Intake 51/2) teammates **Md. Asif Ali** and **Md. Jahidul Kamal Islam**; deployed as both a production Android app and our **CSE 465 Machine Learning** semester project.

---

## Verified Public Links (Use Exact URLs)
- **Direct Android APK Download Portal (with Referral Support):** https://pockit-backend-eppq.onrender.com/download
- **Latest GitHub APK Releases:** https://github.com/Swapnil-360/pockit-student-finance/releases/latest
- **GitHub Repository (Full Open-Source Code):** https://github.com/Swapnil-360/pockit-student-finance
- **Project Website & FastAPI Docs:** https://pockit-backend-eppq.onrender.com/ (Swagger API: https://pockit-backend-eppq.onrender.com/docs)
- **Admin Control Panel:** https://pockit.mrswapnil.me
- **Privacy Policy:** https://pockit-backend-eppq.onrender.com/privacy

---

## Problem & Target Audience
Designed specifically for university students in Bangladesh across university halls, bachelor mess-hostels, rented flats, and day-scholar family homes — where monthly allowances, tuition earnings, freelance income, fixed seat rent, prepaid mess meals, and bKash/Nagad micro-spending make mental budgeting error-prone.

---

## Tech Stack & Verified Architecture (`Swapnil-360/pockit-student-finance`)
1. **Mobile App (`mobile-app/`):** Expo (React Native 0.88 + TypeScript), Light & Dark themes, 100% bilingual (**English & বাংলা**), PIN/Biometric lock, Offline Write Queue, and instant **Guest Mode** (`Continue as Guest` — zero signup needed to test).
2. **Backend & ML Engine (`backend/`):** Python FastAPI (55+ REST endpoints) + Supabase PostgreSQL (+ SQLite local mirror), `scrypt` + HMAC Bearer auth & Google OAuth, `financial_risk_model.pkl` (`GradientBoostingClassifier`), and `gemini_advisor.py` (with deterministic rule fallback).
3. **Admin Dashboard (`admin-panel/`):** React + Vite + Tailwind + Recharts on Vercel (`pockit.mrswapnil.me`) for student telemetry, bKash/Nagad Pro subscription verification, referral & 30-day streak rewards, OTA broadcast notices, CSV/JSON exports, and live 5-Fold MLOps/Fairness governance.

---

## Key Features
- **Three-Bucket Budget Math (Deterministic, Zero LLM Math):** Automatically separates Bucket 1 (Rent, Mess Meal Advance, Academic Reserve) and Bucket 2 (Protected Target Savings) to calculate exact daily `Safe Daily Spending Limit` (`Spendable Pool / Days Left`).
- **Hybrid ML Financial Risk Forecasting:** 24-feature `GradientBoostingClassifier` trained on `n = 200` Bangladeshi student survey responses (`0.9034` OOF ROC-AUC, `0.9473` PR-AUC, `90.2%` At-Risk Recall at `t = 0.40`) blended dynamically with real-time daily pacing weights across the month (`Days 1–7: 50/50`, `Days 8–20: 30/70`, `Days 21+: 10/90`).
- **Counterfactuals & Interactive What-If Risk Simulator:** Tells students exact daily cuts needed in their top controllable category (e.g., trim ৳50/day in Food -> drops Risk from 62.5% to ~39.5%) with live slider simulation.
- **Zero-Friction Daily Tracking:** 1-Tap Quick Expense Presets (`Tea ৳25`, `Rickshaw ৳30`, `Meal ৳65`, `Print ৳20`, `Net ৳49`), 6-second Undo Toast, payment tags (`Cash`, `bKash`, `Nagad`, `Rocket`, `Bank`), and **bKash/Nagad SMS Auto-Parser**.
- **Mess Meal & Refund Calculator:** Tracks daily meals, fluctuating meal rates, and month-end surplus/deficit carry-forward.
- **Dream Goal Vault, Streaks, Smart Coach & Refer-a-Friend:** Personalized EN/বাংলা financial advice, *"Ask AI Before I Buy"* purchase impact check, 30-day streak Pro challenge, and direct referral download tracking.

---

## Mandatory Response Guidelines for Mikasa
- Respond concisely in English or বাংলা matching the user's language.
- Explain clearly that **POCKIT** means **Pocket Kit** and mention **Continue as Guest** so new users can test it immediately after installing the APK.
- Share `https://pockit-backend-eppq.onrender.com/download` as the primary install link and `https://github.com/Swapnil-360/pockit-student-finance` for source code/developers.
- **Never claim POCKIT is on Google Play Store** (it is currently distributed via Direct APK + GitHub Releases + Expo EAS OTA).
