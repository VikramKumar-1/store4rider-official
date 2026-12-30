import React, { Suspense } from "react";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { Metadata } from "next";
import ForgotPasswordForm from "@/modules/auth/components/ForgotPasswordForm";
import { AdminPortalShell } from "@/modules/admin/components/AdminPortalShell";

export const metadata: Metadata = {
  title: "Admin Password Recovery | Store4Riders",
  description: "Secure staff password recovery portal",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

interface SecretAdminForgotPasswordPageProps {
  params: Promise<{ secretPath: string }>;
}

export default async function SecretAdminForgotPasswordPage({
  params,
}: SecretAdminForgotPasswordPageProps) {
  const { secretPath } = await params;
  const configuredSecret =
    process.env.ADMIN_SECRET_PATH ||
    process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH ||
    "rider-staff-gate";

  if (secretPath !== configuredSecret) {
    notFound();
  }

  const requestHeaders = await headers();
  const host = (requestHeaders.get("x-forwarded-host") || requestHeaders.get("host") || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const loginHref = host.startsWith("admin.") ? `/${secretPath}` : `/admin/${secretPath}`;

  return (
    <AdminPortalShell
      title="Admin Password Reset"
      subtitle="Enter your staff email to receive a 6-digit verification OTP."
    >
      <Suspense fallback={null}>
        <ForgotPasswordForm scope="admin" loginHref={loginHref} />
      </Suspense>
    </AdminPortalShell>
  );
}
