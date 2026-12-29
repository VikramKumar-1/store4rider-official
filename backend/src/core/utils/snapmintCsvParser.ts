import Papa from "papaparse";
import ExcelJS from "exceljs";
import { formatIndianStateName, stripTrailingLocationSuffix } from "@store4riders/shared-utils";
import { ValidationError } from "../errors/AppError";

export interface ParsedSnapmintOrderRow {
  loanAppId: string;
  authorizedDate?: string;
  parsedAuthorizedDate?: Date;
  productName?: string;
  sku: string;
  orderValue: number;
  customerName: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  state: string;
  email: string;
}

/**
 * Parses Snapmint's "Authorized Date" (ISO from Excel Date, M/D/YYYY, DD/MM/YYYY, or YYYY-MM-DD).
 */
export function parseSnapmintAuthorizedDate(raw?: string): Date | undefined {
  const s = String(raw || "").trim();
  if (!s) return undefined;

  // 1. ISO / YYYY-MM-DD date or datetime
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    // If it already has an explicit timezone (Z or +HH:MM / -HH:MM), parse directly
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
      const d = new Date(s);
      return Number.isNaN(d.getTime()) ? undefined : d;
    }
    // Date + time without timezone (e.g. "2026-11-28 00:22:27"): treat as IST (+05:30)
    const dtMatch = s.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (dtMatch) {
      const [, datePart, hh, mm, ss = "00"] = dtMatch;
      const d = new Date(`${datePart}T${hh!.padStart(2, "0")}:${mm}:${ss}+05:30`);
      return Number.isNaN(d.getTime()) ? undefined : d;
    }
    // Date-only "YYYY-MM-DD": treat as 12:00:00 IST
    const dateOnlyMatch = s.match(/^(\d{4}-\d{2}-\d{2})$/);
    if (dateOnlyMatch) {
      const d = new Date(`${dateOnlyMatch[1]}T12:00:00+05:30`);
      return Number.isNaN(d.getTime()) ? undefined : d;
    }
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }

  // 2. Slash or dash separated: M/D/YYYY (Snapmint default) or DD/MM/YYYY, with optional HH:mm(:ss)
  const match = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (match) {
    const p1 = Number(match[1]);
    const p2 = Number(match[2]);
    const year = Number(match[3]);
    const hour = match[4] ? Number(match[4]) : 12;
    const minute = match[5] ? Number(match[5]) : 0;
    const second = match[6] ? Number(match[6]) : 0;

    // Snapmint Authorized Date uses M/D/YYYY; fall back to D/M/YYYY if p1 > 12
    let month = p1;
    let day = p2;
    if (p1 > 12 && p2 <= 12) {
      day = p1;
      month = p2;
    }

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      // Construct in IST (+05:30) so calendar date matches Indian timezone
      const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}+05:30`;
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? undefined : d;
    }
  }

  const fallback = new Date(s);
  return Number.isNaN(fallback.getTime()) ? undefined : fallback;
}

const HEADER_ALIASES: Record<string, keyof ParsedSnapmintOrderRow> = {
  "loan app id": "loanAppId",
  "loanappid": "loanAppId",
  "loan_app_id": "loanAppId",
  "authorized date": "authorizedDate",
  "authorizeddate": "authorizedDate",
  "product name": "productName",
  "productname": "productName",
  "sku code": "sku",
  "skucode": "sku",
  "sku": "sku",
  "order value": "orderValue",
  "ordervalue": "orderValue",
  "customer name": "customerName",
  "customername": "customerName",
  "phone number": "phone",
  "phonenumber": "phone",
  "phone": "phone",
  "mobile": "phone",
  "shipping address": "address",
  "shippingaddress": "address",
  "shipping city": "city",
  "shippingcity": "city",
  "shipping zip": "pincode",
  "shippingzip": "pincode",
  "shipping state": "state",
  "shippingstate": "state",
  "email id": "email",
  "emailid": "email",
  "email": "email",
};

function normalizeHeader(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function cellToString(val: any): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) {
    // ExcelJS reads Excel date/time cells into UTC fields without timezone info.
    // Preserve the wall-clock date/time in IST (+05:30), defaulting 00:00:00 to 12:00:00 IST.
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, "0");
    const d = String(val.getUTCDate()).padStart(2, "0");
    const hhNum = val.getUTCHours();
    const mmNum = val.getUTCMinutes();
    const ssNum = val.getUTCSeconds();
    const isMidnight = hhNum === 0 && mmNum === 0 && ssNum === 0;
    const hh = String(isMidnight ? 12 : hhNum).padStart(2, "0");
    const mm = String(mmNum).padStart(2, "0");
    const ss = String(ssNum).padStart(2, "0");
    return `${y}-${m}-${d}T${hh}:${mm}:${ss}+05:30`;
  }
  if (typeof val === "object") {
    if ("text" in val && val.text !== undefined) return String(val.text).trim();
    if ("result" in val && val.result !== undefined) return String(val.result).trim();
  }
  return String(val).trim();
}

function mapRawRow(raw: Record<string, any>, rowIndex: number): ParsedSnapmintOrderRow {
  const mapped: Partial<Record<keyof ParsedSnapmintOrderRow, string>> = {};
  for (const [k, v] of Object.entries(raw)) {
    const alias = HEADER_ALIASES[normalizeHeader(k)];
    if (alias) {
      mapped[alias] = cellToString(v);
    }
  }

  const loanAppId = (mapped.loanAppId || "").trim();
  const sku = (mapped.sku || "").trim();
  const orderValue = Number(String(mapped.orderValue || "0").replace(/[^0-9.]/g, ""));
  const customerName = (mapped.customerName || "").trim();
  const rawPhone = (mapped.phone || "").replace(/\D/g, "");
  const phone = rawPhone.slice(-10);
  const rawAddress = (mapped.address || "").trim();
  const city = (mapped.city || "").trim();
  const pincode = (mapped.pincode || "").replace(/\D/g, "").slice(0, 6);
  const rawState = (mapped.state || "").trim();
  const state = formatIndianStateName(rawState);
  const address = stripTrailingLocationSuffix(rawAddress, city, rawState, pincode);
  const email = (mapped.email || "").trim();

  if (!loanAppId) {
    throw new ValidationError(`Row ${rowIndex}: Missing Loan App Id`);
  }
  if (!sku) {
    throw new ValidationError(`Row ${rowIndex} (Loan App Id ${loanAppId}): Missing SKU Code`);
  }
  if (!Number.isFinite(orderValue) || orderValue <= 0) {
    throw new ValidationError(`Row ${rowIndex} (Loan App Id ${loanAppId}): Invalid Order Value`);
  }
  if (!customerName) {
    throw new ValidationError(`Row ${rowIndex} (Loan App Id ${loanAppId}): Missing Customer Name`);
  }
  if (phone.length !== 10) {
    throw new ValidationError(`Row ${rowIndex} (Loan App Id ${loanAppId}): Invalid 10-digit Phone Number`);
  }
  if (!address || !city || pincode.length !== 6 || !state) {
    throw new ValidationError(`Row ${rowIndex} (Loan App Id ${loanAppId}): Incomplete shipping address/city/zip/state`);
  }

  return {
    loanAppId,
    authorizedDate: mapped.authorizedDate,
    parsedAuthorizedDate: parseSnapmintAuthorizedDate(mapped.authorizedDate),
    productName: mapped.productName,
    sku,
    orderValue,
    customerName,
    phone,
    address,
    city,
    pincode,
    state,
    email,
  };
}

/**
 * Parses a raw Snapmint portal CSV or XLSX export into normalized order rows.
 */
export async function parseSnapmintOrdersFile(
  buffer: Buffer,
  filename: string
): Promise<ParsedSnapmintOrderRow[]> {
  const lowerName = String(filename || "").toLowerCase();
  let rawRows: Record<string, any>[] = [];

  if (lowerName.endsWith(".xlsx") || lowerName.endsWith(".xls")) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const worksheet = workbook.getWorksheet("allOrders") || workbook.worksheets[0];
    if (!worksheet) {
      throw new ValidationError("No worksheet found in the uploaded Excel file");
    }

    const headers: string[] = [];
    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) {
        row.eachCell((cell, colNumber) => {
          headers[colNumber] = cellToString(cell.value);
        });
        return;
      }

      const rowObj: Record<string, any> = {};
      let hasData = false;
      headers.forEach((header, colIdx) => {
        if (!header) return;
        const val = cellToString(row.getCell(colIdx).value);
        if (val) hasData = true;
        rowObj[header] = val;
      });
      if (hasData) rawRows.push(rowObj);
    });
  } else {
    const csvText = buffer.toString("utf8");
    const parsed = Papa.parse(csvText, {
      header: true,
      skipEmptyLines: true,
    });
    if (parsed.errors && parsed.errors.length > 0 && (!parsed.data || parsed.data.length === 0)) {
      throw new ValidationError(`Failed to parse CSV: ${parsed.errors[0].message}`);
    }
    rawRows = (parsed.data || []) as Record<string, any>[];
  }

  if (rawRows.length === 0) {
    throw new ValidationError("Uploaded file contains no order rows");
  }

  return rawRows.map((row, idx) => mapRawRow(row, idx + 2));
}
