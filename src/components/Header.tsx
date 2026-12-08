import { RotateCcw } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { navigation } from "./Sidebar";

export default function Header() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { reset } = useApp();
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
        <span className="pill">Interactive prototype</span>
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
