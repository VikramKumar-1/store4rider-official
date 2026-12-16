import { NextRequest, NextResponse } from "next/server";
import { getRequestContext } from "../utils/requestContext";

export const applyRequestId = (req: NextRequest, res: NextResponse): NextResponse => {
  const reqId = getRequestContext()?.requestId || req.headers.get("x-request-id") || crypto.randomUUID();
  res.headers.set("x-request-id", reqId);
  return res;
};
