// /analyze/<wallet> — a shared wallet link opens the wallet directly by
// redirecting to the canonical ?address= URL the page already reads.
// An invalid address lands on the bare search page instead of a 404.
import { Navigate, useParams } from "react-router-dom";

const isAddress = (s: string) => /^0x[a-fA-F0-9]{40}$/.test(s.trim());

export default function AnalyzeAddressRedirect() {
  const { address } = useParams();
  const a = (address ?? "").trim();
  return isAddress(a)
    ? <Navigate to={`/analyze?address=${a}`} replace />
    : <Navigate to="/analyze" replace />;
}
