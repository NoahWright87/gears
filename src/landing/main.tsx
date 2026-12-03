import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Heading, Hero, Link, SceneFooter, initThemeMode } from "@noahwright/design";
import { HOME_URL, SiteHeader } from "../chrome";
import { Flow } from "./Flow";
import { GearTrain } from "./GearTrain";
import "./landing.css";

function Landing() {
  return (
    <>
      <SiteHeader page="landing" />

      <main className="landing">
        <Hero
          className="landing__hero"
          title={
            <>
              <Heading level={1} color="var(--gears-orange)">
                Gears
              </Heading>
              <div className="landing__actions">
                <a className="landing__btn landing__btn--play" href="/play/">
                  Play
                </a>
                <a className="landing__btn landing__btn--design" href="/designer/">
                  Design
                </a>
              </div>
            </>
          }
          media={<GearTrain />}
        />

        <section className="landing__section" aria-labelledby="what-heading">
          <Heading level={2}>
            <span id="what-heading">What is Gears?</span>
          </Heading>
          <Flow />
        </section>
      </main>

      <SceneFooter
        scene="horizon"
        bottom={
          <p className="landing__footer-text">
            © {new Date().getFullYear()} <Link href={HOME_URL}>Noah Wright</Link>
          </p>
        }
      />
    </>
  );
}

initThemeMode();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Landing />
  </StrictMode>,
);
