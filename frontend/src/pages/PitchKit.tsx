import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAction, useFile, usePitch } from "../api/hooks";
import type { PitchKit, Slide } from "../api/types";
import { Empty, Loading, PageHeader } from "../components/bits";
import { Icon } from "../components/Icon";
import { Logo } from "../components/Logos";
import { download, fileName } from "../lib/markdown";
import { useUi } from "../lib/ui";

/** A 16:9 slide in the brand's own colours, so it reads as the founder's deck, not our app. */
function SlideView({ slide, kit, name }: { slide: Slide; kit: PitchKit; name: string }) {
  const colors = kit.palette.map((p) => p.hex);
  const [main, accent, dark, light] = colors;
  const cover = slide.n === 1;
  return (
    <div className="slide" style={{ background: cover ? main : "#fff", color: cover ? "#fff" : dark }}>
      <span aria-hidden="true" className="absolute -bottom-[34%] -right-[9%] aspect-square w-[36%] rounded-full" style={{ background: cover ? accent : light }} />
      <div>
        <p className={`headline ${cover ? "big" : ""}`}>{slide.headline}</p>
        <div className="flex items-end justify-between gap-4">
          <ul className="max-w-[66%]">{slide.bullets.map((b) => <li key={b}>{b}</li>)}</ul>
          {kit.chosen ? <span className="w-[12cqw]"><Logo image={kit.chosen} alt={`${name} logo`} colors={colors} size="100%" /></span> : <span className="text-[2.2cqw] font-semibold" style={{ color: dark }}>{name}</span>}
        </div>
      </div>
    </div>
  );
}

/** Full-screen slides. Arrow keys and the buttons move; N shows or hides the notes. */
function Present({ kit, name, start, onClose }: { kit: PitchKit; name: string; start: number; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [n, setN] = useState(start);
  const [notes, setNotes] = useState(false);
  const last = kit.slides.length;
  const go = (step: number) => setN((old) => Math.min(last, Math.max(1, old + step)));
  useEffect(() => ref.current?.showModal(), []);
  const slide = kit.slides[n - 1];
  const button = "inline-flex min-h-11 items-center gap-2 rounded-md border border-white/40 px-4 font-semibold text-white hover:bg-white/15 disabled:opacity-40";
  return (
    <dialog ref={ref} className="present" aria-label="Presenting your pitch" onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(1);
        if (e.key === "ArrowLeft") go(-1);
        if (e.key.toLowerCase() === "n") setNotes((v) => !v);
      }}>
      <div className="flex h-full flex-col items-center justify-center gap-4 p-4">
        <div style={{ width: "min(100%, calc((100dvh - 150px) * 16 / 9))" }}><SlideView slide={slide} kit={kit} name={name} /></div>
        {notes && <p className="max-w-[80ch] text-center font-doc text-21">{slide.speaker_notes}</p>}
        <div className="flex flex-wrap justify-center gap-3">
          <button className={button} disabled={n === 1} onClick={() => go(-1)}><Icon name="left" />Back</button>
          <span className="self-center px-2">{n} of {last}</span>
          <button className={button} disabled={n === last} onClick={() => go(1)}>Next<Icon name="right" /></button>
          <button className={button} aria-pressed={notes} onClick={() => setNotes(!notes)}>{notes ? "Hide notes" : "Show notes"}</button>
          <button className={button} onClick={() => ref.current?.close()}>End</button>
        </div>
      </div>
    </dialog>
  );
}

function ImageTray({ kit, name, companyId, ai }: { kit: PitchKit; name: string; companyId: number; ai: boolean }) {
  const choose = useAction(api.chooseImage);
  const generate = useAction(api.generateImages);
  const colors = kit.palette.map((p) => p.hex);
  const save = (button: HTMLElement) => {
    const figure = button.closest("figure");
    const img = figure?.querySelector("img");
    if (img) return Object.assign(document.createElement("a"), { href: img.src, download: `${fileName(name)}-logo.jpg` }).click();
    const svg = figure?.querySelector("svg[role=img]");
    if (svg) download(`${fileName(name)}-logo.svg`, svg.outerHTML, "image/svg+xml");
  };
  return (
    <section className="mt-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-27">Choose a logo</h2><p className="mt-1 text-soft">{ai ? "Drawn by FLUX.1-schnell from the pitch agent’s prompts." : "Drawn from your name and brand colours."} Your choice appears on every slide.</p></div>
        <button className="btn btn-primary" disabled={generate.busy} onClick={() => generate.run(companyId, "logo")}>{generate.busy ? "Drawing" : "Generate 3 logos"}</button>
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        {kit.logos.map((logo) => {
          const chosen = kit.chosen?.id === logo.id;
          return (
            <figure key={logo.id} className={`sheet ${chosen ? "outline-3 outline-seal" : ""}`}>
              <div className="grid place-items-center rounded-t-[4px] bg-white px-6 py-9"><Logo image={logo} colors={colors} /></div>
              <figcaption className="border-t border-rule p-4">
                <p className="min-h-[3em] font-doc">{logo.prompt}</p>
                <div className="mt-3 flex gap-2">
                  <button className={`btn flex-1 ${chosen ? "" : "btn-stamp"}`} aria-pressed={chosen} onClick={() => choose.run(logo.id)}>{chosen ? "Chosen" : "Choose"}</button>
                  <button className="btn btn-icon" aria-label="Download this logo" title="Download this logo" onClick={(e) => save(e.currentTarget)}><Icon name="download" /></button>
                </div>
              </figcaption>
            </figure>
          );
        })}
      </div>
    </section>
  );
}

export function PitchKitPage() {
  const { data: kit, isPending } = usePitch();
  const { company } = useFile();
  const notify = useUi((s) => s.notify);
  const [n, setN] = useState(1);
  const [presenting, setPresenting] = useState(false);
  if (isPending || !kit) return <Loading label="Opening the pitch kit" />;
  if (!kit.filed) {
    return (
      <>
        <PageHeader title="Pitch kit" />
        <Empty title="Your pitch kit arrives in the Launch stage" icon="pitch">
          <p>Pitch needs your approved strategy and brand first. It then prepares ten slides, a 30-second pitch and logo ideas. <Link className="link text-ink" to="/">See what is next</Link></p>
        </Empty>
      </>
    );
  }
  const slide = kit.slides[n - 1];
  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(done);
    } catch {
      notify("Your browser blocked copying. Select the text and copy it yourself.");
    }
  };

  return (
    <>
      <PageHeader title="Pitch kit" actions={<>
        {kit.output_id && <Link className="btn" to={`/documents/${kit.output_id}`}>Open the document</Link>}
        <button className="btn btn-stamp" onClick={() => setPresenting(true)}><Icon name="screen" />Present full screen</button>
      </>}>{kit.slides.length} slides, what to say on each, and why it is there.</PageHeader>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <SlideView slide={slide} kit={kit} name={company.name} />
        <div className="flex flex-col gap-5 rounded-[10px] bg-wash p-6">
          <div><h2 className="text-21">{slide.title}</h2><p className="text-soft">Slide {n} of {kit.slides.length}</p></div>
          <div><h3 className="text-17">What to say</h3><p className="mt-1 font-doc text-17">{slide.speaker_notes}</p></div>
          <div><h3 className="text-17">Why it is here</h3><p className="mt-1 font-doc text-17">{slide.why_this_slide}</p></div>
          <div className="mt-auto flex gap-2">
            <button className="btn btn-icon" aria-label="Previous slide" disabled={n === 1} onClick={() => setN(n - 1)}><Icon name="left" /></button>
            <button className="btn btn-icon" aria-label="Next slide" disabled={n === kit.slides.length} onClick={() => setN(n + 1)}><Icon name="right" /></button>
          </div>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-4 gap-2 p-1 sm:grid-cols-6 sm:gap-3" role="group" aria-label="Slides">
        {kit.slides.map((s) => (
          <button key={s.n} aria-current={s.n === n} aria-label={`Slide ${s.n}, ${s.title}`} onClick={() => setN(s.n)} className={`rounded-[4px] text-left ${s.n === n ? "outline-3 outline-offset-2 outline-stamp" : "opacity-80 hover:opacity-100"}`}>
            <SlideView slide={s} kit={kit} name={company.name} />
          </button>
        ))}
      </div>

      <ImageTray kit={kit} name={company.name} companyId={company.id} ai={company.mode === "ai"} />

      <section className="mt-16 grid gap-12 md:grid-cols-[1fr_280px]">
        <div>
          <h2 className="text-27">30-second pitch</h2>
          <blockquote className="mt-4 font-doc text-21 leading-[1.55]">{kit.elevator_pitch}</blockquote>
          <div className="mt-6 flex flex-wrap gap-3"><Link to="/investor-room" className="btn btn-primary">Start pitch practice</Link><button className="btn" onClick={() => copy(kit.elevator_pitch, "Pitch copied.")}>Copy pitch</button></div>
        </div>
        <div>
          <h2 className="text-21">Brand colours</h2>
          <ul className="mt-4 overflow-hidden rounded-[8px] border border-rule">
            {kit.palette.map((p, i) => (
              <li key={p.hex}><button className="flex min-h-14 w-full items-center justify-between px-4 font-semibold" style={{ background: p.hex, color: i % 2 ? "#16181a" : "#fff" }} aria-label={`Copy ${p.name}, ${p.hex}`} onClick={() => copy(p.hex, `${p.hex} copied.`)}><span>{p.name}</span><span>{p.hex}</span></button></li>
            ))}
          </ul>
          <p className="mt-4 text-soft">Press a colour to copy it. Use {kit.fonts.heading} for headings and {kit.fonts.body} for text.</p>
        </div>
      </section>

      <section className="mt-16">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-21">Prompt for Gamma or Canva</h2><button className="btn" onClick={() => copy(kit.deck_tool_prompt, "Copied. Paste it into Gamma or Canva.")}>Copy prompt</button></div>
        <p className="sheet mt-4 p-6 font-doc text-17 leading-[1.6]">{kit.deck_tool_prompt}</p>
      </section>
      {presenting && <Present kit={kit} name={company.name} start={n} onClose={() => setPresenting(false)} />}
    </>
  );
}
