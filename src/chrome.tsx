import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Footer,
  Header,
  Link,
  Text,
  ToggleIcon,
  getThemeMode,
  initThemeMode,
  subscribeThemeMode,
  toggleThemeMode,
} from "@noahwright/design";
import "@noahwright/design/styles.css";
import { gearPath } from "./gear";
import "./chrome.css";

export const HOME_URL = "https://noahwright.dev";

const MARK_PATH = gearPath({ teeth: 10, module: 2, tipRatio: 0.3, rootRatio: 0.48, holeRadius: 3.2 });

/** The small gear logo used beside the "Gears" wordmark. */
export function GearMark({ size = 22 }: { size?: number }) {
  return (
    <svg className="gears-mark" width={size} height={size} viewBox="-13 -13 26 26" aria-hidden="true">
      <path d={MARK_PATH} fillRule="evenodd" />
    </svg>
  );
}

export function ThemeToggle() {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    setIsDark(getThemeMode() === "dark");
    return subscribeThemeMode((mode) => setIsDark(mode === "dark"));
  }, []);

  return (
    <ToggleIcon
      preset="moon-sun"
      isToggled={isDark}
      label="Toggle dark mode"
      onChange={() => setIsDark(toggleThemeMode() === "dark")}
    />
  );
}

export type SiteHeaderProps = {
  /** Which page is rendering the header. */
  page: "landing" | "game" | "designer";
};

/**
 * The brand always links back to the Gears landing page. Only the landing page
 * links out to noahwright.dev; the game and designer carry no cross-links so
 * each stays focused on its own job.
 */
export function SiteHeader({ page }: SiteHeaderProps) {
  return (
    <Header
      left={
        <a className="gears-brand" href="/" aria-label="Gears home">
          <GearMark />
          <span className="gears-title">Gears</span>
        </a>
      }
      center={page === "designer" ? <span className="gears-page-label">Designer</span> : undefined}
      right={
        <>
          {page === "landing" && (
            <Link href={HOME_URL} variant="subtle" motion="none">
              noahwright.dev
            </Link>
          )}
          <ThemeToggle />
        </>
      }
    />
  );
}

export function SiteFooter() {
  return (
    <Footer>
      <Text tone="muted">
        © {new Date().getFullYear()} <Link href={HOME_URL}>Noah Wright</Link>
      </Text>
    </Footer>
  );
}

function mount(id: string, node: React.ReactNode) {
  const el = document.getElementById(id);
  if (el) createRoot(el).render(<StrictMode>{node}</StrictMode>);
}

/** Mounts the shared header (and footer, when the page has a #site-footer slot). */
export function mountChrome(props: SiteHeaderProps) {
  initThemeMode();
  mount("site-header", <SiteHeader {...props} />);
  mount("site-footer", <SiteFooter />);
}
