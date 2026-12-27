// copy:copiers:{leader} = [followers whose agent copies them], the public "N copiers" count on a caller. Kept in step when a follower's
// autocopy settings change; one list per leader, so this reads and rewrites only the leaders that changed.
//
// A list that can't be read is left as it is (2026-12-27): it used to count as empty, so one bad read replaced everyone a leader had with
// this one follower. A bookkeeping miss never blocks the settings save itself: the caller logs it, and that follower's next save fixes it.
import { readSeriesStrict } from "./strictRead.mjs";

export async function applyCopiersDiff(env, follower, added, removed) {
  const KV = env.NEXUS_AGENT || env.LAB_STORE, f = String(follower).toLowerCase();
  const upd = async (leader, add) => {
    const key = `copy:copiers:${leader}`;
    const set = new Set((await readSeriesStrict(KV, key)).map((x) => String(x).toLowerCase()));
    if (add) set.add(f); else set.delete(f);
    await KV.put(key, JSON.stringify([...set]));
  };
  const all = await Promise.allSettled([...added.map((l) => upd(l, true)), ...removed.map((l) => upd(l, false))]);
  const failed = all.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
}
