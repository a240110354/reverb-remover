// The home page: one compact headline line, then the working dereverb deck;
// below it the page's questions in the approved order — how it works, what it
// fixes, its honest limits, the questions before starting — and the page ends
// back at the tool with its own verb.

import { Cards, Closing, Faq, HeroTool, Points, Section, inline } from "@/components/Layout";
import DereverbTool from "./DereverbTool";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { PageContent, PageSection } from "@/lib/content";
import type { SiteConfig } from "@/lib/site-config";

/**
 * The explanatory figure the plan's composition reserves beside the how-it-works
 * prose: two waveform strips drawn in code, showing the room's tail filling the
 * pauses between words before, and the pauses going quiet after, at the same
 * scale. It illustrates the method — the tool itself shows it live on the
 * visitor's own file.
 */
function HowFigure() {
  const cols = 56;
  const wet: number[] = [];
  const dry: number[] = [];
  for (let i = 0; i < cols; i += 1) {
    const phase = i % 14;
    const speaking = phase < 6;
    const decay = speaking ? 1 - Math.max(0, phase - 3) * 0.18 : 0;
    const jitter = (Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1) * 0.35 + 0.65;
    dry.push(speaking ? decay * jitter : 0.06);
    wet.push(speaking ? Math.min(1, decay * jitter + 0.14) : 0.26 + jitter * 0.22);
  }
  const row = (values: number[], fill: string, yBase: number) =>
    values.map((v, i) => {
      const h = Math.max(3, v * 34);
      return <rect key={i} x={i * 8 + 2} y={yBase - h / 2} width={5} height={h} rx={2.5} fill={fill} />;
    });
  return (
    <svg viewBox="0 0 450 160" role="img" aria-label="Two waveform strips at the same scale: before, echo fills the pauses between words; after, the pauses go quiet and the words keep their shape.">
      <line x1="0" y1="40" x2="450" y2="40" stroke="#dfe3e3" strokeWidth="1" />
      {row(wet, "#8a94a6", 40)}
      <line x1="0" y1="120" x2="450" y2="120" stroke="#dfe3e3" strokeWidth="1" />
      {row(dry, "#566310", 120)}
    </svg>
  );
}

function SectionBody({ section, content }: { section: PageSection; content: PageContent }) {
  switch (section.id) {
    case "how-it-works":
      return (
        <Section id={section.id} title={section.title} lead={inline(section.body)}>
          <div className="home-how">
            <Points
              ordered
              items={(section.steps ?? []).map((step, index) => ({ key: String(index), title: step.title, body: step.body }))}
            />
            <figure className="home-figure">
              <p className="home-figure-label">Before — the room fills the pauses</p>
              <HowFigure />
              <figcaption>
                The tool gates the reverb tail in the pauses between words while leaving the speech itself
                untouched. Illustration of the method; the tool above shows it live on your own file.
              </figcaption>
            </figure>
          </div>
        </Section>
      );
    case "use-cases":
      return (
        <Section id={section.id} title={section.title} lead={inline(section.body)}>
          <Cards>
            {(section.items ?? []).map((item, index) => (
              <article key={index} className="ss-card">
                <h3>{item.title}</h3>
                <p>{inline(item.body)}</p>
              </article>
            ))}
          </Cards>
        </Section>
      );
    case "limitations":
      return (
        <Section id={section.id} title={section.title} lead={inline(section.body)}>
          <Points items={(section.items ?? []).map((item, index) => ({ key: String(index), title: item.title, body: item.body }))} />
          {content.ctas?.map((cta) => (
            <p key={cta.href} className="home-more">
              <a className="ss-secondary" href={cta.href}>{cta.label}</a>
            </p>
          ))}
        </Section>
      );
    case "faq":
      return (
        <Section id={section.id} title={section.title} lead={inline(section.body)}>
          <Faq items={(content.faq ?? []).map((entry, index) => ({ key: String(index), question: entry.question, answer: inline(entry.answer) }))} />
        </Section>
      );
    case "start-now":
      return (
        <Closing
          id={section.id}
          title={section.title}
          line={inline(section.body)}
          action={<a className="ss-primary" href="#tool">Start with your own file</a>}
        />
      );
    default:
      return <Section id={section.id} title={section.title} lead={inline(section.body)} />;
  }
}

export default function HomePage({ content, config }: { content: PageContent; config: SiteConfig }) {
  const strings = uiStringsFor("en");
  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <HeroTool id="tool" title={content.h1} intro={content.heroText}>
          <DereverbTool strings={strings} />
        </HeroTool>
        {content.sections.map((section) => (
          <SectionBody key={section.id} section={section} content={content} />
        ))}
      </main>
      <SiteFooter config={config} />
    </>
  );
}
