import type { ReactNode } from "react";

// A black MacBook (space black lid, thin bezel, camera, base with the opening notch), drawn in CSS, no image.
// The screen keeps the 16:10 shape; what goes inside fills it from the top.
export default function MacBook({ children }: { children: ReactNode }) {
  return (
    <div className="macbook">
      <div className="mb-lid">
        <span className="mb-cam" aria-hidden="true" />
        <div className="mb-screen">{children}</div>
      </div>
      <div className="mb-base" aria-hidden="true"><span className="mb-notch" /></div>
    </div>
  );
}
