"use client";

import React from "react";
import { format } from "date-fns";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  ShoppingCart,
  UserCheck,
  XCircle,
} from "lucide-react";
import { ILiveFlowsReport, LiveFlowStepStatus } from "@store4riders/shared-types";

interface LiveFlowsTabProps {
  report?: ILiveFlowsReport;
  isLoading: boolean;
}

const getStepCardStyle = (status: LiveFlowStepStatus) => {
  switch (status) {
    case "healthy":
      return "border-emerald-200 bg-emerald-50/40";
    case "warning":
      return "border-amber-300 bg-amber-50/60";
    case "broken":
      return "border-red-300 bg-red-50/70";
    default:
      return "border-slate-200 bg-slate-50/50";
  }
};

const getStepBadge = (status: LiveFlowStepStatus) => {
  switch (status) {
    case "healthy":
      return {
        label: "Working",
        cls: "bg-emerald-100 text-emerald-800 border-emerald-200",
        icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />,
      };
    case "warning":
      return {
        label: "Needs Attention",
        cls: "bg-amber-100 text-amber-800 border-amber-200",
        icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />,
      };
    case "broken":
      return {
        label: "Failing",
        cls: "bg-red-100 text-red-800 border-red-200",
        icon: <XCircle className="w-3.5 h-3.5 text-red-600" />,
      };
    default:
      return {
        label: "No Recent Traffic",
        cls: "bg-slate-100 text-slate-600 border-slate-200",
        icon: <Clock className="w-3.5 h-3.5 text-slate-400" />,
      };
  }
};

export function LiveFlowsTab({ report, isLoading }: LiveFlowsTabProps) {
  if (isLoading || !report) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        Checking live Cart, Checkout, Payment, Login, and Register flows...
      </div>
    );
  }

  const hasBroken = report.pipelines.some((p) => p.overallStatus === "broken");
  const hasWarning = report.pipelines.some((p) => p.overallStatus === "warning");

  return (
    <div className="space-y-5">
      {/* Overall Live Flow Verdict */}
      <div
        className={`rounded-xl border px-4 py-3 flex items-start justify-between gap-3 text-xs ${
          hasBroken
            ? "bg-red-50 border-red-200 text-red-900"
            : hasWarning
            ? "bg-amber-50 border-amber-200 text-amber-900"
            : "bg-emerald-50/70 border-emerald-200 text-emerald-900"
        }`}
      >
        <div className="flex items-start gap-2.5">
          {hasBroken ? (
            <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          ) : hasWarning ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          )}
          <div>
            <p className="font-bold">{report.overallVerdict}</p>
            <p className="text-[11px] opacity-80 mt-0.5">
              Combines live API step telemetry (since server start) with 24h database outcomes.
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono opacity-75 shrink-0">
          Checked {format(new Date(report.checkedAt), "hh:mm:ss a")}
        </span>
      </div>

      {/* Step-by-Step Flow Pipelines */}
      {report.pipelines.map((pipeline) => (
        <div key={pipeline.id} className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {pipeline.id === "commerce" ? (
                <ShoppingCart className="w-4 h-4 text-slate-600" />
              ) : pipeline.id === "guest" ? (
                <UserCheck className="w-4 h-4 text-slate-600" />
              ) : (
                <Lock className="w-4 h-4 text-slate-600" />
              )}
              <div>
                <h2 className="text-sm font-bold text-slate-900">{pipeline.title}</h2>
                <p className="text-xs text-slate-500">{pipeline.subtitle}</p>
              </div>
            </div>
            <span
              className={`px-2.5 py-0.5 text-[10px] font-semibold uppercase rounded border ${
                getStepBadge(pipeline.overallStatus).cls
              }`}
            >
              {getStepBadge(pipeline.overallStatus).label}
            </span>
          </div>

          <div
            className={`p-4 grid grid-cols-1 gap-3 ${
              pipeline.steps.length === 2 ? "md:grid-cols-2" : "md:grid-cols-4"
            }`}
          >
            {pipeline.steps.map((step, idx) => {
              const badge = getStepBadge(step.status);
              return (
                <div key={step.id} className="relative flex items-stretch">
                  <div
                    className={`w-full rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 ${getStepCardStyle(
                      step.status
                    )}`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">{step.label}</span>
                        {badge.icon}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 truncate" title={step.endpoint}>
                        {step.endpoint}
                      </div>
                    </div>

                    <div className="space-y-1.5 text-[11px]">
                      <p className="text-slate-800 font-medium leading-snug">{step.summary}</p>
                      {step.issueDetail && (
                        <p className="text-[11px] font-semibold text-red-700 bg-white/80 border border-red-200 rounded px-2 py-1">
                          {step.issueDetail}
                        </p>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between text-[10px] font-mono text-slate-500">
                      <span>{step.avgDurationMs !== null ? `Speed: ${step.avgDurationMs}ms` : "Live + 24h DB"}</span>
                      <span>
                        {step.lastFailureAt
                          ? `Last fail ${format(new Date(step.lastFailureAt), "hh:mm a")}`
                          : step.lastSuccessAt
                          ? `Last OK ${format(new Date(step.lastSuccessAt), "hh:mm a")}`
                          : "24h DB + Live"}
                      </span>
                    </div>
                  </div>

                  {idx < pipeline.steps.length - 1 && (
                    <div className="hidden md:flex items-center justify-center px-1 text-slate-300">
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {/* Recent Flow Failures Feed (24h) */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200">
          <h3 className="text-sm font-bold text-slate-900">Recent Flow &amp; Customer Failures (Last 24h)</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Shows exact points where Payment, Checkout, Login, or System steps failed.
          </p>
        </div>
        {report.recentIssues.length === 0 ? (
          <div className="p-6 text-center text-xs text-emerald-700 bg-emerald-50/40">
            Zero payment, auth, or system failures recorded in the last 24 hours.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 text-xs">
            {report.recentIssues.map((issue, idx) => (
              <div key={`${issue.action}-${issue.createdAt}-${idx}`} className="px-4 py-2.5 flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <span className="font-mono text-[10px] font-semibold uppercase text-slate-500">
                    {issue.action}
                  </span>
                  <p className="text-slate-800">{issue.message}</p>
                </div>
                <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                  {format(new Date(issue.createdAt), "dd MMM, hh:mm:ss a")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
