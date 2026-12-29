import { describe, it, expect } from "vitest";
import {
  formatIndianStateName,
  stripTrailingLocationSuffix,
  hasAddressContent,
  getOrderStreetLines,
  formatOrderStreetAddress,
  formatFullOrderAddress,
} from "../format";

describe("address formatting helpers", () => {
  describe("formatIndianStateName", () => {
    it("formats lowercase, spaceless, and abbreviated Indian states to canonical names", () => {
      expect(formatIndianStateName("maharashtra")).toBe("Maharashtra");
      expect(formatIndianStateName("MH")).toBe("Maharashtra");
      expect(formatIndianStateName("westbengal")).toBe("West Bengal");
      expect(formatIndianStateName("WB")).toBe("West Bengal");
      expect(formatIndianStateName("tamilnadu")).toBe("Tamil Nadu");
      expect(formatIndianStateName("TN")).toBe("Tamil Nadu");
      expect(formatIndianStateName("new delhi")).toBe("Delhi");
      expect(formatIndianStateName("NCT of Delhi")).toBe("Delhi");
      expect(formatIndianStateName("orissa")).toBe("Odisha");
      expect(formatIndianStateName("jammuandkashmir")).toBe("Jammu and Kashmir");
      expect(formatIndianStateName("pondicherry")).toBe("Puducherry");
      expect(formatIndianStateName("  MAHARASHTRA  ")).toBe("Maharashtra");
    });

    it("preserves unknown values trimmed and returns empty string for blank inputs", () => {
      expect(formatIndianStateName("")).toBe("");
      expect(formatIndianStateName(null)).toBe("");
      expect(formatIndianStateName(undefined)).toBe("");
      expect(formatIndianStateName("  California  ")).toBe("California");
    });
  });

  describe("stripTrailingLocationSuffix", () => {
    it("strips Snapmint-appended trailing city state pincode suffix without touching customer text", () => {
      expect(
        stripTrailingLocationSuffix(
          "D/203 Bhardwaj chs 2 floor rushivan kajupada Borivali east mumbai 400066 Mumbai Maharashtra 400066",
          "Mumbai",
          "Maharashtra",
          "400066"
        )
      ).toBe("D/203 Bhardwaj chs 2 floor rushivan kajupada Borivali east mumbai 400066");

      expect(
        stripTrailingLocationSuffix(
          "Hosur fasteners Maruthi nagar hosur Krishnagiri Tamil Nadu 635109",
          "Krishnagiri",
          "Tamil Nadu",
          "635109"
        )
      ).toBe("Hosur fasteners Maruthi nagar hosur");

      expect(
        stripTrailingLocationSuffix(
          "happy family purbaichapur North 24 Parganas West Bengal 700125",
          "North 24 Parganas",
          "West Bengal",
          "700125"
        )
      ).toBe("happy family purbaichapur");
    });

    it("handles commas, hyphens, optional trailing India, and state aliases/spaceless names", () => {
      expect(
        stripTrailingLocationSuffix(
          "12 MG Road, Krishnagiri, Tamil Nadu - 635109, India",
          "Krishnagiri",
          "tamilnadu",
          "635109"
        )
      ).toBe("12 MG Road");

      expect(
        stripTrailingLocationSuffix(
          "42 Park Street, Kolkata, WB 700016",
          "Kolkata",
          "westbengal",
          "700016"
        )
      ).toBe("42 Park Street");

      expect(
        stripTrailingLocationSuffix(
          "42 Park Street, Kolkata, West Bengal 700016",
          "Kolkata",
          "MH",
          "700016"
        )
      ).toBe("42 Park Street, Kolkata, West Bengal 700016");
    });

    it("handles city equal to state (e.g., Delhi, Chandigarh, Goa)", () => {
      expect(
        stripTrailingLocationSuffix("CP Block A Delhi Delhi 110001", "Delhi", "Delhi", "110001")
      ).toBe("CP Block A");
      expect(
        stripTrailingLocationSuffix("CP Block A Delhi 110001", "Delhi", "Delhi", "110001")
      ).toBe("CP Block A");
    });

    it("never strips when result would be shorter than 3 chars or ends with normal street text", () => {
      expect(
        stripTrailingLocationSuffix("Mumbai Maharashtra 400066", "Mumbai", "Maharashtra", "400066")
      ).toBe("Mumbai Maharashtra 400066");
      expect(
        stripTrailingLocationSuffix("D/203 Borivali east", "Mumbai", "Maharashtra", "400066")
      ).toBe("D/203 Borivali east");
      expect(
        stripTrailingLocationSuffix("Flat 12, Mumbai 400066", "Mumbai", "Maharashtra", "400066")
      ).toBe("Flat 12, Mumbai 400066");
    });

    it("preserves trailing 's' and normal characters when stripping suffix", () => {
      expect(
        stripTrailingLocationSuffix(
          "Bhardwaj chs Mumbai Maharashtra 400066",
          "Mumbai",
          "Maharashtra",
          "400066"
        )
      ).toBe("Bhardwaj chs");
    });
  });

  describe("hasAddressContent", () => {
    it("returns false for null, undefined, empty object, or whitespace-only fields", () => {
      expect(hasAddressContent(null)).toBe(false);
      expect(hasAddressContent(undefined)).toBe(false);
      expect(hasAddressContent({})).toBe(false);
      expect(hasAddressContent({ addressLine1: "   ", city: " ", country: "India" })).toBe(false);
    });

    it("returns true when any meaningful field is present", () => {
      expect(hasAddressContent({ street: "MG Road" })).toBe(true);
      expect(hasAddressContent({ pincode: "400066" })).toBe(true);
    });
  });

  describe("getOrderStreetLines / formatOrderStreetAddress", () => {
    it("never doubles address when street mirrors addressLine1 and addressLine2 is empty", () => {
      const addr = {
        addressLine1: "Flat 101, MG Road",
        street: "Flat 101, MG Road",
        addressLine2: "",
        city: "Mumbai",
        state: "Maharashtra",
        pincode: "400066",
      };
      expect(getOrderStreetLines(addr)).toEqual(["Flat 101, MG Road"]);
      expect(formatOrderStreetAddress(addr)).toBe("Flat 101, MG Road");
    });

    it("falls back to street when addressLine1 is missing or blank", () => {
      expect(
        getOrderStreetLines({ addressLine1: "   ", street: "45 Old Road", addressLine2: "" })
      ).toEqual(["45 Old Road"]);
    });

    it("keeps distinct addressLine2 and deduplicates exact or subset duplicate addressLine2", () => {
      expect(
        getOrderStreetLines({
          addressLine1: "Flat 101, Tower A",
          addressLine2: "Near Metro Station",
        })
      ).toEqual(["Flat 101, Tower A", "Near Metro Station"]);

      expect(
        getOrderStreetLines({
          addressLine1: "Flat 101, Tower A",
          addressLine2: "flat 101, tower a",
        })
      ).toEqual(["Flat 101, Tower A"]);

      expect(
        getOrderStreetLines({
          addressLine1: "2041 TILAK ROAD, Near Monarch",
          addressLine2: "Near Monarch",
        })
      ).toEqual(["2041 TILAK ROAD, Near Monarch"]);
    });
  });

  describe("formatFullOrderAddress", () => {
    it("formats full address cleanly without doubling, trailing Snapmint suffix, or lowercase state", () => {
      expect(
        formatFullOrderAddress({
          addressLine1:
            "D/203 Bhardwaj chs 2 floor rushivan kajupada Borivali east mumbai 400066 Mumbai Maharashtra 400066",
          street:
            "D/203 Bhardwaj chs 2 floor rushivan kajupada Borivali east mumbai 400066 Mumbai Maharashtra 400066",
          addressLine2: "",
          city: "Mumbai",
          state: "maharashtra",
          pincode: "400066",
          country: "India",
        })
      ).toBe(
        "D/203 Bhardwaj chs 2 floor rushivan kajupada Borivali east mumbai 400066, Mumbai, Maharashtra, 400066, India"
      );
    });

    it("falls back to secondary address when primary is empty object, and returns '' when both empty", () => {
      expect(
        formatFullOrderAddress(
          {},
          {
            street: "12 Park Street",
            city: "Kolkata",
            state: "westbengal",
            pincode: "700016",
          }
        )
      ).toBe("12 Park Street, Kolkata, West Bengal, 700016, India");

      expect(formatFullOrderAddress({}, null)).toBe("");
      expect(formatFullOrderAddress(null, undefined)).toBe("");
    });
  });
});
