"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  METHOD_CATALOG,
  normalizeSpecificMethods,
  buildRecommendationSites,
  compactSitesForPrompt,
  methodCatalogForPrompt,
} = require("../aiMitigationSites");
const { CATALOG } = require("../aiMitigationRecommendation");

test("setiap intervensi katalog punya metode teknis spesifik", () => {
  for (const [hazard, items] of Object.entries(CATALOG)) {
    for (const [id] of items) {
      assert.ok((METHOD_CATALOG[hazard]?.[id] || []).length > 0, `${hazard}.${id} tanpa metode`);
    }
  }
});

test("normalizeSpecificMethods: hanya metode katalog & titik yang dikirim", () => {
  const rec = {
    intervention_id: "resapan",
    specific_methods: [
      { method_id: "BIOPORI", method: "x", technical_spec: "Ø10 cm", site_ids: ["l1", "L9", "L1"], site_reason: "permukiman" },
      { method_id: "karangan", method: "Metode karangan", technical_spec: "", site_ids: ["L1"], site_reason: "" },
      { method_id: "box_culvert", method: "Box", technical_spec: "", site_ids: ["L2"], site_reason: "" },
      { method_id: "biopori", method: "dup", technical_spec: "", site_ids: [], site_reason: "" },
    ],
  };
  const out = normalizeSpecificMethods("banjir", rec, ["L1", "L2"]);
  assert.equal(out.length, 1);
  assert.equal(out[0].method_id, "biopori");
  assert.equal(out[0].method, "Lubang resapan biopori (LRB)");
  assert.deepEqual(out[0].site_ids, ["L1"]);
});

test("normalizeSpecificMethods: spesifikasi kosong memakai spesifikasi katalog", () => {
  const out = normalizeSpecificMethods("banjir", {
    intervention_id: "drainase",
    specific_methods: [{ method_id: "u_ditch", method: "", technical_spec: " ", site_ids: [], site_reason: "" }],
  }, []);
  assert.match(out[0].technical_spec, /U|Lebar/);
});

test("buildRecommendationSites: titik mendapat metode yang ditugaskan", () => {
  const sites = [
    { site_id: "L1", lat: -6.2, lng: 106.8, kelas_risiko: "Tinggi", luas_zona_sekitar_ha: 2, kondisi: {} },
    { site_id: "L2", lat: -6.3, lng: 106.9, kelas_risiko: "Tinggi", luas_zona_sekitar_ha: 1, kondisi: {} },
  ];
  const recs = [{
    rank: 1, intervention_id: "resapan", intervention: "Sumur resapan",
    specific_methods: [{ method_id: "biopori", method: "Biopori", technical_spec: "s", site_ids: ["L2"], site_reason: "r" }],
  }];
  const out = buildRecommendationSites(sites, recs);
  assert.equal(out[0].assigned.length, 0);
  assert.equal(out[1].assigned[0].method_id, "biopori");
  assert.equal(out[1].assigned[0].rank, 1);
});

test("prompt titik tanpa koordinat; katalog metode per intervensi", () => {
  const compact = compactSitesForPrompt([{ site_id: "L1", lat: 1, lng: 2, kelas_risiko: "Tinggi", luas_zona_sekitar_ha: 1, kondisi: { tutupan_lahan: "Permukiman" } }]);
  assert.equal(compact[0].lat, undefined);
  assert.equal(compact[0].tutupan_lahan, "Permukiman");
  const cat = methodCatalogForPrompt("banjir", ["drainase", "tidak_ada"]);
  assert.ok(cat.drainase.some((x) => x.method_id === "box_culvert"));
  assert.equal(cat.tidak_ada, undefined);
});
