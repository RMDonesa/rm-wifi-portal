# rm-wifi-portal: notes for AI assistants

This repo is PUBLIC. Never commit router addresses, vendo IPs, tokens, customer data or personal emails.
`router.env`, `portal/setting.json` and `.raw/` are git-ignored and hold the real values: read them only when needed and never paste their contents into commits or chat.

- Portal files live in `portal/`; they're MikroTik hotspot templates (`$(var)`, `$(if ...)`) plus ES5-only JS for old phones and captive WebViews. No ES6+ syntax.
- Keep the `$(if chap-id)` block and hidden `sendin` form (CHAP login) in login.html.
- New settings go in `setting.json` AND `setting.example.json` (with safe example values), and get documented in README.
- After changing a JS/CSS file, bump its `?v=` cache-busting query in the HTML pages.
- Workflow: edit → `python3 scripts/preview.py` → commit → `./scripts/push.sh` (dry run) → `./scripts/push.sh --apply` (LIVE: ask Rey first) → test on a phone.
- Rollback: push.sh prints `./scripts/push.sh --apply --from .raw/pre-push-<ts> <files>`.
