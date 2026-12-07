import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/ui";
import PaddleCheckout from "./paddle-checkout";

export const metadata: Metadata = { title: "Pay for Kestrel", robots: { index: false, follow: false } };

// Paddle's "default payment link" (database 20261207b). Kestrel's server makes a Paddle transaction and sends the owner
// here with ?_ptxn=txn_...; Paddle.js then opens the card form. Paddle takes the card, never Kestrel.
export default function PayPage() {
  return (
    <div className="auth-page redeem-page">
      <div className="redeem-card">
        <Link href="/" aria-label="Kestrel home"><Brand /></Link>
        <PaddleCheckout />
      </div>
    </div>
  );
}
