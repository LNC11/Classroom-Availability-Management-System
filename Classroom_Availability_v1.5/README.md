# KDL RoomFinder – Classroom Availability System

Login system + classroom availability checker + admin schedule/room management +
Groq chatbot, backed by SQLite. Needs Python 3.8+ only (no packages to install).

## Project structure

    Classroom_Availability/
    ├── run.py                  start everything:  python run.py
    ├── requirements.txt        (no extra packages needed)
    ├── vercel.json             Vercel deployment settings
    ├── api/
    │   └── index.py            Vercel entry point (uses backend/)
    ├── backend/                server side (Python + SQLite)
    │   ├── server.py           web server + JSON API
    │   ├── chatbot.py          Groq chatbot (rules, prompt, API call)
    │   ├── db.py               database connection, password hashing
    │   ├── setup_db.py         creates tables + sample data
    │   ├── .env.example        template for your Groq key (copy to .env)
    │   └── database/
    │       ├── schema.sql      table design (users, rooms, reservations, sessions)
    │       └── campus.db       SQLite database (created automatically if missing)
    └── frontend/               what the browser shows
        ├── index.html          login page
        ├── student.html        student page (view only)
        ├── professor-admin.html  professor / admin page
        ├── css/                login, classroom, chatbot styles
        ├── js/                 auth, common, login, student, professor,
        │                       admin (schedule), admin-rooms (rooms), chatbot
        └── images/             logo.png, favicon.png

The backend serves the `frontend/` folder and the API from the same address,
so no extra setup is needed.

## Run

    python run.py
    (or: cd backend && python server.py)

Open http://localhost:8000

First run creates `backend/database/campus.db` with sample data if it does not exist.
`cd backend && python setup_db.py --reset` recreates it from scratch.

## Demo accounts
| Role      | Username  | Password   |
|-----------|-----------|------------|
| Student   | 2024-0001 | student123 |
| Student   | 2024-0002 | student123 |
| Professor | prof.cruz | prof123    |
| Admin     | admin     | admin123   |

## What each role can do
- **Student:** search rooms by date, time and capacity (view only), use the chatbot.
- **Professor:** also reserve rooms and cancel their own reservations.
- **Admin:** everything above, plus manage the schedule and the rooms (below).

## Admin: manage the schedule
Sign in as `admin`. The **Manage schedule** panel lets you:
- **Add** an entry for any room, date and time, for any name (e.g. "Prof. Reyes", "IT Dept.").
- **Edit** an entry: press *Edit* in the reservations list, change the fields, press *Save changes*.
- **Remove** an entry: press *Remove* in the reservations list.

The server blocks overlapping times in the same room.

## Admin: manage rooms
The **Manage rooms** panel lets you add a room, rename it or change its capacity (*Edit*),
and *Remove* it. A room that still has reservations cannot be removed until those reservations
are removed or moved.

## API (backend)
| Method | URL                  | Who              |
|--------|----------------------|------------------|
| POST   | /api/login           | anyone           |
| POST   | /api/logout          | signed in        |
| GET    | /api/me              | signed in        |
| GET    | /api/rooms           | signed in        |
| POST   | /api/rooms           | admin only       |
| PUT    | /api/rooms/:id       | admin only       |
| DELETE | /api/rooms/:id       | admin only (room must have no reservations) |
| GET    | /api/reservations?date=  | signed in        |
| POST   | /api/reservations        | professors, admin (admin may set `reserved_by`) |
| PUT    | /api/reservations/:id    | admin only       |
| DELETE | /api/reservations/:id    | owner or admin   |
| POST   | /api/chat            | signed in        |
| DELETE | /api/chat            | signed in        |

## Chatbot (Groq)
1. Get a free key at https://console.groq.com/keys
2. Copy `backend/.env.example` to `backend/.env` and set `GROQ_API_KEY=` to your key.
3. Restart the server. The console prints `Chatbot is ON`.
4. Sign in and click the round chat button at the bottom-right.

The bot only answers about classroom availability and using this website
(see `backend/chatbot.py`: `SYSTEM_RULES` and `REFUSAL`).

## Deploying to Vercel
`vercel.json` serves `frontend/` and sends `/api/*` to `api/index.py`.

**Required: set a secret key, or nobody can stay signed in.**
1. Vercel dashboard -> your project -> Settings -> Environment Variables.
2. Add `SESSION_SECRET` with a long random value (for example 40+ random letters and numbers).
   Never share it. Anyone who knows it could create fake logins.
3. (Optional) add `GROQ_API_KEY` there too to turn the chatbot on.
4. Redeploy (Deployments -> ... -> Redeploy). Environment variables only apply to new deployments.

Logins are signed tokens, so they work on every Vercel instance. Locally you do not need
to set anything: a secret is created once in `backend/database/.session_secret`.

**Data limit:** on Vercel the database lives in temporary storage that is not shared between
instances and is reset now and then. Logins are fine, but reservations and room changes made by
the admin will not reliably last. Use a hosted database if you need permanent data on Vercel.
