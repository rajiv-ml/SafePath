import { Navigate, useLocation } from "react-router-dom";

export default function MapPage() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: "/dashboard", search }} replace />;
}
