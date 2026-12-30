import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { Metadata } from "next";
import { AdminLogin } from "@/modules/admin/components/AdminLogin";

export const metadata: Metadata = {
  title: "Staff Authentication | Store4Riders",
  description: "Secure staff authentication portal",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

interface SecretAdminLoginPageProps {
  params: Promise<{ secretPath: string }>;
}

export default async function SecretAdminLoginPage({ params }: SecretAdminLoginPageProps) {
  const { secretPath } = await params;
  const configuredSecret = process.env.ADMIN_SECRET_PATH || process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH || "rider-staff-gate";

  // Strict check: if the path segment does not match the secret slug, return 404
  if (secretPath !== configuredSecret) {
    notFound();
  }

  const requestHeaders = await headers();
  const host = (requestHeaders.get("x-forwarded-host") || requestHeaders.get("host") || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const basePath = host.startsWith("admin.") ? `/${secretPath}` : `/admin/${secretPath}`;

  return <AdminLogin forgotPasswordHref={`${basePath}/forgot-password`} />;
}
