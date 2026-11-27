# solved.ac v4 migration (2026-11-27)

Uses the official app-authenticated v4 profile and problem search APIs.
Set SOLVEDAC_CLIENT_ID and SOLVEDAC_CLIENT_SECRET in an ignored local .env.
Never include credentials in source, Git, or school submission files.
The existing baekjoon_id field is currently used as a solved.ac handle.
If these account names differ, confirm the correct mapping before modifying records.
Public profile/recommendation requests were verified using a public test handle.

For local development SOLVEDAC_ENV_FILE may point to the existing local studentsinf .env.
Only the two solved.ac settings are read from that file; other bot settings stay separate.
Student commands require the authorized private guild/channel configuration.
Do not run Enikk 1.0 and 2.0 simultaneously.
