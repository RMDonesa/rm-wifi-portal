# RM Wifi Portal

A modern captive portal for **MikroTik hotspots** with **JuanFi coin vendos**: PisoWiFi coin-op login, vouchers, pause/resume and e-wallet top-ups. It's built to load fast and work on old phones and in captive-portal pop-up windows.

<p align="center"><img src="docs/screenshot-login.png" width="320" alt="RM Wifi Portal login screen"></p>

## Features

- **Insert coin** flow for JuanFi NodeMCU/ESP32 vendos (single or multi-vendo, matched by hotspot address or VLAN)
- **Free trial**, voucher login, and MAC-as-voucher mode
- **Pause and resume**: the voucher is remembered on the phone, so users can resume with their remaining time
- **E-wallet (GCash) voucher purchase** through a WiFree node
- **Scrolling announcement bar** and **Messenger "Need help?" button**, both set in `setting.json`
- **Optional Telegram alerts** for coin drops and user logins
- **Older-device support**: ES5-only JavaScript, no build step, light mode for low-RAM phones; works in captive-portal WebViews
- CHAP login (`md5.js`) and the RFC 8908 captive portal API (`api.json`)

## Install

1. **Configure:** copy `portal/setting.example.json` to `portal/setting.json` and fill in your brand name, vendo IP(s), Messenger page ID and other options. Leave a field empty to turn that feature off.
2. **Upload:** copy everything in `portal/` to a folder on the router, e.g. `hotspot-rm`. In Winbox, open **Files** and drag the files in, or use `./scripts/push.sh` (see below).
3. **Activate:** point your hotspot server profile at that folder:
   ```
   /ip hotspot profile set [find name=hsprof1] html-directory=hotspot-rm
   ```
   Make sure `login-by` includes `http-chap` (and `trial` if you offer a free trial).
4. **Test** on a phone: forget the Wi-Fi network first, because phones cache captive portals.

### `setting.json` keys

| Key | What it does |
|---|---|
| `brand_name` | Name used in the Messenger help message |
| `announcement` | Text in the scrolling NOTICE bar |
| `messenger_page_id` | Facebook Page ID for the help button (empty = hidden) |
| `single_vendo_ip` / `multi_vendo_ip` | Your JuanFi vendo address(es) |
| `multi_vendo_option` | `1` = match by hotspot address, `2` = match by interface/VLAN |
| `enable_*` | Turn insert-coin, pause, member login, rates, GCash and Telegram on or off |
| `gcash_node_ip` / `gcash_portal_key` | WiFree e-wallet node settings |
| `telegram_*` | Bot token and chat IDs for alerts |

## Development

```bash
python3 scripts/preview.py          # http://localhost:8080 — renders MikroTik $(variables) locally
cp router.env.example router.env    # set ROUTER_SSH and ROUTER_DIR
./scripts/pull.sh                   # download the router's portal folder into portal/
./scripts/push.sh                   # dry run: files changed vs git
./scripts/push.sh --apply           # upload them (backs up the router's copies first)
./scripts/push.sh --apply setting.json   # upload your git-ignored settings file
```

Add query parameters to the preview URL to test page states, e.g. `/login?error=invalid+password` or `/status?session-time-left=2m`. The preview only imitates the router's renderer, so always confirm on a real phone.

`router.env`, `portal/setting.json` and `.raw/` (router backups) are git-ignored, so your router address, vendo IPs and tokens stay on your machine.

> **Security note:** the portal reads `setting.json` in the browser *before* login, so anyone on your Wi-Fi can open `/setting.json` and see what's in it, including a Telegram bot token. Use a dedicated bot that only sends alerts, and don't reuse that token anywhere else.

## Credits

Based on the captive portal template of [JuanFi](https://github.com/ivanalayan15/JuanFi) by Ivan Alayan and contributors, since largely rewritten. See [NOTICE](NOTICE) for third-party licenses.

## License

[MIT](LICENSE) © 2026 Rey Maurice Donesa · [rmdonesa.com](https://rmdonesa.com/automation/)

Need a PisoWiFi or MikroTik setup in General Santos / SOCCSKSARGEN? Message [RM Digital GSC](https://www.facebook.com/RMDigitalGSC/).

---

Maintained by Rey Maurice Donesa: Systems, Network, IoT & Solar Automation in General Santos City (https://rmdonesa.com/services/mikrotik-network/).
