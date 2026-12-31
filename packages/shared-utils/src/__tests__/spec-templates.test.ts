import { describe, it, expect } from "vitest";
import {
  CATEGORY_SPEC_DEFINITIONS,
  resolveCategorySpecDefinitions,
  buildSpecificationsFromTemplate,
  resolveProductSpecificationsFromTree,
  parseMultiSelectSpecTokens,
  toggleMultiSelectSpecToken,
  normalizeMultiSelectPresets,
} from "../spec-templates";

describe("Category Specifications & Attributes Template Utilities", () => {
  it("prioritizes explicit specDefinitions on primary category over default blueprints", () => {
    const customFields = [
      { key: "capacity", label: "Dry Bag Volume" },
      { key: "waterproof", label: "Waterproof Rating" },
    ];

    const resolved = resolveCategorySpecDefinitions({
      categories: [
        { name: "Dry Bags", slug: "dry-bags", attributeSetCode: "Saddle Bag", specDefinitions: customFields },
        { name: "Luggage", slug: "luggage", attributeSetCode: "Saddle Bag", specDefinitions: CATEGORY_SPEC_DEFINITIONS["Saddle Bag"].fields },
      ],
    });

    expect(resolved).toHaveLength(2);
    expect(resolved[0].label).toBe("Dry Bag Volume");
    expect(resolved[1].label).toBe("Waterproof Rating");
  });

  it("inherits parent category specDefinitions when subcategory template is empty", () => {
    const parentCustomFields = [
      { key: "capacity", label: "Storage Volume" },
      { key: "magnetic_non_magnetic", label: "Mounting System" },
    ];

    const resolved = resolveCategorySpecDefinitions({
      categories: [
        { name: "Dry Bags", slug: "dry-bags", specDefinitions: [] },
        { name: "Luggage", slug: "motorcycle-bags-bike-luggage", specDefinitions: parentCustomFields },
      ],
    });

    expect(resolved).toEqual(parentCustomFields);
  });

  it("falls back to detected category blueprint when DB categories have no saved specDefinitions", () => {
    const resolved = resolveCategorySpecDefinitions({
      categories: [{ name: "Motorcycle Bags / Bike Luggage", slug: "motorcycle-bags-bike-luggage", specDefinitions: [] }],
    });

    expect(resolved.map((f) => f.key)).toEqual([
      "capacity",
      "magnetic_non_magnetic",
      "waterproof",
      "closure_type",
      "rain_cover",
      "convertible_in_backpack",
      "material",
      "country_of_origin",
    ]);
  });

  it("normalizes Magento legacy attributeSetCode aliases like Tank Bag and Pants cleanly", () => {
    const bagTemplate = resolveCategorySpecDefinitions({
      categories: [{ name: "Tank Bags", slug: "tank-bags", attributeSetCode: "Tank Bag" }],
    });
    expect(bagTemplate.some((f) => f.key === "capacity")).toBe(true);
    expect(bagTemplate.some((f) => f.key === "magnetic_non_magnetic")).toBe(true);

    const pantTemplate = resolveCategorySpecDefinitions({
      categories: [],
      productAttributeSetCode: "Pants",
    });
    expect(pantTemplate.some((f) => f.key === "certification")).toBe(true);
  });

  it("smartly extracts factual product specs for Luggage/Dry Bag without exposing unconfigured keys", () => {
    const template = CATEGORY_SPEC_DEFINITIONS["Saddle Bag"].fields;
    const rawAttributes = {
      condition: "New",
      brand: "Rynox Gear",
      suitable_for_tank: "No", // Unconfigured key — must NOT leak
      convertible_in_backpack: "No",
      magnetic_non_magnetic: "Non Magnetic",
      ship_cost: "0.000000",
    };

    const specs = buildSpecificationsFromTemplate(template, rawAttributes, {
      extractionMode: "suggest",
      name: "Rynox Expedition Dry Bag 2 - Stormproof - 15 ltr",
      shortDescription:
        "<p>Rynox Dry Bag 2 - 100% waterproof 15 ltr. capacity dry bag for riders who need more luggage space.</p>",
      description:
        "<p>It is made from super strong vinyl coated waterproof fabric and the main compartment has roll-top closure. Radio frequency heat welded seams ensure that water can't get inside. Result - 100% waterproof.</p>",
      countryOfManufacture: "India",
    });

    expect(specs).toEqual([
      { key: "capacity", label: "Luggage Volume / Capacity", value: "15 Litres", isHighlight: false },
      { key: "magnetic_non_magnetic", label: "Mounting System", value: "Non Magnetic", isHighlight: false },
      {
        key: "waterproof",
        label: "Water Resistance",
        value: "100% Waterproof (Heat-Welded Seams)",
        isHighlight: true,
      },
      { key: "closure_type", label: "Closure / Fastening", value: "Roll-Top Closure", isHighlight: false },
      {
        key: "convertible_in_backpack",
        label: "Backpack / Shoulder Conversion",
        value: "No",
        isHighlight: false,
      },
      {
        key: "material",
        label: "Fabric & Outer Construction",
        value: "Vinyl-Coated Waterproof Fabric",
        isHighlight: false,
      },
      { key: "country_of_origin", label: "Country of Origin", value: "India", isHighlight: false },
    ]);
    expect(specs.find((s) => s.key === "suitable_for_tank")).toBeUndefined();
  });

  it("extracts rich specs even when category only uses Default fields and DB attributes only contain Origin", () => {
    const specs = buildSpecificationsFromTemplate(
      CATEGORY_SPEC_DEFINITIONS.Default.fields,
      { country_of_origin: "India", condition: "New" },
      {
        extractionMode: "suggest",
        name: "Rynox Expedition Dry Bag 2 - Stormproof - 15 ltr",
        shortDescription: "<p>100% waterproof 15 ltr. capacity dry bag.</p>",
        description:
          "<p>Made from super strong vinyl coated waterproof fabric with heat welded seams. Comes with 1 year manufacturer warranty.</p>",
        countryOfManufacture: "India",
      }
    );

    expect(specs.map((s) => ({ label: s.label, value: s.value }))).toEqual([
      { label: "Material / Construction", value: "Vinyl-Coated Waterproof Fabric" },
      { label: "Water Resistance", value: "100% Waterproof (Heat-Welded Seams)" },
      { label: "Country of Origin", value: "India" },
      { label: "Warranty Period", value: "1 Year Manufacturer Warranty" },
    ]);
  });

  it("respects custom admin field keys and negations when extracting helmet and glove specs", () => {
    const customGloveTemplate = [
      { key: "shell_construction", label: "Construction Material" },
      { key: "touchscreen_support", label: "Touchscreen Friendly" },
      { key: "warranty_info", label: "Warranty Period" },
    ];

    const gloveSpecs = buildSpecificationsFromTemplate(
      customGloveTemplate,
      { condition: "New" },
      {
        extractionMode: "suggest",
        name: "BBG Breeze Gloves",
        description:
          "<p>Constructed from perforated leather and nylon mesh. The mobile touchscreen will not work due to coating wear. There is no warranty.</p>",
      }
    );

    expect(gloveSpecs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "shell_construction", value: "Nylon Mesh / Perforated Leather" },
      { key: "touchscreen_support", value: "No" },
      { key: "warranty_info", value: "No Warranty" },
    ]);
  });

  it("orders deeper child category before shallow root category when resolving category tree specs", () => {
    const parentCustom = [{ key: "warranty", label: "General Warranty" }];
    const childCustom = [
      { key: "capacity", label: "Dry Bag Capacity" },
      { key: "waterproof", label: "Waterproof Rating" },
    ];

    const categoryTree = [
      {
        _id: "root_lug",
        name: "Motorcycle Bags / Bike Luggage",
        slug: "motorcycle-bags-bike-luggage",
        specDefinitions: parentCustom,
        children: [
          {
            _id: "leaf_dry",
            name: "Dry Bags",
            slug: "dry-bags",
            specDefinitions: childCustom,
          },
        ],
      },
    ];

    const resolved = resolveProductSpecificationsFromTree(categoryTree, {
      categorySlugs: ["motorcycle-bags-bike-luggage", "dry-bags"],
      name: "Rynox Dry Bag 15 Ltr",
      attributes: {
        capacity: "15 Litres",
        waterproof: "100% Waterproof (Heat-Welded Seams)",
      },
      description: "<p>100% waterproof 15 ltr dry bag with heat welded seams.</p>",
    });

    expect(resolved.categorySpecTemplate).toEqual(childCustom);
    expect(resolved.specifications.map((s) => ({ label: s.label, value: s.value }))).toEqual([
      { label: "Dry Bag Capacity", value: "15 Litres" },
      { label: "Waterproof Rating", value: "100% Waterproof (Heat-Welded Seams)" },
    ]);
  });

  it("builds PDP specifications strictly from the category template and excludes unconfigured raw attributes", () => {
    const template = CATEGORY_SPEC_DEFINITIONS["Saddle Bag"].fields;
    const rawAttributes = {
      suitable_for_tank: "No", // Not in Saddle Bag template -> must NOT appear
      convertible_in_backpack: "No",
      magnetic_non_magnetic: "Non Magnetic",
      Condition: "New", // Junk value -> must NOT appear
      size_chart_01: "<table><tr><td>M</td></tr></table>", // HTML -> must NOT appear
    };

    const specs = buildSpecificationsFromTemplate(template, rawAttributes);

    expect(specs).toEqual([
      {
        key: "magnetic_non_magnetic",
        label: "Mounting System",
        value: "Non Magnetic",
        isHighlight: false,
      },
      {
        key: "convertible_in_backpack",
        label: "Backpack / Shoulder Conversion",
        value: "No",
        isHighlight: false,
      },
    ]);
    expect(specs.find((s) => s.key === "suitable_for_tank")).toBeUndefined();
  });

  it("uses exact template order and custom labels even when attributes map has different insertion order", () => {
    const template = [
      { key: "certification", label: "Homologation Standard" },
      { key: "material", label: "Shell Compound" },
      { key: "closure_type", label: "Strap Lock" },
    ];

    const specs = buildSpecificationsFromTemplate(template, {
      closure_type: "Double D-Ring",
      material: "Carbon Fiber",
      certification: "ECE 22.06",
      extra_unconfigured_key: "Ignored Value",
    });

    expect(specs.map((s) => s.label)).toEqual([
      "Homologation Standard",
      "Shell Compound",
      "Strap Lock",
    ]);
    expect(specs[0].isHighlight).toBe(true);
    expect(specs[1].isHighlight).toBe(true);
    expect(specs[2].isHighlight).toBe(true);
  });

  it("resolves category spec template and specifications from a nested categoryTree using category alias or parent", () => {
    const categoryTree = [
      {
        _id: "lug_root",
        name: "Motorcycle Bags / Bike Luggage",
        slug: "motorcycle-bags-bike-luggage",
        specDefinitions: [
          { key: "capacity", label: "Capacity" },
          { key: "magnetic_non_magnetic", label: "Mounting System" },
          { key: "convertible_in_backpack", label: "Backpack / Shoulder Conversion" },
        ],
        children: [
          {
            _id: "dry_leaf",
            name: "Dry Bags",
            slug: "dry-bags",
            specDefinitions: [],
          },
        ],
      },
    ];

    const resolved = resolveProductSpecificationsFromTree(categoryTree, {
      categoryId: "dry-bags",
      categorySlugs: ["dry-bags", "motorcycle-bags-bike-luggage"],
      attributes: {
        suitable_for_tank: "No",
        convertible_in_backpack: "No",
        magnetic_non_magnetic: "Non Magnetic",
      },
    });

    expect(resolved.categorySpecTemplate).toHaveLength(3);
    expect(resolved.specifications).toEqual([
      {
        key: "magnetic_non_magnetic",
        label: "Mounting System",
        value: "Non Magnetic",
        isHighlight: false,
      },
      {
        key: "convertible_in_backpack",
        label: "Backpack / Shoulder Conversion",
        value: "No",
        isHighlight: false,
      },
    ]);
  });

  it("renders admin customSpecs first and deduplicates overlapping template/description specs like Warranty", () => {
    const specs = buildSpecificationsFromTemplate(
      CATEGORY_SPEC_DEFINITIONS.Default.fields,
      { country_of_origin: "India" },
      {
        name: "Rynox Expedition Dry Bag 2",
        description: "<p>100% waterproof bag. Comes with 1 year manufacturer warranty.</p>",
        countryOfManufacture: "India",
        customSpecs: [
          { label: "Warranty", value: "2 Years Official Brand Warranty" },
          { label: "Battery Backup", value: "12 Hours" },
        ],
      }
    );

    // Admin customSpecs appear first
    expect(specs[0]).toMatchObject({ label: "Warranty", value: "2 Years Official Brand Warranty" });
    expect(specs[1]).toMatchObject({ label: "Battery Backup", value: "12 Hours" });

    // Warranty must NOT appear twice (description's "1 Year Manufacturer Warranty" is deduplicated)
    const warrantyRows = specs.filter((s) => s.label.toLowerCase().includes("warranty"));
    expect(warrantyRows).toHaveLength(1);
    expect(specs.find((s) => s.label === "Country of Origin")?.value).toBe("India");
  });

  it("extracts admin-configured gloves & jacket specs including knuckle/palm, CE EN13594, visor wipe, style/fit, and negated touchscreen", () => {
    const glovesTemplate = [
      { key: "material", label: "Material / Construction" },
      { key: "knuckle_palm_protection", label: "Knuckle & Palm Protection" },
      { key: "t", label: "Touchscreen compatible" },
      { key: "visor_wipe", label: "Visor Wipe available" },
      { key: "ce_certification", label: "CE certification" },
    ];

    const tornadoSpecs = buildSpecificationsFromTemplate(glovesTemplate, null, {
      extractionMode: "suggest",
      name: "Rynox Tornado Pro 5 Gloves",
      shortDescription:
        "<p>Combine a carbon-fibre floating knuckle protector, D3O impact foam, 3D-mesh ventilation, and an integrated visor wipe.</p>",
      description: "<p>Full-grain leather palm with touchscreen compatible fingertips. CE certified EN13594:2015-1.</p>",
    });

    expect(tornadoSpecs).toEqual([
      { key: "material", label: "Material / Construction", value: "Breathable Mesh / Full-Grain Leather", isHighlight: false },
      { key: "knuckle_palm_protection", label: "Knuckle & Palm Protection", value: "Carbon Fiber Knuckle Protectors", isHighlight: true },
      { key: "t", label: "Touchscreen compatible", value: "Yes (Touchscreen Compatible)", isHighlight: false },
      { key: "visor_wipe", label: "Visor Wipe available", value: "Yes", isHighlight: false },
      { key: "ce_certification", label: "CE certification", value: "CE Certified (EN 13594:2015-1) • D3O", isHighlight: true },
    ]);

    const negatedTouchSpecs = buildSpecificationsFromTemplate(glovesTemplate, null, {
      extractionMode: "suggest",
      name: "BBG Breeze Bike Gloves",
      description:
        "<p>Perforated leather and nylon mesh. The mobile touchscreen enabling layer is damaged. So mobile touchscreen will not work.</p>",
    });
    expect(negatedTouchSpecs.find((s) => s.key === "t")?.value).toBe("No");

    const jacketTemplate = [
      { key: "style_fit", label: "Style/Fit" },
      { key: "external_pockets", label: "External Pockets" },
    ];
    const jacketSpecs = buildSpecificationsFromTemplate(jacketTemplate, null, {
      extractionMode: "suggest",
      name: "Rynox Touring Jacket",
      shortDescription: "<p>Sport touring fit with 4 external pockets for long highway rides.</p>",
    });
    expect(jacketSpecs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "style_fit", value: "Sport Touring" },
      { key: "external_pockets", value: "4" },
    ]);
  });

  it("avoids FAQ question waterproof false positives and extracts hyphenated warranties, nubuck/polyamide, and bike models", () => {
    const specs = buildSpecificationsFromTemplate(
      [
        { key: "material", label: "Material / Construction" },
        { key: "waterproof", label: "Water Resistance" },
        { key: "warranty", label: "Warranty Period" },
        { key: "motorcycle_model", label: "Compatible Motorcycle Model(s)" },
      ],
      null,
      {
        extractionMode: "suggest",
        name: "K&N Air Filter for Meteor 350, Classic 350 & Hunter 350",
        shortDescription: "<p>Backed by an 18-month warranty. Water-resistant and windproof rather than fully waterproof.</p>",
        description: "<p>Made from 1.8mm Nubuck leather and polyamide-elastane blend.</p><p>Q4: Are these waterproof?</p><p>No, use a rain cover.</p>",
      }
    );

    expect(specs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "material", value: "Polyamide-Elastane Blend / Nubuck Leather" },
      { key: "waterproof", value: "Water-Resistant" },
      { key: "warranty", value: "18 Months Manufacturer Warranty" },
      { key: "motorcycle_model", value: "Meteor 350, Classic 350 & Hunter 350" },
    ]);

    const rangeSpecs = buildSpecificationsFromTemplate(
      [
        { key: "weight", label: "Weight" },
        { key: "warranty", label: "Warranty Period" },
      ],
      null,
      {
        extractionMode: "suggest",
        name: "Touring Carbon Helmet",
        shortDescription: "<p>Weighs around 1450g and comes with a 2-3 years warranty.</p>",
      }
    );
    expect(rangeSpecs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "weight", value: "1450 g" },
      { key: "warranty", value: "2-3 Years Manufacturer Warranty" },
    ]);
  });

  it("does not override a specific child category blueprint (Gloves) with generic Default specs from parent (Riding Gear)", () => {
    const resolved = resolveCategorySpecDefinitions({
      categories: [
        { name: "Riding Gloves", slug: "riding-gloves", specDefinitions: [] },
        {
          name: "Riding Gear",
          slug: "riding-gear",
          specDefinitions: [{ key: "warranty", label: "Warranty Period" }],
        },
      ],
    });
    expect(resolved.some((f) => f.key === "knuckle_protection")).toBe(true);
  });

  it("extracts specs from HTML specification tables while still stripping size chart tables", () => {
    const specs = buildSpecificationsFromTemplate(
      [
        { key: "material", label: "Material / Construction" },
        { key: "waterproof", label: "Water Resistance" },
        { key: "warranty", label: "Warranty Period" },
      ],
      null,
      {
        name: "MadDog Prime Auxiliary Light",
        shortDescription: "<p>Dual-beam auxiliary light with an 18-month warranty.</p>",
        description: `
          <h2>Specifications</h2>
          <table>
            <tbody>
              <tr><td>IP Rating</td><td>IP67, water and dust resistant</td></tr>
              <tr><td>Materials</td><td>Polycarbonate lens and aluminum housing</td></tr>
              <tr><td>Warranty</td><td>18-month replacement warranty on lights and switch only</td></tr>
            </tbody>
          </table>
          <div class="catalog-size-chart">
            <table>
              <tr><th>Size</th><th>Palm Width (cm)</th></tr>
              <tr><td>M</td><td>100% Kevlar</td></tr>
            </table>
          </div>
        `,
      }
    );

    expect(specs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "material", value: "Polycarbonate lens and aluminum housing" },
      { key: "waterproof", value: "IP67 Waterproof" },
      { key: "warranty", value: "18 Months Manufacturer Warranty" },
    ]);
  });

  it("extracts ECE R-22.06 without leaking microfibre cloth into Helmet Shell Material, and extracts Short Biking Boots / Riding Sneakers specs cleanly", () => {
    const helmetSpecs = buildSpecificationsFromTemplate(
      [
        { key: "material", label: "Shell Material & Sizes" },
        { key: "ece", label: "Safety Certifications" },
      ],
      null,
      {
        extractionMode: "suggest",
        name: "Axor Apex Hunter Helmets - Gloss",
        description:
          "<p>Built with an ABS shell, ECE R-22.06, DOT and ISI certification. Mild soap, water and a microfibre cloth are enough for a gloss shell.</p>",
      }
    );

    expect(helmetSpecs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "material", value: "High-Impact ABS" },
      { key: "ece", value: "ECE 22.06 & DOT & ISI" },
    ]);

    const sneakerSpecs = buildSpecificationsFromTemplate(
      [
        { key: "boot_type", label: "Boot Classification" },
        { key: "material", label: "Upper Material" },
        { key: "ankle_protection", label: "Ankle & Shin Protection" },
        { key: "sole_grip", label: "Sole & Grip" },
      ],
      null,
      {
        extractionMode: "suggest",
        name: "Amaroq Urbane Motorcycle Sneakers",
        description: `
          <ul>
            <li>Crafted from a durable combination of genuine leather and microfiber.</li>
            <li>Thermoformed TPU-reinforced toe and heel protection and visco-elastic ankle protectors.</li>
            <li>Durable TPR (Thermoplastic Rubber) outsole.</li>
          </ul>
          <table>
            <tr><th>Sole</th><td>Anti-Slip TPR Outsole</td></tr>
            <tr><th>Category Compatibility</th><td>Short Biking Boots / Riding Sneakers</td></tr>
          </table>
        `,
      }
    );

    expect(sneakerSpecs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "boot_type", value: "Short Biking Boots / Riding Sneakers" },
      { key: "material", value: "Microfiber / Genuine Leather" },
      { key: "ankle_protection", value: "Visco-Elastic Ankle Protectors & TPU Toe/Heel" },
      { key: "sole_grip", value: "Anti-Slip TPR Outsole" },
    ]);
  });

  it("extracts arbitrary Admin custom fields (Accessories, Exhausts, etc.) automatically via structured KV tables and bold-colon bullets", () => {
    const accessorySpecs = buildSpecificationsFromTemplate(
      [
        { key: "lumens", label: "Lumens" },
        { key: "wattage", label: "Wattage" },
        { key: "color_temperature", label: "Color Temperature" },
        { key: "exhaust_type", label: "Exhaust Type" },
        { key: "db_killer", label: "dB Killer" },
        { key: "custom_mount", label: "Mount Type" },
      ],
      null,
      {
        extractionMode: "suggest",
        name: "Pro Slip-On Exhaust & Aux Kit",
        description: `
          <ul>
            <li><strong>Exhaust Type:</strong> Slip-On Exhaust</li>
            <li><strong>Mount Type:</strong> CNC Handlebar Clamp</li>
          </ul>
          <table>
            <tr><th>Lumens</th><td>4800 Lumens</td></tr>
            <tr><th>Wattage</th><td>40W Pair</td></tr>
            <tr><th>Color Temperature</th><td>6000K</td></tr>
            <tr><th>dB Killer</th><td>Removable dB Killer Included</td></tr>
          </table>
        `,
      }
    );

    expect(accessorySpecs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "lumens", value: "4800 Lumens" },
      { key: "wattage", value: "40W Pair" },
      { key: "color_temperature", value: "6000K" },
      { key: "exhaust_type", value: "Slip-On Exhaust" },
      { key: "db_killer", value: "Removable dB Killer Included" },
      { key: "custom_mount", value: "CNC Handlebar Clamp" },
    ]);

    const unconfiguredSpecs = buildSpecificationsFromTemplate([], null, {
      name: "Unconfigured Category Product",
      description: `
        <table>
          <tr><th>Brand</th><td>Amaroq</td></tr>
          <tr><th>Upper Material</th><td>Leather and Microfiber Combination</td></tr>
          <tr><th>Sole</th><td>Anti-Slip TPR Outsole</td></tr>
        </table>
      `,
    });
    expect(unconfiguredSpecs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "upper_material", value: "Leather and Microfiber Combination" },
      { key: "sole", value: "Anti-Slip TPR Outsole" },
    ]);

    const largeTableRows = Array.from({ length: 12 }, (_, i) => `<tr><th>Param ${i + 1}</th><td>Value ${i + 1}</td></tr>`).join("");
    const cappedFallbackSpecs = buildSpecificationsFromTemplate([], null, {
      name: "Large Spec Table Product",
      description: `<table>${largeTableRows}</table>`,
    });
    expect(cappedFallbackSpecs).toHaveLength(8);

    const helmetWeightField = [{ key: "weight", label: "Weight", presets: ["~ 1500 grams", "~1650 grams"] }];
    expect(
      buildSpecificationsFromTemplate(helmetWeightField, null, {
        extractionMode: "suggest",
        name: "Axor Apex Hunter",
        weight: 1.6,
        weightUnit: "kg",
        description: "<p>The whole helmet weighs about 1600 g (give or take 50 g).</p>",
      }).map((s) => s.value)
    ).toEqual(["1600 g"]);

    expect(
      buildSpecificationsFromTemplate(helmetWeightField, { weight: "~1650 grams" }, {
        name: "Axor Apex Hunter",
        weight: 1.6,
        weightUnit: "kg",
        description: "<p>The whole helmet weighs about 1600 g.</p>",
      }).map((s) => s.value)
    ).toEqual(["~1650 grams"]);
  });

  it("supports multi-select for Helmet Safety Certification cleanly and preserves legacy values", () => {
    const certField = CATEGORY_SPEC_DEFINITIONS.Helmets.fields.find((f) => f.key === "certification");
    expect(certField?.multiSelect).toBe(true);
    expect(certField?.presets).toContain("ECE 22.06");
    expect(certField?.presets).toContain("DOT");
    expect(certField?.presets).toContain("ISI (IS 4151:2015)");

    // Parse legacy & comma/pipe separated strings cleanly without duplicates
    expect(parseMultiSelectSpecTokens("ECE 22.06 & DOT & ISI & dot")).toEqual(["ECE 22.06", "DOT", "ISI"]);
    expect(parseMultiSelectSpecTokens("ECE 22.06, DOT | FIM")).toEqual(["ECE 22.06", "DOT", "FIM"]);

    // Toggle adds and removes individual certifications cleanly
    let val = "";
    val = toggleMultiSelectSpecToken(val, "ECE 22.06");
    expect(val).toBe("ECE 22.06");
    val = toggleMultiSelectSpecToken(val, "DOT");
    expect(val).toBe("ECE 22.06 & DOT");
    val = toggleMultiSelectSpecToken(val, "ISI (IS 4151:2015)");
    expect(val).toBe("ECE 22.06 & DOT & ISI (IS 4151:2015)");
    // Toggle off (case-insensitive)
    val = toggleMultiSelectSpecToken(val, "dot");
    expect(val).toBe("ECE 22.06 & ISI (IS 4151:2015)");

    // Legacy combined presets in DB categories split cleanly into individual options
    expect(
      normalizeMultiSelectPresets(["ECE 22.06 & DOT & ISI", "ECE 22.06 & ISI", "Snell M2020"])
    ).toEqual(["ECE 22.06", "DOT", "ISI", "Snell M2020"]);

    // resolveCategorySpecDefinitions preserves multiSelect flag
    const resolved = resolveCategorySpecDefinitions({
      categories: [
        {
          name: "Helmets",
          slug: "helmets",
          specDefinitions: [{ key: "certification", label: "Safety Certification", multiSelect: true }],
        },
      ],
    });
    expect(resolved[0].multiSelect).toBe(true);

    // Paren-aware splitting preserves commas and ampersands inside parentheses
    expect(
      parseMultiSelectSpecTokens(
        "CE Level 2 (Back, Shoulders & Elbows) & Knox Micro-Lock CE Level 2"
      )
    ).toEqual(["CE Level 2 (Back, Shoulders & Elbows)", "Knox Micro-Lock CE Level 2"]);
    expect(
      normalizeMultiSelectPresets([
        "CE Level 2 (Back, Shoulders & Elbows)",
        "Knox Micro-Lock CE Level 2",
      ])
    ).toEqual(["CE Level 2 (Back, Shoulders & Elbows)", "Knox Micro-Lock CE Level 2"]);

    // Other multi-select capable fields across categories
    expect(
      CATEGORY_SPEC_DEFINITIONS.Jackets.fields.find((f) => f.key === "certification")?.multiSelect
    ).toBe(true);
    expect(
      CATEGORY_SPEC_DEFINITIONS.Gloves.fields.find((f) => f.key === "knuckle_protection")
        ?.multiSelect
    ).toBe(true);
    expect(
      CATEGORY_SPEC_DEFINITIONS["Spares, Accessories, Exhausts"].fields.find(
        (f) => f.key === "motorcycle_model"
      )?.multiSelect
    ).toBe(true);
  });

  it("never skips child chain-sprocket-kits custom specDefinitions when bike-spares is primary and extracts sprocket specs", () => {
    const chainSprocketTemplate = [
      { key: "front_sprocket_teeth", label: "Front Sprocket Teeth" },
      { key: "rear_sprocket_teeth", label: "Rear Sprocket Teeth" },
      { key: "chain_links", label: "Chain Links" },
      { key: "motorcycle_model", label: "Motorcycle Model" },
    ];

    // Even when parent bike-spares is first in the chain and child has no attributeSetCode
    const resolvedTemplate = resolveCategorySpecDefinitions({
      categories: [
        { _id: "spares_id", name: "Bike Spares", slug: "bike-spares", specDefinitions: [] },
        {
          _id: "csk_id",
          parentId: "spares_id",
          name: "Chain Sprocket Kits",
          slug: "chain-sprocket-kits",
          specDefinitions: chainSprocketTemplate,
        },
      ],
    });
    expect(resolvedTemplate).toEqual(chainSprocketTemplate);

    // Matches categoryIds in nested tree resolution too
    const treeResolved = resolveProductSpecificationsFromTree(
      [
        {
          _id: "spares_id",
          name: "Bike Spares",
          slug: "bike-spares",
          specDefinitions: [],
          children: [
            {
              _id: "csk_id",
              name: "Chain Sprocket Kits",
              slug: "chain-sprocket-kits",
              specDefinitions: chainSprocketTemplate,
            },
          ],
        },
      ],
      {
        categoryId: "spares_id",
        categoryIds: ["spares_id", "csk_id"],
        name: "Rolon Brass Chain Sprocket Kit for Royal Enfield Classic 350 - Heavy Duty",
        shortDescription:
          "<p>Front Sprocket Teeth: 15T<br>Rear Sprocket Teeth: 38T<br>Chain Links: 102 Links</p>",
      }
    );

    // Auto-fills template fields from hardened description/shortDescription extraction
    expect(treeResolved.categorySpecTemplate).toEqual(chainSprocketTemplate);
    expect(treeResolved.specifications.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "front_sprocket_teeth", value: "15T" },
      { key: "rear_sprocket_teeth", value: "38T" },
      { key: "chain_links", value: "102 Links" },
      { key: "motorcycle_model", value: "Royal Enfield Classic 350" },
    ]);

    // Admin suggest mode still extracts cleanly from prose and chain pitch codes like 428H-120L and 520VX3-112
    const proseSpecs = buildSpecificationsFromTemplate(chainSprocketTemplate, null, {
      extractionMode: "suggest",
      name: "Rolon Chain Sprocket Kit for Bajaj Pulsar NS200",
      description:
        "<ul><li>Direct OEM fitment with 14T front sprocket and 39T rear sprocket</li><li>Includes 520H-112L O-ring drive chain</li></ul>",
    });
    expect(proseSpecs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "front_sprocket_teeth", value: "14T" },
      { key: "rear_sprocket_teeth", value: "39T" },
      { key: "chain_links", value: "112 Links" },
      { key: "motorcycle_model", value: "Bajaj Pulsar NS200" },
    ]);
  });

  it("extracts chain sprocket specs from plain li tags without strong wrappers", () => {
    const chainSprocketTemplate = [
      { key: "front_sprocket_teeth", label: "Front Sprocket Teeth" },
      { key: "rear_sprocket_teeth", label: "Rear Sprocket Teeth" },
      { key: "chain_links", label: "Chain Links" },
      { key: "motorcycle_model", label: "Motorcycle Model" },
    ];

    const specs = buildSpecificationsFromTemplate(chainSprocketTemplate, null, {
      extractionMode: "suggest",
      name: "Rolon Chain Sprocket Kit",
      description:
        "<ul><li>Front Sprocket Teeth: 14T</li><li>Rear Sprocket Teeth: 42T</li><li>Chain Links: 118</li><li>Compatible with: KTM Duke 250 / 390</li></ul>",
    });
    expect(specs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "front_sprocket_teeth", value: "14T" },
      { key: "rear_sprocket_teeth", value: "42T" },
      { key: "chain_links", value: "118" },
      { key: "motorcycle_model", value: "KTM Duke 250 / 390" },
    ]);
  });

  it("extracts real Store4Riders Magento chain sprocket HTML formats (Front Sprocket (Z), Number of Chain Links, and leading bike titles)", () => {
    const chainSprocketTemplate = [
      { key: "front_sprocket_teeth", label: "Front Sprocket Teeth" },
      { key: "rear_sprocket_teeth", label: "Rear Sprocket Teeth" },
      { key: "chain_links", label: "Chain Links" },
      { key: "motorcycle_model", label: "Motorcycle Model" },
    ];

    const benelliSpecs = buildSpecificationsFromTemplate(chainSprocketTemplate, null, {
      extractionMode: "suggest",
      name: "Benelli TNT300/302R Rolon X Ring Chain Sprocket Kit - HAXR-285",
      description:
        "<ul><li>Front Sprocket (Z) : 14T Rear Sprocket (Z) : 44T</li><li>Number of Chain Links :108</li><li>Heavy series/ Solid Bush /'X' ring chain</li></ul>",
    });
    expect(benelliSpecs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "front_sprocket_teeth", value: "14T" },
      { key: "rear_sprocket_teeth", value: "44T" },
      { key: "chain_links", value: "108" },
      { key: "motorcycle_model", value: "Benelli TNT300/302R" },
    ]);

    const pulsarSpecs = buildSpecificationsFromTemplate(chainSprocketTemplate, null, {
      extractionMode: "suggest",
      name: "Pulsar 220 Chain Sprocket Kit - BSOR-139",
      description: "<ul><li>Sprocket Teeth: Front - 14, Rear 37</li></ul>",
    });
    expect(pulsarSpecs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "front_sprocket_teeth", value: "14T" },
      { key: "rear_sprocket_teeth", value: "37T" },
      { key: "motorcycle_model", value: "Pulsar 220" },
    ]);

    const rolonPrefixSpecs = buildSpecificationsFromTemplate(chainSprocketTemplate, null, {
      extractionMode: "suggest",
      name: "Rolon Benelli Imperiale 400 Chain Sprocket kit - HORC-367",
      description:
        "<ul><li>Front Sprocket (Z) : 14T Rear Sprocket (Z) : 46T</li><li>Number of Chain Links :109</li></ul>",
    });
    expect(rolonPrefixSpecs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "front_sprocket_teeth", value: "14T" },
      { key: "rear_sprocket_teeth", value: "46T" },
      { key: "chain_links", value: "109" },
      { key: "motorcycle_model", value: "Benelli Imperiale 400" },
    ]);
  });

  it("robustly parses arbitrary admin-defined fields across any category (plain li, br, pipe, parenthetical units, and label fallback)", () => {
    const sparkPlugTemplate = [
      { key: "thread_diameter", label: "Thread Diameter" },
      { key: "thread_reach", label: "Reach" },
      { key: "hex_size", label: "Hex Size" },
      { key: "electrode_gap", label: "Gap" },
      { key: "custom_heat_key", label: "Heat Range" },
    ];

    const specs = buildSpecificationsFromTemplate(
      sparkPlugTemplate,
      { "Heat Range": "8 (Cold)" },
      {
        extractionMode: "suggest",
        name: "NGK Iridium Spark Plug CR8EIX",
        shortDescription: "<p>Thread Diameter: 10mm | Hex Size: 16mm</p>",
        description: "<ul><li>Reach (mm): 19mm</li><li>Gap: 0.7mm</li><li>Unrelated Note: ignored</li></ul>",
      }
    );

    expect(specs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "thread_diameter", value: "10mm" },
      { key: "thread_reach", value: "19mm" },
      { key: "hex_size", value: "16mm" },
      { key: "electrode_gap", value: "0.7mm" },
      { key: "custom_heat_key", value: "8 (Cold)" },
    ]);

    // Still keeps prose noise out when no template is provided
    const unconfiguredSpecs = buildSpecificationsFromTemplate(null, null, {
      extractionMode: "suggest",
      name: "Generic Item",
      description: "<p>Shipping Info: ships in 2 days | Care Tip: wipe dry</p>",
    });
    expect(unconfiguredSpecs).toEqual([]);
  });

  it("ignores non-teeth sprocket metadata like Rear sprocket mounting holes (6) and preserves 43T and 103+1 chain links", () => {
    const chainSprocketTemplate = [
      { key: "front_sprocket_teeth", label: "Front Sprocket Teeth" },
      { key: "rear_sprocket_teeth", label: "Rear Sprocket Teeth" },
      { key: "chain_links", label: "Chain Links" },
      { key: "motorcycle_model", label: "Motorcycle Model" },
    ];

    const specs = buildSpecificationsFromTemplate(chainSprocketTemplate, null, {
      extractionMode: "suggest",
      name: "Triumph speed/Scrambler 400 Brass X-Ring Noise Free Chain Sprocket Kit by Rolon - HXRC-452NF",
      shortDescription:
        "<p>If the chain on your Triumphspeed/Scrambler 400 is stretched or the sprocket teeth look hooked, this complete kit covers it: front sprocket, rear sprocket and chain, sized 15T / 43T with 103+1 links.</p>",
      description: `
        <ul>
          <li>Suitable Motorcycle : Triumphspeed/Scrambler 400</li>
          <li>Front Sprocket (Z) : 15T Rear Sprocket (Z) : 43T</li>
          <li>Number of Chain Links : 103+1</li>
          <li>Chain : R520HXRC-103+1 (Brass X-Ring Noise Free)</li>
          <li>Rear sprocket mounting holes : 6</li>
          <li>Rolon catalogue part number : KIT HXRC 452NF</li>
        </ul>
      `,
    });

    expect(specs.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "front_sprocket_teeth", value: "15T" },
      { key: "rear_sprocket_teeth", value: "43T" },
      { key: "chain_links", value: "103+1" },
      { key: "motorcycle_model", value: "Triumphspeed/Scrambler 400" },
    ]);

    // Also preserves explicit mounting holes field when configured by admin
    const withHolesTemplate = [
      ...chainSprocketTemplate,
      { key: "rear_sprocket_mounting_holes", label: "Rear Sprocket Mounting Holes" },
    ];
    const specsWithHoles = buildSpecificationsFromTemplate(withHolesTemplate, null, {
      extractionMode: "suggest",
      name: "Triumph Speed 400 Chain Sprocket Kit",
      description: `
        <ul>
          <li>Front Sprocket (Z) : 15T Rear Sprocket (Z) : 43T</li>
          <li>Rear sprocket mounting holes : 6</li>
          <li>Front sprocket mounting holes : 4</li>
          <li>Number of Chain Links : 103+1</li>
        </ul>
      `,
    });
    expect(specsWithHoles.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "front_sprocket_teeth", value: "15T" },
      { key: "rear_sprocket_teeth", value: "43T" },
      { key: "chain_links", value: "103+1" },
      { key: "motorcycle_model", value: "Triumph Speed 400" },
      { key: "rear_sprocket_mounting_holes", value: "6" },
    ]);

    // Tier 3 chain links extraction also preserves +1 master-link notation
    const prosePlusOne = buildSpecificationsFromTemplate(chainSprocketTemplate, null, {
      extractionMode: "suggest",
      name: "Rolon Kit for Triumph Speed 400",
      shortDescription: "<p>Complete drivetrain kit sized 15T / 43T with 103+1 links.</p>",
    });
    expect(prosePlusOne.find((s) => s.key === "chain_links")?.value).toBe("103+1 Links");
  });

  it("blocks real-world Store4Riders false positives across strict PDP mode and hardened suggest mode", () => {
    // 1. Strict mode ignores prose bullets, marketing sentences, and comparison tables
    const strictHelmet = buildSpecificationsFromTemplate(
      CATEGORY_SPEC_DEFINITIONS.Helmets.fields,
      { country_of_origin: "India" },
      {
        name: "SMK Titan Firefly Fibre Matt Helmet",
        description: `
          <ul>
            <li><strong>Safety Certification:</strong> Internationally accepted, Maximum head injury protection during impact.</li>
            <li><strong>Pinlock Ready:</strong> Patented Pinlock technology for maximum fog resistance.</li>
          </ul>
          <h3>Compare Models</h3>
          <table><tr><th>Feature</th><th>Titan</th><th>Stellar</th></tr><tr><td>Material</td><td>Carbon</td><td>ABS</td></tr></table>
          <h3>Frequently Asked Questions</h3>
          <p><strong>Q1:</strong> Is there a Double D-Ring version?</p>
          <p><strong>A1:</strong> Yes, our race helmet uses Double D-Ring and ECE 22.06.</p>
        `,
      }
    );
    expect(strictHelmet).toEqual([
      { key: "country_of_origin", label: "Country of Origin", value: "India", isHighlight: false },
    ]);

    // 2. Jacket "Outer Shell Material" preserves Cordura in HTML table & ignores ABS buckles in suggest mode
    const jacketTable = buildSpecificationsFromTemplate(
      CATEGORY_SPEC_DEFINITIONS.Jackets.fields,
      {},
      {
        categoryHint: "Riding Jackets",
        name: "Rynox Air GT 4 Jacket",
        description: "<table><tr><td>Outer Shell Material</td><td>600D Cordura Polyester Fabric</td></tr></table>",
      }
    );
    expect(jacketTable).toEqual([
      { key: "material", label: "Outer Shell Material", value: "600D Cordura Polyester Fabric", isHighlight: false },
    ]);

    const jacketSuggest = buildSpecificationsFromTemplate(
      CATEGORY_SPEC_DEFINITIONS.Jackets.fields,
      {},
      {
        extractionMode: "suggest",
        categoryHint: "Riding Jackets",
        name: "Rynox Air GT 4 Jacket",
        description: "<p>Outer shell made from 600D Cordura polyester fabric with ABS buckles and CE Level 2 armour.</p>",
      }
    );
    expect(jacketSuggest.find((s) => s.key === "material")?.value).toBe("600D Cordura / Polyester Textile");

    // 3. Bare bike ABS, mesh pockets, brand name Snell, ISI-ISO fittings, and Color -> Color Temperature collisions
    const sparkPlug = buildSpecificationsFromTemplate(
      [{ key: "material", label: "Material" }],
      {},
      {
        extractionMode: "suggest",
        categoryHint: "Spark Plugs",
        name: "NGK Iridium Spark Plug - CR9EIX",
        description: "<p>Fits Kawasaki Ninja ZX-6R ABS Base, Z800 ABS Base.</p>",
      }
    );
    expect(sparkPlug).toEqual([]);

    const tankBag = buildSpecificationsFromTemplate(
      [{ key: "material", label: "Fabric & Outer Construction" }],
      {},
      {
        extractionMode: "suggest",
        categoryHint: "Tank Bags",
        name: "Rynox Optimus 3 Tankbag",
        description: "<p>Under flap mesh pocket and dedicated rain cover pocket.</p>",
      }
    );
    expect(tankBag).toEqual([]);

    const snellPants = buildSpecificationsFromTemplate(
      [{ key: "certification", label: "Safety Certification" }],
      {},
      {
        extractionMode: "suggest",
        categoryHint: "Riding Pants",
        name: "Snell Shield Riding Pants",
        description: "<p>All our fittings are ISI-ISO standard fittings.</p>",
      }
    );
    expect(snellPants).toEqual([]);

    const switchSpecs = buildSpecificationsFromTemplate(
      [
        { key: "color_temperature", label: "Color Temperature" },
        { key: "voltage", label: "Voltage" },
      ],
      {},
      {
        name: "MadDog switch",
        description: "<table><tr><th>Color</th><td>Black</td></tr><tr><th>Operating voltage</th><td>12V.</td></tr></table>",
      }
    );
    expect(switchSpecs).toEqual([
      { key: "voltage", label: "Voltage", value: "12V", isHighlight: false },
    ]);

    // 4. Comma weight ("1,600 g") & non-numeric weight prose
    const commaWeight = buildSpecificationsFromTemplate(
      [{ key: "weight", label: "Weight", presets: ["~1600 grams"] }],
      {},
      {
        extractionMode: "suggest",
        name: "SMK Typhoon Reptile Gloss Helmet",
        description: "<p>A weight of about 1,600 g keeps it balanced.</p>",
      }
    );
    expect(commaWeight.map((s) => s.value)).toEqual(["1600 g"]);

    const proseWeight = buildSpecificationsFromTemplate(
      [{ key: "weight", label: "Weight" }],
      {},
      {
        extractionMode: "suggest",
        name: "Rynox Tornado Pro 4 Jacket",
        description: "<ul><li><strong>Reduced weight:</strong> Inherently lighter and more streamlined</li></ul>",
      }
    );
    expect(proseWeight).toEqual([]);

    // 5. Negated waterproof & 5-pocket jeans & Velcro dividers
    const stealthWp = buildSpecificationsFromTemplate(
      [{ key: "waterproof", label: "Waterproofing" }],
      {},
      {
        extractionMode: "suggest",
        name: "Rynox Stealth Evo 4S Riding Jacket",
        description: "<p>It is not waterproof by itself, so wear a waterproof rain layer over it.</p>",
      }
    );
    expect(stealthWp.map((s) => s.value)).toEqual(["Not Waterproof"]);

    const jeansPockets = buildSpecificationsFromTemplate(
      [{ key: "external_pockets", label: "External Pockets" }],
      {},
      {
        extractionMode: "suggest",
        name: "Dark Rider Classic Motorcycle Jeans",
        description: "<p>Traditional 5 pocket design with heavy denim.</p>",
      }
    );
    expect(jeansPockets).toEqual([]);

    const camBagClosure = buildSpecificationsFromTemplate(
      [{ key: "closure_type", label: "Closure / Fastening" }],
      {},
      {
        extractionMode: "suggest",
        name: "Rynox Camera Insert Bag",
        description: "<p>2 padded velcro dividers inside.</p>",
      }
    );
    expect(camBagClosure).toEqual([]);

    // 6. Concept inference collisions fixed (Manufacturer Name, Hip/Shoulder Armour, Number of Shells, Intercom Compatibility, Battery Capacity)
    const customFields = [
      { key: "manufacturer_name", label: "Manufacturer Name" },
      { key: "hip_armor", label: "Hip Armour" },
      { key: "shoulder_armor", label: "Shoulder Armour" },
      { key: "number_of_shells", label: "Number of Shells" },
      { key: "intercom_compatibility", label: "Intercom Compatibility" },
      { key: "battery_capacity", label: "Battery Capacity" },
    ];
    const noCollisions = buildSpecificationsFromTemplate(
      customFields,
      {
        manufacturer_name: "Axor",
        hip_armor: "CE Level 2",
        shoulder_armor: "CE Level 2",
        number_of_shells: "2",
        intercom_compatibility: "Universal",
        battery_capacity: "1000 mAh",
      },
      { countryOfManufacture: "India", name: "Test Helmet" }
    );
    expect(noCollisions).toHaveLength(6);
    expect(noCollisions.find((s) => s.key === "manufacturer_name")?.value).toBe("Axor");
    expect(noCollisions.find((s) => s.key === "hip_armor")?.value).toBe("CE Level 2");
    expect(noCollisions.find((s) => s.key === "shoulder_armor")?.value).toBe("CE Level 2");
    expect(noCollisions.find((s) => s.key === "number_of_shells")?.value).toBe("2");
    expect(noCollisions.find((s) => s.key === "intercom_compatibility")?.value).toBe("Universal");
    expect(noCollisions.find((s) => s.key === "battery_capacity")?.value).toBe("1000 mAh");
  });

  it("matches category Quick-Pick preset chips against descriptions in Admin suggest mode only (never strict PDP mode)", () => {
    const templateWithChips = [
      {
        key: "safety_notes",
        label: "Safety Approvals",
        multiSelect: true,
        presets: ["BIS/ISI", "DOT", "ECE 22.06", "ECE 22.05", "Snell"],
      },
      {
        key: "visor_finish",
        label: "Visor Finish",
        presets: ["Clear", "Iridium Blue", "Dark Smoke", "No"],
      },
    ];

    const strictResult = buildSpecificationsFromTemplate(templateWithChips, null, {
      name: "Axor Apex Helmet",
      description: "<p>ECE 22.06 and ISI certified helmet. Not DOT certified. Comes with Dark Smoke visor.</p>",
    });
    expect(strictResult).toEqual([]);

    const suggestResult = buildSpecificationsFromTemplate(templateWithChips, null, {
      extractionMode: "suggest",
      name: "Axor Apex Helmet",
      description: "<p>ECE 22.06 and ISI certified helmet. Not DOT certified. Comes with Dark Smoke visor.</p>",
    });
    expect(suggestResult).toEqual([
      {
        key: "safety_notes",
        label: "Safety Approvals",
        value: "BIS/ISI & ECE 22.06",
        isHighlight: true,
      },
      {
        key: "visor_finish",
        label: "Visor Finish",
        value: "Dark Smoke",
        isHighlight: false,
      },
    ]);

    // Guard short/brand-only noise: "Snell" brand name, "ISI-ISO" fittings, and lowercase "dot" / "DOT matrix" must not match preset chips
    const noiseResult = buildSpecificationsFromTemplate(templateWithChips, null, {
      extractionMode: "suggest",
      name: "Snell Shield Riding Pants",
      description: "<p>All fittings are ISI-ISO standard fittings with red dot stitching and DOT matrix trim. No extra visor included.</p>",
    });
    expect(noiseResult).toEqual([]);

    // Guard real-world DryCore Napoleon Pocket waterproof wording & hydration pack 3D micro mesh back panel
    const stealthPocketWp = buildSpecificationsFromTemplate(
      [{ key: "waterproof", label: "Waterproofing & Rain Protection" }],
      null,
      {
        extractionMode: "suggest",
        categoryHint: "Riding Jackets",
        name: "Rynox Stealth Evo 4S Riding Jacket",
        description:
          "<p>DryCore Napoleon Pocket: Waterproof Tech pocket positioned behind the main front zipper. It is not waterproof by itself.</p>",
      }
    );
    expect(stealthPocketWp.map((s) => s.value)).toEqual(["Not Waterproof"]);

    const hydrationBackMesh = buildSpecificationsFromTemplate(
      [{ key: "material", label: "Fabric & Outer Construction" }],
      null,
      {
        extractionMode: "suggest",
        categoryHint: "Hydration Bags",
        name: "Raida Hydration Backpack Ultra",
        description: "<p>3D micro mesh back panel for airflow. Back panel 3D micro mesh.</p>",
      }
    );
    expect(hydrationBackMesh).toEqual([]);
  });
});
