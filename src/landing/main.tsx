import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  Card,
  CardGrid,
  Heading,
  Hero,
  Link,
  SceneFooter,
  Text,
  initThemeMode,
} from "@noahwright/design";
import { HOME_URL, SiteHeader } from "../chrome";
import { GearTrain } from "./GearTrain";
import "./landing.css";

const STEPS = [
  {
    title: "Place",
    body: "Click near a spinning gear to drop a new one in mesh with it. Bigger gears cost more.",
  },
  {
    title: "Mesh",
    body: "Every gear connected to the drive turns and earns. Longer trains mean more income.",
  },
  {
    title: "Upgrade",
    body: "Spend earnings on speed, quality and room to build, then buy whole new layers.",
  },
];

function Landing() {
  return (
    <>
      <SiteHeader page="landing" />

      <main className="landing">
        <Hero
          className="landing__hero"
          title={<Heading level={1} gradient>Gears</Heading>}
          tagline={<Heading level={2}>An idle game about meshing machinery.</Heading>}
          description={
            <Text balance>
              Start with one gear. Add teeth, link them up, and watch your machine grow into
              something gloriously over-engineered.
            </Text>
          }
          actions={
            <div className="landing__actions">
              <a className="landing__cta" href="/play/">
                Play now
              </a>
              <Link href="/designer/" variant="subtle">
                Or design your own gear
              </Link>
            </div>
          }
          media={<GearTrain />}
          bottomBorder="gradient"
        />

        <section className="landing__section" aria-labelledby="how-heading">
          <Heading level={2} eyebrow="How it plays">
            <span id="how-heading">Three verbs, endless clockwork</span>
          </Heading>
          <ol className="landing__steps">
            {STEPS.map((step, i) => (
              <li key={step.title} className="landing__step">
                <span className="landing__step-num" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <Heading level={3}>{step.title}</Heading>
                <Text tone="muted">{step.body}</Text>
              </li>
            ))}
          </ol>
        </section>

        <section className="landing__section" aria-labelledby="tools-heading">
          <Heading level={2} eyebrow="Workshop">
            <span id="tools-heading">Pick a bench</span>
          </Heading>
          <CardGrid minCardWidth="260px" gap="lg">
            <Card
              href="/play/"
              interactive
              title="The game"
              subtitle="Idle · in your browser"
              titleAs="h3"
            >
              <Text>Build a whirring gear train, earn from every turn, and expand layer by layer.</Text>
            </Card>
            <Card
              href="/designer/"
              interactive
              title="Gear designer"
              subtitle="Tool · export to SVG"
              titleAs="h3"
            >
              <Text>
                Tune teeth, hubs and cutouts with a live preview, then copy the path or download an SVG.
              </Text>
            </Card>
          </CardGrid>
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
