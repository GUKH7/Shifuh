import assert from "node:assert/strict";
import test from "node:test";
import { normalizeStorefrontTheme } from "../src/features/storefront/constants.ts";
import { getContrastTextColor } from "../src/features/storefront/format.ts";

test("legacy storefront settings retain explicit false, old layout, image links and unknown keys",()=>{
  const original={preset:"sunset",show_banners:false,show_logo:false,catalog_layout:"grid",banner_product_links:{"image.jpg":"p1"},future:{value:1}};
  const next=normalizeStorefrontTheme(original);
  assert.equal(next.show_banners,false);
  assert.equal(next.show_logo,false);
  assert.equal(next.catalog_layout,"grid");
  assert.deepEqual(next.banner_product_links,original.banner_product_links);
  assert.deepEqual(next.future,original.future);
  assert.equal(next.banner_size,"auto");
  assert.equal(next.show_promotion_discovery,true);
});
test("new storefront options survive normalization and invalid values use legacy defaults",()=>{
  const next=normalizeStorefrontTheme({catalog_layout:"adaptive",show_benefits_discovery:false,show_promotion_discovery:false,show_featured_section:true,background_color:"#112233",banner_size:"large"});
  assert.equal(next.catalog_layout,"adaptive");
  assert.equal(next.show_benefits_discovery,false);
  assert.equal(next.show_promotion_discovery,false);
  assert.equal(next.show_featured_section,true);
  assert.equal(next.background_color,"#112233");
  assert.equal(next.banner_size,"large");
  assert.equal(normalizeStorefrontTheme({show_banners:null,background_color:"bad"}).show_banners,true);
  assert.equal(normalizeStorefrontTheme({background_color:"bad"}).background_color,"#f5f6f7");
});
test("contrast chooses dark foreground for vivid mid-bright brand colors",()=>{
  assert.equal(getContrastTextColor("#ffffff"),"#111827");
  assert.equal(getContrastTextColor("#000000"),"#ffffff");
  assert.notEqual(getContrastTextColor("#ff6e1f"),"#ffffff");
});
