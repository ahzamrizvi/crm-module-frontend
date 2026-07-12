# CRM Module Frontend

React + Vite UI for the AI-first HCP CRM module.

## What It Does

- Lets you draft interaction fields from chat
- Lets you manually save with `Log Interaction`
- Shows HCP context, next best action, and follow-up suggestions
- Displays recent interactions with incremental loading

## Stack

- React
- Redux Toolkit
- Vite

## Setup

```bash
npm install
```

## Run

```bash
npm run dev
```

## Environment

Optional API override:

```env
VITE_API_URL=http://localhost:8000/api
```

If unset, the app defaults to `http://localhost:8000/api`.

## Scripts

- `npm run dev`
- `npm run build`
- `npm run preview`

## Notes

- The chat panel is for form fill, not direct persistence.
- HCP selection is driven by typed name and prior interactions.
- The app uses the Inter font and a compact assistant/tool layout.
