# Check a real Orderly account before the first real order

One command. It reads and prints. It switches nothing on, places no order and saves nothing.

## 1. Run it

In PowerShell, inside the `nexus` folder:

```
node tools/live-check.mjs 0xYOURWALLET
```

First it prints what Orderly itself says about your trading key: what it may do (it should be **read, trading** and nothing
else) and until when. That part needs no sign-in.

## 2. Add the balance

It then asks for your session. This is the 24-hour pass the Lab already keeps in your browser. To copy it:

1. Open the Lab, connect the wallet, and do any agent action on the Agent tab so it asks you to sign once (saving on Paper is fine).
2. Press **F12**, open **Console**, paste the line the script shows you, and press Enter. The session is now on your clipboard.
3. Go back to PowerShell, paste, press Enter. Nothing shows while you paste. That is on purpose.

**Never paste a session into a chat, an email or a file.** For 24 hours it can manage your agent. It can't withdraw, and it can't
go live without a new signature. To cancel it early: Settings → **End all trading sessions**.

## 3. Read the answer

| Word | Means |
|---|---|
| `PASS` | Fine. |
| `WARN` | It works, but read the line. |
| `BLOCK` | Going live would be refused. The line says what to fix. |

`READY` at the end = nothing blocks. With no agent saved yet, it checks a $10 BTC trade at 2×.

Two things to look at the first time, because they were only ever tested against a stand-in Orderly:

- the line **Orderly's own words** says `read,trading`, a status and a date;
- the balance line shows the same free collateral as your Portfolio page.

## 4. The last block: an order that never existed

The script also has our server ask Orderly for one order nobody ever placed, and prints Orderly's answer word for word. The agent
relies on that answer: when a reply gets lost, it asks "did my order arrive?" before it does anything else.

| Word | Means |
|---|---|
| `OK` | The agent understands Orderly's answer. |
| `AGAIN` | Orderly was busy or silent. Run it again in a minute. |
| `LOOK` | Orderly words it another way than its documentation. The agent is still safe, only slower. Send the lines. |

It never changes `READY` or `NOT READY`.

If anything above looks wrong, stop and send the printed lines (they hold no secret, but they do show your balance).
