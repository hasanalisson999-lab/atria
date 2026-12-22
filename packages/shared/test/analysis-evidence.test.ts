import { describe, expect, it } from "vitest";
import { adBreakdownSchema, analysisBasis, breakdownPrompt, groundBreakdown, responseSchemaForBasis, type CreativeInput } from "../src/ai/gemini.ts";

const breakdown = adBreakdownSchema.parse({
  hook_text: "Visible hook", angle: "Product demo", why_it_works: ["A visible comparison"],
  transcript: "Invented speech", script_breakdown: [{start_s:12,end_s:20,visual:"Fabricated video scene",voiceover:"Invented voice",on_screen_text:"Invented caption"}],
  visual_observations: [{role:"Focal subject",visual:"Visible product",on_screen_text:"Visible caption"}],
});
const input: CreativeInput = {brand:"A brand",headline:"Original headline",body:"Original ad text",cta:null,landingDomain:null,format:"video",media:[]};
describe("analysis evidence v6", () => {
  it("uses only dedicated image observations and drops fabricated timelines/speech", () => {
    expect(groundBreakdown(breakdown,"copy")).toMatchObject({transcript:"",script_breakdown:[],visual_observations:[]});
    expect(groundBreakdown(breakdown,"image").script_breakdown).toEqual([{start_s:0,end_s:0,role:"Focal subject",visual:"Visible product",voiceover:"",on_screen_text:"Visible caption"}]);
    expect(groundBreakdown({...breakdown,visual_observations:[]},"image").script_breakdown).toEqual([]);
    expect(groundBreakdown(breakdown,"video").script_breakdown).toEqual(breakdown.script_breakdown);
  });
  it("uses mutually exclusive response schemas for static, copy and video", () => {
    expect(responseSchemaForBasis("image").properties).toHaveProperty("visual_observations");
    expect(responseSchemaForBasis("image").properties).not.toHaveProperty("script_breakdown");
    expect(responseSchemaForBasis("image").properties).not.toHaveProperty("transcript");
    expect(responseSchemaForBasis("copy").properties).not.toHaveProperty("visual_observations");
    expect(responseSchemaForBasis("copy").properties).not.toHaveProperty("script_breakdown");
    expect(responseSchemaForBasis("video").properties).toHaveProperty("script_breakdown");
  });
  it("distinguishes poster from full video and forbids performance claims", () => {
    const copy=breakdownPrompt(input,{jsonShape:true,hasMedia:false});
    expect(copy).toContain("Only ad copy is available");expect(copy).toContain("Never claim performance");
    const still={...input,media:[{mimeType:"image/jpeg",bytes:new Uint8Array()}]};
    expect(analysisBasis(still)).toBe("image");
    const prompt=breakdownPrompt(still,{jsonShape:true,hasMedia:true});
    expect(prompt).toContain("Only a still image is attached");
    expect(prompt).toContain("Do not output script_breakdown");
    expect(prompt).toContain("only its poster frame");
  });
});
