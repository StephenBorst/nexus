// /xray → /analyze, keeping ?address= and friends.
import { Navigate, useLocation } from "react-router-dom";

export default function XrayAlias() {
  const { search, hash } = useLocation();
  return <Navigate to={`/analyze${search}${hash}`} replace />;
}
