import {
  Activity,
  Bot,
  Database,
  GitBranch,
  Layers,
  ShieldCheck,
  LockKeyhole,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { useApp } from "../context/AppContext";

export const navigation = [
  { path: "/", label: "Dashboard", short: "Bronze", icon: Database },
  {
    path: "/silver",
    label: "Silver processing",
    short: "Silver",
    icon: Layers,
  },
  {
    path: "/gold",
    label: "Gold publication",
    short: "Gold",
    icon: ShieldCheck,
  },
  {
    path: "/lineage",
    label: "Data lineage",
    short: "Lineage",
    icon: GitBranch,
  },
  { path: "/agent", label: "Agent Studio", short: "Agent", icon: Bot },
];

export default function Sidebar() {
  const { state } = useApp();
  return (
    <aside>
      <div className="brand">
        <div className="logo">
          <Activity size={25} />
        </div>
        <div>
          <b>HealthData Studio</b>
          <small>Healthcare intelligence</small>
        </div>
      </div>
      <div className="navlabel">WORKSPACE</div>
      <nav id="navs" aria-label="Workspace">
        {navigation.map(({ path, label, icon: Icon }) =>
          path === "/agent" && !state.gold ? (
            <span
              key={path}
              className="nav locked"
              aria-disabled="true"
              title="Publish Gold to enable Agent Studio"
            >
              <Icon size={19} />
              <span>{label}</span>
              <LockKeyhole size={13} />
            </span>
          ) : (
            <NavLink
              key={path}
              to={path}
              end={path === "/"}
              className={({ isActive }) => `nav ${isActive ? "active" : ""}`}
            >
              <Icon size={19} />
              <span>{label}</span>
            </NavLink>
          ),
        )}
      </nav>
      <div className="asidefoot">
        POC 03 · Demonstration workspace
        <br />
        Synthetic data only
      </div>
    </aside>
  );
}
