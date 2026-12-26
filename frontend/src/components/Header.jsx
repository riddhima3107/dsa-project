import { motion } from "framer-motion";
import { RotateCcw, Wifi, WifiOff } from "lucide-react";

export default function Header({ connected, busy, engine, onReset }) {
  return (
    <header className="topbar">
      <div className="container topbar-inner">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div className="brand-text">
            <div className="brand-row">
              <h1>MemPool</h1>
              {engine && <span className="engine-pill mono">{engine}</span>}
            </div>
            <p>Custom Fixed-Size Block Memory Allocator</p>
          </div>
        </div>

        <div className="topbar-actions">
          <div className={`status-chip ${connected ? "online" : "offline"}`}>
            <span className="status-dot" />
            {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
            <span>{connected ? "Connected" : "Disconnected"}</span>
          </div>
          <motion.button
            type="button"
            className="btn ghost"
            whileTap={{ scale: 0.98 }}
            onClick={onReset}
            disabled={busy || !connected}
          >
            <RotateCcw size={14} />
            Reset pool
          </motion.button>
        </div>
      </div>
    </header>
  );
}
