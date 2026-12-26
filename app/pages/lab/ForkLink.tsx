// The Lab's side of a fork link, /lab?tab=agent&fork=<strategy>&… (app/utils/forkAgent.ts). With a wallet connected the picks go
// to the agent and the link leaves the URL; without one it stays, and this line says so. Loaded only for such a link.
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { L as C } from "@/config/theme";
import { forkLinkName, loadForkLink } from "@/utils/forkAgent";

export default function ForkLink({ search, connected }: { search: string; connected: boolean }) {
  const navigate = useNavigate();
  const name = forkLinkName(search);
  useEffect(() => { if (connected && name) loadForkLink(search, navigate); }, [search, connected, name, navigate]);
  if (connected && name) return null;
  return (
    <div role="status" style={{ marginBottom: 12, padding: "10px 12px", border: `1px solid ${C.border}`, borderRadius: 8, fontFamily: "var(--nx-font-ui)", fontSize: 13, lineHeight: 1.5, color: C.text.fog }}>
      {name ? `Connect a wallet to run your version of ${name} on paper. This link keeps your picks.` : "This fork can’t be run: its strategy is stopped, or its settings are out of range. Pick it again on Proof."}
    </div>
  );
}
