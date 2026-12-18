import { shippingGet, shippingPost } from "./shippingApiClient";
import { 
  ShippingProvider, 
  CreateShipmentInput, 
  CreateShipmentResult, 
  ShippingRate, 
  TrackingInfoResult,
  GetRatesInput,
  PickupResult
} from "./ShippingProvider";
import { AppError } from "../errors/AppError";
import { logger } from "../utils/logger";
import { ENV } from "../config/env";
import { WarehouseRepository } from "../../modules/warehouse/warehouse.repository";
import {
  extractBearerOrRawToken,
  getNormalizedHeader,
  timingSafeTokenCompare,
} from "../utils/webhookAuth";

export class DelhiveryProvider implements ShippingProvider {
  
  private baseUrl = "https://track.delhivery.com";
  
  private getHeaders() {
    const token = ENV.DELHIVERY_API_KEY;
    if (!token) {
      throw new AppError("Delhivery API credentials not configured. Please add DELHIVERY_API_KEY in backend/.env or select Shiprocket.", 400);
    }
    return {
      "Authorization": `Token ${token}`,
      "Content-Type": "application/json"
    };
  }

  async createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    this.getHeaders();
    const token = ENV.DELHIVERY_API_KEY as string;
    const warehouse = input.warehouseId
      ? await WarehouseRepository.findById(input.warehouseId)
      : await WarehouseRepository.findDefault();
    if (!warehouse || !warehouse.pincode || !warehouse.city || !warehouse.state || !warehouse.addressLine1) {
      throw new AppError("Warehouse missing required address fields (pincode, city, state, or addressLine1)", 400);
    }

    const cleanPhone = (input.shippingAddress.phone || "").replace(/\D/g, "").slice(-10);
    if (!cleanPhone || cleanPhone.length !== 10) {
      throw new AppError("Customer phone number must contain a valid 10-digit mobile number for Delhivery dispatch.", 400);
    }
    const cleanPincode = (input.shippingAddress.pincode || "").replace(/\D/g, "").slice(0, 6);
    if (!cleanPincode || cleanPincode.length !== 6) {
      throw new AppError("Customer shipping pincode must be a 6-digit postal code.", 400);
    }

    const originPincode = String(warehouse.pincode).replace(/\D/g, "").slice(0, 6);
    const originCity = warehouse.city;
    const originState = warehouse.state;
    const warehouseRegisteredName = (warehouse.delhiveryWarehouseName || warehouse.name || "").trim();
    const warehousePhone = (warehouse.phone || "").replace(/\D/g, "").slice(-10);

    const cmuPayload = {
      shipments: [
        {
          name: input.shippingAddress.fullName,
          add: [input.shippingAddress.addressLine1, input.shippingAddress.addressLine2].filter(Boolean).join(", "),
          pin: cleanPincode,
          city: input.shippingAddress.city,
          state: input.shippingAddress.state,
          country: input.shippingAddress.country || "India",
          phone: cleanPhone,
          order: input.orderNumber,
          payment_mode: input.paymentMethod === "cod" ? "COD" : "Prepaid",
          return_pin: originPincode,
          return_city: originCity,
          return_phone: warehousePhone,
          return_add: [warehouse.addressLine1, warehouse.addressLine2].filter(Boolean).join(", "),
          return_state: originState,
          return_country: "India",
          products_desc: input.items.map((i) => `${i.name}${i.sku ? ` [${i.sku}]` : ""} x${i.quantity || 1}`).join(", "),
          quantity: input.items.reduce((sum, i) => sum + (i.quantity || 1), 0) || 1,
          total_amount: input.totalAmount,
          cod_amount: input.paymentMethod === "cod" ? input.totalAmount : 0,
          weight: Math.max(100, Math.round((Number(input.weight) || 0.5) * 1000)), // API expects grams
          length: Math.max(1, Math.round(Number(input.length) || 15)),
          breadth: Math.max(1, Math.round(Number(input.breadth) || 15)),
          height: Math.max(1, Math.round(Number(input.height) || 10)),
        }
      ],
      ...(warehouseRegisteredName
        ? {
            pickup_location: {
              name: warehouseRegisteredName,
              add: [warehouse.addressLine1, warehouse.addressLine2].filter(Boolean).join(", "),
              city: originCity,
              pin: originPincode,
              country: "India",
              phone: warehousePhone,
            },
          }
        : {}),
    };

    try {
      const formBody = `format=json&data=${encodeURIComponent(JSON.stringify(cmuPayload))}`;
      const response = await shippingPost(`${this.baseUrl}/api/cmu/create.json`, formBody, {
        headers: {
          Authorization: `Token ${token}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
      });

      const pkg = response.data?.packages?.[0];
      if (!pkg || (pkg.status && pkg.status !== "Success") || response.data?.success === false) {
        const msg =
          pkg?.remarks?.[0] ||
          response.data?.rmk ||
          response.data?.error ||
          "Failed to create Delhivery shipment";
        throw new AppError(String(msg), 400);
      }

      const waybill = pkg.waybill ? String(pkg.waybill).trim() : undefined;
      return {
        success: true,
        shipmentId: waybill || input.orderNumber,
        providerOrderId: input.orderNumber,
        awb: waybill,
        courierName: "Delhivery Surface",
        message: waybill
          ? `Shipment created in Delhivery (AWB: ${waybill})`
          : "Order pushed to Delhivery (AWB Pending)",
      };
    } catch (error: any) {
      if (error instanceof AppError) throw error;
      const errDetail =
        error.response?.data?.rmk ||
        error.response?.data?.packages?.[0]?.remarks?.[0] ||
        error.response?.data?.message ||
        error.message;
      logger.error(`Delhivery Create Shipment Error: ${JSON.stringify(error.response?.data || error.message)}`);
      throw new AppError(errDetail || "Failed to create Delhivery shipment", 400);
    }
  }

  /**
   * Creates a Reverse Pickup (RVP) shipment in Delhivery (Customer Doorstep -> Store Warehouse).
   */
  async createReverseShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    this.getHeaders(); // Fail fast if DELHIVERY_API_KEY is missing
    const token = ENV.DELHIVERY_API_KEY as string;
    const warehouse = input.warehouseId
      ? await WarehouseRepository.findById(input.warehouseId)
      : await WarehouseRepository.findDefault();

    if (!warehouse || !warehouse.pincode || !warehouse.city || !warehouse.state || !warehouse.addressLine1) {
      throw new AppError(
        "Warehouse shipping address is incomplete. Please configure Warehouse address, city, state, and pincode in Admin -> Warehouses.",
        400
      );
    }

    const cleanCustomerPhone = (input.shippingAddress.phone || "").replace(/\D/g, "").slice(-10);
    if (!cleanCustomerPhone || cleanCustomerPhone.length !== 10) {
      throw new AppError("Customer phone number must contain a valid 10-digit mobile number for Delhivery reverse pickup.", 400);
    }

    const cleanCustomerPin = (input.shippingAddress.pincode || "").replace(/\D/g, "").slice(0, 6);
    if (!cleanCustomerPin || cleanCustomerPin.length !== 6) {
      throw new AppError("Customer pickup pincode must be a valid 6-digit postal code for Delhivery reverse pickup.", 400);
    }

    const warehouseRegisteredName = (warehouse.delhiveryWarehouseName || warehouse.name || "").trim();
    if (!warehouseRegisteredName) {
      throw new AppError("Delhivery registered warehouse name is missing in Warehouse settings.", 400);
    }

    const cmuPayload = {
      shipments: [
        {
          order: input.orderNumber,
          payment_mode: "Pickup",
          name: input.shippingAddress.fullName,
          add: [input.shippingAddress.addressLine1, input.shippingAddress.addressLine2].filter(Boolean).join(", "),
          pin: cleanCustomerPin,
          city: input.shippingAddress.city,
          state: input.shippingAddress.state,
          country: input.shippingAddress.country || "India",
          phone: cleanCustomerPhone,
          products_desc: input.items.map((i) => `${i.name}${i.sku ? ` [${i.sku}]` : ""} x${i.quantity || 1}`).join(", ") || "Exchange Gear",
          quantity: input.items.reduce((sum, i) => sum + (i.quantity || 1), 0) || 1,
          cod_amount: 0,
          total_amount: Math.max(1, Number(input.totalAmount) || 1),
          weight: Math.max(100, Math.round((Number(input.weight) || 0.5) * 1000)),
          length: Math.max(1, Math.round(Number(input.length) || 15)),
          breadth: Math.max(1, Math.round(Number(input.breadth) || 15)),
          height: Math.max(1, Math.round(Number(input.height) || 10)),
          return_pin: String(warehouse.pincode).replace(/\D/g, "").slice(0, 6),
          return_city: warehouse.city,
          return_state: warehouse.state,
          return_country: warehouse.country || "India",
          return_phone: (warehouse.phone || "").replace(/\D/g, "").slice(-10),
          return_add: [warehouse.addressLine1, warehouse.addressLine2].filter(Boolean).join(", "),
          warehouse_name: warehouseRegisteredName,
        },
      ],
      pickup_location: {
        name: warehouseRegisteredName,
        add: [warehouse.addressLine1, warehouse.addressLine2].filter(Boolean).join(", "),
        city: warehouse.city,
        pin: String(warehouse.pincode).replace(/\D/g, "").slice(0, 6),
        country: warehouse.country || "India",
        phone: (warehouse.phone || "").replace(/\D/g, "").slice(-10),
      },
    };

    try {
      const formBody = `format=json&data=${encodeURIComponent(JSON.stringify(cmuPayload))}`;
      const response = await shippingPost(`${this.baseUrl}/api/cmu/create.json`, formBody, {
        headers: {
          Authorization: `Token ${token}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
      });

      const pkg = response.data?.packages?.[0];
      if (!pkg || (pkg.status && pkg.status !== "Success") || response.data?.success === false) {
        const msg =
          pkg?.remarks?.[0] ||
          response.data?.rmk ||
          response.data?.error ||
          "Failed to create Delhivery reverse pickup";
        throw new AppError(String(msg), 400);
      }

      return {
        success: true,
        shipmentId: pkg.waybill,
        providerOrderId: input.orderNumber,
        awb: pkg.waybill,
        courierName: "Delhivery Reverse",
        message: pkg.waybill
          ? `Delhivery reverse pickup scheduled (AWB: ${pkg.waybill})`
          : "Reverse pickup created in Delhivery",
      };
    } catch (error: any) {
      if (error instanceof AppError) throw error;
      const errDetail =
        error.response?.data?.rmk ||
        error.response?.data?.packages?.[0]?.remarks?.[0] ||
        error.response?.data?.message ||
        error.message;
      logger.error(`Delhivery Reverse Pickup Error: ${errDetail}`);
      throw new AppError(errDetail || "Failed to create Delhivery reverse pickup", 400);
    }
  }

  async requestPickup(shipmentId: string, providerOrderId?: string): Promise<PickupResult> {
    // Delhivery auto-schedules pickup upon manifest creation.
    // If explicit pickup location call is needed, it would be /fm/request/pb/generate/
    // We return success immediately.
    return {
      success: true,
      message: "Pickup auto-scheduled by Delhivery on creation"
    };
  }

  async generateLabel(shipmentId: string): Promise<string | null> {
    const headers = this.getHeaders();
    try {
      const response = await shippingGet(`${this.baseUrl}/api/p/packing_slip`, {
        params: { wbns: shipmentId },
        headers,
      });
      // Delhivery usually returns raw HTML or PDF buffers for this endpoint. 
      // Handling specifics would depend on business needs. For now, we return the track URL as a fallback label view.
      if (response.data?.packages?.length > 0) {
        return `https://track.delhivery.com/p/${shipmentId}`;
      }
      return null;
    } catch (error) {
      logger.error("Delhivery Label Generation Error", error);
      return null;
    }
  }

  async getShipmentByReference(orderRef: string): Promise<{ awb?: string; status?: string } | null> {
    const headers = this.getHeaders();
    try {
      const response = await shippingGet(`${this.baseUrl}/api/v1/packages/json/`, {
        params: { ref_ids: orderRef },
        headers,
      });
      const shipmentData = response.data?.ShipmentData?.[0]?.Shipment;
      if (!shipmentData) return null;
      return {
        awb: shipmentData.AWB ? String(shipmentData.AWB).trim() : undefined,
        status: shipmentData.Status?.Status,
      };
    } catch (error: any) {
      logger.warn(`Delhivery Reference Lookup Error (${orderRef}): ${error.response?.data?.message || error.message}`);
      return null;
    }
  }

  async getTrackingInfo(awb: string): Promise<TrackingInfoResult> {
    const headers = this.getHeaders();
    try {
      const response = await shippingGet(`${this.baseUrl}/api/v1/packages/json/`, {
        params: { waybill: awb },
        headers,
      });
      
      const shipmentData = response.data?.ShipmentData?.[0]?.Shipment;
      if (!shipmentData) {
        return { success: false, currentStatus: "UNKNOWN", events: [] };
      }

      const scans = Array.isArray(shipmentData.Scans) ? shipmentData.Scans : [];
      const mappedEvents = scans
        .map((scan: any) => {
          const detail = scan?.ScanDetail || scan || {};
          const rawScanStatus = detail.Scan || detail.ScanType || shipmentData.Status?.Status;
          return {
            status: rawScanStatus,
            providerStatus: rawScanStatus,
            location: detail.ScannedLocation || "",
            timestamp: detail.ScanDateTime,
            activity: detail.Instructions || rawScanStatus,
            description: detail.Instructions || rawScanStatus,
          };
        })
        .sort((a: any, b: any) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());

      const currentStatus =
        shipmentData.Status?.Status || mappedEvents[0]?.providerStatus || "UNKNOWN";

      const topStatus = String(shipmentData.Status?.Status || "").trim();
      const topInstructions = String(shipmentData.Status?.Instructions || "").trim();
      const topLocation = String(shipmentData.Status?.StatusLocation || "").trim();
      const topDate = shipmentData.Status?.StatusDateTime;
      if (
        topStatus &&
        (!mappedEvents[0] ||
          String(mappedEvents[0].providerStatus || "").trim().toLowerCase() !== topStatus.toLowerCase())
      ) {
        mappedEvents.unshift({
          status: topStatus,
          providerStatus: topStatus,
          location: topLocation,
          timestamp: topDate || new Date().toISOString(),
          activity: topInstructions || topStatus,
          description: topInstructions || topStatus,
        });
      }

      return {
        success: true,
        currentStatus,
        events: mappedEvents,
        estimatedDelivery: shipmentData.ExpectedDeliveryDate || shipmentData.PromisedDeliveryDate,
      };
    } catch (error: any) {
      logger.error(`Delhivery Tracking Error: ${error.response?.data?.message || error.message}`);
      return { success: false, currentStatus: "ERROR", events: [] };
    }
  }

  async getRates(input: GetRatesInput): Promise<ShippingRate[]> {
    const headers = this.getHeaders();
    try {
      // Step 1: Check Serviceability
      const servResponse = await shippingGet(`${this.baseUrl}/c/api/pin-codes/json/`, {
        params: { filter_codes: input.deliveryPincode },
        headers,
      });

      const pinData = servResponse.data.delivery_codes?.[0]?.postal_code;
      if (!pinData) return [];

      // Step 2: Fetch actual rate
      const warehouse = input.warehouseId
        ? await WarehouseRepository.findById(input.warehouseId)
        : await WarehouseRepository.findDefault();
      if (!warehouse || !warehouse.pincode) {
        throw new AppError("Warehouse origin pincode not configured", 500);
      }
      const originPincode = warehouse.pincode;
      
      const rateResponse = await shippingGet(`${this.baseUrl}/api/kinko/v1/invoice/charges/.json`, {
        params: {
          md: "S", // Surface
          ss: "Delivered",
          d_pin: input.deliveryPincode,
          o_pin: originPincode,
          cgm: input.weightKg * 1000 // Convert kg to grams
        },
        headers,
      });

      const rateData = rateResponse.data?.[0];
      if (!rateData || !rateData.total_amount) {
        return []; // No hardcoded fallback
      }

      return [
        {
          courierName: "Delhivery Surface",
          courierId: "delhivery_surface",
          rate: rateData.total_amount,
          estimatedDeliveryDays: pinData.sort_code,
          isCodAvailable: pinData.cod === "Y"
        }
      ];
    } catch (error: any) {
      logger.error(`Delhivery Rates Error: ${error.response?.data?.message || error.message}`);
      return [];
    }
  }

  async cancelShipment(shipmentId: string, awb: string, _providerOrderId?: string): Promise<boolean> {
    const cleanAwb = String(awb || shipmentId || "").trim();
    if (!cleanAwb) {
      throw new AppError("AWB is required to cancel Delhivery shipment", 400);
    }
    const headers = this.getHeaders();
    try {
      const response = await shippingPost(`${this.baseUrl}/api/p/edit`, {
        waybill: cleanAwb,
        cancellation: true
      }, { headers });
      const data = response.data;
      if (data && data.status === false) {
        const remark = String(data.rmk || data.error || data.message || "");
        if (/already\s*cancel|cancel/i.test(remark)) {
          return true;
        }
        const liveTrack = await this.getTrackingInfo(cleanAwb).catch(() => null);
        if (liveTrack?.success && /cancel/i.test(String(liveTrack.currentStatus || ""))) {
          return true;
        }
        throw new AppError(remark || "Failed to cancel Delhivery shipment", 400);
      }
      return true;
    } catch (error: any) {
      if (error instanceof AppError) throw error;
      const msg = String(
        error.response?.data?.rmk ||
        error.response?.data?.error ||
        error.response?.data?.message ||
        error.message ||
        ""
      );
      if (/already\s*cancel/i.test(msg)) {
        return true;
      }
      const liveTrack = await this.getTrackingInfo(cleanAwb).catch(() => null);
      if (liveTrack?.success && /cancel/i.test(String(liveTrack.currentStatus || ""))) {
        return true;
      }
      logger.error(`Delhivery Cancel Error: ${msg}`);
      throw new AppError(msg || "Failed to cancel Delhivery shipment", 500);
    }
  }

  async checkServiceability(deliveryPincode: string, weightKg: number, isCod: boolean): Promise<import("./ShippingProvider").ServiceabilityResult> {
    const headers = this.getHeaders();
    try {
      const servResponse = await shippingGet(`${this.baseUrl}/c/api/pin-codes/json/`, {
        params: { filter_codes: deliveryPincode },
        headers,
      });

      const pinData = servResponse.data.delivery_codes?.[0]?.postal_code;
      if (!pinData) {
        return { serviceable: false, codAvailable: false, provider: "delhivery" };
      }

      return {
        serviceable: true,
        codAvailable: pinData.cod === "Y",
        estimatedDays: parseInt(pinData.sort_code, 10) || undefined,
        provider: "delhivery"
      };
    } catch (error: any) {
      logger.error(`Delhivery Serviceability Error: ${error.response?.data?.message || error.message}`);
      return { serviceable: false, codAvailable: false, provider: "delhivery" };
    }
  }

  verifyWebhookSignature(payload: any, headers: Record<string, string>): boolean {
    const expectedToken = (ENV.DELHIVERY_WEBHOOK_TOKEN || process.env.DELHIVERY_WEBHOOK_TOKEN || "").trim();
    if (!expectedToken) {
      logger.warn("DELHIVERY_WEBHOOK_TOKEN not configured. Bypassing Delhivery webhook verification (NOT SECURE).");
      return true; // Bypass only if explicitly unconfigured
    }

    // Delhivery uses a static Authorization token (Bearer/Token) or custom x-delhivery-token header
    const authHeader = getNormalizedHeader(headers, "authorization");
    const token =
      (authHeader ? extractBearerOrRawToken(authHeader) : "") ||
      getNormalizedHeader(headers, "x-delhivery-token");

    if (!timingSafeTokenCompare(token, expectedToken, false)) {
      logger.warn("Delhivery webhook unauthorized (invalid or missing token)");
      return false;
    }

    return true;
  }
}
