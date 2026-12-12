export interface FormattedTrackingEvent {
  stageTag: string;
  headline: string;
  detail: string;
  location: string;
  isIssue: boolean;
  isDelivered: boolean;
}

/**
 * Converts raw courier scan jargon (e.g. "Manifested - Manifest uploaded", "AWB_ASSIGNED")
 * into clear, industry-standard e-commerce tracking labels.
 */
export function formatTrackingEventDisplay(ev: {
  status?: string;
  providerStatus?: string;
  activity?: string;
  description?: string;
  location?: string;
}): FormattedTrackingEvent {
  const rawLabel = String(ev.providerStatus || ev.status || ev.activity || "In Transit").trim();
  const rawDetail = String(ev.description || ev.activity || "").trim();
  const combinedLower = `${rawLabel} ${rawDetail}`.toLowerCase();

  const isIssue = /(bad|incomplete|ndr|undelivered|failed|rto|cancel|lost|damage|hold|delay)/.test(combinedLower);
  const isDelivered = /\bdelivered\b/.test(combinedLower) && !isIssue;

  let stageTag = "";
  let headline = rawLabel.replace(/_/g, " ");
  let detail = rawDetail;

  if (combinedLower.includes("bad/incomplete address") || combinedLower.includes("incomplete address")) {
    stageTag = "Address Issue";
    headline = "Incomplete or invalid delivery address";
  } else if (combinedLower.includes("pickup scheduled") || combinedLower.includes("pickupscheduled")) {
    stageTag = "Pickup Scheduled";
    headline = "Courier pickup scheduled";
  } else if (combinedLower.includes("manifest uploaded") || rawLabel.toLowerCase() === "manifested") {
    stageTag = "Packed";
    headline = "Order packed & ready for courier pickup";
  } else if (combinedLower.includes("awb assigned") || combinedLower.includes("awb_assigned")) {
    stageTag = "Courier Assigned";
    headline = rawDetail && rawDetail !== rawLabel ? rawDetail : "Courier partner assigned";
  } else if (combinedLower.includes("out for delivery") || combinedLower.includes("out_for_delivery")) {
    stageTag = "Out for Delivery";
    headline = "Out for delivery";
  } else if (isDelivered) {
    stageTag = "Delivered";
    headline = "Package delivered";
  } else if (combinedLower.includes("picked up") || combinedLower.includes("picked_up")) {
    stageTag = "Picked Up";
    headline = "Picked up by courier";
  } else if (combinedLower.includes("in transit") || combinedLower.includes("in_transit")) {
    stageTag = "In Transit";
    headline = rawDetail && rawDetail !== rawLabel ? rawDetail : "Package in transit";
  } else if (combinedLower.includes("cancel")) {
    stageTag = "Cancelled";
    headline = rawDetail && rawDetail.toLowerCase() !== rawLabel.toLowerCase() ? rawDetail : "Shipment cancelled";
  } else if (combinedLower.includes("rto")) {
    stageTag = "Return";
    headline = rawLabel.replace(/_/g, " ");
  } else if (isIssue) {
    stageTag = "Attention";
    headline = rawLabel.replace(/_/g, " ");
  } else {
    const dashIdx = rawLabel.indexOf(" - ");
    if (dashIdx > 0) {
      stageTag = rawLabel.slice(0, dashIdx).trim();
      headline = rawLabel.slice(dashIdx + 3).trim();
    } else if (ev.status) {
      stageTag = String(ev.status).replace(/_/g, " ");
    }
  }

  // Avoid showing redundant detail if it just repeats the stage or headline
  if (
    detail.toLowerCase() === rawLabel.toLowerCase() ||
    detail.toLowerCase() === headline.toLowerCase() ||
    detail.toLowerCase() === stageTag.toLowerCase()
  ) {
    detail = "";
  }

  return {
    stageTag,
    headline,
    detail,
    location: ev.location ? String(ev.location).replace(/_/g, " ") : "",
    isIssue,
    isDelivered,
  };
}
