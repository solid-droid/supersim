import {
  Camera,
  Cpu,
  Droplets,
  Monitor,
  Palette,
  Search,
  Settings as SettingsIcon,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { Running } from "../../../boot.ts";
import {
  ButtonControl,
  ColorControl,
  GraphicsControl,
  SelectControl,
  SliderControl,
  TierControl,
  ToggleControl,
} from "./components/setting-controls.tsx";
import settingsConfigRaw from "./config/settings.json";
import "./settings.css";
import type { SettingItem, SettingsConfig, SettingsTab } from "./types.ts";

const settingsConfig = settingsConfigRaw as SettingsConfig;

const ICON_MAP: Record<string, LucideIcon> = {
  Monitor,
  Sun,
  Palette,
  Droplets,
  Camera,
  Cpu,
  Settings: SettingsIcon,
};

export interface SettingsWorkspaceProps {
  readonly running: Running;
  onClose(): void;
}

export function SettingsWorkspace({ running, onClose }: SettingsWorkspaceProps) {
  const [activeTabId, setActiveTabId] = useState<string>(() => settingsConfig.tabs[0]?.id ?? "graphics");
  const [search, setSearch] = useState("");

  // Close on Escape key
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const activeTab: SettingsTab | undefined = settingsConfig.tabs.find((t) => t.id === activeTabId) ?? settingsConfig.tabs[0];

  const searchWords = search.toLowerCase().trim().split(/\s+/).filter(Boolean);

  const filterItem = (item: SettingItem): boolean => {
    if (searchWords.length === 0) return true;
    const text = `${item.label} ${item.description ?? ""} ${item.id} ${item.configKey ?? ""}`.toLowerCase();
    return searchWords.every((w) => text.includes(w));
  };

  const renderControl = (item: SettingItem) => {
    switch (item.type) {
      case "tier":
        return <TierControl key={item.id} running={running} item={item} />;
      case "graphics-chip":
        return <GraphicsControl key={item.id} running={running} item={item} />;
      case "toggle":
        return <ToggleControl key={item.id} running={running} item={item} />;
      case "slider":
        return <SliderControl key={item.id} running={running} item={item} />;
      case "select":
        return <SelectControl key={item.id} running={running} item={item} />;
      case "color":
        return <ColorControl key={item.id} running={running} item={item} />;
      case "button":
        return <ButtonControl key={item.id} running={running} item={item} />;
      default:
        return null;
    }
  };

  return (
    <div className="settings-workspace">
      {/* 1. Header */}
      <header className="settings-header">
        <div className="settings-header__title-box">
          <div className="settings-header__icon">
            <SettingsIcon size={18} />
          </div>
          <div>
            <h1 className="settings-header__title">Settings</h1>
            <p className="settings-header__subtitle">Configure system, world, graphics and engine preferences</p>
          </div>
        </div>

        {/* Search */}
        <div className="settings-header__search-wrap">
          <Search size={14} className="settings-header__search-icon" />
          <input
            type="search"
            className="settings-header__search-input"
            placeholder="Search settings..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {/* Close Button */}
        <div className="settings-header__actions">
          <button type="button" className="settings-close-btn" onClick={onClose} title="Back to World (Esc)">
            <X size={15} />
            <span>Close</span>
          </button>
        </div>
      </header>

      {/* 2. Body: Tabs Sidebar + Content */}
      <div className="settings-body">
        {/* Left Sidebar Tabs (hidden if searching) */}
        {!search && (
          <nav className="settings-sidebar" aria-label="Settings categories">
            {settingsConfig.tabs.map((tab) => {
              const Icon = ICON_MAP[tab.icon] ?? SettingsIcon;
              const isActive = tab.id === activeTab?.id;

              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`settings-tab-btn${isActive ? " settings-tab-btn--active" : ""}`}
                  onClick={() => setActiveTabId(tab.id)}
                >
                  <span className="settings-tab-btn__icon">
                    <Icon size={16} />
                  </span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        {/* Right Content Area */}
        <main className="settings-content">
          {search ? (
            // Search Results Mode
            <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
              <div className="settings-content__tab-header">
                <h2 className="settings-content__tab-title">Search Results</h2>
                <p className="settings-content__tab-desc">Settings matching &ldquo;{search}&rdquo;</p>
              </div>

              {settingsConfig.tabs.flatMap((tab) =>
                tab.sections.map((sec) => {
                  const matchingItems = sec.items.filter(filterItem);
                  if (matchingItems.length === 0) return null;

                  return (
                    <div key={`${tab.id}-${sec.title}`} className="settings-section">
                      <div className="settings-section__head">
                        <h3 className="settings-section__title">
                          {tab.label} &rsaquo; {sec.title}
                        </h3>
                      </div>
                      <div className="settings-grid settings-grid--2-col">
                        {matchingItems.map(renderControl)}
                      </div>
                    </div>
                  );
                }),
              )}
            </div>
          ) : (
            // Normal Tab Mode
            activeTab && (
              <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
                <div className="settings-content__tab-header">
                  <h2 className="settings-content__tab-title">{activeTab.label}</h2>
                  <p className="settings-content__tab-desc">{activeTab.description}</p>
                </div>

                {activeTab.sections.map((section) => {
                  const colsClass =
                    section.columns === 1
                      ? "settings-grid--1-col"
                      : section.columns === 3
                        ? "settings-grid--3-col"
                        : "settings-grid--2-col";

                  return (
                    <section key={section.title} className="settings-section">
                      <div className="settings-section__head">
                        <h3 className="settings-section__title">{section.title}</h3>
                        {section.description && <p className="settings-section__desc">{section.description}</p>}
                      </div>

                      <div className={`settings-grid ${colsClass}`}>
                        {section.items.map(renderControl)}
                      </div>
                    </section>
                  );
                })}
              </div>
            )
          )}
        </main>
      </div>
    </div>
  );
}
