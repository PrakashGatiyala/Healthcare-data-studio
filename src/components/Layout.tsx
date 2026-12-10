import { Check, LoaderCircle, X } from "lucide-react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { useApp } from "../context/AppContext";
import Sidebar, { navigation } from "./Sidebar";
import Header from "./Header";
import FloatingAgent from "./FloatingAgent";
import DesignInspector from "./DesignInspector";
import GuidedWalkthrough from "./GuidedWalkthrough";

export default function Layout() {
  const { state, busy, error, notice, dismiss } = useApp();
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  const done = [state.bronze, state.silver, state.gold, state.gold];
  return (
    <>
      <a
        className="skiplink"
        href="#page-content"
        onClick={(event) => {
          event.preventDefault();
          const target = document.getElementById("page-content");
          target?.focus();
          target?.scrollIntoView({ block: "start" });
        }}
      >
        Skip to content
      </a>
      <Sidebar />
      <main>
        <Header />
        <div className="content">
          <nav className="steps" aria-label="Data workflow">
            {navigation.map((item, index) => {
              const body = (
                <>
                  <span className="num">
                    {done[index] ? <Check size={14} /> : index + 1}
                  </span>
                  {item.short}
                </>
              );
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={index === 0}
                  className={({ isActive }) =>
                    `step ${isActive ? "active" : ""} ${done[index] ? "done" : ""}`
                  }
                >
                  {body}
                </NavLink>
              );
            })}
          </nav>
          {busy && (
            <div className="notice loading" role="status">
              <LoaderCircle size={17} className="spin" />
              {busy}…
            </div>
          )}
          {(error || notice) && (
            <div
              role={error ? "alert" : "status"}
              className={`notice feedback ${error ? "error" : "success"}`}
            >
              <span>{error || notice}</span>
              <button
                className="iconbtn"
                aria-label="Dismiss notification"
                onClick={dismiss}
              >
                <X size={16} />
              </button>
            </div>
          )}
          <GuidedWalkthrough />
          <div id="page-content" tabIndex={-1}>
            <Outlet />
          </div>
          <div className="footer">
            Healthcare demonstration · Synthetic patient, claim, medication and
            enrollment records. Processing stays in your browser and clears on
            refresh. Identity scores and agent responses are simulations;
            analytics are calculated locally.
          </div>
        </div>
      </main>
      <FloatingAgent />
      <DesignInspector />
    </>
  );
}
