import { motion } from "framer-motion";
import {
  CircleDot,
  History,
  Layers,
  LayoutDashboard,
  RectangleHorizontal,
  Settings,
  SlidersHorizontal,
} from "lucide-react";

const NAV_ITEMS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "pool", label: "Memory Map", icon: RectangleHorizontal },
  { id: "free-list", label: "Free List", icon: CircleDot },
  { id: "allocated-list", label: "Allocated", icon: Layers },
  { id: "operations", label: "Operations", icon: SlidersHorizontal },
  { id: "history", label: "History", icon: History },
];

export default function Sidebar({ activeView, onNavigate }) {
  return (
    <aside className="rail" aria-label="Primary navigation">
      <button
        type="button"
        className="rail-logo"
        onClick={() => onNavigate("overview")}
        title="MemPool Overview"
        aria-label="MemPool Overview"
      >
        <span className="logo-mark" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </button>

      <nav className="rail-nav">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`rail-btn ${active ? "active" : ""}`}
              onClick={() => onNavigate(item.id)}
              title={item.label}
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              data-tooltip={item.label}
            >
              {active && (
                <motion.span
                  layoutId="rail-active-pill"
                  className="rail-active-bg"
                  transition={{ type: "spring", stiffness: 460, damping: 32 }}
                />
              )}
              <Icon size={20} strokeWidth={active ? 2.15 : 1.8} />
              <span className="rail-mobile-label">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="rail-footer">
        <button
          type="button"
          className={`rail-btn ${activeView === "settings" ? "active" : ""}`}
          onClick={() => onNavigate("settings")}
          title="Configuration & Engine"
          aria-label="Configuration & Engine"
          aria-current={activeView === "settings" ? "page" : undefined}
          data-tooltip="Settings"
        >
          {activeView === "settings" && (
            <motion.span
              layoutId="rail-active-pill"
              className="rail-active-bg"
              transition={{ type: "spring", stiffness: 460, damping: 32 }}
            />
          )}
          <Settings size={20} strokeWidth={activeView === "settings" ? 2.15 : 1.8} />
          <span className="rail-mobile-label">Settings</span>
        </button>
      </div>
    </aside>
  );
}
