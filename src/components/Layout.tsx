import { Check, LoaderCircle, X } from "lucide-react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { useApp } from "../context/AppContext";
import Sidebar, { navigation } from "./Sidebar";
import Header from "./Header";

export default function Layout() {
  const { state, busy, error, notice, dismiss } = useApp();
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  const done = [state.bronze, state.silver, state.gold, state.gold, false];
  return (
    <>
      <a className="skiplink" href="#page-content">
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
              return index === 4 && !state.gold ? (
                <span
                  key={item.path}
                  className="step locked"
                  aria-disabled="true"
                  title="Publish Gold first"
                >
                  {body}
                </span>
              ) : (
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
          <div id="page-content" tabIndex={-1}>
            <Outlet />
          </div>
          <div className="footer">
            Frontend POC · Synthetic connectors only · Source data stays in
            browser memory and clears on refresh. Processing, matching and
            privacy rules are demonstrations; analytical counts are calculated
            locally. No database or LLM connection.
          </div>
        </div>
      </main>
    </>
  );
}
