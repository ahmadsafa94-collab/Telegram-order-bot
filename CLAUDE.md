# Notes for Claude

The map of this bot (section B) and of the support chatbot it works with lives in
`ahmadsafa94-collab/Medic-ChatBot` (index `MAP.md`, one file per section under `map/`, e.g. `map/B-shop-bot.md`; open only the section you need). Read it first; the owner refers to parts by their IDs
(B1–B9). When you change a part of this bot, update its B entry in that file too.

- Changes to this repo go on their own branch and reach `main` once the affected tests pass. Auto-merge (owner, 8 Nov 2026): merge and deploy automatically, no need to wait for "merge it". Release order (owner, 24 Nov 2026): review (for orders/money/deliveries/customer data) → the affected tests → merge and deploy → the full suite `bash tests/run_all.sh` after the deploy, fixing forward; see Medic-ChatBot CLAUDE.md.
- Railway: project "Order Bot", service "Telegram-order-bot" (IDs in Medic-ChatBot's CLAUDE.md).
