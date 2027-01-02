> **Started July 2025 as an API-only project** ([FoodOrderingApp](https://github.com/72tommy72/FoodOrderingApp)), rebuilt as a full stack app in December 2026: the same API carried forward, with the React client and the rest of the product built around it.

# Food ordering platform

Express + MongoDB API, React + Vite web app. Local development is three commands:

| Command | What it does |
| --- | --- |
| `npm run setup` | Installs both sides, creates `backend/.env` and `frontend/.env` from their examples, starts the database, builds the API and loads the demo data. Safe to run again. |
| `npm run dev` | Starts the API and the web app together. One Ctrl+C stops both. |
| `npm run reset` | Drops the database and loads it again from scratch. |

Ports: web **5201**, API **3101**, MongoDB **27018** (the database container from `docker-compose.yml`).

Demo accounts, password `Demo1234`: `admin@demo.test`, `vendor@demo.test`, `driver@demo.test`, `driver2@demo.test`, `customer@demo.test`.

Requires Node 22 or newer. Docker Desktop is used for the database; without Docker, `setup` skips the container and uses `DATABASE_URL` from `backend/.env`.

Deployment: see `backend/api/[...path].ts`, the entry Vercel runs the API through.
