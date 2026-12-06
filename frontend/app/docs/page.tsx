// /docs — model documentation. SSG: the experiment data is a JSON file imported at build
// time, so the whole page is static HTML; only the chart and the animations hydrate.

import type { Metadata } from "next";
import Link from "next/link";
import curves from "@/content/dl-curves.json";
import NeuCard from "@/components/NeuCard";
import Reveal from "@/components/Reveal";
import TrainingCurves, { type CurveGroup } from "@/components/docs/TrainingCurves";
import { CLASSES } from "@/lib/classes";

export const metadata: Metadata = {
  title: "Model docs",
  description: "How the MarsVision AI terrain models were trained, compared and chosen.",
};

// Numbers from the DL project's report (test set = 322 expert-labelled photos, "min3":
// only pixels on which at least 3 experts agreed).
const MODELS = [
  { name: "U-Net (from scratch)", params: "7.76 M", val: 0.751, test: 0.825, rock: "0.431", note: "Baseline; learns everything from AI4Mars alone." },
  { name: "U-Net + EfficientNet-B0", params: "6.25 M", val: 0.844, test: 0.846, rock: "0.494", note: "ImageNet-pretrained CNN encoder." },
  { name: "SegFormer-B0", params: "3.72 M", val: 0.842, test: 0.895, rock: "0.686", note: "Small vision transformer; best on the expert test set." },
  { name: "SegFormer-B0 + WCE + Dice (final)", params: "3.72 M", val: 0.849, test: 0.823, rock: "0.41", note: "Class-balanced loss for rare big rocks; chosen by best validation mIoU." },
];

const GLOSSARY = [
  { term: "Segmentation", text: "Giving every pixel of a photo a class, instead of one label for the whole photo." },
  { term: "IoU", text: "Intersection over union: overlap of the predicted and true area of a class divided by their combined area (1 = perfect)." },
  { term: "mIoU", text: "The mean IoU over the four classes, so a rare class counts as much as a common one." },
  { term: "Precision / recall", text: "Of the pixels the model called sand, how many were sand (precision); of the real sand pixels, how many it found (recall)." },
  { term: "F1", text: "The harmonic mean of precision and recall: high only when both are high." },
  { term: "ROC / AUC", text: "How well the model's probability separates one class from the rest at every threshold; AUC 1.0 is perfect, 0.5 is guessing." },
  { term: "Transfer learning", text: "Starting from a network already trained on ImageNet photos, then training it further on Mars photos." },
  { term: "WCE + Dice", text: "Weighted cross-entropy plus Dice loss: both push the model to care about rare classes such as big rock." },
];

export default function DocsPage() {
  const groups = {
    architectures: { title: "Architectures", data: curves.architectures as CurveGroup },
    optimizers: { title: "Optimizers", data: curves.optimizers as CurveGroup },
    losses: { title: "Loss functions", data: curves.losses as CurveGroup },
  };

  return (
    <>
      <header className="page-header">
        <h1>How the model works</h1>
        <p>
          The models were trained in a separate deep-learning project on the AI4Mars dataset (NASA JPL):
          Curiosity NavCam photos labelled by volunteers (training) and by experts (test). This web app
          loads the saved checkpoints and runs them on the CPU.
        </p>
      </header>

      <section className="section" aria-labelledby="classes">
        <h2 id="classes">The four terrain classes</h2>
        <div className="grid grid-4">
          {CLASSES.map((c, i) => (
            <Reveal key={c.key} delay={i * 80}>
              <NeuCard hover>
                <span className="hero-swatch" style={{ background: c.color, display: "block", marginBottom: "0.75rem" }} aria-hidden />
                <h3>{c.label}</h3>
                <p className="muted small" style={{ margin: 0 }}>{c.meaning}</p>
              </NeuCard>
            </Reveal>
          ))}
        </div>
        <p className="small muted">Pixels the experts did not label, the rover&apos;s own body and ground further than 30 m away are ignored.</p>
      </section>

      <section className="section" aria-labelledby="pipeline-steps">
        <h2 id="pipeline-steps">From photo to terrain map</h2>
        <ol className="grid grid-4 steps">
          {[
            ["Resize", "The 1024×1024 photo is resized to 256×256 pixels."],
            ["Normalise", "Grey values are copied to 3 channels and standardised with ImageNet statistics."],
            ["Predict", "The network outputs 4 scores per pixel; softmax turns them into probabilities."],
            ["Explain", "The top class per pixel is the map; the top probability is the confidence heatmap."],
          ].map(([t, d], i) => (
            <Reveal as="li" key={t} delay={i * 100} className="neu step">
              <span className="step-no" aria-hidden>{i + 1}</span>
              <h3>{t}</h3>
              <p className="muted small" style={{ margin: 0 }}>{d}</p>
            </Reveal>
          ))}
        </ol>
      </section>

      <section className="section" aria-labelledby="curves">
        <h2 id="curves">Training experiments</h2>
        <NeuCard>
          <TrainingCurves groups={groups} />
        </NeuCard>
        <div className="grid grid-3" style={{ marginTop: "var(--gap)" }}>
          <Reveal><NeuCard title="Architectures"><p className="small muted" style={{ margin: 0 }}>
            Pretrained encoders start near 0.70 validation mIoU after one epoch; the scratch U-Net needs
            all 20 epochs to reach 0.75. Transfer learning was the biggest single gain.</p></NeuCard></Reveal>
          <Reveal delay={100}><NeuCard title="Optimizers"><p className="small muted" style={{ margin: 0 }}>
            Tuned SGD-family optimizers beat Adam by 0.02–0.04 mIoU within 20 epochs. SGD + momentum gave
            the best balance of speed and stability; Adam varied least from epoch to epoch.</p></NeuCard></Reveal>
          <Reveal delay={200}><NeuCard title="Loss functions"><p className="small muted" style={{ margin: 0 }}>
            Class-weighted cross-entropy plus Dice raised big-rock recall on validation, at the cost of
            more false big-rock pixels on the expert test set.</p></NeuCard></Reveal>
        </div>
      </section>

      <section className="section" aria-labelledby="models">
        <h2 id="models">The models in this app</h2>
        <div className="table-wrap neu" style={{ padding: "0.5rem 1rem" }}>
          <table className="data">
            <thead>
              <tr><th scope="col">Model</th><th scope="col" className="num">Parameters</th>
                <th scope="col" className="num">Val mIoU</th><th scope="col" className="num">Test mIoU (min3)</th>
                <th scope="col" className="num">Big-rock IoU</th><th scope="col">Notes</th></tr>
            </thead>
            <tbody>
              {MODELS.map((m) => (
                <tr key={m.name}>
                  <th scope="row">{m.name}</th>
                  <td className="num mono">{m.params}</td>
                  <td className="num mono">{m.val.toFixed(3)}</td>
                  <td className="num mono">{m.test.toFixed(3)}</td>
                  <td className="num mono">{m.rock}</td>
                  <td className="small">{m.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">
          Numbers from the deep-learning project. The web app re-evaluates the checkpoints itself on its own
          cleaned test subset: see the <Link href="/leaderboard">leaderboard</Link>.
        </p>
      </section>

      <section className="section" aria-labelledby="glossary">
        <h2 id="glossary">Glossary</h2>
        <dl className="grid grid-2">
          {GLOSSARY.map((g, i) => (
            <Reveal key={g.term} delay={(i % 2) * 80} className="neu-inset" >
              <div style={{ padding: "1rem 1.25rem" }}>
                <dt style={{ fontWeight: 600 }}>{g.term}</dt>
                <dd className="muted small" style={{ margin: "0.25rem 0 0" }}>{g.text}</dd>
              </div>
            </Reveal>
          ))}
        </dl>
      </section>
    </>
  );
}
