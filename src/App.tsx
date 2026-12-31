import { lazy, Suspense, useRef } from "react";
import { ReportTransfer, type ReportSeed } from "./lib/reports";
import { Route, Routes, Navigate } from "react-router-dom";

import Home from "./pages/home";
import MapPage from "./pages/map";

import { LoadingSpinner } from "./components/loading-spinner";

const Dashboard = lazy(() => import("./pages/dashboard-new"));

const PotholeDetection = lazy(() => import("./pages/pothole-detection"));

const Account = lazy(() => import("./pages/account"));

function App() {
  const report = useRef<ReportSeed | null>(null);
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <LoadingSpinner />
        </div>
      }
    >
      <ReportTransfer.Provider value={report}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/account" element={<Account />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/pothole-detection" element={<PotholeDetection />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ReportTransfer.Provider>
    </Suspense>
  );
}

export default App;
