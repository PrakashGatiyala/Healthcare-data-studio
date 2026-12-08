import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import Dashboard from "./pages/Dashboard";
import SilverLayer from "./pages/SilverLayer";
import GoldLayer from "./pages/GoldLayer";
import DataLineage from "./pages/DataLineage";
import AgentStudio from "./pages/AgentStudio";
import { useApp } from "./context/AppContext";

export default function App() {
  const { state } = useApp();
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="silver" element={<SilverLayer />} />
        <Route path="gold" element={<GoldLayer />} />
        <Route path="lineage" element={<DataLineage />} />
        <Route
          path="agent"
          element={
            state.gold ? <AgentStudio /> : <Navigate to="/gold" replace />
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
