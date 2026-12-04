// / — landing page. SSG: no data fetching, no request-time values, so Next.js renders it
// to static HTML once at build time and serves that file to every visitor (fastest load,
// best for search engines). The animated parts are small Client Components inside it.

import Link from "next/link";
import AnimatedCounter from "@/components/AnimatedCounter";
import Reveal from "@/components/Reveal";
import { CLASSES } from "@/lib/classes";

const STEPS = [
  { title: "Upload or pick a photo", text: "A black-and-white NavCam photo from the Curiosity rover, or one of our expert-labelled samples." },
  { title: "The model labels every pixel", text: "A SegFormer-B0 network runs on the server's CPU and gives each pixel one of four terrain classes." },
  { title: "Read the terrain", text: "See the terrain map over the photo, the model's confidence, the class mix and a drivability score." },
];

export default function HomePage() {
  return (
    <>
      <section className="hero">
        <div>
          <p className="eyebrow">AI4Mars · Curiosity NavCam</p>
          <h1>Where can a rover drive?</h1>
          <p className="lead">
            MarsVision AI turns a Mars rover photo into a terrain map. A deep-learning model marks
            every pixel as soil, bedrock, sand or big rock, so you can see at a glance which ground
            is safe and which is a hazard.
          </p>
          <div className="row">
            <Link href="/dashboard" className="btn btn-primary">Try it on a photo</Link>
            <Link href="/docs" className="btn">How the model works</Link>
          </div>
        </div>
        <div className="neu hero-legend" aria-label="The four terrain classes">
          {CLASSES.map((c, i) => (
            <Reveal key={c.key} delay={i * 90} className="row hero-class">
              <span className="hero-swatch" style={{ background: c.color }} aria-hidden />
              <span><strong>{c.label}</strong><br /><span className="small muted">{c.meaning}</span></span>
            </Reveal>
          ))}
        </div>
      </section>

      <section aria-labelledby="numbers" className="section">
        <h2 id="numbers" className="sr-only">Key numbers</h2>
        <div className="grid grid-4">
          <AnimatedCounter value={1610} label="NavCam photos in the pipeline" />
          <AnimatedCounter value={4} label="Terrain classes" />
          <AnimatedCounter value={4} label="Trained models to compare" />
          <AnimatedCounter value={0.849} decimals={3} label="Validation mIoU of the final model" />
        </div>
      </section>

      <section aria-labelledby="how" className="section">
        <h2 id="how">How it works</h2>
        <ol className="grid grid-3 steps">
          {STEPS.map((s, i) => (
            <Reveal as="li" key={s.title} delay={i * 120} className="neu lift step">
              <span className="step-no" aria-hidden>{i + 1}</span>
              <h3>{s.title}</h3>
              <p className="muted">{s.text}</p>
            </Reveal>
          ))}
        </ol>
      </section>

      <section aria-labelledby="explore" className="section">
        <h2 id="explore">Explore without an account</h2>
        <div className="grid grid-3">
          <Reveal><Link href="/leaderboard" className="neu lift card-link"><h3>Leaderboard →</h3>
            <p className="muted">Every model ranked on the expert-labelled test photos.</p></Link></Reveal>
          <Reveal delay={100}><Link href="/pipeline" className="neu lift card-link"><h3>Data pipeline →</h3>
            <p className="muted">How the 1,610 photos were gathered, cleaned and prepared.</p></Link></Reveal>
          <Reveal delay={200}><Link href="/docs" className="neu lift card-link"><h3>Model docs →</h3>
            <p className="muted">Training curves and what each experiment taught us.</p></Link></Reveal>
        </div>
      </section>
    </>
  );
}
