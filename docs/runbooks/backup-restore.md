# Backups: how to make one, check it, and put it back

Everything people make on Nexus (calls, notes, profiles, follows), the paper trade records and the recorded market history
live in Cloudflare KV. **KV has no undo.** Nothing backs it up by itself: a backup exists only when you run this.
We use no D1 database and no R2 bucket. The lock (`NexusLock`) holds only seconds-long leases, so it needs no backup.

| Store | Holds | If lost |
|---|---|---|
| `LAB_STORE` | calls, notes, profiles, comments, the paper trade ledger, history archive, PRO subscriptions, signatures | can't be rebuilt |
| `NEXUS_AGENT` | agent settings and state, recorded hourly market history, funnel counts | mostly can't be rebuilt |
| `CARRY` | the carry sleeve's paper record | can't be rebuilt |
| Supabase `agent_trades` | live agent trades | see the last section |

## One-time setup

1. Cloudflare dashboard → My Profile → API Tokens → Create Custom Token. Permission: **Account → Workers KV Storage → Read**.
   Name it `nexus-kv-backup`. Read is enough to back up, and it can't break anything.
2. Copy your Account ID (Workers & Pages, right-hand side).
3. Make a long passphrase and save it in your password manager. **Lose it and the backups can never be opened.**

## Make a backup (weekly, and before any risky change)

PowerShell, in the nexus folder:

```powershell
$env:CF_ACCOUNT_ID = "your account id"
$env:CF_KV_TOKEN = Read-Host "KV token"
$env:BACKUP_PASSPHRASE = Read-Host "Passphrase"
node tools/backup/kvBackup.mjs backup
```

Each store ends with a line starting `SAVED`. Files land in `nexus-backups` in your user folder, encrypted. Copy them to one
place that isn't this computer. If it says `FAILED`, no file was kept: run it again.

**Delete backups older than 30 days.** The privacy page promises deleted data is gone within 30 days, and an old backup still has it.

Not in the file, on purpose: trading keys, one-time codes, orders in flight, and caches that rebuild themselves. After a full
restore, people going live register their trading key again.

## Check a file

```powershell
node tools/backup/kvBackup.mjs verify "C:\path\to\LAB_STORE-2026-12-24T0400Z.nxbk"
```

`WHOLE` = good. Anything else = don't rely on it.

## Practise a restore (do this once now, then every few months)

A backup you have never restored is a guess. This one can't touch the live store.

1. Make a second token with **Workers KV Storage → Edit**, and set it as `CF_KV_TOKEN`.
2. `npx wrangler kv namespace create restore-drill` and copy the id it prints.
3. `node tools/backup/kvBackup.mjs restore "<file>" --to <that id> --apply CARRY` (use the `CARRY` file: it is the small one).
4. Run it again without `--apply`. It should say `missing there: 0`.
5. Delete the `restore-drill` namespace and the Edit token.

## Restore for real

1. **Look first.** This writes nothing: `node tools/backup/kvBackup.mjs restore "<file>"`. Add `--prefix lab:` for one kind of key, and
   prefer that: a whole-store restore also brings back what people deleted on purpose since the backup (an unlinked Telegram, an
   unfollow, a stopped agent's settings; it can't trade live, its key isn't in the file).
2. Take a fresh backup of how things are now, even if they're broken.
3. If `NEXUS_AGENT` is involved, pause live entries on `/ops/revenue` first.
4. Write with an Edit token: add `--apply LAB_STORE` (the store's own name). It puts back **only what is missing**.
5. A key that is there but wrong needs `--overwrite` with a narrow `--prefix`, such as `--prefix lab:0xabc…`. Everything saved under
   that prefix since the backup is lost. Never do this to `agent:state:` while that agent has a position open.
6. Run the look again (`missing there: 0`), open the app, then delete the Edit token.

Anyone who asked for their data to be deleted after the backup was made: delete it again.

## Someone asks for their data to be deleted

They email the address on the privacy page and prove the wallet with a signature. Then
`node tools/backup/kvBackup.mjs find 0xtheirwallet` lists the keys named after it. Published calls stay, as the page says.

## Supabase

`agent-trades-reason.sql` (this folder): an optional look at, and fix for, the close reasons the table accepts.

`agent_trades` is outside this tool. Check your plan in Supabase → Database → Backups (the free plan has none). If there is none,
Table Editor → `agent_trades` → Export to CSV, on the same day as the KV backup.
