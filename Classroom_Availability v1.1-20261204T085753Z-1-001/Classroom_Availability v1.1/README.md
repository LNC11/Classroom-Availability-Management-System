# Campus Portal – Classroom Availability

Login system + classroom availability checker + Groq chatbot, backed by SQLite.
Needs Python 3.8+ only (no packages to install).

## Project structure

    Classroom_Availability/
    ├── run.py                  one-command launcher (python run.py)
    ├── backend/                server side (Python + SQLite)
    │   ├── server.py           web server + JSON API
    │   ├── chatbot.py          Groq chatbot (rules, prompt, API call)
    │   ├── db.py               database connection, password hashing
    │   ├── setup_db.py         creates tables + sample data
    │   ├── database/
    │   │   ├── schema.sql      table design (users, rooms, bookings, sessions)
    │   │   └── campus.db       SQLite database (auto-created)
    │   ├── .env                your Groq API key (never share)
    │   └── .env.example
    └── frontend/               what the browser shows
        ├── login-system.html
        ├── student.html
        ├── professor-admin.html
        ├── css/   (login, classroom, chatbot)
        └── js/    (auth, common, login, student, professor, chatbot)

The backend serves the `frontend/` folder and the API from the same address,
so no extra setup is needed.

## Run

    python run.py
    (or: cd backend && python server.py)

Open http://localhost:8000

First run creates `backend/database/campus.db` with sample data.
`cd backend && python setup_db.py --reset` recreates it from scratch.

## Demo accounts
| Role      | Username  | Password   |
|-----------|-----------|------------|
| Student   | 2024-0001 | student123 |
| Student   | 2024-0002 | student123 |
| Professor | prof.cruz | prof123    |
| Admin     | admin     | admin123   |

## API (backend)
| Method | URL                  | Who              |
|--------|----------------------|------------------|
| POST   | /api/login           | anyone           |
| POST   | /api/logout          | signed in        |
| GET    | /api/me              | signed in        |
| GET    | /api/rooms           | signed in        |
| GET    | /api/bookings?date=  | signed in        |
| POST   | /api/bookings        | students         |
| DELETE | /api/bookings/:id    | owner or admin   |
| POST   | /api/chat            | signed in        |
| DELETE | /api/chat            | signed in        |

## Chatbot (Groq)
1. Get a free key at https://console.groq.com/keys
2. Open `backend/.env`, set `GROQ_API_KEY=` to your key, save.
3. Restart the server. The console prints `Chatbot is ON`.
4. Sign in and click the round chat button at the bottom-right.

The bot only answers about classroom availability and using this website
(see `backend/chatbot.py`: `SYSTEM_RULES` and `REFUSAL`).
