import React from "react";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { Metadata } from "next";
import ResetPasswordForm from "@/modules/auth/components/ResetPasswordForm";
import { AdminPortalShell } from "@/modules/admin/components/AdminPortalShell";

export const metadata: Metadata = {
  title: "Set New Admin Password | Store4Riders",
  description: "Set a new password for your Store4Riders staff account",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

interface SecretAdminResetPasswordPageProps {
  params: Promise<{ secretPath: string; token: string }>;
}

export default async function SecretAdminResetPasswordPage({
  params,
}: SecretAdminResetPasswordPageProps) {
  const { secretPath, token } = await params;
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
  const redirectTo = host.startsWith("admin.") ? `/${secretPath}` : `/admin/${secretPath}`;

  return (
    <AdminPortalShell
      title="Set New Password"
      subtitle="All active staff sessions will be signed out after reset."
    >
      <ResetPasswordForm
        token={token}
        scope="admin"
        redirectTo={redirectTo}
      />
    </AdminPortalShell>
  );
}
