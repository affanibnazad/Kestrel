import Image from "next/image";
import Link from "next/link";
import { WorksWith } from "@/components/brand";
import Backdrop from "@/components/backdrop";
import ScrollTilt from "@/components/scroll-tilt";
import SiteHeader from "@/components/site-header";
import SiteFooter from "@/components/site-footer";
import JsonLd from "@/components/json-ld";
import Words from "@/components/words";
import { FAQ, SITE } from "@/lib/site";
import { PLANS, money } from "@/lib/plans";

// The Kestrel home page (back on 9 Dec 2026: the November website, updated and approved by Affan on a mockup).
// Pictures are App screens from demo mode, with made-up sample businesses and drawn profile pictures (Affan,
// 9 Dec 2026; scripts/shoot-demo-screens.mjs). No made-up numbers or customers in the page's own words.
const STEPS = [
  { title: "Find", text: "Collect public business details with the Kestrel browser extension, or import a CSV. Kestrel researches each business's website.",
    points: ["Google Maps, Google Search, YouTube, Companies House and more", "CSV import", "AI research on each website"] },
  { title: "Match and write", text: "Add the services you sell. Kestrel matches each lead to the right service, explains why, and writes a personal email for it.",
    points: ["Each lead matched to a service, with a reason", "AI quality check on every email", "An approval queue for your best leads"] },
  { title: "Send and win", text: "Send campaigns with follow-ups from Gmail or your own mailbox. Replies come back to Kestrel, and good ones become proposals.",
    points: ["Campaigns with daily limits and sending hours", "Replies inbox and pipeline", "Proposals your client accepts online"] },
];

// Only features that are built and working (checked against the App on 9 Dec 2026).
const FEATURES: { title: string; isNew?: boolean; items: string[] }[] = [
  { title: "Find leads", items: ["Chrome extension: Google Maps, Google Search, YouTube, OpenStreetMap, job boards, Companies House, podcasts and any web page", "CSV import"] },
  { title: "Know each lead", items: ["AI research on each business's website", "Lead Brain", "Your services catalog: each lead matched to the right service, with a reason", "Opportunity report card"] },
  { title: "Write and send", items: ["A personal email for each lead, written for its matched service", "AI quality check before sending", "Approval queue", "Campaigns with follow-ups, daily limits and sending hours", "Gmail or your own mailbox"] },
  { title: "Replies and deals", items: ["Replies inbox with AI reply labels", "Pipeline", "Proposals: AI draft, your price, a client accept link", "An email when a client accepts"] },
  { title: "Bring your own AI", isNew: true, items: ["Your own AI key: Groq, Claude, ChatGPT, Gemini or OpenRouter", "Kestrel MCP: connect Claude, ChatGPT, Codex or Claude Code to your workspace with one sign-in"] },
  { title: "Safe and for teams", items: ["Do-not-contact list, unsubscribe link and spam check", "Team roles and activity log", "Encrypted mailbox passwords and keys"] },
];

// Who Kestrel is for (the same four as /use-cases).
const WHO = [
  { title: "Creative and marketing agencies", text: "Find brands in your target cities that already invest in content, and contact the best fits with a personal first email." },
  { title: "Production and white-label studios", text: "Find agencies that make video, design or content for clients, and see which ones are hiring right now." },
  { title: "Freelancers and consultants", text: "Build a small list of businesses you can really help, instead of sending the same message to hundreds of strangers." },
  { title: "B2B sales teams", text: "Share the same keywords, places and rules across the team, with one lead per business and no duplicate work." },
];

// Safe by design (the same promises as /security and the Terms).
const SAFE = [
  { title: "Respect for people", text: "A do-not-contact list, an unsubscribe link in every campaign email, and a spam check before you send." },
  { title: "Careful collection", text: "Daily limits, pauses when a website asks, robots.txt followed. Kestrel never solves CAPTCHAs or gets around logins." },
  { title: "Private keys", text: "Mailbox passwords and keys for connected services are stored encrypted and never included in exports." },
  { title: "Clear records", text: "Team roles and an activity log, so everyone knows who did what and when." },
];

// Four big tiles, each with a real App screen on top (like the reference design Affan sent on 9 Dec 2026).
const TILES = [
  { src: "/site/leads.jpg", alt: "The Kestrel Leads page", title: "Find leads", text: "Collect businesses from Google Maps, Google Search, YouTube and more, then review them in one list." },
  { src: "/site/lead-panel.jpg", alt: "A lead's Opportunity Report and email draft in Kestrel", title: "Match and write", text: "Each lead is matched to the service you sell, with a reason and a personal email ready." },
  { src: "/site/campaigns.jpg", alt: "The Kestrel Campaigns page", title: "Send campaigns", text: "Send from your own mailbox with follow-ups, daily limits and sending hours." },
  { src: "/site/replies.jpg", alt: "The Kestrel Replies inbox", title: "Win the replies", text: "Replies come back to one inbox with AI labels, and good ones become proposals." },
];

export default function Home() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", name: SITE.name, url: SITE.url, logo: `${SITE.url}/brand/kestrel-blue.svg` },
      { "@type": "SoftwareApplication", name: SITE.name, applicationCategory: "BusinessApplication", operatingSystem: "Web, Chrome, Brave, Edge", description: SITE.description, url: SITE.url },
      { "@type": "FAQPage", mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    ],
  };
  return (
    <div className="site">
      <JsonLd data={jsonLd} />
      <SiteHeader onColor />
      <section className="home-hero">
        <Backdrop />
        <div className="wrap hero-inner">
          <p className="eyebrow appear">Outreach for agencies and B2B teams</p>
          <h1><Words text="Find the right clients. Faster." delay={120} /></h1>
          <p className="lead appear d2">Kestrel finds businesses that need what you sell, matches each one to your service, writes a personal email, sends it, and brings the replies back.</p>
          <div className="cta appear d3">
            <Link className="btn light" href="/signup">Get started</Link>
            <Link className="btn clear" href="/login">Sign in</Link>
          </div>
        </div>
        <div className="wrap hero-shot appear d4">
          <ScrollTilt>
            <Image className="site-shot" src="/site/leads.jpg" alt="The Kestrel Leads page" width={1440} height={900} priority />
          </ScrollTilt>
        </div>
      </section>

      <main>
        <section className="section">
          <div className="wrap">
            <p className="eyebrow">What Kestrel does</p>
            <h2>Built to win you new clients.</h2>
            <p className="intro">From the first search to a signed proposal, in one place.</p>
            <div className="grid c2 rtiles">
              {TILES.map((t) => (
                <article key={t.title} className="rtile">
                  <div className="rtile-vis"><Image src={t.src} alt={t.alt} width={1440} height={900} /></div>
                  <h3>{t.title}</h3>
                  <p>{t.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section">
          <div className="wrap steps-tl">
            <div className="steps-tl-head">
              <p className="eyebrow">How it works</p>
              <h2>From first search to signed proposal.</h2>
              <p className="intro">Three steps. Kestrel does the research and the writing; you choose who to contact.</p>
            </div>
            <ol className="tl">
              {STEPS.map((st, i) => (
                <li key={st.title}>
                  <span className="tl-num">{i + 1}</span>
                  <div className="tl-card">
                    <h3>{st.title}</h3>
                    <p>{st.text}</p>
                    <ul>{st.points.map((pt) => <li key={pt}>{pt}</li>)}</ul>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="section">
          <div className="wrap">
            <p className="eyebrow">Features</p>
            <h2>Everything from lead to deal.</h2>
            <div className="grid c3 home-features">
              {FEATURES.map((f) => (
                <article key={f.title} className={`card${f.isNew ? " is-new" : ""}`}>
                  <h3>{f.title}{f.isNew ? <span className="new-tag">New</span> : null}</h3>
                  <ul className="checks">{f.items.map((i) => <li key={i}>{i}</li>)}</ul>
                </article>
              ))}
            </div>
            <p className="center-cta"><Link className="btn go" href="/features">See all features</Link></p>
          </div>
        </section>

        <section className="section">
          <div className="wrap">
            <p className="eyebrow">Who it is for</p>
            <h2>Made for people who sell to other businesses</h2>
            <div className="grid c2 home-detail">
              {WHO.map((w) => <article key={w.title} className="card"><h3>{w.title}</h3><p>{w.text}</p></article>)}
            </div>
            <p className="center-cta"><Link className="btn glass" href="/use-cases">See use cases</Link></p>
          </div>
        </section>

        <section className="section">
          <div className="wrap">
            <p className="eyebrow">Plans</p>
            <h2>Simple plans, paid monthly</h2>
            <div className="grid c3 home-detail home-plans">
              {PLANS.map((p) => (
                <article key={p.id} className="card">
                  <h3>{p.name}</h3>
                  <p className="price">{money(p.price)}<small>per month</small></p>
                  <p className="seats">{p.seats}</p>
                  <ul className="checks">{p.points.slice(0, 3).map((pt) => <li key={pt}>{pt}</li>)}</ul>
                </article>
              ))}
            </div>
            <p className="home-pay">Pay by card or bKash, or use an access code. Cancel any time.</p>
            <p className="center-cta"><Link className="btn go" href="/pricing">Compare plans</Link></p>
          </div>
        </section>

        <section className="section">
          <div className="wrap">
            <p className="eyebrow">Safe by design</p>
            <h2>Good outreach, done the right way</h2>
            <div className="grid c2 home-detail">
              {SAFE.map((b) => <article key={b.title} className="card"><h3>{b.title}</h3><p>{b.text}</p></article>)}
            </div>
            <p className="center-cta"><Link className="btn glass" href="/security">Read about security</Link></p>
          </div>
        </section>

        <section className="section">
          <div className="wrap">
            <p className="eyebrow">Works with</p>
            <h2>The sources and tools you already use</h2>
            <WorksWith />
          </div>
        </section>

        <section className="section">
          <div className="wrap faq-layout">
            <div className="faq-head">
              <p className="eyebrow">Questions</p>
              <h2>Frequently asked questions</h2>
              <p className="faq-more">Can&rsquo;t find your answer? <Link href="/help">Visit the Help centre</Link> or <Link href="/contact">contact us</Link>.</p>
            </div>
            <div className="faq">
              {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
            </div>
          </div>
        </section>

        <section className="section">
          <div className="wrap">
            <div className="cta-band">
              <Backdrop />
              <h2>Ready to find better clients?</h2>
              <p>Choose a plan, connect your mailbox, and send your first personal emails today.</p>
              <div className="cta">
                <Link className="btn light" href="/signup">Get started</Link>
                <Link className="btn clear" href="/login">Sign in</Link>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
