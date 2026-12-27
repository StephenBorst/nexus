// One Telegram message, and what became of it. Telegram answers a refusal with an HTTP status, not a throw, so a caller that only
// catches never knew a message was lost. Busy (429), down (5xx) and no answer are worth another try; anything else (the chat blocked the
// bot, or is gone) is final. No answer can also mean it arrived: a retry may then say it twice, which beats never. The bot's token
// is part of the address, so an error's own text is never returned or logged.
const TIMEOUT_MS = 8000, WAIT_MAX_MS = 5000;

/** @returns {Promise<{ ok: true } | { ok: false, retry: boolean, why: string }>} */
export async function sendTelegramText(token, chatId, text, { tries = 1, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let last = { ok: false, retry: true, why: "not sent" };
  for (let i = 0; i < tries; i++) {
    let wait = 1000 * 2 ** i;
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return { ok: true };
      const retry = res.status === 429 || res.status >= 500;
      last = { ok: false, retry, why: `HTTP ${res.status}` };
      if (!retry) return last;
      const after = Number((await res.json().catch(() => null))?.parameters?.retry_after) * 1000;
      if (after > WAIT_MAX_MS) return last; // told to stay away longer than a run should wait: the next run asks again
      if (after > 0) wait = after;
    } catch { last = { ok: false, retry: true, why: "no answer" }; }
    if (i < tries - 1) await sleep(wait);
  }
  return last;
}
