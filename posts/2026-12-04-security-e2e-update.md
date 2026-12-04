---
title: "Update: end-to-end encrypted chats, safer accounts and faster everything"
date: 2026-12-04
tag: Update
icon: shield
color: green
summary: Chats are now end-to-end encrypted, the website checks risky actions to stop bots and stolen logins, and both the bot and the site got bug fixes and speed-ups.
---
A big behind-the-scenes update. Here's what changed.

## End-to-end encrypted chats

:news_chat: **Messages** are now end-to-end encrypted. Only you and the person you're chatting with can read them, not even us.

- Every chat shows whether it's end-to-end encrypted, with a lock icon.
- Your key is saved in your account, so there's no PIN to remember and no new-device prompt.
- Your key changes every 12 hours. Old keys are kept, so older messages still unlock.
- Changing your key needs a fresh login, to keep it safe.
- The chat filter still works: encrypted messages are checked on the reader's side, and reports clearly mark text that came from the reporter.

## Site security

:shield: The website now works out how risky a sensitive action is, like deleting your account, changing a security setting, claiming rewards or sending lots of messages. Most people never notice. When something looks off, you may be asked to:

- solve a quick **captcha** (Cloudflare Turnstile),
- **log in again**, or
- **wait a little** before trying again.

Every check happens on our servers. Owners can see flagged activity and sign out a login that looks stolen. See the [privacy policy](privacy.html) for exactly what's used.

Also new:

- **Two-step verification** for staff on the admin panel
- Stricter filters for messages and trade ads: hidden links and look-alike letters are caught
- Tighter database rules on every table

## Bug fixes and speed

- :gear: **Website**: faster page loads, smarter script caching, and the captcha now finishes much quicker
- :gear: **Bot**: faster commands and lots of small bug fixes
- Fixed a trick that could let someone jump the queue
- Staff rank tags on profiles, plus new ban, report and block icons

-# Found a bug? Tell us in the support server.
