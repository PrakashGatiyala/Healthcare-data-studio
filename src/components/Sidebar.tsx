import {
  Activity,
  Database,
  GitBranch,
  Layers,
  ShieldCheck,
} from "lucide-react";
import { NavLink } from "react-router-dom";

export const navigation = [
  { path: "/", label: "Sources & ingestion", short: "Bronze", icon: Database },
  {
    path: "/silver",
    label: "Master data",
    short: "Silver",
    icon: Layers,
  },
  {
    path: "/gold",
    label: "Data products",
    short: "Gold",
    icon: ShieldCheck,
  },
  {
    path: "/lineage",
    label: "Data lineage",
    short: "Lineage",
    icon: GitBranch,
  },
];

export default function Sidebar() {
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
        {navigation.map(({ path, label, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            end={path === "/"}
            className={({ isActive }) => `nav ${isActive ? "active" : ""}`}
          >
            <Icon size={19} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="asidefoot">
        Data modeling → trusted answers
        <br />
        Synthetic data only
      </div>
    </aside>
  );
}
