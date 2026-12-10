import { RotateCcw, Compass, Workflow } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { navigation } from "./Sidebar";

export default function Header() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { reset, state, setGuided, openInspector } = useApp();
  return (
    <header>
      <div className="breadcrumb">
        Workspace /{" "}
        <strong>
          {navigation.find((item) => item.path === pathname)?.label ||
            "Dashboard"}
        </strong>
      </div>
      <div className="headeractions">
        <button
          className="textbtn header-design"
          onClick={() => openInspector("architecture", "production")}
        >
          <Workflow size={15} /> Architecture
        </button>
        <button
          className="btn secondary small"
          onClick={() => {
            setGuided(!state.guided);
            if (!state.guided) navigate("/");
          }}
        >
          <Compass size={14} />
          {state.guided ? "End walkthrough" : "Guided walkthrough"}
        </button>
        <button
          className="btn secondary"
          onClick={() => {
            reset();
            navigate("/");
          }}
        >
          <RotateCcw size={14} />
          Reset demo
        </button>
      </div>
    </header>
  );
}
