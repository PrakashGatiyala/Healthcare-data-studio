import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import Dashboard from "./pages/Dashboard";
import SilverLayer from "./pages/SilverLayer";
import GoldLayer from "./pages/GoldLayer";
import DataLineage from "./pages/DataLineage";
import { useEffect } from "react";
import { useApp } from "./context/AppContext";

function LegacyAgent() {
  const { openAgent } = useApp();
  useEffect(() => {
    openAgent();
  }, []);
  return <Navigate to="/gold" replace />;
}
export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="silver" element={<SilverLayer />} />
        <Route path="gold" element={<GoldLayer />} />
        <Route path="lineage" element={<DataLineage />} />
        <Route path="agent" element={<LegacyAgent />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
