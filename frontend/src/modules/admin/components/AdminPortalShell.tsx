import React from "react";
import Image from "next/image";

interface AdminPortalShellProps {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
}

/**
 * Shared layout shell for Staff/Admin authentication flows (Login, Forgot Password, Reset Password).
 */
export function AdminPortalShell({
  title = "Admin Portal",
  subtitle,
  children,
}: AdminPortalShellProps) {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-slate-900 px-4 py-4 sm:py-6 overflow-y-auto">
      <div className="w-full max-w-[460px] bg-white rounded-2xl shadow-2xl overflow-hidden my-auto">
        <div className="bg-slate-950 px-6 py-4 sm:py-5 flex flex-col items-center justify-center border-b-4 border-brand">
          <div className="w-44 h-11 relative mb-2.5 bg-white rounded-lg p-1.5 shadow-inner">
            <Image
              src="/Store4riders-Logo.webp"
              alt="Store4Riders Logo"
              fill
              sizes="176px"
              priority
              loading="eager"
              className="object-contain p-1"
            />
          </div>
          <h1 className="text-white font-sans font-bold text-lg sm:text-xl tracking-widest uppercase text-center">
            {title}
          </h1>
          {subtitle && (
            <p className="text-slate-400 text-xs mt-1 text-center">{subtitle}</p>
          )}
        </div>

        <div className="px-6 py-5 sm:px-7 sm:py-5">
          {children}
          <div className="mt-4 text-center">
            <p className="text-xs text-slate-400 font-medium">
              Authorized personnel only. All access is logged.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
