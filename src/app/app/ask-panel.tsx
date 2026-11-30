"use client";

import AiChat, { type ChatPlace, type ChatQuestion } from "./assistant-chat";

// Kestrel AI on the page you are on: a column on the right that slides in and pushes the page over (nothing
// covers the page). It has its own conversation for each place (a page, a campaign, a reply, a lead, Lead Brain),
// follows you when you open something else, and always sends that place's context.
export type AskPlace = ChatPlace & { title: string };

export default function AskPanel({ place, question, onAsked, onClose }: {
  place: AskPlace;
  question?: ChatQuestion | null;
  onAsked?: () => void;
  onClose: () => void;
}) {
  return (
    <aside className="ask-dock" aria-label={`Kestrel AI about ${place.title}`}>
      <header className="ask-head">
        <div>
          <h2>Kestrel AI</h2>
          <p>{place.title}</p>
        </div>
        <button type="button" className="dr-x" aria-label="Close Kestrel AI" onClick={onClose}>×</button>
      </header>
      <div className="ask-body">
        <AiChat key={place.key} place={place} question={question} onAsked={onAsked} />
      </div>
    </aside>
  );
}
