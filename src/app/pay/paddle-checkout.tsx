"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

type PaddleGlobal = {
  Environment: { set: (env: string) => void };
  Initialize: (o: { token: string; eventCallback?: (e: { name?: string }) => void; checkout?: { settings?: Record<string, unknown> } }) => void;
};

// Loads Paddle.js with the public client-side token. With ?_ptxn= in the address, Paddle.js opens that checkout by itself.
export default function PaddleCheckout() {
  const [msg, setMsg] = useState("Opening the secure card form…");
  const router = useRouter();
  useEffect(() => {
    let gone = false;
    (async () => {
      const txn = new URLSearchParams(location.search).get("_ptxn") ?? "";
      if (!/^txn_[a-z0-9]{10,60}$/.test(txn)) { setMsg("This payment link is not complete. Go back to Plan and billing and choose a plan again."); return; }
      const { data, error } = await supabaseBrowser().rpc("paddle_public");
      const cfg = data as { env?: string; token?: string | null } | null;
      if (gone) return;
      if (error || !cfg?.token) { setMsg("Card payments are being switched on. Please try again soon, or contact us."); return; }
      const s = document.createElement("script");
      s.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
      s.async = true;
      s.onerror = () => setMsg("The card form could not load. Check your connection, or turn off an ad blocker for this page, then reload.");
      s.onload = () => {
        const P = (window as unknown as { Paddle?: PaddleGlobal }).Paddle;
        if (!P) { setMsg("The card form could not load. Please reload."); return; }
        if (cfg.env === "sandbox") P.Environment.set("sandbox");
        P.Initialize({
          token: cfg.token!,
          checkout: { settings: { displayMode: "overlay", theme: "light", allowLogout: false } },
          eventCallback: (e) => {
            if (e.name === "checkout.completed") {
              setMsg("Payment received. Taking you back to Kestrel…");
              setTimeout(() => router.push("/app?view=plan&billing=thanks"), 1500);
            } else if (e.name === "checkout.closed") {
              setMsg("The card form was closed. Nothing was charged.");
            }
          },
        });
        setMsg(cfg.env === "sandbox" ? "Test mode: use a Paddle test card. No real money moves." : "The secure card form is open. Paddle handles your card, tax and receipt.");
      };
      document.body.appendChild(s);
    })();
    return () => { gone = true; };
  }, [router]);
  return (
    <>
      <h1>Pay for Kestrel</h1>
      <p role="status">{msg}</p>
      <p><Link href="/app?view=plan">Back to Plan and billing</Link></p>
    </>
  );
}
