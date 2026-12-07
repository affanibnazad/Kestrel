import type { Metadata } from "next";
import AuthLayout from "@/components/auth-layout";
import ResetPassword from "./reset";

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
};

// A "Forgot password" email signs the person in (through /auth/confirm or /auth/callback) and lands here.
export default function ResetPasswordPage() {
  return (
    <AuthLayout title="Choose a new password" sub="You will use it with your email to log in to Kestrel.">
      <ResetPassword />
    </AuthLayout>
  );
}
